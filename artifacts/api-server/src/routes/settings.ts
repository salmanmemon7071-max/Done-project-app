import { Router } from "express";
import { db, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import { BILLING_MODE_KEY } from "../lib/billing-mode.js";
import {
  SMS_RATE_PER_PART, MMS_RATE, SMS_COST_PER_PART, MMS_COST,
} from "../lib/billing.js";

const router = Router();

function rates() {
  return {
    smsRate: SMS_RATE_PER_PART,
    mmsRate: MMS_RATE,
    smsCost: SMS_COST_PER_PART,
    mmsCost: MMS_COST,
  };
}

router.get("/settings/billing-mode", requireAuth, requireAdmin, async (_req, res) => {
  const [s] = await db.select().from(settingsTable)
    .where(eq(settingsTable.key, BILLING_MODE_KEY)).limit(1);
  const mode = s?.value === "cost" ? "cost" : "profit";
  res.json({ mode, ...rates() });
});

router.post("/settings/billing-mode", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const mode = req.body?.mode === "cost" ? "cost" : req.body?.mode === "profit" ? "profit" : null;
  if (!mode) { res.status(400).json({ error: "mode must be 'profit' or 'cost'" }); return; }
  const existing = await db.select().from(settingsTable)
    .where(eq(settingsTable.key, BILLING_MODE_KEY)).limit(1);
  if (existing[0]) {
    await db.update(settingsTable).set({ value: mode, updatedAt: new Date() })
      .where(eq(settingsTable.key, BILLING_MODE_KEY));
  } else {
    await db.insert(settingsTable).values({ key: BILLING_MODE_KEY, value: mode });
  }
  await logActivity(req.user!.id, "update_billing_mode", `Set billing mode to ${mode}`);
  res.json({ mode, ...rates() });
});

export default router;
