import { Router } from "express";
import bcrypt from "bcryptjs";
import { db } from "@workspace/db";
import { usersTable, walletsTable } from "@workspace/db";
import { eq, inArray, sql } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import { disconnectUser } from "../lib/socket.js";
import {
  canAccessUserRecord, getScopedUserIds, isSuperAdmin, isTenantAdmin,
} from "../lib/access.js";

const router = Router();

function formatUser(u: typeof usersTable.$inferSelect) {
  return {
    id: u.id, username: u.username, name: u.name, email: u.email,
    role: u.role, status: u.status, isOnline: u.isOnline,
    parentAdminId: u.parentAdminId,
    lastSeen: u.lastSeen?.toISOString() ?? null, createdAt: u.createdAt.toISOString(),
  };
}

async function loadUser(id: number) {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
  return user;
}

router.get("/users", requireAuth, async (req: AuthRequest, res) => {
  const scopedIds = await getScopedUserIds(req.user!);
  const users = scopedIds === null
    ? await db.select().from(usersTable)
    : await db.select().from(usersTable).where(inArray(usersTable.id, scopedIds));
  res.json(users.map(formatUser));
});

router.post("/users", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const { username, password, name, email, role, parentAdminId } = req.body;
  if (!username || !password || !role) {
    res.status(400).json({ error: "username, password, role required" }); return;
  }
  if (role !== "admin" && role !== "agent") {
    res.status(400).json({ error: "role must be admin or agent" }); return;
  }
  if (isTenantAdmin(req.user!) && role !== "agent") {
    res.status(403).json({ error: "Admins can only create agents" }); return;
  }

  let parentId: number | null = null;
  if (isTenantAdmin(req.user!)) {
    parentId = req.user!.id;
  } else if (role === "admin") {
    parentId = req.user!.id;
  } else if (parentAdminId != null) {
    const parent = await loadUser(Number(parentAdminId));
    if (!parent || parent.role !== "admin") {
      res.status(400).json({ error: "parentAdminId must belong to an admin" }); return;
    }
    parentId = parent.id;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const [user] = await db.insert(usersTable)
    .values({ username, passwordHash, name, email, role, parentAdminId: parentId })
    .returning();
  // New tenant users start empty; an admin/super admin funds them from their wallet.
  await db.insert(walletsTable).values({ userId: user.id, balance: "0" });
  await logActivity(req.user!.id, "create_user", `Created ${role} ${username}`);
  res.status(201).json(formatUser(user));
});

router.get("/users/:id", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const user = await loadUser(id);
  if (!user || !(await canAccessUserRecord(req.user!, user))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  res.json(formatUser(user));
});

router.patch("/users/:id", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const target = await loadUser(id);
  if (!target || !(await canAccessUserRecord(req.user!, target))) {
    res.status(404).json({ error: "Not found" }); return;
  }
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
  const target = await loadUser(id);
  if (!target || !(await canAccessUserRecord(req.user!, target))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  if (target.id === req.user!.id) {
    res.status(400).json({ error: "You cannot delete your own account" }); return;
  }
  if (isSuperAdmin(target)) {
    res.status(403).json({ error: "A super admin cannot be deleted" }); return;
  }
  await db.delete(usersTable).where(eq(usersTable.id, id));
  await logActivity(req.user!.id, "delete_user", `Deleted user ID ${id}`);
  res.status(204).send();
});

router.patch("/users/:id/status", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const target = await loadUser(id);
  if (!target || !(await canAccessUserRecord(req.user!, target))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  if (target.id === req.user!.id) {
    res.status(400).json({ error: "You cannot disable your own account" }); return;
  }
  const { status } = req.body;
  const [user] = await db.update(usersTable).set({ status }).where(eq(usersTable.id, id)).returning();
  if (!user) { res.status(404).json({ error: "Not found" }); return; }
  await logActivity(req.user!.id, "update_user_status", `Set user ${id} status to ${status}`);
  res.json(formatUser(user));
});

router.get("/users/:id/online-status", requireAuth, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const user = await loadUser(id);
  if (!user || !(await canAccessUserRecord(req.user!, user))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  res.json({ userId: id, isOnline: user.isOnline, lastSeen: user.lastSeen?.toISOString() ?? null });
});

export default router;
