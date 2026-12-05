import { Router } from "express";
import { db } from "@workspace/db";
import {
  messagesTable, conversationsTable,
  settingsTable, walletsTable, walletTransactionsTable, ownershipTable, phonesTable
} from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import { emitNewMessage } from "../lib/socket.js";
import { computeParts, smsCost } from "../lib/billing.js";
import { getBillingMode } from "../lib/billing-mode.js";
import { findOrCreateContactForOwner } from "../lib/contact-list.js";
import { canAccessConversation, isSuperAdmin, isTenantAdmin } from "../lib/access.js";

const router = Router();

router.get("/conversations/:conversationId/messages", requireAuth, async (req: AuthRequest, res) => {
  const conversationId = parseInt(req.params.conversationId as string, 10);
  const [conv] = await db.select().from(conversationsTable)
    .where(eq(conversationsTable.id, conversationId)).limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }
  if (!(await canAccessConversation(req.user!, conv))) {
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
  const conversationId = parseInt(req.params.conversationId as string, 10);
  const { body } = req.body;
  if (!body) { res.status(400).json({ error: "body required" }); return; }

  // Check conversation
  const [conv] = await db.select().from(conversationsTable)
    .where(eq(conversationsTable.id, conversationId)).limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }

  // NOTE: contact ownership is intentionally NOT a send-blocker — any agent may
  // message any customer from their own number (owner requirement, July 2026).
  // Conversation ownership still applies, so a reallocated number cannot be
  // used to enter another user's existing chat.
  if (!(await canAccessConversation(req.user!, conv))) {
    res.status(403).json({ error: "You are not allowed to send in this conversation." });
    return;
  }

  // Defense-in-depth: a non-super user may only send from a number inside
  // their own tenant (agents: assigned to them; admins: owned by them).
  if (!isSuperAdmin(req.user!) && conv.fromNumber) {
    const [phone] = await db.select().from(phonesTable)
      .where(eq(phonesTable.number, conv.fromNumber)).limit(1);
    const allowed = req.user!.role === "agent"
      ? phone?.assignedAgentId === req.user!.id
      : isTenantAdmin(req.user!) && phone?.ownerAdminId === req.user!.id;
    if (!allowed) {
      res.status(403).json({ error: "You are not allowed to send from this number." });
      return;
    }
  }

  // Super Admin has an unlimited wallet. Admins and agents are charged at
  // the same Super-Admin-configured rate and need a positive balance to send.
  const chargeable = req.user!.role !== "super_admin";
  let senderWallet: typeof walletsTable.$inferSelect | null = null;
  if (chargeable) {
    [senderWallet] = await db.select().from(walletsTable)
      .where(eq(walletsTable.userId, req.user!.id)).limit(1);
    if (!senderWallet || parseFloat(senderWallet.balance) <= 0) {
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

  // Billing attribution: the agent who replies in THIS conversation gets its
  // inbound charges. Contact-level owner is only a fallback default (first
  // agent to ever message the customer) — it no longer blocks anyone.
  // Only a SUCCESSFUL send takes over attribution — a failed attempt must not
  // steal future inbound charges from the current assignee.
  if (req.user!.role === "agent" && msgStatus === "sent" && conv.assignedAgentId !== req.user!.id) {
    await db.update(conversationsTable).set({ assignedAgentId: req.user!.id })
      .where(eq(conversationsTable.id, conversationId));
  }
  // Keep contact lists agent-specific. A successful reply ensures the customer
  // exists in this agent's own list and never claims another agent's record.
  if (conv.contactPhone && req.user!.role === "agent" && msgStatus === "sent") {
    await findOrCreateContactForOwner(conv.contactPhone, req.user!.id);
  }

  // Deduct from wallet — only for a successfully sent SMS by a non-Super-Admin.
  if (chargeable && msgStatus === "sent" && senderWallet) {
    const parts = computeParts(body, telnyxParts);
    const mode = await getBillingMode();
    const cost = smsCost(parts, mode, conv.fromNumber);
    // Allow the balance to go negative — the user may owe for the last message.
    const newBalance = parseFloat(senderWallet.balance) - cost;
    await db.update(walletsTable).set({
      balance: String(newBalance),
      totalSmsUsage: String(parseFloat(senderWallet.totalSmsUsage) + cost),
      totalSpent: String(parseFloat(senderWallet.totalSpent) + cost),
    }).where(eq(walletsTable.id, senderWallet.id));
    await db.insert(walletTransactionsTable).values({
      walletId: senderWallet.id, type: "sms_usage", amount: String(cost),
      balanceBefore: senderWallet.balance, balanceAfter: String(newBalance),
      note: `SMS sent (${parts} part${parts > 1 ? "s" : ""}) in conversation ${conversationId}`,
    });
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
