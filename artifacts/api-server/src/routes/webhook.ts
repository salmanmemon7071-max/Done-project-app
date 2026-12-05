import { Router } from "express";
import { db } from "@workspace/db";
import {
  messagesTable, conversationsTable, blockedNumbersTable,
  walletsTable, walletTransactionsTable, phonesTable
} from "@workspace/db";
import { eq, and, isNull, desc } from "drizzle-orm";
import { emitNewMessage } from "../lib/socket.js";
import { computeParts, smsCost, mmsCost, isMmsPayload } from "../lib/billing.js";
import { getBillingMode } from "../lib/billing-mode.js";
import { findOrCreateContactForOwner } from "../lib/contact-list.js";
import { isUnlimitedWalletUser } from "../lib/wallet.js";

const router = Router();

router.post("/webhook/telnyx", async (req, res) => {
  try {
    const event = req.body;
    // Support both Telnyx webhook v2 ({data:{event_type,payload}}) and v1 (flat top-level fields)
    const eventType = event?.data?.event_type ?? event?.event_type;
    const payload = event?.data?.payload ?? event?.payload ?? event;
    console.log("[Telnyx webhook] event_type:", eventType, "| direction:", payload?.direction);

    // Inbound can arrive as message.received (v2) or SMS/sms.received (v1 legacy)
    const isInbound =
      eventType === "message.received" ||
      eventType === "sms.received" ||
      (payload?.direction === "inbound" && (eventType === "message.received" || !eventType));

    if (isInbound) {
      const from = payload?.from?.phone_number ?? payload?.from;
      const to = payload?.to?.[0]?.phone_number ?? payload?.to?.phone_number ?? payload?.to;
      const isMms = isMmsPayload(payload);
      // MMS with no caption arrives with empty text — show a placeholder so the
      // received picture isn't a blank message (media display comes later).
      let body = payload?.text ?? payload?.body ?? "";
      if (isMms && !body) body = "[Picture]";
      const telnyxMessageId = payload?.id;
      // Capture the first inbound media (picture) URL that actually has a url,
      // so it can be displayed in chat (some media entries can lack a url).
      const mediaUrl = Array.isArray(payload?.media)
        ? (payload.media.find((m: { url?: string }) => m?.url)?.url ?? null)
        : null;

      if (!from || !to) { res.json({ received: true }); return; }

      // Check if blocked
      const [blocked] = await db.select().from(blockedNumbersTable).where(eq(blockedNumbersTable.phone, from)).limit(1);
      if (blocked) { res.json({ received: true }); return; }

      // Resolve the contact inside the list of the agent who owns the receiving
      // number. Each agent has an independent contact record/name for the same
      // customer phone number.
      const [receivingPhone] = await db.select({
        assignedAgentId: phonesTable.assignedAgentId,
        ownerAdminId: phonesTable.ownerAdminId,
      })
        .from(phonesTable)
        .where(eq(phonesTable.number, to))
        .limit(1);
      const contactOwnerId = receivingPhone?.assignedAgentId
        ?? receivingPhone?.ownerAdminId
        ?? null;
      const contact = await findOrCreateContactForOwner(from, contactOwnerId);

      // Find or create conversation, keyed by the (our-number, customer) pair:
      // an inbound message to a specific one of our numbers belongs to that
      // number's conversation; if none exists yet, create a new one.
      const conversationOwner = contactOwnerId === null
        ? isNull(conversationsTable.assignedAgentId)
        : eq(conversationsTable.assignedAgentId, contactOwnerId);
      let conv = (await db.select().from(conversationsTable)
        .where(and(
          eq(conversationsTable.contactPhone, from),
          eq(conversationsTable.fromNumber, to),
          conversationOwner,
        ))
        .limit(1))[0];
      if (!conv) {
        try {
          [conv] = await db.insert(conversationsTable).values({
            contactPhone: from, contactId: contact.id, fromNumber: to,
            assignedAgentId: contactOwnerId,
            lastMessage: body, lastMessageAt: new Date(),
            unreadCount: 1, isRead: false,
          }).returning();
        } catch (err) {
          // Concurrent inbound webhooks can race to create the same
          // per-agent conversation. Re-read the winner and append there.
          if ((err as { code?: string }).code !== "23505") throw err;
          const raceConditions = [
            eq(conversationsTable.contactPhone, from),
            contactOwnerId === null
              ? isNull(conversationsTable.assignedAgentId)
              : eq(conversationsTable.assignedAgentId, contactOwnerId),
          ];
          if (contactOwnerId === null) {
            raceConditions.push(eq(conversationsTable.fromNumber, to));
          }
          [conv] = await db.select().from(conversationsTable)
            .where(and(...raceConditions))
            .orderBy(desc(conversationsTable.lastMessageAt))
            .limit(1);
          if (!conv) throw err;
          await db.update(conversationsTable).set({
            lastMessage: body, lastMessageAt: new Date(),
            unreadCount: (conv.unreadCount || 0) + 1, isRead: false,
          }).where(eq(conversationsTable.id, conv.id));
        }
      } else {
        await db.update(conversationsTable).set({
          lastMessage: body, lastMessageAt: new Date(),
          unreadCount: (conv.unreadCount || 0) + 1, isRead: false,
        }).where(eq(conversationsTable.id, conv.id));
      }

      // Save message
      const [msg] = await db.insert(messagesTable).values({
        conversationId: conv.id, direction: "inbound", body, status: "delivered",
        fromNumber: from, toNumber: to, telnyxMessageId, mediaUrl,
      }).returning();

      const formatted = {
        id: msg.id, conversationId: msg.conversationId, direction: msg.direction,
        body: msg.body, status: msg.status, fromNumber: msg.fromNumber, toNumber: msg.toNumber,
        agentId: null, telnyxMessageId: msg.telnyxMessageId, mediaUrl: msg.mediaUrl,
        createdAt: msg.createdAt.toISOString(),
      };

      await emitNewMessage(conv.id, formatted, conv.fromNumber);

      // Charge the owning agent for the received message.
      // MMS (picture/media) is a flat rate; SMS is per part (same rate as outbound).
      const agentId = conv.assignedAgentId ?? contactOwnerId ?? contact.ownerAgentId ?? null;
      if (agentId) {
        const [wallet] = await db.select().from(walletsTable)
          .where(eq(walletsTable.userId, agentId)).limit(1);
        if (wallet && !(await isUnlimitedWalletUser(agentId))) {
          const parts = computeParts(body, payload?.parts);
          const mode = await getBillingMode();
          const cost = isMms ? mmsCost(mode) : smsCost(parts, mode, conv.fromNumber);
          const note = isMms
            ? `MMS received (picture) in conversation ${conv.id}`
            : `SMS received (${parts} part${parts > 1 ? "s" : ""}) in conversation ${conv.id}`;
          // Inbound is always charged even at zero balance — wallet may go negative.
          const newBalance = parseFloat(wallet.balance) - cost;
          await db.update(walletsTable).set({
            balance: String(newBalance),
            totalSmsUsage: String(parseFloat(wallet.totalSmsUsage) + cost),
            totalSpent: String(parseFloat(wallet.totalSpent) + cost),
          }).where(eq(walletsTable.id, wallet.id));
          await db.insert(walletTransactionsTable).values({
            walletId: wallet.id, type: "sms_usage", amount: String(cost),
            balanceBefore: wallet.balance, balanceAfter: String(newBalance),
            note,
          });
        }
      }
    }

    res.json({ received: true });
  } catch (err) {
    console.error("Webhook error:", err);
    res.json({ received: true });
  }
});

export default router;
