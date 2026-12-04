---
name: Per-agent contact lists
description: Contacts and their names are scoped to the owning agent; admins see all lists.
---

- `contacts` no longer has a global unique phone. There is one row per
  `(owner_agent_id, phone)` plus a partial unique index for unassigned
  (`owner_agent_id IS NULL`) rows.
- Agents can list/read/edit/delete only contacts where
  `owner_agent_id = user.id`; tenant admins can access their own and their
  agents' contacts; super admins can access every contact. Never reintroduce
  a global `phone` uniqueness or unfiltered contact query.
- The same phone may therefore exist once for each agent with a different
  name. `GET /conversations` must resolve the displayed contact name by
  joining `contacts.phone = conversations.contact_phone` AND the agent's
  `owner_agent_id`, not just `conversations.contact_id` (the latter points to
  whichever agent created the chat).
- New contact creation must go through
  `artifacts/api-server/src/lib/contact-list.ts` so the per-owner uniqueness
  and race handling stay consistent. Inbound webhook resolves the owner from
  `phones.assigned_agent_id`, falling back to `phones.owner_admin_id` for an
  admin-owned unassigned number.
