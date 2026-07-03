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
  // Daily/weekly performance resets at 4:00 AM Pakistan time (Asia/Karachi).
  const TZ = "Asia/Karachi";
  const dailyBoundary = `(
    date_trunc('day', now() at time zone '${TZ}') + interval '4 hours'
    - (case when (now() at time zone '${TZ}') < (date_trunc('day', now() at time zone '${TZ}') + interval '4 hours') then interval '1 day' else interval '0 day' end)
  ) at time zone '${TZ}'`;
  const weeklyBoundary = `(
    date_trunc('week', now() at time zone '${TZ}') + interval '4 hours'
    - (case when (now() at time zone '${TZ}') < (date_trunc('week', now() at time zone '${TZ}') + interval '4 hours') then interval '7 days' else interval '0 day' end)
  ) at time zone '${TZ}'`;

  const agents = await db.select().from(usersTable).where(eq(usersTable.role, "agent"));

  const msgCounts = await db.execute(sql.raw(`
    select agent_id,
      count(*) filter (where direction = 'outbound')::int as total,
      count(*) filter (where direction = 'outbound' and (created_at at time zone 'UTC') >= ${dailyBoundary})::int as daily,
      count(*) filter (where direction = 'outbound' and (created_at at time zone 'UTC') >= ${weeklyBoundary})::int as weekly
    from messages
    where agent_id is not null
    group by agent_id
  `));
  const convCounts = await db.execute(sql.raw(`
    select assigned_agent_id as agent_id, count(*)::int as n
    from conversations
    where assigned_agent_id is not null
    group by assigned_agent_id
  `));
  const wallets = await db.select().from(walletsTable);

  const msgMap = new Map<number, { total: number; daily: number; weekly: number }>();
  for (const r of (msgCounts.rows as any[]) ?? []) {
    msgMap.set(Number(r.agent_id), { total: Number(r.total), daily: Number(r.daily), weekly: Number(r.weekly) });
  }
  const convMap = new Map<number, number>();
  for (const r of (convCounts.rows as any[]) ?? []) convMap.set(Number(r.agent_id), Number(r.n));
  const walletMap = new Map<number, number>();
  for (const w of wallets) walletMap.set(w.userId, parseFloat(w.balance));

  const result = agents.map(agent => {
    const m = msgMap.get(agent.id);
    return {
      agentId: agent.id,
      agentName: (agent.name && agent.name.trim()) ? agent.name : agent.username,
      smsSent: m ? m.total : 0,
      dailySmsSent: m ? m.daily : 0,
      weeklySmsSent: m ? m.weekly : 0,
      smsReceived: 0,
      walletBalance: walletMap.get(agent.id) ?? 0,
      activeConversations: convMap.get(agent.id) ?? 0,
    };
  });
  res.json(result);
});

export default router;
