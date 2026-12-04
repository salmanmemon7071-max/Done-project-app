import { Router } from "express";
import { db } from "@workspace/db";
import { messagesTable, conversationsTable, phonesTable, usersTable, contactsTable, walletsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";

const router = Router();

router.get("/dashboard/stats", requireAuth, async (req: AuthRequest, res) => {
  const totalSmsSent = await db.select({ count: sql<number>`count(*)` }).from(messagesTable).where(eq(messagesTable.direction, "outbound"));
  const totalSmsReceived = await db.select({ count: sql<number>`count(*)` }).from(messagesTable).where(eq(messagesTable.direction, "inbound"));
  const activeConversations = await db.select({ count: sql<number>`count(*)` }).from(conversationsTable);
  const assignedNumbers = await db.select({ count: sql<number>`count(*)` }).from(phonesTable).where(sql`assigned_agent_id IS NOT NULL`);
  const totalAgents = await db.select({ count: sql<number>`count(*)` }).from(usersTable).where(eq(usersTable.role, "agent"));
  const totalContacts = req.user!.role === "admin"
    ? await db.select({ count: sql<number>`count(*)` }).from(contactsTable)
    : await db.select({ count: sql<number>`count(*)` }).from(contactsTable)
        .where(eq(contactsTable.ownerAgentId, req.user!.id));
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

  // SMS are counted PART-WISE (billing units): a long SMS billed as N parts counts as N.
  // Source of truth is wallet_transactions (what was actually charged), so the count matches
  // the money deducted. Parts are parsed from the note "(N part…)"; older notes without a
  // part count default to 1. MMS is billed flat and excluded from these SMS counts.
  const partsExpr = `case when wt.note like 'SMS %' then coalesce((substring(wt.note from '\\((\\d+) part'))::int, 1) else 0 end`;
  const smsCounts = await db.execute(sql.raw(`
    with tx as (
      select
        w.user_id as agent_id,
        (wt.created_at at time zone 'UTC') as created_utc,
        ${partsExpr} as parts,
        (wt.note like 'SMS sent%') as is_sent,
        (wt.note like 'SMS received%') as is_recv
      from wallet_transactions wt
      join wallets w on w.id = wt.wallet_id
      where wt.type = 'sms_usage'
    )
    select agent_id,
      coalesce(sum(parts) filter (where is_sent), 0)::int as sent_total,
      coalesce(sum(parts) filter (where is_sent and created_utc >= ${dailyBoundary}), 0)::int as sent_daily,
      coalesce(sum(parts) filter (where is_sent and created_utc >= ${weeklyBoundary}), 0)::int as sent_weekly,
      coalesce(sum(parts) filter (where is_recv), 0)::int as recv_total,
      coalesce(sum(parts) filter (where is_recv and created_utc >= ${dailyBoundary}), 0)::int as recv_daily,
      coalesce(sum(parts) filter (where is_recv and created_utc >= ${weeklyBoundary}), 0)::int as recv_weekly
    from tx
    group by agent_id
  `));
  const convCounts = await db.execute(sql.raw(`
    select assigned_agent_id as agent_id, count(*)::int as n
    from conversations
    where assigned_agent_id is not null
    group by assigned_agent_id
  `));
  const wallets = await db.select().from(walletsTable);

  const smsMap = new Map<number, {
    sentTotal: number; sentDaily: number; sentWeekly: number;
    recvTotal: number; recvDaily: number; recvWeekly: number;
  }>();
  for (const r of (smsCounts.rows as any[]) ?? []) {
    smsMap.set(Number(r.agent_id), {
      sentTotal: Number(r.sent_total), sentDaily: Number(r.sent_daily), sentWeekly: Number(r.sent_weekly),
      recvTotal: Number(r.recv_total), recvDaily: Number(r.recv_daily), recvWeekly: Number(r.recv_weekly),
    });
  }
  const convMap = new Map<number, number>();
  for (const r of (convCounts.rows as any[]) ?? []) convMap.set(Number(r.agent_id), Number(r.n));
  const walletMap = new Map<number, number>();
  for (const w of wallets) walletMap.set(w.userId, parseFloat(w.balance));

  const result = agents.map(agent => {
    const m = smsMap.get(agent.id);
    return {
      agentId: agent.id,
      agentName: (agent.name && agent.name.trim()) ? agent.name : agent.username,
      smsSent: m ? m.sentTotal : 0,
      dailySmsSent: m ? m.sentDaily : 0,
      weeklySmsSent: m ? m.sentWeekly : 0,
      smsReceived: m ? m.recvTotal : 0,
      dailySmsReceived: m ? m.recvDaily : 0,
      weeklySmsReceived: m ? m.recvWeekly : 0,
      walletBalance: walletMap.get(agent.id) ?? 0,
      activeConversations: convMap.get(agent.id) ?? 0,
    };
  });
  res.json(result);
});

export default router;
