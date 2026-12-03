import { Router } from "express";
import bcrypt from "bcryptjs";
import { db } from "@workspace/db";
import { usersTable, walletsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import { disconnectUser } from "../lib/socket.js";

const router = Router();

function formatUser(u: typeof usersTable.$inferSelect) {
  return {
    id: u.id, username: u.username, name: u.name, email: u.email,
    role: u.role, status: u.status, isOnline: u.isOnline,
    lastSeen: u.lastSeen?.toISOString() ?? null, createdAt: u.createdAt.toISOString(),
  };
}

router.get("/users", requireAuth, async (req, res) => {
  const users = await db.select().from(usersTable);
  res.json(users.map(formatUser));
});

router.post("/users", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const { username, password, name, email, role } = req.body;
  if (!username || !password || !role) {
    res.status(400).json({ error: "username, password, role required" });
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const [user] = await db.insert(usersTable).values({ username, passwordHash, name, email, role }).returning();
  await db.insert(walletsTable).values({ userId: user.id, balance: "100" });
  await logActivity(req.user!.id, "create_user", `Created agent ${username}`);
  res.status(201).json(formatUser(user));
});

router.get("/users/:id", requireAuth, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
  if (!user) { res.status(404).json({ error: "Not found" }); return; }
  res.json(formatUser(user));
});

router.patch("/users/:id", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const { name, email, password } = req.body;
  const updates: Partial<typeof usersTable.$inferInsert> = {};
  if (name !== undefined) updates.name = name;
  if (email !== undefined) updates.email = email;
  if (password) {
    updates.passwordHash = await bcrypt.hash(password, 10);
    updates.tokenVersion = sql`${usersTable.tokenVersion} + 1` as unknown as number;
  }
  const [user] = await db.update(usersTable).set(updates).where(eq(usersTable.id, id)).returning();
  if (!user) { res.status(404).json({ error: "Not found" }); return; }
  if (password) disconnectUser(id);
  res.json(formatUser(user));
});

router.delete("/users/:id", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  await db.delete(usersTable).where(eq(usersTable.id, id));
  await logActivity(req.user!.id, "delete_user", `Deleted user ID ${id}`);
  res.status(204).send();
});

router.patch("/users/:id/status", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const { status } = req.body;
  const [user] = await db.update(usersTable).set({ status }).where(eq(usersTable.id, id)).returning();
  if (!user) { res.status(404).json({ error: "Not found" }); return; }
  await logActivity(req.user!.id, "update_user_status", `Set user ${id} status to ${status}`);
  res.json(formatUser(user));
});

router.get("/users/:id/online-status", requireAuth, async (req, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
  if (!user) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ userId: id, isOnline: user.isOnline, lastSeen: user.lastSeen?.toISOString() ?? null });
});

export default router;
