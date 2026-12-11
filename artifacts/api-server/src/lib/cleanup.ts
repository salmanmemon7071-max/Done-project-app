import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "./logger.js";

// Chats inactive for longer than this are permanently removed (with their messages).
// "Inactive" = time since the last message, falling back to when the chat was created.
const MAX_AGE_HOURS = 120; // 5 days
const SWEEP_INTERVAL_MS = 60 * 60 * 1000; // hourly

export async function deleteOldConversations(): Promise<number> {
  const staleWhere = sql.raw(
    `coalesce(last_message_at, created_at) < now() - interval '${MAX_AGE_HOURS} hours'`,
  );
  // Legacy blank chats (no messages at all) are removed after a short grace
  // period. The grace period avoids racing a first-message request that has
  // inserted the conversation but has not inserted its message yet.
  const blankWhere = sql.raw(
    `created_at < now() - interval '1 hour'
     and not exists (
       select 1 from messages where messages.conversation_id = conversations.id
     )`,
  );
  const deleted = await db.transaction(async (tx) => {
    await tx.execute(sql`
      delete from messages
      where conversation_id in (select id from conversations where ${staleWhere})
    `);
    const stale = await tx.execute(sql`
      delete from conversations where ${staleWhere} returning id
    `);
    const blank = await tx.execute(sql`
      delete from conversations where ${blankWhere} returning id
    `);
    return {
      stale: (stale.rows as unknown[]).length,
      blank: (blank.rows as unknown[]).length,
    };
  });
  const total = deleted.stale + deleted.blank;
  if (total > 0) {
    logger.info(
      { deleted: total, stale: deleted.stale, blank: deleted.blank },
      "Auto-deleted inactive chats and blank conversations",
    );
  }
  return total;
}

export function startCleanupJob(): void {
  deleteOldConversations().catch((e) => logger.error(e, "Cleanup run failed"));
  setInterval(() => {
    deleteOldConversations().catch((e) => logger.error(e, "Cleanup run failed"));
  }, SWEEP_INTERVAL_MS);
}
