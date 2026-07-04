// SMS/MMS billing rates and helpers.
// Rate is charged PER PART (per 160-char SMS segment), same for inbound and outbound.
//
// Three billing modes, chosen by the admin via the "billing_mode" setting:
//   - "high" (default): full profit rate  → SMS $0.015/part.
//   - "low":            lower profit rate → SMS $0.012/part (tighter margin).
//   - "cost":           Telnyx real cost  → SMS ~$0.0096/part (pass-through, no margin).
export type BillingMode = "high" | "low" | "cost";

// SMS profit rates — what the app charges agents (includes markup over Telnyx).
export const SMS_RATE_PER_PART = 0.015;       // "high"
export const SMS_RATE_LOW_PER_PART = 0.012;   // "low"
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

// Total cost for an SMS given its part count and billing mode, rounded to 4 decimals.
export function smsCost(parts: number, mode: BillingMode = "high"): number {
  return Math.round(smsRateForMode(mode) * Math.max(1, parts) * 10000) / 10000;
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
