import { db } from "@workspace/db";
import {
  messagesTable, conversationsTable, settingsTable,
  walletsTable, walletTransactionsTable, phonesTable,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { logActivity } from "./log.js";
import { emitNewMessage } from "./socket.js";
import { computeParts, smsCost } from "./billing.js";
import { getBillingMode } from "./billing-mode.js";
import { findOrCreateContactForOwner } from "./contact-list.js";
import { canAccessConversation, isSuperAdmin, isTenantAdmin, type Actor } from "./access.js";
import { HttpError } from "./http-error.js";

/**
 * Preflight wallet check for a send. Exported so the "first message" flow can
 * reject an unfunded wallet BEFORE creating a conversation row.
 */
export async function assertChargeableWallet(user: Actor) {
  if (user.role === "super_admin") return null;
  const [wallet] = await db.select().from(walletsTable)
    .where(eq(walletsTable.userId, user.id)).limit(1);
  if (!wallet || parseFloat(wallet.balance) <= 0) {
    throw new HttpError(402, "Insufficient wallet balance to send SMS.");
  }
  return wallet;
}

/**
 * Send one message into an existing conversation. Shared by the normal send
 * route and the first-message/start route.
 */
export async function sendConversationMessage(
  user: Actor,
  conversationId: number,
  body: string,
) {
  if (!body) throw new HttpError(400, "body required");

  const [conv] = await db.select().from(conversationsTable)
    .where(eq(conversationsTable.id, conversationId)).limit(1);
  if (!conv) throw new HttpError(404, "Conversation not found");

  // NOTE: contact ownership is intentionally NOT a send-blocker — any agent may
  // message any customer from their own number (owner requirement, July 2026).
  // Conversation ownership still applies, so a reallocated number cannot be
  // used to enter another user's existing chat.
  if (!(await canAccessConversation(user, conv))) {
    throw new HttpError(403, "You are not allowed to send in this conversation.");
  }

  // Defense-in-depth: a non-super user may only send from a number inside
  // their own tenant (agents: assigned to them; admins: owned by them).
  if (!isSuperAdmin(user) && conv.fromNumber) {
    const [phone] = await db.select().from(phonesTable)
      .where(eq(phonesTable.number, conv.fromNumber)).limit(1);
    const allowed = user.role === "agent"
      ? phone?.assignedAgentId === user.id
      : isTenantAdmin(user) && phone?.ownerAdminId === user.id;
    if (!allowed) {
      throw new HttpError(403, "You are not allowed to send from this number.");
    }
  }

  // Super Admin has an unlimited wallet. Admins and agents are charged at
  // the same Super-Admin-configured rate and need a positive balance to send.
  const chargeable = user.role !== "super_admin";
  const senderWallet = chargeable ? await assertChargeableWallet(user) : null;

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
    agentId: user.id, telnyxMessageId,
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
  if (user.role === "agent" && msgStatus === "sent" && conv.assignedAgentId !== user.id) {
    await db.update(conversationsTable).set({ assignedAgentId: user.id })
      .where(eq(conversationsTable.id, conversationId));
  }
  // Keep contact lists agent-specific. A successful reply ensures the customer
  // exists in this agent's own list and never claims another agent's record.
  if (conv.contactPhone && user.role === "agent" && msgStatus === "sent") {
    await findOrCreateContactForOwner(conv.contactPhone, user.id);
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
  await logActivity(user.id, "send_sms", `Sent SMS to ${conv.contactPhone}`);

  return formatted;
}