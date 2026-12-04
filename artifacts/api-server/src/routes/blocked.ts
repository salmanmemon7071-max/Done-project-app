import { Router } from "express";
import { db } from "@workspace/db";
import { blockedNumbersTable, contactsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, requireSuperAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";

const router = Router();

router.get("/blocked", requireAuth, requireSuperAdmin, async (req, res) => {
  const blocked = await db.select().from(blockedNumbersTable);
  res.json(blocked.map(b => ({ id: b.id, phone: b.phone, blockedById: b.blockedById, reason: b.reason, createdAt: b.createdAt.toISOString() })));
});

router.post("/blocked", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const { phone, reason } = req.body;
  if (!phone) { res.status(400).json({ error: "phone required" }); return; }
  const [blocked] = await db.insert(blockedNumbersTable).values({ phone, blockedById: req.user!.id, reason }).returning();
  await db.update(contactsTable).set({ isBlocked: true }).where(eq(contactsTable.phone, phone));
  await logActivity(req.user!.id, "block_number", `Blocked number ${phone}`);
  res.status(201).json({ id: blocked.id, phone: blocked.phone, blockedById: blocked.blockedById, reason: blocked.reason, createdAt: blocked.createdAt.toISOString() });
});

router.delete("/blocked/:id", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [b] = await db.select().from(blockedNumbersTable).where(eq(blockedNumbersTable.id, id)).limit(1);
  if (b) {
    await db.update(contactsTable).set({ isBlocked: false }).where(eq(contactsTable.phone, b.phone));
  }
  await db.delete(blockedNumbersTable).where(eq(blockedNumbersTable.id, id));
  await logActivity(req.user!.id, "unblock_number", `Unblocked number ID ${id}`);
  res.status(204).send();
});

export default router;
