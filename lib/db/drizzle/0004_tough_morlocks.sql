-- Merge any legacy duplicate conversations for the same assigned user/customer
-- before enforcing one conversation per agent/customer. Messages are moved to
-- the most recently active conversation so history is preserved.
WITH ranked AS (
  SELECT id,
    row_number() OVER (
      PARTITION BY assigned_agent_id, contact_phone
      ORDER BY last_message_at DESC NULLS LAST, created_at DESC, id DESC
    ) AS rn,
    first_value(id) OVER (
      PARTITION BY assigned_agent_id, contact_phone
      ORDER BY last_message_at DESC NULLS LAST, created_at DESC, id DESC
    ) AS keep_id
  FROM conversations
  WHERE assigned_agent_id IS NOT NULL
), dupes AS (
  SELECT id, keep_id FROM ranked WHERE rn > 1
)
UPDATE messages AS m SET conversation_id = d.keep_id
FROM dupes d WHERE m.conversation_id = d.id;--> statement-breakpoint
WITH ranked AS (
  SELECT id,
    row_number() OVER (
      PARTITION BY assigned_agent_id, contact_phone
      ORDER BY last_message_at DESC NULLS LAST, created_at DESC, id DESC
    ) AS rn
  FROM conversations
  WHERE assigned_agent_id IS NOT NULL
), dupes AS (
  SELECT id FROM ranked WHERE rn > 1
)
DELETE FROM conversations AS c USING dupes d WHERE c.id = d.id;--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_agent_contact_unique" ON "conversations" USING btree ("assigned_agent_id","contact_phone") WHERE "conversations"."assigned_agent_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_unassigned_contact_from_unique" ON "conversations" USING btree ("contact_phone","from_number") WHERE "conversations"."assigned_agent_id" is null;