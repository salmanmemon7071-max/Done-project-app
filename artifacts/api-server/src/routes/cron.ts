import { Router } from "express";
import { deleteOldConversations } from "../lib/cleanup.js";
import { getLeadScraperConfig, scrapeAutoTraderLeads } from "../lib/leads-scraper.js";
import { logger } from "../lib/logger.js";

const router = Router();

function isAuthorizedCron(authHeader: string | undefined): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && authHeader === `Bearer ${secret}`;
}

// Invoked by Vercel Cron. Vercel sends `Authorization: Bearer <CRON_SECRET>`
// when the CRON_SECRET environment variable is configured.
router.get("/cron/cleanup", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    res.status(503).json({ error: "CRON_SECRET is not configured" });
    return;
  }
  if (!isAuthorizedCron(req.headers.authorization)) {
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

router.get("/cron/scrape-leads", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    res.status(503).json({ error: "CRON_SECRET is not configured" });
    return;
  }
  if (!isAuthorizedCron(req.headers.authorization)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const config = await getLeadScraperConfig();
    if (!config.enabled) {
      res.json({ ok: true, skipped: true, reason: "Auto scrape is disabled" });
      return;
    }
    const result = await scrapeAutoTraderLeads({ triggeredBy: "cron" });
    res.json({ ok: result.status === "success", ...result });
  } catch (err) {
    logger.error({ err }, "Cron lead scrape failed");
    res.status(500).json({ error: "Lead scrape failed" });
  }
});

export default router;
