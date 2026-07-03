import { db, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { BillingMode } from "./billing.js";

export const BILLING_MODE_KEY = "billing_mode";

// Reads the current billing mode from settings. Defaults to "profit".
export async function getBillingMode(): Promise<BillingMode> {
  const [s] = await db.select().from(settingsTable)
    .where(eq(settingsTable.key, BILLING_MODE_KEY)).limit(1);
  return s?.value === "cost" ? "cost" : "profit";
}
