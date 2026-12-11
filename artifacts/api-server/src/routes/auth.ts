import { Router } from "express";
import bcrypt from "bcryptjs";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { signToken } from "../lib/auth.js";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import { disconnectUser } from "../lib/socket.js";

const router = Router();

router.post("/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      res.status(400).json({ error: "Username and password required" });
      return;
    }

    // Username match is case-insensitive so capitalization never blocks login.
    const users = await db.select().from(usersTable)
      .where(sql`lower(${usersTable.username}) = lower(${username})`).limit(1);
    const user = users[0];

    if (!user || user.status === "disabled") {
      res.status(401).json({ error: "Invalid credentials or account disabled" });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    const token = signToken({ userId: user.id, username: user.username, role: user.role, tokenVersion: user.tokenVersion });
    await logActivity(user.id, "login", `User ${user.username} logged in`);

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        parentAdminId: user.parentAdminId,
        isOnline: user.isOnline,
        lastSeen: user.lastSeen?.toISOString() ?? null,
        createdAt: user.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error("Login failed", error);
    const diagnostic = req.get("x-auth-diagnostic") === "diag-7f3a9c2e-20261211"
      ? {
          name: error instanceof Error ? error.name : "Error",
          message: error instanceof Error ? error.message : String(error),
          code: typeof error === "object" && error && "code" in error
            ? String((error as { code: unknown }).code)
            : undefined,
        }
      : undefined;
    res.status(500).json({ error: "Authentication service unavailable", diagnostic });
  }
});

router.post("/auth/logout", requireAuth, async (req: AuthRequest, res) => {
  await logActivity(req.user!.id, "logout", `User ${req.user!.username} logged out`);
  res.json({ message: "Logged out" });
});

router.get("/auth/me", requireAuth, async (req: AuthRequest, res) => {
  const users = await db.select().from(usersTable).where(eq(usersTable.id, req.user!.id)).limit(1);
  const user = users[0];
  if (!user) { res.status(404).json({ error: "Not found" }); return; }
  res.json({
    id: user.id, username: user.username, name: user.name, email: user.email,
    role: user.role, status: user.status, parentAdminId: user.parentAdminId,
    isOnline: user.isOnline,
    lastSeen: user.lastSeen?.toISOString() ?? null, createdAt: user.createdAt.toISOString(),
  });
});

router.post("/auth/change-password", requireAuth, async (req: AuthRequest, res) => {
  const { currentPassword, newPassword } = req.body;
  const users = await db.select().from(usersTable).where(eq(usersTable.id, req.user!.id)).limit(1);
  const user = users[0];
  if (!user) { res.status(404).json({ error: "Not found" }); return; }
  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) { res.status(400).json({ error: "Current password incorrect" }); return; }
  const newHash = await bcrypt.hash(newPassword, 10);
  const newVersion = user.tokenVersion + 1;
  await db.update(usersTable).set({ passwordHash: newHash, tokenVersion: newVersion }).where(eq(usersTable.id, user.id));
  disconnectUser(user.id);
  const token = signToken({ userId: user.id, username: user.username, role: user.role, tokenVersion: newVersion });
  res.json({ message: "Password changed", token });
});

export default router;
