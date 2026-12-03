import { Router } from "express";
import { db } from "@workspace/db";
import { transferRequestsTable, contactsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";

const router = Router();

async function formatTransfer(t: typeof transferRequestsTable.$inferSelect) {
  let contactPhone = null;
  if (t.contactId) {
    const [c] = await db.select().from(contactsTable).where(eq(contactsTable.id, t.contactId)).limit(1);
    contactPhone = c?.phone ?? null;
  }
  return { id: t.id, contactId: t.contactId, contactPhone, fromAgentId: t.fromAgentId, toAgentId: t.toAgentId, status: t.status, reason: t.reason, createdAt: t.createdAt.toISOString() };
}

router.get("/transfers", requireAuth, async (req, res) => {
  const transfers = await db.select().from(transferRequestsTable).orderBy(desc(transferRequestsTable.createdAt));
  res.json(await Promise.all(transfers.map(formatTransfer)));
});

router.post("/transfers", requireAuth, async (req: AuthRequest, res) => {
  const { contactId, reason } = req.body;
  const [tr] = await db.insert(transferRequestsTable).values({
    contactId, fromAgentId: req.user!.id, reason, status: "pending",
  }).returning();
  await logActivity(req.user!.id, "request_transfer", `Requested transfer for contact ${contactId}`);
  res.status(201).json(await formatTransfer(tr));
});

router.post("/transfers/:id/approve", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [tr] = await db.update(transferRequestsTable).set({ status: "approved" })
    .where(eq(transferRequestsTable.id, id)).returning();
  if (!tr) { res.status(404).json({ error: "Not found" }); return; }
  await logActivity(req.user!.id, "approve_transfer", `Approved transfer request ${id}`);
  res.json(await formatTransfer(tr));
});

router.post("/transfers/:id/reject", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [tr] = await db.update(transferRequestsTable).set({ status: "rejected" })
    .where(eq(transferRequestsTable.id, id)).returning();
  if (!tr) { res.status(404).json({ error: "Not found" }); return; }
  await logActivity(req.user!.id, "reject_transfer", `Rejected transfer request ${id}`);
  res.json(await formatTransfer(tr));
});

export default router;
