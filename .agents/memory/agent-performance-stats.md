---
name: Agent Performance stats & reset
description: Dashboard agent-stats daily/weekly reset boundary decision and the empty-string agent name quirk
---

# Agent Performance (dashboard/agent-stats)

- **SMS counts are PART-WISE and sourced from `wallet_transactions`, NOT `messages`.**
  - Rationale: the count must match the money deducted — a long SMS billed as N parts counts as N. `messages` has no parts column, and inbound messages have `agent_id = NULL` (so received can't be attributed via messages). `wallet_transactions` (type `sms_usage`, joined `wallets.user_id`) attributes both sent and received to the right agent's wallet.
  - Parts are parsed from the transaction note ("(N part…)"); older notes lack the "(N part)" suffix so default to 1 part. MMS (flat-billed) is excluded from SMS counts. Sent vs received distinguished by the note prefix.
  - **Consequence:** counts only reflect *charged* SMS. Failed sends (not charged) and inbound not charged (no wallet) won't appear — this is intended (count == billing).


- **Daily/Weekly SMS-sent counters reset at 4:00 AM Pakistan time (Asia/Karachi, UTC+5, no DST).**
  - Daily = outbound messages since the most recent 4 AM PKT; Weekly = since the most recent Monday 4 AM PKT.
  - Implemented as time-window COUNTs (no cron/stored counters). Boundaries computed in SQL via `AT TIME ZONE 'Asia/Karachi'`; compare `(created_at at time zone 'UTC') >= boundary` because `messages.created_at` is `timestamp without time zone` storing UTC.
  - **Why:** user (admin, operates from Pakistan) explicitly chose PKT 4 AM. If they later want Canadian time, only the `TZ` constant changes (DST would then matter — current logic is DST-safe via AT TIME ZONE).

- **Agent `name` column often holds an empty string `""`, not NULL.** Only some agents have a real name. Use a truthy/`.trim()` fallback to username, NOT `??` (nullish coalescing keeps `""`). This was the cause of "only 1 agent name shows".
  - **How to apply:** anywhere you display an agent/user display name, prefer `(name && name.trim()) ? name : username`.
