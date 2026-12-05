// SMS/MMS billing rates and helpers.
// Rate is charged PER PART (per 160-char SMS segment), same for inbound and outbound.
//
// Three billing modes, chosen by the Super Admin via the "billing_mode" setting:
//   - "high" (default): full profit rate  → SMS $0.015/part.
//   - "low":            lower profit rate → SMS $0.010/part (tighter margin).
//   - "cost":           Telnyx real cost  → SMS ~$0.0096/part (pass-through, no margin).
export type BillingMode = "high" | "low" | "cost";

// SMS profit rates — what the app charges agents (includes markup over Telnyx).
export const SMS_RATE_PER_PART = 0.015;       // "high"
export const SMS_RATE_LOW_PER_PART = 0.010;   // "low"
// Netherlands (+31) SMS: flat per-part rate that OVERRIDES the billing mode for +31
// app numbers. Europe costs far more than US/CA, so NL is priced on its own.
export const SMS_RATE_NL_PER_PART = 0.018;
// Flat rate for a received MMS (picture / pdf / sticker / any media message).
// Inbound only for now — the app does not send MMS yet.
export const MMS_RATE = 0.15;

// Cost rates — Telnyx's real measured cost (US/Canada, July 2026), used in "cost" mode.
// SMS: ~$0.0096/part average (up to ~$0.0113 for US A2P). Inbound MMS: ~$0.005 flat.
export const SMS_COST_PER_PART = 0.0096;
export const MMS_COST = 0.005;

// Number of SMS segments (parts) for a message body.
// Prefers the part count reported by Telnyx; falls back to a length-based estimate.
export function computeParts(body: string, telnyxParts?: number | null): number {
  if (telnyxParts && telnyxParts > 0) return telnyxParts;
  const len = (body ?? "").length;
  if (len <= 160) return 1;
  return Math.ceil(len / 153);
}

// Per-part SMS rate for the given billing mode.
export function smsRateForMode(mode: BillingMode): number {
  if (mode === "cost") return SMS_COST_PER_PART;
  if (mode === "low") return SMS_RATE_LOW_PER_PART;
  return SMS_RATE_PER_PART;
}

// Country/destination overrides keyed by the APP number's dial prefix (matched with
// startsWith). A match returns a flat per-part rate that OVERRIDES the billing mode —
// e.g. Netherlands (+31) always bills at its own rate because Europe costs far more
// than US/CA. Add more { prefix, rate } entries here for other countries.
const COUNTRY_SMS_RATES: Array<{ prefix: string; rate: number }> = [
  { prefix: "+31", rate: SMS_RATE_NL_PER_PART },
];

// Per-part SMS rate for a given app number + billing mode. A country-prefix override
// (e.g. +31 Netherlands) takes precedence; otherwise falls back to the mode rate.
export function smsRateFor(mode: BillingMode, fromNumber?: string | null): number {
  if (fromNumber) {
    const hit = COUNTRY_SMS_RATES.find(c => fromNumber.startsWith(c.prefix));
    if (hit) return hit.rate;
  }
  return smsRateForMode(mode);
}

// Total cost for an SMS given its part count, billing mode, and (optionally) the app
// number sending/receiving it — used to apply country overrides. Rounded to 4 decimals.
export function smsCost(parts: number, mode: BillingMode = "high", fromNumber?: string | null): number {
  return Math.round(smsRateFor(mode, fromNumber) * Math.max(1, parts) * 10000) / 10000;
}

// Flat charge for a received MMS given the billing mode.
// Only "cost" mode drops to Telnyx's real cost; "high" and "low" both keep the MMS profit rate.
export function mmsCost(mode: BillingMode = "high"): number {
  return mode === "cost" ? MMS_COST : MMS_RATE;
}

// True when a Telnyx inbound payload carries media (i.e. it is an MMS).
export function isMmsPayload(payload: any): boolean {
  const media = payload?.media;
  return payload?.type === "MMS" || (Array.isArray(media) && media.length > 0);
}
