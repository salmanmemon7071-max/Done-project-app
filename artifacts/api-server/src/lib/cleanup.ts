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
  const deleted = await db.transaction(async (tx) => {
    await tx.execute(sql`
      delete from messages
      where conversation_id in (select id from conversations where ${staleWhere})
    `);
    const res = await tx.execute(sql`
      delete from conversations where ${staleWhere} returning id
    `);
    return (res.rows as unknown[]).length;
  });
  if (deleted > 0) logger.info({ deleted }, "Auto-deleted chats inactive for more than 5 days");
  return deleted;
}

export function startCleanupJob(): void {
  deleteOldConversations().catch((e) => logger.error(e, "Cleanup run failed"));
  setInterval(() => {
    deleteOldConversations().catch((e) => logger.error(e, "Cleanup run failed"));
  }, SWEEP_INTERVAL_MS);
}
