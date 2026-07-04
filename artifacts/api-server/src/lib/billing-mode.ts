import { db, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { BillingMode } from "./billing.js";

export const BILLING_MODE_KEY = "billing_mode";

// Reads the current billing mode from settings. Defaults to "high".
// Legacy stored value "profit" maps to "high".
export async function getBillingMode(): Promise<BillingMode> {
  const [s] = await db.select().from(settingsTable)
    .where(eq(settingsTable.key, BILLING_MODE_KEY)).limit(1);
  const v = s?.value;
  if (v === "cost") return "cost";
  if (v === "low") return "low";
  return "high";
}
