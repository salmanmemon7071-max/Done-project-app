---
name: Telnyx two-way SMS (inbound not received)
description: Why inbound SMS silently never arrives even when webhook URL, number binding, and handler look correct
---

# Telnyx inbound SMS silently missing

If outbound SMS works but **no usable `message.received` webhook ever arrives** (and a manually POSTed v2-shaped test webhook to the handler DOES save correctly), the handler/code is fine — the problem is Telnyx-side messaging-profile config.

## Real root cause: messaging profile `webhook_api_version`
- The messaging profile had `webhook_api_version: "1"`. In v1 the inbound webhook body shape differs from v2, so a handler written for v2 (`event.data.event_type` / `event.data.payload`) sees `event_type: undefined` and silently drops the message. Inbound webhooks were arriving but logged as "undefined" events.
- **Fix:** `PATCH /v2/messaging_profiles/{id}` with `webhook_api_version: "2"`. Immediately after, real inbound arrived as `event_type: "message.received"`, `payload.direction: "inbound"`, and saved correctly.

**Why:** The webhook handler and the profile's webhook API version must match, or inbound payloads are unparseable.

**How to apply:** When "incoming messages not received": confirm webhook URL + number→profile binding + handler all work, then check `GET /v2/messaging_profiles/{id}` `webhook_api_version`; set it to "2" to match a v2 handler. Also defensively parse both shapes: `event?.data?.event_type ?? event?.event_type`.

## Secondary fix: `alpha_sender`
- Same profile also had `alpha_sender: "Canada"` (alphanumeric sender ID = one-way; recipients can't reply). Cleared it with `alpha_sender: ""` (empty string works; `null` returns HTTP 400). Correct for two-way regardless.

## Same-account number-to-number DOES work for testing
- Sending from one Telnyx number to another on the SAME account DID generate a real inbound `message.received` (once v2 was set). Earlier assumption that on-net same-account traffic is suppressed was wrong — the missing inbound was the v1/v2 mismatch, not on-net routing. These were "Wireline" (Iristel) numbers and still received fine.

## Diagnosis order that worked
1. POST a fake v2 `message.received` to the local webhook → confirms handler + DB save work.
2. Watch workflow logs for real Telnyx webhook hits on a real send; "undefined" event_type lines = payload shape mismatch (wrong webhook_api_version), not absence of inbound.
3. Inspect profile config: `webhook_api_version`, `alpha_sender`, `enabled`, `webhook_url`, and number→profile binding.
