import { Router } from "express";
import { db } from "@workspace/db";
import { contactsTable, usersTable, conversationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";

const router = Router();

router.get("/ownership/:contactId", requireAuth, async (req, res) => {
  const contactId = parseInt(req.params.contactId as string, 10);
  const [contact] = await db.select().from(contactsTable).where(eq(contactsTable.id, contactId)).limit(1);
  if (!contact) { res.status(404).json({ error: "Not found" }); return; }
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
  const [contact] = await db.update(contactsTable).set({ ownerAgentId: toAgentId })
    .where(eq(contactsTable.id, contactId)).returning();
  if (!contact) { res.status(404).json({ error: "Not found" }); return; }
  await db.update(conversationsTable).set({ assignedAgentId: toAgentId })
    .where(eq(conversationsTable.contactPhone, contact.phone));
  await logActivity(req.user!.id, "transfer_ownership", `Transferred contact ${contactId} to agent ${toAgentId}`);
  const [agent] = await db.select().from(usersTable).where(eq(usersTable.id, toAgentId)).limit(1);
  res.json({ contactId, agentId: toAgentId, agent: agent ? { id: agent.id, username: agent.username, name: agent.name } : null, assignedAt: new Date().toISOString() });
});

export default router;
