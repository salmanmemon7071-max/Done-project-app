// SMS/MMS billing rates and helpers.
// Rate is charged PER PART (per 160-char SMS segment), same for inbound and outbound.
//
// Two billing modes, toggled by the admin via the "billing_mode" setting:
//   - "profit" (default): agents are charged the app's marked-up rate → the owner keeps the margin.
//   - "cost": agents are charged Telnyx's real cost (pass-through) → no margin.
export type BillingMode = "profit" | "cost";

// Profit rates — what the app charges agents (includes the markup over Telnyx).
export const SMS_RATE_PER_PART = 0.015;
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
  return mode === "cost" ? SMS_COST_PER_PART : SMS_RATE_PER_PART;
}

// Total cost for an SMS given its part count and billing mode, rounded to 4 decimals.
export function smsCost(parts: number, mode: BillingMode = "profit"): number {
  return Math.round(smsRateForMode(mode) * Math.max(1, parts) * 10000) / 10000;
}

// Flat charge for a received MMS given the billing mode.
export function mmsCost(mode: BillingMode = "profit"): number {
  return mode === "cost" ? MMS_COST : MMS_RATE;
}

// True when a Telnyx inbound payload carries media (i.e. it is an MMS).
export function isMmsPayload(payload: any): boolean {
  const media = payload?.media;
  return payload?.type === "MMS" || (Array.isArray(media) && media.length > 0);
}
