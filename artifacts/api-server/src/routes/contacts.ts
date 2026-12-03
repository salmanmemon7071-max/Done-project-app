import { Router } from "express";
import { db } from "@workspace/db";
import { contactsTable, usersTable } from "@workspace/db";
import { eq, like, or } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";

const router = Router();

async function formatContact(c: typeof contactsTable.$inferSelect) {
  let ownerAgent = null;
  if (c.ownerAgentId) {
    const [agent] = await db.select().from(usersTable).where(eq(usersTable.id, c.ownerAgentId)).limit(1);
    if (agent) ownerAgent = { id: agent.id, username: agent.username, name: agent.name, role: agent.role };
  }
  return {
    id: c.id, name: c.name, phone: c.phone, email: c.email,
    isBlocked: c.isBlocked, ownerAgentId: c.ownerAgentId, ownerAgent,
    createdAt: c.createdAt.toISOString(),
  };
}

router.get("/contacts", requireAuth, async (req, res) => {
  const { search } = req.query;
  let contacts;
  if (search) {
    contacts = await db.select().from(contactsTable).where(
      or(like(contactsTable.name, `%${search}%`), like(contactsTable.phone, `%${search}%`))
    );
  } else {
    contacts = await db.select().from(contactsTable);
  }
  res.json(await Promise.all(contacts.map(formatContact)));
});

router.post("/contacts", requireAuth, async (req: AuthRequest, res) => {
  const { name, phone, email } = req.body;
  if (!phone) { res.status(400).json({ error: "phone required" }); return; }
  const [contact] = await db.insert(contactsTable).values({ name, phone, email }).returning();
  res.status(201).json(await formatContact(contact));
});

router.get("/contacts/:id", requireAuth, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [contact] = await db.select().from(contactsTable).where(eq(contactsTable.id, id)).limit(1);
  if (!contact) { res.status(404).json({ error: "Not found" }); return; }
  res.json(await formatContact(contact));
});

router.patch("/contacts/:id", requireAuth, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  const { name, phone, email } = req.body;
  const updates: Partial<typeof contactsTable.$inferInsert> = {};
  if (name !== undefined) updates.name = name;
  if (phone !== undefined) updates.phone = phone;
  if (email !== undefined) updates.email = email;
  const [contact] = await db.update(contactsTable).set(updates).where(eq(contactsTable.id, id)).returning();
  if (!contact) { res.status(404).json({ error: "Not found" }); return; }
  res.json(await formatContact(contact));
});

router.delete("/contacts/:id", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  await db.delete(contactsTable).where(eq(contactsTable.id, id));
  await logActivity(req.user!.id, "delete_contact", `Deleted contact ID ${id}`);
  res.status(204).send();
});

export default router;
