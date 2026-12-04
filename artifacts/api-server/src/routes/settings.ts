import { Router } from "express";
import { db, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, requireSuperAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import { BILLING_MODE_KEY } from "../lib/billing-mode.js";
import {
  SMS_RATE_PER_PART, SMS_RATE_LOW_PER_PART, MMS_RATE, SMS_COST_PER_PART, MMS_COST,
} from "../lib/billing.js";

const router = Router();

function rates() {
  return {
    smsHigh: SMS_RATE_PER_PART,
    smsLow: SMS_RATE_LOW_PER_PART,
    smsCost: SMS_COST_PER_PART,
    mmsRate: MMS_RATE,
    mmsCost: MMS_COST,
  };
}

// Normalises a stored/incoming value to a valid mode. Legacy "profit" → "high".
function normalizeMode(v: unknown): "high" | "low" | "cost" | null {
  if (v === "cost") return "cost";
  if (v === "low") return "low";
  if (v === "high" || v === "profit") return "high";
  return null;
}

router.get("/settings/billing-mode", requireAuth, requireSuperAdmin, async (_req, res) => {
  const [s] = await db.select().from(settingsTable)
    .where(eq(settingsTable.key, BILLING_MODE_KEY)).limit(1);
  const mode = normalizeMode(s?.value) ?? "high";
  res.json({ mode, ...rates() });
});

router.post("/settings/billing-mode", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const mode = normalizeMode(req.body?.mode);
  if (!mode) { res.status(400).json({ error: "mode must be 'high', 'low' or 'cost'" }); return; }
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
