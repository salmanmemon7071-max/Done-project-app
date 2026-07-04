---
name: Chat retention & cleanup job
description: How/why old conversations are auto-deleted and the rule for keeping /conversations fast.
---

## 72h auto-delete
- A background job deletes conversations (and their messages) inactive for >72h, running on server startup + hourly `setInterval`. Lives in api-server lib, wired from `index.ts` server.listen callback.
- Staleness = `coalesce(last_message_at, created_at) < now() - interval '72 hours'` — i.e. **last activity**, NOT creation time.
- **Why:** intent was to reduce clutter/hang from old chats without deleting still-active conversations. Basing on creation would nuke long-running active chats; last-activity only removes truly dormant ones.
- Deletes `messages` first, then `conversations`, in one transaction. There is no FK cascade between them — if you rely on cascade later, add the FK explicitly.

## /conversations must stay a single JOIN (no N+1)
- GET /conversations previously did an N+1 (a per-row helper ran 2 extra queries each for contactName + assigned agent) plus in-memory filter/search — this was the source of agent-side app hang on large inboxes.
- Rule: keep it a **single leftJoin** (contacts + users) with ALL filters pushed into SQL WHERE: agent number scope (`inArray`), unread/assigned_to_me/recent, and search (`ilike` on contactPhone/lastMessage). Order stays `asc(isRead), desc(lastMessageAt)`.
- **Why:** any reintroduced per-row query or in-memory filter reintroduces the hang.
- Response shape must match the old per-row formatter exactly (ISO strings for lastMessageAt/createdAt, nullable contactName, nullable assignedAgent object). The single-record GET /:id + POST can still use the per-row formatter (N+1 is fine for one row).
- Supporting indexes exist: `messages.conversation_id`, `conversations(isRead,lastMessageAt)`, `conversations.from_number`, `conversations.last_message_at`.
