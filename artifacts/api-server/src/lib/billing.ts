// SMS billing rates and helpers.
// Rate is charged PER PART (per 160-char SMS segment), same for inbound and outbound.
// The rate already includes the admin markup over Telnyx's real per-part cost.
// Telnyx real cost for US/Canada is ~$0.0096/part (up to ~$0.0113 for US A2P with
// carrier fees), so this rate is set above that to guarantee a per-part profit.
export const SMS_RATE_PER_PART = 0.015;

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

// Flat rate for a received MMS (picture / pdf / sticker / any media message).
// Kept well above Telnyx's real MMS cost (~$0.02) so a markup stays with us.
// Inbound only for now — the app does not send MMS yet.
export const MMS_RATE = 0.15;

// True when a Telnyx inbound payload carries media (i.e. it is an MMS).
export function isMmsPayload(payload: any): boolean {
  const media = payload?.media;
  return payload?.type === "MMS" || (Array.isArray(media) && media.length > 0);
}
