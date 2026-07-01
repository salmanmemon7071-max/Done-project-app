// SMS billing rates and helpers.
// Rate is charged PER PART (per 160-char SMS segment), same for inbound and outbound.
// The rate already includes the admin markup over Telnyx's real per-part cost.
export const SMS_RATE_PER_PART = 0.007;

// Number of SMS segments (parts) for a message body.
// Prefers the part count reported by Telnyx; falls back to a length-based estimate.
export function computeParts(body: string, telnyxParts?: number | null): number {
  if (telnyxParts && telnyxParts > 0) return telnyxParts;
  const len = (body ?? "").length;
  if (len <= 160) return 1;
  return Math.ceil(len / 153);
}

// Total cost for a message given its part count, rounded to 4 decimals.
export function smsCost(parts: number): number {
  return Math.round(SMS_RATE_PER_PART * Math.max(1, parts) * 10000) / 10000;
}
