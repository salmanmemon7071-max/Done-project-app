import { db } from "@workspace/db";
import { conversationsTable, phonesTable } from "@workspace/db";
import { and, desc, eq } from "drizzle-orm";
import { isSuperAdmin, isTenantAdmin, type Actor } from "./access.js";
import { HttpError } from "./http-error.js";

export interface ConversationTarget {
  contactPhone: string;
  resolvedFromNumber: string | null;
  contactOwnerId: number | null;
  conversationAssignee: number;
}

/**
 * Resolve which sender number and user own a chat before any row is created.
 * This is shared by the "open chat" (draft) and "send first message" paths so
 * both use exactly the same tenant/number rules.
 */
export async function resolveConversationTarget(
  user: Actor,
  contactPhone: string | undefined,
  fromNumber: string | undefined,
): Promise<ConversationTarget> {
  if (!contactPhone) throw new HttpError(400, "contactPhone required");
  if (!/^\+[1-9]\d{9,14}$/.test(contactPhone)) {
    throw new HttpError(
      400,
      `Invalid phone number "${contactPhone}". US/Canada: +1XXXXXXXXXX (11 digits). Pakistan: +92XXXXXXXXXX`,
    );
  }

  let resolvedFromNumber = fromNumber || null;
  if (resolvedFromNumber) {
    const [phone] = await db.select().from(phonesTable)
      .where(eq(phonesTable.number, resolvedFromNumber)).limit(1);
    if (!phone) throw new HttpError(400, "Phone number not found");
    if (user.role === "agent" && phone.assignedAgentId !== user.id) {
      throw new HttpError(403, "You are not allowed to use this number.");
    }
    if (isTenantAdmin(user) && phone.ownerAdminId !== user.id) {
      throw new HttpError(403, "You are not allowed to use this number.");
    }
  } else if (user.role === "agent") {
    const agentPhone = await db.select().from(phonesTable)
      .where(eq(phonesTable.assignedAgentId, user.id)).limit(1);
    if (agentPhone[0]) {
      resolvedFromNumber = agentPhone[0].number;
    } else {
      throw new HttpError(400, "You do not have a phone number assigned. Contact an admin.");
    }
  } else if (isTenantAdmin(user)) {
    const adminPhone = await db.select().from(phonesTable)
      .where(eq(phonesTable.ownerAdminId, user.id)).limit(1);
    if (adminPhone[0]) {
      resolvedFromNumber = adminPhone[0].number;
    } else {
      throw new HttpError(400, "No phone number is assigned to your admin account.");
    }
  } else {
    const anyPhone = await db.select().from(phonesTable).limit(1);
    if (anyPhone[0]) resolvedFromNumber = anyPhone[0].number;
  }

  // Resolve the contact owner for this chat and the user who should own the
  // conversation/billing when the number is assigned to an agent.
  let contactOwnerId: number | null = null;
  let conversationAssignee = user.id;
  if (resolvedFromNumber) {
    const [phoneRow] = await db.select({
      assignedAgentId: phonesTable.assignedAgentId,
      ownerAdminId: phonesTable.ownerAdminId,
    }).from(phonesTable).where(eq(phonesTable.number, resolvedFromNumber)).limit(1);
    if (phoneRow?.assignedAgentId) {
      contactOwnerId = phoneRow.assignedAgentId;
      conversationAssignee = phoneRow.assignedAgentId;
    } else if (isTenantAdmin(user)) {
      contactOwnerId = user.id;
    } else if (isSuperAdmin(user)) {
      contactOwnerId = phoneRow?.ownerAdminId ?? null;
      if (phoneRow?.ownerAdminId) conversationAssignee = phoneRow.ownerAdminId;
    } else {
      contactOwnerId = user.id;
    }
  } else if (isTenantAdmin(user)) {
    contactOwnerId = user.id;
  } else if (user.role === "agent") {
    contactOwnerId = user.id;
  }

  return { contactPhone, resolvedFromNumber, contactOwnerId, conversationAssignee };
}

/** Find the one conversation this user may reopen for this customer. */
export async function findExistingConversation(
  contactPhone: string,
  conversationAssignee: number,
  resolvedFromNumber: string | null,
) {
  const existingChats = await db.select().from(conversationsTable)
    .where(and(
      eq(conversationsTable.contactPhone, contactPhone),
      eq(conversationsTable.assignedAgentId, conversationAssignee),
    ))
    .orderBy(desc(conversationsTable.lastMessageAt), desc(conversationsTable.createdAt));
  if (existingChats.length === 0) return undefined;
  return existingChats.find(c => c.fromNumber === resolvedFromNumber) ?? existingChats[0];
}