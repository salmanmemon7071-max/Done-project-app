import { Router } from "express";
import { db } from "@workspace/db";
import { contactsTable, notesTable, usersTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";

const router = Router();

async function canAccessContact(contactId: number, req: AuthRequest) {
  const [contact] = await db.select({ id: contactsTable.id, ownerAgentId: contactsTable.ownerAgentId })
    .from(contactsTable)
    .where(eq(contactsTable.id, contactId))
    .limit(1);
  if (!contact) return false;
  return req.user!.role === "admin" || contact.ownerAgentId === req.user!.id;
}

router.get("/contacts/:contactId/notes", requireAuth, async (req: AuthRequest, res) => {
  const contactId = parseInt(req.params.contactId as string, 10);
  if (!(await canAccessContact(contactId, req))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  const notes = await db.select().from(notesTable).where(eq(notesTable.contactId, contactId));
  const result = await Promise.all(notes.map(async n => {
    let agentName = null;
    if (n.agentId) {
      const [agent] = await db.select().from(usersTable).where(eq(usersTable.id, n.agentId)).limit(1);
      agentName = agent?.name ?? agent?.username ?? null;
    }
    return { id: n.id, contactId: n.contactId, agentId: n.agentId, agentName, body: n.body, createdAt: n.createdAt.toISOString() };
  }));
  res.json(result);
});

router.post("/contacts/:contactId/notes", requireAuth, async (req: AuthRequest, res) => {
  const contactId = parseInt(req.params.contactId as string, 10);
  if (!(await canAccessContact(contactId, req))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  const { body } = req.body;
  if (!body) { res.status(400).json({ error: "body required" }); return; }
  const [note] = await db.insert(notesTable).values({ contactId, agentId: req.user!.id, body }).returning();
  res.status(201).json({ id: note.id, contactId: note.contactId, agentId: note.agentId, agentName: null, body: note.body, createdAt: note.createdAt.toISOString() });
});

router.delete("/contacts/:contactId/notes/:id", requireAuth, async (req: AuthRequest, res) => {
  const contactId = parseInt(req.params.contactId as string, 10);
  if (!(await canAccessContact(contactId, req))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  const id = parseInt(req.params.id as string, 10);
  await db.delete(notesTable).where(and(eq(notesTable.id, id), eq(notesTable.contactId, contactId)));
  res.status(204).send();
});

export default router;
