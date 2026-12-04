import { and, eq, inArray, type SQL } from "drizzle-orm";
import {
  contactsTable, conversationsTable, db, phonesTable, usersTable,
} from "@workspace/db";

export interface Actor {
  id: number;
  username: string;
  role: string;
}

export function isSuperAdmin(user: Pick<Actor, "role">): boolean {
  return user.role === "super_admin";
}

export function isTenantAdmin(user: Pick<Actor, "role">): boolean {
  return user.role === "admin";
}

export function isManager(user: Pick<Actor, "role">): boolean {
  return isSuperAdmin(user) || isTenantAdmin(user);
}

export async function getManagedAgentIds(actor: Actor): Promise<number[]> {
  if (!isTenantAdmin(actor)) return [];
  const rows = await db.select({ id: usersTable.id }).from(usersTable)
    .where(and(eq(usersTable.role, "agent"), eq(usersTable.parentAdminId, actor.id)));
  return rows.map(r => r.id);
}

/** User ids whose records this actor may see. `null` means all users. */
export async function getScopedUserIds(actor: Actor): Promise<number[] | null> {
  if (isSuperAdmin(actor)) return null;
  if (isTenantAdmin(actor)) return [actor.id, ...(await getManagedAgentIds(actor))];
  return [actor.id];
}

/** Contact-owner ids visible to this actor. `null` means every owner. */
export async function getScopedContactOwnerIds(actor: Actor): Promise<number[] | null> {
  if (isSuperAdmin(actor)) return null;
  if (isTenantAdmin(actor)) return [actor.id, ...(await getManagedAgentIds(actor))];
  return [actor.id];
}

export async function canAccessUserRecord(
  actor: Actor,
  target: typeof usersTable.$inferSelect,
): Promise<boolean> {
  if (isSuperAdmin(actor)) return true;
  if (isTenantAdmin(actor)) {
    return target.id === actor.id
      || (target.role === "agent" && target.parentAdminId === actor.id);
  }
  return target.id === actor.id;
}

export async function canAccessContactRecord(
  actor: Actor,
  contact: typeof contactsTable.$inferSelect,
): Promise<boolean> {
  if (isSuperAdmin(actor)) return true;
  if (!isTenantAdmin(actor)) return contact.ownerAgentId === actor.id;
  if (contact.ownerAgentId === actor.id) return true;
  if (!contact.ownerAgentId) return false;
  const [owner] = await db.select({ role: usersTable.role, parentAdminId: usersTable.parentAdminId })
    .from(usersTable)
    .where(eq(usersTable.id, contact.ownerAgentId))
    .limit(1);
  return owner?.role === "agent" && owner.parentAdminId === actor.id;
}

export async function canAccessPhoneRecord(
  actor: Actor,
  phone: typeof phonesTable.$inferSelect,
): Promise<boolean> {
  if (isSuperAdmin(actor)) return true;
  if (isTenantAdmin(actor)) return phone.ownerAdminId === actor.id;
  return phone.assignedAgentId === actor.id;
}

/**
 * SQL condition limiting conversations to the actor's tenant.
 *
 * Conversations are owned by their assigned user, NOT by whichever phone
 * number they happen to use. This keeps an admin/agent's history isolated when
 * a number is later reallocated, and lets an agent reopen the same customer
 * conversation even after switching between their assigned sender numbers.
 */
export async function conversationScope(actor: Actor): Promise<SQL | undefined> {
  if (isSuperAdmin(actor)) return undefined;

  if (isTenantAdmin(actor)) {
    const agentIds = await getManagedAgentIds(actor);
    return inArray(conversationsTable.assignedAgentId, [actor.id, ...agentIds]);
  }

  return eq(conversationsTable.assignedAgentId, actor.id);
}

export async function canAccessConversation(
  actor: Actor,
  conversation: typeof conversationsTable.$inferSelect,
): Promise<boolean> {
  const scope = await conversationScope(actor);
  if (!scope) return true;
  const [row] = await db.select({ id: conversationsTable.id }).from(conversationsTable)
    .where(and(eq(conversationsTable.id, conversation.id), scope))
    .limit(1);
  return !!row;
}