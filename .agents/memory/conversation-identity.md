---
name: Conversation identity = (fromNumber, contactPhone) pair
description: How a conversation is keyed and why the from-number switch was removed
---
A conversation is identified by the PAIR (our fromNumber + customer contactPhone),
NOT by contactPhone alone. Same our-number+customer → same conversation;
different our-number+same customer → a NEW conversation.

- Schema: `conversations.contact_phone` is NOT unique; unique index is on
  (contact_phone, from_number).
- Inbound webhook: look up by contactPhone==from AND fromNumber==to; else create.
- POST /conversations: resolve fromNumber first. To avoid duplicate empty chats, if the customer already has a conversation on any number assigned to this agent, reopen that conversation instead of inserting a new one. Each agent has an independent chat; one agent's conversation never blocks another agent.
- Outbound send uses `conv.fromNumber` (per-pair conversation sends from right number).

**Why:** User wanted messaging the same customer from a different owned number to
open a separate chat (WhatsApp-per-line behavior).
**How to apply:** Never reintroduce a "change the from-number of an existing
conversation" feature — that old `/conversations/:id/from-number` endpoint + its
send-box dropdown ("chat transfer") were deliberately removed. Opening the same
customer again must reuse that agent's existing conversation; only create a new
row when the agent has no conversation with that customer yet.

## Ownership rule = the number's assigned agent (fromNumber-based)
A conversation belongs to whoever its `fromNumber` is assigned to (`phones.assigned_agent_id`),
NOT to `conversations.assigned_agent_id` — inbound (webhook) conversations are created with
that column NULL, so ownership must never rely on it. Rule: an agent may only see/use numbers
assigned to them — NOT unassigned/shared, NOT other agents'. Admins see/use everything.
Helper: `agentOwnsNumber(agentId, fromNumber)` in `api-server/src/lib/authz.ts`.

**Why:** an earlier "own OR unassigned" rule leaked shared numbers, and ID-based reads had no
ownership gate (IDOR) exposing other agents' numbers/messages.
**How to apply:** any endpoint OR socket event that takes a conversation/message id must gate
non-admins with admin-or-`agentOwnsNumber(user.id, conv.fromNumber)` before read/join/emit.
This applies to REST AND the realtime layer: Socket.IO handshake must verify a JWT (never trust
a client-sent userId), `join_conversation` must ownership-check before joining the room, and
`conversation_updated` must be scoped to the owner user-room + admins (never a global io.emit).

## Deleting a conversation = admin-only + manual message delete in a txn
DELETE /conversations/:id is admin-only (agents → 403). `messages.conversationId` has NO FK
cascade, so you must delete the message rows first, then the conversation, INSIDE a single
`db.transaction` (else a crash/race can orphan messages). Notes are contact-scoped (shared
across a contact's conversations) — do NOT delete notes on conversation delete.
**Why:** user wanted admins to remove conversations; the no-cascade schema means non-atomic
deletes leave orphaned rows.
**How to apply:** frontend Delete button is gated on `isAdmin`; on success clear selectedId +
invalidate the conversations list query. Server enforces the real authz (never trust UI gate).

## Realtime: emit conversation_updated to a UNION of rooms, not two separate emits
Scoping conversation_updated to owner + admins must be ONE chained emit
(`io.to(user:owner).to("admins").emit(...)`), NOT two separate `.emit` calls. Two
separate emits deliver TWICE to a socket that is in both rooms (an admin who also owns
the number) → double query-invalidate and double notification beep.
**Why:** the received-SMS beep double-fired for admin-owners because of two separate emits.
**How to apply:** any owner+admins broadcast uses the union form. For side effects that must
fire once-per-message (e.g. the inbound beep), also carry a stable `messageId` in the payload
and dedupe on it client-side (dedupe by id, NEVER by a time window — a time debounce silently
drops distinct messages that arrive close together).

## Unread/pending conversations pinned to top of the list
The conversation list orders by `asc(isRead), desc(lastMessageAt)` — unread (isRead=false)
float above read, newest-first within each group. A conversation leaves the pinned state ONLY
when it is genuinely handled: mark-seen (`POST /conversations/:id/read`) OR a SUCCESSFUL
outbound reply. A FAILED Telnyx send must NOT clear isRead/unreadCount (still unanswered) —
gate the clear on `msgStatus === "sent"`. Inbound webhook sets isRead=false + unreadCount++.
**Why:** user wanted pending chats to stay on top until replied-to or seen; clearing on a
failed send would silently demote an unanswered chat.
**How to apply:** keep isRead and unreadCount moving together (both set on inbound, both cleared
on seen/successful-reply) so ordering stays consistent.

## Inbound MMS (picture) handling
Inbound MMS is detected via `isMmsPayload` (payload.type==="MMS" OR non-empty payload.media[]),
charged a FLAT `MMS_RATE` ($0.10) — NOT per-part — when an owning agent wallet exists. The
picture URL is stored in `messages.media_url` (nullable) by picking the FIRST media entry that
actually has a `url` (some entries lack one). Frontend renders it as an `<img>` (referrerPolicy
no-referrer) and suppresses the "[Picture]" placeholder text when an image is shown.
**Why:** pictures previously showed only "[Picture]" text because the webhook discarded media URLs.
**How to apply — CAVEAT:** the stored URL is Telnyx-hosted and TEMPORARY (expires ~30 days). For
permanent history, ingest media into object storage and store an internal URL instead. Any new
message-shape field (like media_url) must be added in lockstep across: db schema + drizzle push,
webhook insert + socket emit, GET /messages formatter, openapi Message schema + orval codegen,
and the frontend MsgType/MessageBubble.
