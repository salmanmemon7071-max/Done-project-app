import { Router } from "express";
import { db } from "@workspace/db";
import { contactsTable, usersTable } from "@workspace/db";
import { and, eq, inArray, like, ne, or } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import { contactOwnerCondition } from "../lib/contact-list.js";
import {
  canAccessContactRecord, getManagedAgentIds, getScopedContactOwnerIds,
  isSuperAdmin, isTenantAdmin,
} from "../lib/access.js";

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

async function allowedOwnerIds(req: AuthRequest): Promise<number[] | null> {
  if (isSuperAdmin(req.user!)) return null;
  if (isTenantAdmin(req.user!)) return [req.user!.id, ...(await getManagedAgentIds(req.user!))];
  return [req.user!.id];
}

router.get("/contacts", requireAuth, async (req: AuthRequest, res) => {
  const { search } = req.query;
  const conditions = [];

  const ownerIds = await getScopedContactOwnerIds(req.user!);
  if (ownerIds !== null) {
    conditions.push(inArray(contactsTable.ownerAgentId, ownerIds));
  }
  if (search) {
    const s = `%${search as string}%`;
    conditions.push(or(like(contactsTable.name, s), like(contactsTable.phone, s)));
  }

  const contacts = await db.select().from(contactsTable)
    .where(conditions.length ? and(...conditions) : undefined);
  res.json(await Promise.all(contacts.map(formatContact)));
});

router.post("/contacts", requireAuth, async (req: AuthRequest, res) => {
  const { name, phone, email } = req.body;
  if (!phone) { res.status(400).json({ error: "phone required" }); return; }

  let requestedOwner: number | null;
  if (isSuperAdmin(req.user!)) {
    requestedOwner = req.body.ownerAgentId == null ? null : Number(req.body.ownerAgentId);
  } else if (isTenantAdmin(req.user!)) {
    requestedOwner = req.body.ownerAgentId == null
      ? req.user!.id
      : Number(req.body.ownerAgentId);
  } else {
    requestedOwner = req.user!.id;
  }
  if (requestedOwner !== null && !Number.isInteger(requestedOwner)) {
    res.status(400).json({ error: "Invalid ownerAgentId" }); return;
  }
  const allowed = await allowedOwnerIds(req);
  if (requestedOwner !== null && allowed !== null && !allowed.includes(requestedOwner)) {
    res.status(403).json({ error: "You cannot create a contact for that user" }); return;
  }

  const existing = await db.select({ id: contactsTable.id }).from(contactsTable)
    .where(and(eq(contactsTable.phone, phone), contactOwnerCondition(requestedOwner)))
    .limit(1);
  if (existing[0]) {
    res.status(409).json({ error: "This number is already in the selected contact list" });
    return;
  }

  try {
    const [contact] = await db.insert(contactsTable)
      .values({ name, phone, email, ownerAgentId: requestedOwner })
      .returning();
    res.status(201).json(await formatContact(contact));
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({ error: "This number is already in the selected contact list" });
      return;
    }
    throw err;
  }
});

router.get("/contacts/:id", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [contact] = await db.select().from(contactsTable).where(eq(contactsTable.id, id)).limit(1);
  if (!contact || !(await canAccessContactRecord(req.user!, contact))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  res.json(await formatContact(contact));
});

router.patch("/contacts/:id", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [existing] = await db.select().from(contactsTable).where(eq(contactsTable.id, id)).limit(1);
  if (!existing || !(await canAccessContactRecord(req.user!, existing))) {
    res.status(404).json({ error: "Not found" }); return;
  }

  const { name, phone, email, ownerAgentId } = req.body;
  const updates: Partial<typeof contactsTable.$inferInsert> = {};
  if (name !== undefined) updates.name = name;
  if (phone !== undefined) updates.phone = phone;
  if (email !== undefined) updates.email = email;
  if (ownerAgentId !== undefined) {
    if (!isSuperAdmin(req.user!) && !isTenantAdmin(req.user!)) {
      res.status(403).json({ error: "You cannot reassign contacts" }); return;
    }
    const parsedOwner = ownerAgentId === null ? null : Number(ownerAgentId);
    if (parsedOwner !== null && !Number.isInteger(parsedOwner)) {
      res.status(400).json({ error: "Invalid ownerAgentId" }); return;
    }
    if (parsedOwner === null && !isSuperAdmin(req.user!)) {
      res.status(403).json({ error: "Only Super Admin can leave a contact unassigned" }); return;
    }
    const allowed = await allowedOwnerIds(req);
    if (parsedOwner !== null && allowed !== null && !allowed.includes(parsedOwner)) {
      res.status(403).json({ error: "You cannot assign a contact to that user" }); return;
    }
    updates.ownerAgentId = parsedOwner;
  }

  const targetOwner = updates.ownerAgentId !== undefined
    ? updates.ownerAgentId
    : existing.ownerAgentId;
  if (updates.phone !== undefined) {
    const duplicate = await db.select({ id: contactsTable.id }).from(contactsTable)
      .where(and(
        eq(contactsTable.phone, updates.phone),
        contactOwnerCondition(targetOwner),
        ne(contactsTable.id, id),
      ))
      .limit(1);
    if (duplicate[0]) {
      res.status(409).json({ error: "This number is already in the selected contact list" });
      return;
    }
  }

  try {
    const [contact] = await db.update(contactsTable).set(updates)
      .where(eq(contactsTable.id, id)).returning();
    if (!contact) { res.status(404).json({ error: "Not found" }); return; }
    res.json(await formatContact(contact));
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({ error: "This number is already in the selected contact list" });
      return;
    }
    throw err;
  }
});

router.delete("/contacts/:id", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [contact] = await db.select().from(contactsTable).where(eq(contactsTable.id, id)).limit(1);
  if (!contact || !(await canAccessContactRecord(req.user!, contact))) {
    res.status(404).json({ error: "Not found" }); return;
  }

  await db.delete(contactsTable).where(eq(contactsTable.id, id));
  await logActivity(req.user!.id, "delete_contact", `Deleted contact ID ${id}`);
  res.status(204).send();
});

export default router;
