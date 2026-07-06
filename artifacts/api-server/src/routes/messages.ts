import { Router } from "express";
import { db } from "@workspace/db";
import {
  messagesTable, conversationsTable, contactsTable,
  settingsTable, walletsTable, walletTransactionsTable, ownershipTable, phonesTable
} from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import { agentOwnsNumber } from "../lib/authz.js";
import { emitNewMessage } from "../lib/socket.js";
import { computeParts, smsCost } from "../lib/billing.js";
import { getBillingMode } from "../lib/billing-mode.js";

const router = Router();

router.get("/conversations/:conversationId/messages", requireAuth, async (req: AuthRequest, res) => {
  const conversationId = parseInt(req.params.conversationId);
  const [conv] = await db.select().from(conversationsTable)
    .where(eq(conversationsTable.id, conversationId)).limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }
  if (req.user!.role !== "admin" && !(await agentOwnsNumber(req.user!.id, conv.fromNumber))) {
    res.status(403).json({ error: "You are not allowed to view this conversation." }); return;
  }
  const msgs = await db.select().from(messagesTable)
    .where(eq(messagesTable.conversationId, conversationId))
    .orderBy(desc(messagesTable.createdAt));
  res.json(msgs.map(m => ({
    id: m.id, conversationId: m.conversationId, direction: m.direction,
    body: m.body, status: m.status, fromNumber: m.fromNumber, toNumber: m.toNumber,
    agentId: m.agentId, telnyxMessageId: m.telnyxMessageId, mediaUrl: m.mediaUrl,
    createdAt: m.createdAt.toISOString(),
  })).reverse());
});

router.post("/conversations/:conversationId/messages", requireAuth, async (req: AuthRequest, res) => {
  const conversationId = parseInt(req.params.conversationId);
  const { body } = req.body;
  if (!body) { res.status(400).json({ error: "body required" }); return; }

  // Check conversation
  const [conv] = await db.select().from(conversationsTable)
    .where(eq(conversationsTable.id, conversationId)).limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }

  // Check ownership if not admin
  if (req.user!.role !== "admin" && conv.contactPhone) {
    const [contact] = await db.select().from(contactsTable)
      .where(eq(contactsTable.phone, conv.contactPhone)).limit(1);
    if (contact?.ownerAgentId && contact.ownerAgentId !== req.user!.id) {
      res.status(403).json({ error: "This customer is assigned to another agent." });
      return;
    }
  }

  // Defense-in-depth: a non-admin agent may only send from their OWN assigned
  // number — never an unassigned/shared number or another agent's number.
  if (req.user!.role !== "admin" && conv.fromNumber) {
    const [phone] = await db.select().from(phonesTable)
      .where(eq(phonesTable.number, conv.fromNumber)).limit(1);
    if (phone && phone.assignedAgentId !== req.user!.id) {
      res.status(403).json({ error: "You are not allowed to send from this number." });
      return;
    }
  }

  // Check wallet balance
  if (req.user!.role === "agent") {
    const [wallet] = await db.select().from(walletsTable)
      .where(eq(walletsTable.userId, req.user!.id)).limit(1);
    if (!wallet || parseFloat(wallet.balance) <= 0) {
      res.status(402).json({ error: "Insufficient wallet balance to send SMS." });
      return;
    }
  }

  // Get Telnyx settings
  const [settings] = await db.select().from(settingsTable)
    .where(eq(settingsTable.key, "telnyx_api_key")).limit(1);

  let telnyxMessageId: string | null = null;
  let telnyxParts: number | null = null;
  let msgStatus = "sent";

  if (settings?.value && conv.fromNumber && conv.contactPhone) {
    try {
      const resp = await fetch("https://api.telnyx.com/v2/messages", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${settings.value}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: conv.fromNumber,
          to: conv.contactPhone,
          text: body,
        }),
      });
      const json = await resp.json() as { data?: { id?: string; parts?: number }; errors?: unknown[] };
      if (!resp.ok) {
        console.error("Telnyx send error:", JSON.stringify(json));
        msgStatus = "failed";
      } else {
        telnyxMessageId = json.data?.id ?? null;
        telnyxParts = json.data?.parts ?? null;
        msgStatus = "sent";
      }
    } catch (err: unknown) {
      console.error("Telnyx send error:", err);
      msgStatus = "failed";
    }
  }

  const [msg] = await db.insert(messagesTable).values({
    conversationId, direction: "outbound", body, status: msgStatus,
    fromNumber: conv.fromNumber, toNumber: conv.contactPhone,
    agentId: req.user!.id, telnyxMessageId,
  }).returning();

  // Update conversation. A SUCCESSFUL reply counts as "seen" and clears the
  // pending/unread state so it no longer stays pinned to the top. A failed send
  // must NOT clear it — the conversation is still unanswered.
  await db.update(conversationsTable).set({
    lastMessage: body, lastMessageAt: new Date(),
    ...(msgStatus === "sent" ? { isRead: true, unreadCount: 0 } : {}),
  }).where(eq(conversationsTable.id, conversationId));

  // Set ownership if not set
  if (conv.contactPhone) {
    const [contact] = await db.select().from(contactsTable)
      .where(eq(contactsTable.phone, conv.contactPhone)).limit(1);
    if (contact && !contact.ownerAgentId) {
      await db.update(contactsTable).set({ ownerAgentId: req.user!.id })
        .where(eq(contactsTable.id, contact.id));
      await db.update(conversationsTable).set({ assignedAgentId: req.user!.id })
        .where(eq(conversationsTable.id, conversationId));
    }
  }

  // Deduct from wallet — only for a successfully sent SMS
  if (req.user!.role === "agent" && msgStatus === "sent") {
    const [wallet] = await db.select().from(walletsTable)
      .where(eq(walletsTable.userId, req.user!.id)).limit(1);
    if (wallet) {
      const parts = computeParts(body, telnyxParts);
      const mode = await getBillingMode();
      const cost = smsCost(parts, mode, conv.fromNumber);
      // Allow the balance to go negative — the agent may owe for the last message.
      const newBalance = parseFloat(wallet.balance) - cost;
      await db.update(walletsTable).set({
        balance: String(newBalance),
        totalSmsUsage: String(parseFloat(wallet.totalSmsUsage) + cost),
        totalSpent: String(parseFloat(wallet.totalSpent) + cost),
      }).where(eq(walletsTable.id, wallet.id));
      await db.insert(walletTransactionsTable).values({
        walletId: wallet.id, type: "sms_usage", amount: String(cost),
        balanceBefore: wallet.balance, balanceAfter: String(newBalance),
        note: `SMS sent (${parts} part${parts > 1 ? "s" : ""}) in conversation ${conversationId}`,
      });
    }
  }

  const formatted = {
    id: msg.id, conversationId: msg.conversationId, direction: msg.direction,
    body: msg.body, status: msg.status, fromNumber: msg.fromNumber, toNumber: msg.toNumber,
    agentId: msg.agentId, telnyxMessageId: msg.telnyxMessageId,
    createdAt: msg.createdAt.toISOString(),
  };

  await emitNewMessage(conversationId, formatted, conv.fromNumber);
  await logActivity(req.user!.id, "send_sms", `Sent SMS to ${conv.contactPhone}`);

  res.status(201).json(formatted);
});

export default router;
