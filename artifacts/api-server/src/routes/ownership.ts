import { Router } from "express";
import { db } from "@workspace/db";
import { contactsTable, usersTable, conversationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import { findContactForOwner } from "../lib/contact-list.js";
import {
  canAccessContactRecord, getManagedAgentIds, isSuperAdmin, isTenantAdmin,
} from "../lib/access.js";

const router = Router();

router.get("/ownership/:contactId", requireAuth, async (req: AuthRequest, res) => {
  const contactId = parseInt(req.params.contactId as string, 10);
  const [contact] = await db.select().from(contactsTable).where(eq(contactsTable.id, contactId)).limit(1);
  if (!contact || !(await canAccessContactRecord(req.user!, contact))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  let agent = null;
  if (contact.ownerAgentId) {
    const [a] = await db.select().from(usersTable).where(eq(usersTable.id, contact.ownerAgentId)).limit(1);
    if (a) agent = { id: a.id, username: a.username, name: a.name, role: a.role };
  }
  res.json({ contactId, agentId: contact.ownerAgentId, agent, assignedAt: null });
});

router.post("/ownership/:contactId/transfer", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const contactId = parseInt(req.params.contactId as string, 10);
  const { toAgentId } = req.body;
  const [existing] = await db.select().from(contactsTable)
    .where(eq(contactsTable.id, contactId)).limit(1);
  if (!existing || !(await canAccessContactRecord(req.user!, existing))) {
    res.status(404).json({ error: "Not found" }); return;
  }

  const targetId = toAgentId == null ? null : Number(toAgentId);
  if (targetId !== null) {
    const [target] = await db.select().from(usersTable).where(eq(usersTable.id, targetId)).limit(1);
    if (!target || target.role !== "agent") {
      res.status(400).json({ error: "toAgentId must belong to an agent" }); return;
    }
    if (isTenantAdmin(req.user!)) {
      const ownAgents = await getManagedAgentIds(req.user!);
      if (!ownAgents.includes(targetId)) {
        res.status(403).json({ error: "You can only transfer contacts to your own agents" }); return;
      }
    } else if (!isSuperAdmin(req.user!)) {
      res.status(403).json({ error: "Forbidden" }); return;
    }
  }

  if (targetId !== existing.ownerAgentId) {
    const targetContact = await findContactForOwner(existing.phone, targetId);
    if (targetContact && targetContact.id !== contactId) {
      res.status(409).json({ error: "The target agent already has this phone number in their contacts" });
      return;
    }
  }

  const [contact] = await db.update(contactsTable).set({ ownerAgentId: targetId })
    .where(eq(contactsTable.id, contactId)).returning();
  if (!contact) { res.status(404).json({ error: "Not found" }); return; }
  await db.update(conversationsTable).set({ assignedAgentId: targetId })
    .where(eq(conversationsTable.contactId, contactId));
  await logActivity(req.user!.id, "transfer_ownership", `Transferred contact ${contactId} to agent ${targetId}`);
  const [agent] = targetId === null
    ? []
    : await db.select().from(usersTable).where(eq(usersTable.id, targetId)).limit(1);
  res.json({ contactId, agentId: targetId, agent: agent ? { id: agent.id, username: agent.username, name: agent.name } : null, assignedAt: new Date().toISOString() });
});

export default router;
