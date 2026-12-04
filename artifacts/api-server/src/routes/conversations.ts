import { Router } from "express";
import { db } from "@workspace/db";
import { conversationsTable, contactsTable, usersTable, phonesTable, messagesTable } from "@workspace/db";
import { eq, desc, asc, and, inArray, or, gt, ilike } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { agentOwnsNumber } from "../lib/authz.js";
import { findOrCreateContactForOwner } from "../lib/contact-list.js";

const router = Router();

async function formatConversation(
  c: typeof conversationsTable.$inferSelect,
  user: { id: number; role: string },
) {
  // Agents see the name from their own contact list. Admins see the contact
  // record attached to the conversation.
  let contact: typeof contactsTable.$inferSelect | undefined;
  if (user.role !== "admin") {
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
  }

  let assignedAgent = null;
  if (c.assignedAgentId) {
    const [agent] = await db.select().from(usersTable).where(eq(usersTable.id, c.assignedAgentId)).limit(1);
    if (agent) assignedAgent = { id: agent.id, username: agent.username, name: agent.name, role: agent.role };
  }
  return {
    id: c.id, contactPhone: c.contactPhone,
    contactName: contact?.name ?? null,
    contactId: user.role === "admin" ? c.contactId : contact?.id ?? null,
    assignedAgentId: c.assignedAgentId, assignedAgent, phoneNumberId: c.phoneNumberId,
    fromNumber: c.fromNumber, lastMessage: c.lastMessage,
    lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
    unreadCount: c.unreadCount, isRead: c.isRead, isBlocked: c.isBlocked,
    createdAt: c.createdAt.toISOString(),
  };
}

router.get("/conversations", requireAuth, async (req: AuthRequest, res) => {
  const { filter, search } = req.query;
  const isAdmin = req.user!.role === "admin";
  const userId = req.user!.id;

  // Build all filters as SQL WHERE clauses and resolve contact/agent via a single
  // JOIN — avoids the old N+1 (one contact + one agent lookup per conversation).
  const conditions = [];

  if (!isAdmin) {
    // Agents only see conversations on a number assigned to them.
    const myNumbers = (await db.select({ number: phonesTable.number }).from(phonesTable)
      .where(eq(phonesTable.assignedAgentId, userId))).map(p => p.number);
    if (myNumbers.length === 0) { res.json([]); return; }
    conditions.push(inArray(conversationsTable.fromNumber, myNumbers));
  }

  if (filter === "unread") {
    conditions.push(eq(conversationsTable.isRead, false));
  } else if (filter === "assigned_to_me") {
    conditions.push(eq(conversationsTable.assignedAgentId, userId));
  } else if (filter === "recent") {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    conditions.push(gt(conversationsTable.lastMessageAt, cutoff));
  }

  if (search) {
    const s = `%${search as string}%`;
    conditions.push(or(
      ilike(conversationsTable.contactPhone, s),
      ilike(conversationsTable.lastMessage, s),
      ilike(contactsTable.name, s),
    ));
  }

  // Agents see the name/id from their own contact list for this phone number.
  // Admins see the contact record attached to the conversation.
  const contactJoin = isAdmin
    ? eq(contactsTable.id, conversationsTable.contactId)
    : and(
        eq(contactsTable.phone, conversationsTable.contactPhone),
        eq(contactsTable.ownerAgentId, userId),
      );

  // Unread (pending) conversations pinned to top: isRead=false sorts before true.
  // They drop back into chronological order once replied to or marked seen (isRead=true).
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
    contactId: isAdmin ? r.c.contactId : r.joinedContactId ?? null,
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
  // E.164: + followed by 7-15 digits, minimum 10 total chars (+1xxxxxxxxx)
  if (!/^\+[1-9]\d{9,14}$/.test(contactPhone)) {
    res.status(400).json({ error: `Invalid phone number "${contactPhone}". US/Canada: +1XXXXXXXXXX (11 digits). Pakistan: +92XXXXXXXXXX` });
    return;
  }

  // Resolve which of our numbers this chat sends from:
  // prefer the requested one, else the agent's own assigned number.
  const isAdmin = req.user!.role === "admin";
  let resolvedFromNumber = fromNumber || null;
  if (resolvedFromNumber) {
    // Validate a client-provided number: it must exist, and a non-admin agent
    // may only use their OWN assigned number — never an unassigned or another
    // agent's number.
    const [phone] = await db.select().from(phonesTable)
      .where(eq(phonesTable.number, resolvedFromNumber)).limit(1);
    if (!phone) { res.status(400).json({ error: "Phone number not found" }); return; }
    if (!isAdmin && phone.assignedAgentId !== req.user!.id) {
      res.status(403).json({ error: "You are not allowed to use this number." }); return;
    }
  } else {
    // No number specified: use the agent's own assigned number.
    const agentPhone = await db.select().from(phonesTable)
      .where(eq(phonesTable.assignedAgentId, req.user!.id)).limit(1);
    if (agentPhone[0]) {
      resolvedFromNumber = agentPhone[0].number;
    } else if (isAdmin) {
      const anyPhone = await db.select().from(phonesTable).limit(1);
      if (anyPhone[0]) resolvedFromNumber = anyPhone[0].number;
    } else {
      res.status(400).json({ error: "You do not have a phone number assigned. Contact an admin." }); return;
    }
  }

  // Resolve the contact record in the current user's list. Agents get their own;
  // admins use the contact belonging to the agent assigned to the from-number.
  let contactOwnerId: number | null;
  if (req.user!.role === "admin") {
    contactOwnerId = null;
    if (resolvedFromNumber) {
      const [phoneRow] = await db.select({ assignedAgentId: phonesTable.assignedAgentId })
        .from(phonesTable)
        .where(eq(phonesTable.number, resolvedFromNumber))
        .limit(1);
      contactOwnerId = phoneRow?.assignedAgentId ?? null;
    }
  } else {
    contactOwnerId = req.user!.id;
  }

  const contact = await findOrCreateContactForOwner(contactPhone, contactOwnerId);

  // Re-open the existing chat for this customer instead of creating another
  // empty one. Agents may only reuse conversations on their own assigned
  // numbers, so each agent keeps an independent chat with the customer.
  const existingConditions = [eq(conversationsTable.contactPhone, contactPhone)];
  if (!isAdmin) {
    const myNumbers = (await db.select({ number: phonesTable.number }).from(phonesTable)
      .where(eq(phonesTable.assignedAgentId, req.user!.id))).map(p => p.number);
    if (myNumbers.length === 0) {
      res.status(400).json({ error: "You do not have a phone number assigned. Contact an admin." });
      return;
    }
    existingConditions.push(inArray(conversationsTable.fromNumber, myNumbers));
  }
  const existingChats = await db.select().from(conversationsTable)
    .where(and(...existingConditions))
    .orderBy(desc(conversationsTable.lastMessageAt), desc(conversationsTable.createdAt));
  if (existingChats.length > 0) {
    const preferred = existingChats.find(c => c.fromNumber === resolvedFromNumber) ?? existingChats[0];
    res.json(await formatConversation(preferred, req.user!));
    return;
  }

  const [conv] = await db.insert(conversationsTable).values({
    contactPhone, contactId: contact.id, fromNumber: resolvedFromNumber,
    assignedAgentId: req.user!.id,
  }).returning();
  res.json(await formatConversation(conv, req.user!));
});

router.get("/conversations/:id", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [conv] = await db.select().from(conversationsTable).where(eq(conversationsTable.id, id)).limit(1);
  if (!conv) { res.status(404).json({ error: "Not found" }); return; }
  if (req.user!.role !== "admin" && !(await agentOwnsNumber(req.user!.id, conv.fromNumber))) {
    res.status(403).json({ error: "You are not allowed to view this conversation." }); return;
  }
  res.json(await formatConversation(conv, req.user!));
});

router.delete("/conversations/:id", requireAuth, async (req: AuthRequest, res) => {
  if (req.user!.role !== "admin") {
    res.status(403).json({ error: "Admin access required" }); return;
  }
  const id = parseInt(req.params.id as string, 10);
  const [conv] = await db.select().from(conversationsTable).where(eq(conversationsTable.id, id)).limit(1);
  if (!conv) { res.status(404).json({ error: "Not found" }); return; }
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
  if (req.user!.role !== "admin" && !(await agentOwnsNumber(req.user!.id, conv.fromNumber))) {
    res.status(403).json({ error: "You are not allowed to modify this conversation." }); return;
  }
  await db.update(conversationsTable).set({ isRead: true, unreadCount: 0 }).where(eq(conversationsTable.id, id));
  res.json({ message: "Marked as read" });
});

export default router;
