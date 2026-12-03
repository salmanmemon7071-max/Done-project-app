import { Router } from "express";
import { db } from "@workspace/db";
import { notesTable, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";

const router = Router();

router.get("/contacts/:contactId/notes", requireAuth, async (req, res) => {
  const contactId = parseInt(req.params.contactId as string, 10);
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
  const { body } = req.body;
  if (!body) { res.status(400).json({ error: "body required" }); return; }
  const [note] = await db.insert(notesTable).values({ contactId, agentId: req.user!.id, body }).returning();
  res.status(201).json({ id: note.id, contactId: note.contactId, agentId: note.agentId, agentName: null, body: note.body, createdAt: note.createdAt.toISOString() });
});

router.delete("/contacts/:contactId/notes/:id", requireAuth, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  await db.delete(notesTable).where(eq(notesTable.id, id));
  res.status(204).send();
});

export default router;
