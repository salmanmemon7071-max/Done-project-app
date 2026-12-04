---
name: Chat retention & cleanup job
description: How/why old conversations are auto-deleted and the rule for keeping /conversations fast.
---

## 5-day auto-delete (120h)
- A background job deletes conversations (and their messages) inactive for >120h, running on server startup + hourly `setInterval` in the long-running server. On Vercel, a daily cron calls `GET /api/cron/cleanup` (authorized with `Authorization: Bearer CRON_SECRET`), because serverless has no persistent interval.
- Staleness = `coalesce(last_message_at, created_at) < now() - interval '120 hours'` — i.e. **last activity**, NOT creation time. A daily Hobby cron means actual deletion can happen about 5–6 days after last activity.
- **Why:** intent was to reduce clutter/hang from old chats without deleting still-active conversations. Basing on creation would nuke long-running active chats; last-activity only removes truly dormant ones.
- Deletes `messages` first, then `conversations`, in one transaction. There is no FK cascade between them — if you rely on cascade later, add the FK explicitly.

## /conversations must stay a single JOIN (no N+1)
- GET /conversations previously did an N+1 (a per-row helper ran 2 extra queries each for contactName + assigned agent) plus in-memory filter/search — this was the source of agent-side app hang on large inboxes.
- Rule: keep it a **single leftJoin** (contacts + users) with ALL filters pushed into SQL WHERE: agent number scope (`inArray`), unread/assigned_to_me/recent, and search (`ilike` on contactPhone/lastMessage). Order stays `asc(isRead), desc(lastMessageAt)`.
- **Why:** any reintroduced per-row query or in-memory filter reintroduces the hang.
- Response shape must match the old per-row formatter exactly (ISO strings for lastMessageAt/createdAt, nullable contactName, nullable assignedAgent object). The single-record GET /:id + POST can still use the per-row formatter (N+1 is fine for one row).
- Supporting indexes exist: `messages.conversation_id`, `conversations(isRead,lastMessageAt)`, `conversations.from_number`, `conversations.last_message_at`.
