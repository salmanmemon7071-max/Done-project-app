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
- POST /conversations: resolve fromNumber first, then look up by the pair.
- Outbound send uses `conv.fromNumber` (per-pair conversation sends from right number).

**Why:** User wanted messaging the same customer from a different owned number to
open a separate chat (WhatsApp-per-line behavior).
**How to apply:** Never reintroduce a "change the from-number of an existing
conversation" feature — that old `/conversations/:id/from-number` endpoint + its
send-box dropdown ("chat transfer") were deliberately removed. To use a different
number, START a new chat (New Chat has a from-number selector).
