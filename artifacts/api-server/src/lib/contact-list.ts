import { and, eq, isNull } from "drizzle-orm";
import { contactsTable, db } from "@workspace/db";

type Contact = typeof contactsTable.$inferSelect;

/** SQL condition selecting the contact belonging to one agent's list. */
export function contactOwnerCondition(ownerAgentId: number | null) {
  return ownerAgentId === null
    ? isNull(contactsTable.ownerAgentId)
    : eq(contactsTable.ownerAgentId, ownerAgentId);
}

export async function findContactForOwner(
  phone: string,
  ownerAgentId: number | null,
): Promise<Contact | undefined> {
  const [contact] = await db.select().from(contactsTable)
    .where(and(eq(contactsTable.phone, phone), contactOwnerCondition(ownerAgentId)))
    .limit(1);
  return contact;
}

export async function findOrCreateContactForOwner(
  phone: string,
  ownerAgentId: number | null,
): Promise<Contact> {
  const existing = await findContactForOwner(phone, ownerAgentId);
  if (existing) return existing;

  try {
    const [contact] = await db.insert(contactsTable)
      .values({ phone, ownerAgentId })
      .returning();
    return contact;
  } catch (err) {
    // A concurrent webhook/request may have created it first.
    if ((err as { code?: string }).code === "23505") {
      const raced = await findContactForOwner(phone, ownerAgentId);
      if (raced) return raced;
    }
    throw err;
  }
}