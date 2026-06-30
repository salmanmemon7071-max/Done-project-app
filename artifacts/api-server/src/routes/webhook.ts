import { Router } from "express";
import { db } from "@workspace/db";
import {
  messagesTable, conversationsTable, contactsTable, blockedNumbersTable
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { emitNewMessage } from "../lib/socket.js";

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
      const body = payload?.text ?? payload?.body ?? "";
      const telnyxMessageId = payload?.id;

      if (!from || !to) { res.json({ received: true }); return; }

      // Check if blocked
      const [blocked] = await db.select().from(blockedNumbersTable).where(eq(blockedNumbersTable.phone, from)).limit(1);
      if (blocked) { res.json({ received: true }); return; }

      // Find or create contact
      let contact = (await db.select().from(contactsTable).where(eq(contactsTable.phone, from)).limit(1))[0];
      if (!contact) {
        [contact] = await db.insert(contactsTable).values({ phone: from }).returning();
      }

      // Find or create conversation
      let conv = (await db.select().from(conversationsTable).where(eq(conversationsTable.contactPhone, from)).limit(1))[0];
      if (!conv) {
        [conv] = await db.insert(conversationsTable).values({
          contactPhone: from, contactId: contact.id, fromNumber: to,
          lastMessage: body, lastMessageAt: new Date(),
          unreadCount: 1, isRead: false,
        }).returning();
      } else {
        await db.update(conversationsTable).set({
          lastMessage: body, lastMessageAt: new Date(),
          unreadCount: (conv.unreadCount || 0) + 1, isRead: false,
        }).where(eq(conversationsTable.id, conv.id));
      }

      // Save message
      const [msg] = await db.insert(messagesTable).values({
        conversationId: conv.id, direction: "inbound", body, status: "delivered",
        fromNumber: from, toNumber: to, telnyxMessageId,
      }).returning();

      const formatted = {
        id: msg.id, conversationId: msg.conversationId, direction: msg.direction,
        body: msg.body, status: msg.status, fromNumber: msg.fromNumber, toNumber: msg.toNumber,
        agentId: null, telnyxMessageId: msg.telnyxMessageId, createdAt: msg.createdAt.toISOString(),
      };

      emitNewMessage(conv.id, formatted);
    }

    res.json({ received: true });
  } catch (err) {
    console.error("Webhook error:", err);
    res.json({ received: true });
  }
});

export default router;
