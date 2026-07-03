---
name: Agent Performance stats & reset
description: Dashboard agent-stats daily/weekly reset boundary decision and the empty-string agent name quirk
---

# Agent Performance (dashboard/agent-stats)

- **Daily/Weekly SMS-sent counters reset at 4:00 AM Pakistan time (Asia/Karachi, UTC+5, no DST).**
  - Daily = outbound messages since the most recent 4 AM PKT; Weekly = since the most recent Monday 4 AM PKT.
  - Implemented as time-window COUNTs (no cron/stored counters). Boundaries computed in SQL via `AT TIME ZONE 'Asia/Karachi'`; compare `(created_at at time zone 'UTC') >= boundary` because `messages.created_at` is `timestamp without time zone` storing UTC.
  - **Why:** user (admin, operates from Pakistan) explicitly chose PKT 4 AM. If they later want Canadian time, only the `TZ` constant changes (DST would then matter — current logic is DST-safe via AT TIME ZONE).

- **Agent `name` column often holds an empty string `""`, not NULL.** Only some agents have a real name. Use a truthy/`.trim()` fallback to username, NOT `??` (nullish coalescing keeps `""`). This was the cause of "only 1 agent name shows".
  - **How to apply:** anywhere you display an agent/user display name, prefer `(name && name.trim()) ? name : username`.
