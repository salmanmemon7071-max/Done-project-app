import { Router } from "express";
import { db } from "@workspace/db";
import { conversationsTable, contactsTable, usersTable, messagesTable } from "@workspace/db";
import { eq, desc, asc, and, inArray, or, gt, ilike, sql } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { findContactForOwner, findOrCreateContactForOwner } from "../lib/contact-list.js";
import {
  canAccessContactRecord, canAccessConversation, conversationScope,
  getScopedContactOwnerIds, isManager,
} from "../lib/access.js";
import {
  findExistingConversation, resolveConversationTarget, type ConversationTarget,
} from "../lib/conversation-target.js";
import { assertChargeableWallet, sendConversationMessage } from "../lib/send-message.js";
import { HttpError } from "../lib/http-error.js";

const router = Router();

async function formatConversation(
  c: typeof conversationsTable.$inferSelect,
  user: { id: number; username: string; role: string },
) {
  // Agents see the name from their own contact list. Managers see the contact
  // attached to the conversation, as long as it belongs to their tenant.
  let contact: typeof contactsTable.$inferSelect | undefined;
  if (user.role === "agent") {
    [contact] = await db.select().from(contactsTable)
      .where(and(
        eq(contactsTable.phone, c.contactPhone),
        eq(contactsTable.ownerAgentId, user.id),
      ))
      .limit(1);
  } else if (c.contactId) {
    [contact] = await db.select().from(contactsTable)
      .where(eq(contactsTable.id, c.contactId))
      .limit(1);
    if (contact && !(await canAccessContactRecord(user, contact))) contact = undefined;
  }

  let assignedAgent = null;
  if (c.assignedAgentId) {
    const [agent] = await db.select().from(usersTable).where(eq(usersTable.id, c.assignedAgentId)).limit(1);
    if (agent) assignedAgent = { id: agent.id, username: agent.username, name: agent.name, role: agent.role };
  }
  return {
    id: c.id, contactPhone: c.contactPhone,
    contactName: contact?.name ?? null,
    contactId: contact?.id ?? null,
    assignedAgentId: c.assignedAgentId, assignedAgent, phoneNumberId: c.phoneNumberId,
    fromNumber: c.fromNumber, lastMessage: c.lastMessage,
    lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
    unreadCount: c.unreadCount, isRead: c.isRead, isBlocked: c.isBlocked,
    createdAt: c.createdAt.toISOString(),
  };
}

/** A not-yet-persisted chat. No conversation row exists until the first SMS. */
async function formatDraftConversation(target: ConversationTarget) {
  let assignedAgent = null;
  if (target.conversationAssignee) {
    const [agent] = await db.select().from(usersTable)
      .where(eq(usersTable.id, target.conversationAssignee)).limit(1);
    if (agent) assignedAgent = { id: agent.id, username: agent.username, name: agent.name, role: agent.role };
  }
  // Read-only lookup so the draft can show the existing contact's name. The
  // contact itself is only created (if missing) when the first SMS is sent.
  const contact = await findContactForOwner(target.contactPhone, target.contactOwnerId);
  return {
    id: null,
    contactPhone: target.contactPhone,
    contactName: contact?.name ?? null,
    contactId: contact?.id ?? null,
    assignedAgentId: target.conversationAssignee,
    assignedAgent,
    phoneNumberId: null,
    fromNumber: target.resolvedFromNumber,
    lastMessage: null,
    lastMessageAt: null,
    unreadCount: 0,
    isRead: true,
    isBlocked: false,
    createdAt: new Date().toISOString(),
  };
}

router.get("/conversations", requireAuth, async (req: AuthRequest, res) => {
  const { filter, search } = req.query;
  const isAgent = req.user!.role === "agent";
  const userId = req.user!.id;

  const conditions = [];
  const scope = await conversationScope(req.user!);
  if (scope) conditions.push(scope);

  // A conversation is only a real chat once it has a message. This hides any
  // legacy empty rows immediately, even before the cleanup job removes them.
  conditions.push(sql`exists (
    select 1 from messages
    where messages.conversation_id = ${conversationsTable.id}
  )`);

  if (filter === "unread") {
    conditions.push(eq(conversationsTable.isRead, false));
  } else if (filter === "assigned_to_me") {
    conditions.push(eq(conversationsTable.assignedAgentId, userId));
  } else if (filter === "recent") {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    conditions.push(gt(conversationsTable.lastMessageAt, cutoff));
  }

  // Agents see the name/id from their own contact list. Managers see the
  // contact attached to the conversation, scoped to their tenant.
  let contactJoin;
  if (isAgent) {
    contactJoin = and(
      eq(contactsTable.phone, conversationsTable.contactPhone),
      eq(contactsTable.ownerAgentId, userId),
    );
  } else {
    const contactOwnerIds = await getScopedContactOwnerIds(req.user!);
    contactJoin = contactOwnerIds === null
      ? eq(contactsTable.id, conversationsTable.contactId)
      : and(
          eq(contactsTable.id, conversationsTable.contactId),
          inArray(contactsTable.ownerAgentId, contactOwnerIds),
        );
  }

  if (search) {
    const s = `%${search as string}%`;
    conditions.push(or(
      ilike(conversationsTable.contactPhone, s),
      ilike(conversationsTable.lastMessage, s),
      ilike(contactsTable.name, s),
    ));
  }

  const rows = await db.select({
    c: conversationsTable,
    contactName: contactsTable.name,
    joinedContactId: contactsTable.id,
    agentId: usersTable.id,
    agentUsername: usersTable.username,
    agentName: usersTable.name,
    agentRole: usersTable.role,
  })
    .from(conversationsTable)
    .leftJoin(contactsTable, contactJoin)
    .leftJoin(usersTable, eq(usersTable.id, conversationsTable.assignedAgentId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(conversationsTable.isRead), desc(conversationsTable.lastMessageAt));

  res.json(rows.map(r => ({
    id: r.c.id, contactPhone: r.c.contactPhone, contactName: r.contactName ?? null,
    contactId: r.joinedContactId ?? null,
    assignedAgentId: r.c.assignedAgentId,
    assignedAgent: r.agentId
      ? { id: r.agentId, username: r.agentUsername, name: r.agentName, role: r.agentRole }
      : null,
    phoneNumberId: r.c.phoneNumberId, fromNumber: r.c.fromNumber, lastMessage: r.c.lastMessage,
    lastMessageAt: r.c.lastMessageAt?.toISOString() ?? null,
    unreadCount: r.c.unreadCount, isRead: r.c.isRead, isBlocked: r.c.isBlocked,
    createdAt: r.c.createdAt.toISOString(),
  })));
});

// Open a chat without creating anything. Returns an existing conversation if
// one exists, otherwise a draft (id: null). The first SMS is what actually
// persists the conversation via POST /conversations/start.
router.post("/conversations", requireAuth, async (req: AuthRequest, res) => {
  try {
    const target = await resolveConversationTarget(
      req.user!, req.body?.contactPhone, req.body?.fromNumber,
    );
    const existing = await findExistingConversation(
      target.contactPhone, target.conversationAssignee, target.resolvedFromNumber,
    );
    if (existing) {
      res.json(await formatConversation(existing, req.user!));
      return;
    }
    res.json(await formatDraftConversation(target));
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }
});

// Create a conversation and send its first message in one step. The
// conversation row is only inserted after validation and immediately receives
// the message, so abandoned/failed sends never leave a blank chat behind.
router.post("/conversations/start", requireAuth, async (req: AuthRequest, res) => {
  try {
    const { contactPhone, fromNumber, body } = req.body ?? {};
    if (!body || !String(body).trim()) throw new HttpError(400, "body required");
    const text = String(body);

    const target = await resolveConversationTarget(req.user!, contactPhone, fromNumber);

    // Reject an unfunded wallet BEFORE creating any conversation/contact rows.
    await assertChargeableWallet(req.user!);

    let conv = await findExistingConversation(
      target.contactPhone, target.conversationAssignee, target.resolvedFromNumber,
    );
    let createdConversationId: number | null = null;

    if (!conv) {
      const contact = await findOrCreateContactForOwner(
        target.contactPhone, target.contactOwnerId,
      );
      try {
        [conv] = await db.insert(conversationsTable).values({
          contactPhone: target.contactPhone,
          contactId: contact.id,
          fromNumber: target.resolvedFromNumber,
          assignedAgentId: target.conversationAssignee,
        }).returning();
        createdConversationId = conv.id;
      } catch (err) {
        // A concurrent first message may have created the same per-user chat.
        if ((err as { code?: string }).code !== "23505") throw err;
        conv = await findExistingConversation(
          target.contactPhone, target.conversationAssignee, target.resolvedFromNumber,
        );
        if (!conv) throw err;
      }
    }
    if (!conv) throw new Error("Failed to resolve conversation");

    try {
      const message = await sendConversationMessage(req.user!, conv.id, text);
      // Re-read so the response includes lastMessage/lastMessageAt written by
      // the send, not the pre-send snapshot.
      const [fresh] = await db.select().from(conversationsTable)
        .where(eq(conversationsTable.id, conv.id)).limit(1);
      res.status(201).json({
        conversation: await formatConversation(fresh ?? conv, req.user!),
        message,
      });
    } catch (err) {
      // If this request created the chat and no message was written, roll it
      // back so a failed first send never leaves a blank conversation.
      if (createdConversationId !== null) {
        const [msg] = await db.select({ id: messagesTable.id }).from(messagesTable)
          .where(eq(messagesTable.conversationId, createdConversationId)).limit(1);
        if (!msg) {
          await db.delete(conversationsTable)
            .where(eq(conversationsTable.id, createdConversationId));
        }
      }
      throw err;
    }
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }
});

router.get("/conversations/:id", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [conv] = await db.select().from(conversationsTable).where(eq(conversationsTable.id, id)).limit(1);
  if (!conv) { res.status(404).json({ error: "Not found" }); return; }
  if (!(await canAccessConversation(req.user!, conv))) {
    res.status(403).json({ error: "You are not allowed to view this conversation." }); return;
  }
  res.json(await formatConversation(conv, req.user!));
});

router.delete("/conversations/:id", requireAuth, async (req: AuthRequest, res) => {
  if (!isManager(req.user!)) {
    res.status(403).json({ error: "Admin access required" }); return;
  }
  const id = parseInt(req.params.id as string, 10);
  const [conv] = await db.select().from(conversationsTable).where(eq(conversationsTable.id, id)).limit(1);
  if (!conv) { res.status(404).json({ error: "Not found" }); return; }
  if (!(await canAccessConversation(req.user!, conv))) {
    res.status(403).json({ error: "You are not allowed to delete this conversation." }); return;
  }
  await db.transaction(async (tx) => {
    await tx.delete(messagesTable).where(eq(messagesTable.conversationId, id));
    await tx.delete(conversationsTable).where(eq(conversationsTable.id, id));
  });
  res.status(204).end();
});

router.post("/conversations/:id/read", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [conv] = await db.select().from(conversationsTable).where(eq(conversationsTable.id, id)).limit(1);
  if (!conv) { res.status(404).json({ error: "Not found" }); return; }
  if (!(await canAccessConversation(req.user!, conv))) {
    res.status(403).json({ error: "You are not allowed to modify this conversation." }); return;
  }
  await db.update(conversationsTable).set({ isRead: true, unreadCount: 0 }).where(eq(conversationsTable.id, id));
  res.json({ message: "Marked as read" });
});

export default router;