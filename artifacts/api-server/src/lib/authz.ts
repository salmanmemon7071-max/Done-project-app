import { db } from "@workspace/db";
import { phonesTable } from "@workspace/db";
import { eq } from "drizzle-orm";

// A conversation belongs to the agent who owns the number it is on (fromNumber).
// Returns true when the given from-number is assigned to the given agent, so
// agents only ever access conversations/messages on their own assigned number.
export async function agentOwnsNumber(agentId: number, fromNumber: string | null): Promise<boolean> {
  if (!fromNumber) return false;
  const [phone] = await db.select().from(phonesTable)
    .where(eq(phonesTable.number, fromNumber)).limit(1);
  return !!phone && phone.assignedAgentId === agentId;
}
