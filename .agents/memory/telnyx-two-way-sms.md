---
name: Telnyx two-way SMS (inbound not received)
description: Why inbound SMS silently never arrives even when webhook URL, number binding, and handler are all correct
---

# Telnyx inbound SMS silently missing

If outbound SMS works but **no `message.received` webhook ever arrives** (and a manually POSTed test webhook to the handler DOES save correctly), the handler/code is fine — the problem is Telnyx-side config.

## Root cause found: `alpha_sender` on the messaging profile
- The messaging profile had `alpha_sender: "Canada"` set.
- An **alphanumeric sender ID is one-way only**: recipients see a text name ("Canada") as the sender instead of the phone number, so they literally cannot reply. No inbound = no webhook.
- **Fix:** PATCH the messaging profile with `alpha_sender: ""` (empty string). `null` returns HTTP 400; empty string returns 200 and clears it.

**Why:** For a two-way CRM you must send from the actual phone number, not an alpha sender, or replies are impossible.

**How to apply:** When debugging "incoming messages not received" on Telnyx, after confirming webhook URL + number-to-profile binding + handler all work, check `GET /v2/messaging_profiles/{id}` for a non-empty `alpha_sender` and clear it with an empty string.

## Diagnosis order that worked
1. POST a fake `message.received` to the local webhook → confirms handler + DB save work.
2. Check workflow logs for real Telnyx webhook hits → if none arrive on a real inbound test, it's Telnyx config, not code.
3. Inspect messaging profile config (`alpha_sender`, `enabled`, `webhook_url`) and phone number binding.
