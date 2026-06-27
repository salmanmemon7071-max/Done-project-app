import { Router } from "express";
import { db } from "@workspace/db";
import { activityLogsTable, usersTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth.js";

const router = Router();

router.get("/logs", requireAuth, async (req, res) => {
  const logs = await db.select().from(activityLogsTable).orderBy(desc(activityLogsTable.createdAt)).limit(500);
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
