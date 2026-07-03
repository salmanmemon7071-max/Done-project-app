import { Router } from "express";
import { db } from "@workspace/db";
import { conversationsTable, contactsTable, usersTable, phonesTable, messagesTable } from "@workspace/db";
import { eq, desc, asc, and, isNull } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { agentOwnsNumber } from "../lib/authz.js";

const router = Router();

async function formatConversation(c: typeof conversationsTable.$inferSelect) {
  let contactName = null;
  if (c.contactId) {
    const [contact] = await db.select().from(contactsTable).where(eq(contactsTable.id, c.contactId)).limit(1);
    contactName = contact?.name ?? null;
  }
  let assignedAgent = null;
  if (c.assignedAgentId) {
    const [agent] = await db.select().from(usersTable).where(eq(usersTable.id, c.assignedAgentId)).limit(1);
    if (agent) assignedAgent = { id: agent.id, username: agent.username, name: agent.name, role: agent.role };
  }
  return {
    id: c.id, contactPhone: c.contactPhone, contactName, contactId: c.contactId,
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

  // Unread (pending) conversations pinned to top: isRead=false sorts before true.
  // They drop back into chronological order once replied to or marked seen (isRead=true).
  let convs = await db.select().from(conversationsTable)
    .orderBy(asc(conversationsTable.isRead), desc(conversationsTable.lastMessageAt));

  if (!isAdmin) {
    // Agents only see conversations on a number assigned to them.
    const myNumbers = new Set(
      (await db.select().from(phonesTable).where(eq(phonesTable.assignedAgentId, userId)))
        .map(p => p.number)
    );
    convs = convs.filter(c => c.fromNumber !== null && myNumbers.has(c.fromNumber));
  }

  if (filter === "unread") {
    convs = convs.filter(c => !c.isRead);
  } else if (filter === "assigned_to_me") {
    convs = convs.filter(c => c.assignedAgentId === userId);
  } else if (filter === "recent") {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    convs = convs.filter(c => c.lastMessageAt && c.lastMessageAt > cutoff);
  }

  if (search) {
    const s = (search as string).toLowerCase();
    convs = convs.filter(c =>
      c.contactPhone.includes(s) || (c.lastMessage || "").toLowerCase().includes(s)
    );
  }

  res.json(await Promise.all(convs.map(formatConversation)));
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

  // A conversation is identified by the (fromNumber, contactPhone) pair.
  // Same our-number + same customer → reuse; different our-number → new chat.
  const existing = await db.select().from(conversationsTable)
    .where(and(
      eq(conversationsTable.contactPhone, contactPhone),
      resolvedFromNumber
        ? eq(conversationsTable.fromNumber, resolvedFromNumber)
        : isNull(conversationsTable.fromNumber),
    )).limit(1);
  if (existing[0]) {
    res.json(await formatConversation(existing[0]));
    return;
  }

  // Find or create contact
  let contact = (await db.select().from(contactsTable).where(eq(contactsTable.phone, contactPhone)).limit(1))[0];
  if (!contact) {
    [contact] = await db.insert(contactsTable).values({ phone: contactPhone }).returning();
  }

  const [conv] = await db.insert(conversationsTable).values({
    contactPhone, contactId: contact.id, fromNumber: resolvedFromNumber,
    assignedAgentId: req.user!.id,
  }).returning();
  res.json(await formatConversation(conv));
});

router.get("/conversations/:id", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id);
  const [conv] = await db.select().from(conversationsTable).where(eq(conversationsTable.id, id)).limit(1);
  if (!conv) { res.status(404).json({ error: "Not found" }); return; }
  if (req.user!.role !== "admin" && !(await agentOwnsNumber(req.user!.id, conv.fromNumber))) {
    res.status(403).json({ error: "You are not allowed to view this conversation." }); return;
  }
  res.json(await formatConversation(conv));
});

router.delete("/conversations/:id", requireAuth, async (req: AuthRequest, res) => {
  if (req.user!.role !== "admin") {
    res.status(403).json({ error: "Admin access required" }); return;
  }
  const id = parseInt(req.params.id);
  const [conv] = await db.select().from(conversationsTable).where(eq(conversationsTable.id, id)).limit(1);
  if (!conv) { res.status(404).json({ error: "Not found" }); return; }
  await db.transaction(async (tx) => {
    await tx.delete(messagesTable).where(eq(messagesTable.conversationId, id));
    await tx.delete(conversationsTable).where(eq(conversationsTable.id, id));
  });
  res.status(204).end();
});

router.post("/conversations/:id/read", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id);
  const [conv] = await db.select().from(conversationsTable).where(eq(conversationsTable.id, id)).limit(1);
  if (!conv) { res.status(404).json({ error: "Not found" }); return; }
  if (req.user!.role !== "admin" && !(await agentOwnsNumber(req.user!.id, conv.fromNumber))) {
    res.status(403).json({ error: "You are not allowed to modify this conversation." }); return;
  }
  await db.update(conversationsTable).set({ isRead: true, unreadCount: 0 }).where(eq(conversationsTable.id, id));
  res.json({ message: "Marked as read" });
});

export default router;
