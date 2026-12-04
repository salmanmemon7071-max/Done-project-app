import { Router } from "express";
import { db } from "@workspace/db";
import { activityLogsTable, usersTable } from "@workspace/db";
import { eq, desc, inArray } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import { getScopedUserIds } from "../lib/access.js";

const router = Router();

router.get("/logs", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const scopedIds = await getScopedUserIds(req.user!);
  const logs = await db.select().from(activityLogsTable)
    .where(scopedIds === null ? undefined : inArray(activityLogsTable.userId, scopedIds))
    .orderBy(desc(activityLogsTable.createdAt))
    .limit(500);
  const result = await Promise.all(logs.map(async l => {
    let userName = null;
    if (l.userId) {
      const [u] = await db.select().from(usersTable).where(eq(usersTable.id, l.userId)).limit(1);
      userName = u?.name ?? u?.username ?? null;
    }
    return { id: l.id, userId: l.userId, userName, action: l.action, details: l.details, createdAt: l.createdAt.toISOString() };
  }));
  res.json(result);
});

export default router;
