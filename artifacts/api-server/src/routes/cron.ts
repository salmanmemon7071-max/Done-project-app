import { Router } from "express";
import { deleteOldConversations } from "../lib/cleanup.js";
import { logger } from "../lib/logger.js";

const router = Router();

// Invoked by Vercel Cron. Vercel sends `Authorization: Bearer <CRON_SECRET>`
// when the CRON_SECRET environment variable is configured.
router.get("/cron/cleanup", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    res.status(503).json({ error: "CRON_SECRET is not configured" });
    return;
  }
  if (req.headers.authorization !== `Bearer ${secret}`) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const deleted = await deleteOldConversations();
    res.json({ ok: true, deleted });
  } catch (err) {
    logger.error({ err }, "Cron cleanup failed");
    res.status(500).json({ error: "Cleanup failed" });
  }
});

export default router;
