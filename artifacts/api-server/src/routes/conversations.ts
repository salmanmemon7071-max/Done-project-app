import { Router } from "express";
import { db } from "@workspace/db";
import { conversationsTable, contactsTable, usersTable, phonesTable, messagesTable } from "@workspace/db";
import { eq, desc, asc, and, inArray, or, gt, ilike } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { findOrCreateContactForOwner } from "../lib/contact-list.js";
import {
  canAccessContactRecord, canAccessConversation, conversationScope,
  getScopedContactOwnerIds, isManager, isSuperAdmin, isTenantAdmin,
} from "../lib/access.js";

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

router.get("/conversations", requireAuth, async (req: AuthRequest, res) => {
  const { filter, search } = req.query;
  const isAgent = req.user!.role === "agent";
  const userId = req.user!.id;

  const conditions = [];
  const scope = await conversationScope(req.user!);
  if (scope) conditions.push(scope);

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

router.post("/conversations", requireAuth, async (req: AuthRequest, res) => {
  const { contactPhone, fromNumber } = req.body;
  if (!contactPhone) { res.status(400).json({ error: "contactPhone required" }); return; }
  if (!/^\+[1-9]\d{9,14}$/.test(contactPhone)) {
    res.status(400).json({ error: `Invalid phone number "${contactPhone}". US/Canada: +1XXXXXXXXXX (11 digits). Pakistan: +92XXXXXXXXXX` });
    return;
  }

  let resolvedFromNumber = fromNumber || null;
  if (resolvedFromNumber) {
    const [phone] = await db.select().from(phonesTable)
      .where(eq(phonesTable.number, resolvedFromNumber)).limit(1);
    if (!phone) { res.status(400).json({ error: "Phone number not found" }); return; }
    if (req.user!.role === "agent" && phone.assignedAgentId !== req.user!.id) {
      res.status(403).json({ error: "You are not allowed to use this number." }); return;
    }
    if (isTenantAdmin(req.user!) && phone.ownerAdminId !== req.user!.id) {
      res.status(403).json({ error: "You are not allowed to use this number." }); return;
    }
  } else if (req.user!.role === "agent") {
    const agentPhone = await db.select().from(phonesTable)
      .where(eq(phonesTable.assignedAgentId, req.user!.id)).limit(1);
    if (agentPhone[0]) {
      resolvedFromNumber = agentPhone[0].number;
    } else {
      res.status(400).json({ error: "You do not have a phone number assigned. Contact an admin." }); return;
    }
  } else if (isTenantAdmin(req.user!)) {
    const adminPhone = await db.select().from(phonesTable)
      .where(eq(phonesTable.ownerAdminId, req.user!.id)).limit(1);
    if (adminPhone[0]) {
      resolvedFromNumber = adminPhone[0].number;
    } else {
      res.status(400).json({ error: "No phone number is assigned to your admin account." }); return;
    }
  } else {
    const anyPhone = await db.select().from(phonesTable).limit(1);
    if (anyPhone[0]) resolvedFromNumber = anyPhone[0].number;
  }

  // Resolve the contact owner for this chat and the agent who should own the
  // conversation/billing when the number is assigned to an agent.
  let contactOwnerId: number | null = null;
  let conversationAssignee = req.user!.id;
  if (resolvedFromNumber) {
    const [phoneRow] = await db.select({
      assignedAgentId: phonesTable.assignedAgentId,
      ownerAdminId: phonesTable.ownerAdminId,
    }).from(phonesTable).where(eq(phonesTable.number, resolvedFromNumber)).limit(1);
    if (phoneRow?.assignedAgentId) {
      contactOwnerId = phoneRow.assignedAgentId;
      conversationAssignee = phoneRow.assignedAgentId;
    } else if (isTenantAdmin(req.user!)) {
      contactOwnerId = req.user!.id;
    } else if (isSuperAdmin(req.user!)) {
      contactOwnerId = phoneRow?.ownerAdminId ?? null;
      if (phoneRow?.ownerAdminId) conversationAssignee = phoneRow.ownerAdminId;
    } else {
      contactOwnerId = req.user!.id;
    }
  } else if (isTenantAdmin(req.user!)) {
    contactOwnerId = req.user!.id;
  } else if (req.user!.role === "agent") {
    contactOwnerId = req.user!.id;
  }

  const contact = await findOrCreateContactForOwner(contactPhone, contactOwnerId);

  // Reopen an existing customer chat in this user's scope rather than creating
  // an empty duplicate. Another agent's conversation is never reused here, so
  // every agent can independently talk to the same customer.
  // Reopen only the conversation belonging to the user who will own this
  // chat. Looking across the whole tenant (or, for Super Admin, the whole
  // system) could open another admin's/agent's conversation by mistake.
  const existingConditions = [
    eq(conversationsTable.contactPhone, contactPhone),
    eq(conversationsTable.assignedAgentId, conversationAssignee),
  ];
  const existingChats = await db.select().from(conversationsTable)
    .where(and(...existingConditions))
    .orderBy(desc(conversationsTable.lastMessageAt), desc(conversationsTable.createdAt));
  if (existingChats.length > 0) {
    const preferred = existingChats.find(c => c.fromNumber === resolvedFromNumber) ?? existingChats[0];
    res.json(await formatConversation(preferred, req.user!));
    return;
  }

  try {
    const [conv] = await db.insert(conversationsTable).values({
      contactPhone, contactId: contact.id, fromNumber: resolvedFromNumber,
      assignedAgentId: conversationAssignee,
    }).returning();
    res.json(await formatConversation(conv, req.user!));
  } catch (err) {
    // A concurrent New Chat/Contact request may have created the same
    // per-agent conversation first. Reuse it instead of showing an error or
    // leaving a duplicate empty chat.
    if ((err as { code?: string }).code === "23505") {
      const [raced] = await db.select().from(conversationsTable)
        .where(and(
          eq(conversationsTable.contactPhone, contactPhone),
          eq(conversationsTable.assignedAgentId, conversationAssignee),
        ))
        .orderBy(desc(conversationsTable.lastMessageAt), desc(conversationsTable.createdAt))
        .limit(1);
      if (raced) { res.json(await formatConversation(raced, req.user!)); return; }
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
