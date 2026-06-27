import { Router } from "express";
import { db } from "@workspace/db";
import { messagesTable, conversationsTable, phonesTable, usersTable, contactsTable, walletsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/auth.js";

const router = Router();

router.get("/dashboard/stats", requireAuth, async (req, res) => {
  const totalSmsSent = await db.select({ count: sql<number>`count(*)` }).from(messagesTable).where(eq(messagesTable.direction, "outbound"));
  const totalSmsReceived = await db.select({ count: sql<number>`count(*)` }).from(messagesTable).where(eq(messagesTable.direction, "inbound"));
  const activeConversations = await db.select({ count: sql<number>`count(*)` }).from(conversationsTable);
  const assignedNumbers = await db.select({ count: sql<number>`count(*)` }).from(phonesTable).where(sql`assigned_agent_id IS NOT NULL`);
  const totalAgents = await db.select({ count: sql<number>`count(*)` }).from(usersTable).where(eq(usersTable.role, "agent"));
  const totalContacts = await db.select({ count: sql<number>`count(*)` }).from(contactsTable);
  const unreadConversations = await db.select({ count: sql<number>`count(*)` }).from(conversationsTable).where(eq(conversationsTable.isRead, false));

  res.json({
    totalSmsSent: Number(totalSmsSent[0].count),
    totalSmsReceived: Number(totalSmsReceived[0].count),
    activeConversations: Number(activeConversations[0].count),
    assignedNumbers: Number(assignedNumbers[0].count),
    totalAgents: Number(totalAgents[0].count),
    totalContacts: Number(totalContacts[0].count),
    unreadConversations: Number(unreadConversations[0].count),
  });
});

router.get("/dashboard/agent-stats", requireAuth, async (req, res) => {
  const agents = await db.select().from(usersTable).where(eq(usersTable.role, "agent"));
  const result = await Promise.all(agents.map(async agent => {
    const sent = await db.select({ count: sql<number>`count(*)` }).from(messagesTable)
      .where(eq(messagesTable.agentId, agent.id));
    const convs = await db.select({ count: sql<number>`count(*)` }).from(conversationsTable)
      .where(eq(conversationsTable.assignedAgentId, agent.id));
    const [wallet] = await db.select().from(walletsTable).where(eq(walletsTable.userId, agent.id)).limit(1);
    return {
      agentId: agent.id,
      agentName: agent.name ?? agent.username,
      smsSent: Number(sent[0].count),
      smsReceived: 0,
      walletBalance: wallet ? parseFloat(wallet.balance) : 0,
      activeConversations: Number(convs[0].count),
    };
  }));
  res.json(result);
});

export default router;
