---
name: Conversation identity & ownership
description: Conversations are per assigned user + customer; sender numbers no longer define ownership.
---

# Conversation identity = (assigned user, customer)
- A conversation is owned by `conversations.assigned_agent_id` (which may be an
  agent, a tenant admin, or a super admin) plus `contact_phone`. The same user
  messaging the same customer reopens ONE conversation even when switching
  between assigned sender numbers. Different agents get separate conversations
  and are never blocked by another agent's chat.
- Schema: partial unique indexes enforce one conversation per assigned
  user/customer (`conversations_agent_contact_unique`) and one per
  customer/sender for unassigned rows (`conversations_unassigned_contact_from_unique`).
  The old `(contact_phone, from_number)` unique index was removed.
- `POST /conversations`: resolve the intended assignee first (the agent assigned
  to the sender number, the tenant admin for an admin-owned unassigned number,
  or the super admin), then reopen that assignee's existing customer chat.
  Concurrent creates are handled by catching `23505` and re-reading the winner.
- Inbound webhook: resolve the receiving number's assigned agent, falling back
  to its owner admin, and look up/create the conversation for that owner. It
  must not append to a previous tenant's chat after a number is reallocated.
- Outbound send uses `conv.fromNumber`; it never changes the sender number of
  an existing conversation.

**Why:** the owner wants no empty/duplicate chats and no cross-agent blocking,
while each agent keeps an independent customer conversation across their
assigned numbers.

# Tenant ownership
- Super Admin sees everything. Tenant Admin sees conversations assigned to
  themselves or their own agents. Agents see only conversations assigned to
  them. Scope by `assigned_agent_id`, NOT by the current owner of a sender
  number, so history does not move when a number is reassigned.
- Legacy rows are backfilled from `phones.assigned_agent_id`, then
  `phones.owner_admin_id`, then `contacts.owner_agent_id`.
- Any REST/socket endpoint taking a conversation id must call
  `canAccessConversation` before read/join/send/emit. The old
  `agentOwnsNumber` helper is no longer the authorization rule.

# Deleting a conversation = manager-only + manual message delete in a txn
`DELETE /conversations/:id` is admin/super-admin only (agents 403), scoped to
the caller's tenant. `messages.conversationId` has no FK cascade, so delete
messages first, then the conversation, inside one `db.transaction`.

# Realtime scoping
- Socket handshake verifies JWT + tokenVersion + active status.
- `join_conversation` uses `canAccessConversation`.
- `conversation_updated` is emitted once to the union of `super_admins` and the
  assigned agent/tenant-admin user rooms — never to a global `admins` room
  (which would leak events across tenants) and never as two separate emits
  (which double-delivers to users in both rooms). Keep the `messageId` dedupe
  on the client for the inbound beep.

# Unread/pending conversations pinned to top
The conversation list orders by `asc(isRead), desc(lastMessageAt)`. A chat
leaves the pinned state only on mark-seen or a SUCCESSFUL outbound reply;
failed sends must not clear `isRead`/`unreadCount`.

# Inbound MMS (picture) handling
MMS is detected via `isMmsPayload`, charged a flat MMS rate, and stores the
first media URL in `messages.media_url`. Telnyx media URLs are temporary; for
permanent history ingest them into object storage.
