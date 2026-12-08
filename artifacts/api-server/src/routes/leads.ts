import { Router } from "express";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import {
  contactsTable, db, leadsTable, leadScrapeRunsTable, usersTable,
} from "@workspace/db";
import { requireAuth, requireSuperAdmin, type AuthRequest } from "../middlewares/auth.js";
import { getManagedAgentIds, isSuperAdmin, isTenantAdmin } from "../lib/access.js";
import { contactOwnerCondition } from "../lib/contact-list.js";
import { logActivity } from "../lib/log.js";
import {
  getLatestLeadScrapeRun, getLeadScraperConfig, saveLeadScraperConfig,
  scrapeAutoTraderLeads,
} from "../lib/leads-scraper.js";

const router = Router();

type LeadRow = typeof leadsTable.$inferSelect;

function formatLead(
  lead: LeadRow,
  agent?: { id: number; username: string; name: string | null } | null,
) {
  return {
    id: lead.id,
    source: lead.source,
    externalId: lead.externalId,
    sourceUrl: lead.sourceUrl,
    phone: lead.phone,
    carName: lead.carName,
    price: lead.price,
    priceFormatted: lead.priceFormatted,
    location: lead.location,
    imageUrl: lead.imageUrl,
    sellerType: lead.sellerType,
    status: lead.status,
    claimedByAgentId: lead.claimedByAgentId,
    claimedByAgent: agent ?? null,
    claimedAt: lead.claimedAt?.toISOString() ?? null,
    contactId: lead.contactId,
    createdAt: lead.createdAt.toISOString(),
  };
}

async function visibleClaimedAgentIds(actor: AuthRequest["user"]): Promise<number[] | null> {
  if (!actor || isSuperAdmin(actor)) return null;
  if (isTenantAdmin(actor)) return [actor.id, ...(await getManagedAgentIds(actor))];
  return [actor.id];
}

router.get("/leads", requireAuth, async (req: AuthRequest, res) => {
  const actor = req.user!;
  const view = req.query.view === "claimed" || req.query.view === "all"
    ? req.query.view
    : "available";
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const conditions = [];

  if (view === "available") {
    conditions.push(eq(leadsTable.status, "available"));
  } else {
    const scopedAgentIds = await visibleClaimedAgentIds(actor);
    const claimedScope = scopedAgentIds === null
      ? eq(leadsTable.status, "claimed")
      : and(
          eq(leadsTable.status, "claimed"),
          inArray(leadsTable.claimedByAgentId, scopedAgentIds),
        );
    conditions.push(view === "all"
      ? or(eq(leadsTable.status, "available"), claimedScope)
      : claimedScope);
  }

  if (search) {
    const pattern = `%${search}%`;
    conditions.push(or(
      ilike(leadsTable.carName, pattern),
      ilike(leadsTable.phone, pattern),
      ilike(leadsTable.location, pattern),
    ));
  }

  const rows = await db.select({
    lead: leadsTable,
    agentId: usersTable.id,
    agentUsername: usersTable.username,
    agentName: usersTable.name,
  }).from(leadsTable)
    .leftJoin(usersTable, eq(usersTable.id, leadsTable.claimedByAgentId))
    .where(and(...conditions))
    .orderBy(desc(leadsTable.createdAt))
    .limit(300);

  res.json(rows.map(row => formatLead(
    row.lead,
    row.agentId
      ? { id: row.agentId, username: row.agentUsername!, name: row.agentName }
      : null,
  )));
});

router.get("/leads/stats", requireAuth, async (req: AuthRequest, res) => {
  const actor = req.user!;
  const [availableRow] = await db.select({ count: sql<number>`count(*)::int` })
    .from(leadsTable).where(eq(leadsTable.status, "available"));

  let claimedWhere;
  if (isSuperAdmin(actor)) {
    claimedWhere = eq(leadsTable.status, "claimed");
  } else {
    const ids = await visibleClaimedAgentIds(actor);
    claimedWhere = and(
      eq(leadsTable.status, "claimed"),
      inArray(leadsTable.claimedByAgentId, ids ?? []),
    );
  }
  const [claimedRow] = await db.select({ count: sql<number>`count(*)::int` })
    .from(leadsTable).where(claimedWhere);

  res.json({
    available: availableRow?.count ?? 0,
    claimed: claimedRow?.count ?? 0,
  });
});

router.post("/leads/:id/claim", requireAuth, async (req: AuthRequest, res) => {
  const actor = req.user!;
  if (actor.role !== "agent") {
    res.status(403).json({ error: "Only agents can claim leads" });
    return;
  }
  const leadId = Number(req.params.id);
  if (!Number.isInteger(leadId) || leadId <= 0) {
    res.status(400).json({ error: "Invalid lead id" });
    return;
  }

  const createContact = req.body?.createContact !== false;

  const result = await db.transaction(async (tx) => {
    // Conditional UPDATE is the lock: only one agent can change an available
    // lead to claimed, even if two agents click at exactly the same time.
    const [claimed] = await tx.update(leadsTable).set({
      status: "claimed",
      claimedByAgentId: actor.id,
      claimedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(
      eq(leadsTable.id, leadId),
      eq(leadsTable.status, "available"),
    )).returning();

    if (!claimed) {
      const [existing] = await tx.select().from(leadsTable)
        .where(eq(leadsTable.id, leadId)).limit(1);
      if (existing?.claimedByAgentId === actor.id) {
        return { kind: "already" as const, lead: existing, contactId: existing.contactId };
      }
      return { kind: "unavailable" as const };
    }

    let contactId: number | null = null;
    if (createContact) {
      const ownerCondition = contactOwnerCondition(actor.id);
      let [contact] = await tx.select().from(contactsTable).where(and(
        eq(contactsTable.phone, claimed.phone),
        ownerCondition,
      )).limit(1);

      if (!contact) {
        [contact] = await tx.insert(contactsTable).values({
          name: claimed.carName,
          phone: claimed.phone,
          ownerAgentId: actor.id,
        }).returning();
      } else if (!contact.name) {
        [contact] = await tx.update(contactsTable).set({ name: claimed.carName })
          .where(eq(contactsTable.id, contact.id)).returning();
      }
      contactId = contact.id;
    }

    const [updated] = await tx.update(leadsTable).set({
      contactId,
      updatedAt: new Date(),
    }).where(eq(leadsTable.id, claimed.id)).returning();

    return { kind: "claimed" as const, lead: updated, contactId };
  });

  if (result.kind === "unavailable") {
    res.status(409).json({ error: "This lead has already been claimed by another agent" });
    return;
  }

  const [agent] = await db.select({
    id: usersTable.id, username: usersTable.username, name: usersTable.name,
  }).from(usersTable).where(eq(usersTable.id, actor.id)).limit(1);

  if (result.kind === "claimed") {
    await logActivity(
      actor.id,
      "claim_lead",
      `Claimed AutoTrader lead ${result.lead.phone} (${result.lead.carName})`,
    );
  }

  res.json({
    alreadyClaimed: result.kind === "already",
    contactId: result.contactId ?? null,
    lead: formatLead(result.lead, agent ?? null),
  });
});

router.get("/leads/scraper", requireAuth, requireSuperAdmin, async (_req, res) => {
  const config = await getLeadScraperConfig();
  const lastRun = await getLatestLeadScrapeRun();
  const [totals] = await db.select({
    total: sql<number>`count(*)::int`,
    available: sql<number>`count(*) filter (where ${leadsTable.status} = 'available')::int`,
    claimed: sql<number>`count(*) filter (where ${leadsTable.status} = 'claimed')::int`,
  }).from(leadsTable);
  res.json({
    ...config,
    totals: totals ?? { total: 0, available: 0, claimed: 0 },
    lastRun: lastRun ? {
      ...lastRun,
      startedAt: lastRun.startedAt.toISOString(),
      finishedAt: lastRun.finishedAt?.toISOString() ?? null,
    } : null,
  });
});

router.post("/leads/scraper", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  try {
    const config = await saveLeadScraperConfig({
      url: typeof req.body?.url === "string" ? req.body.url : undefined,
      pages: req.body?.pages,
      enabled: typeof req.body?.enabled === "boolean" ? req.body.enabled : undefined,
    });
    await logActivity(req.user!.id, "update_lead_scraper", "Updated AutoTrader lead scraper settings");
    res.json(config);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Invalid settings" });
  }
});

router.post("/leads/scrape", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const result = await scrapeAutoTraderLeads({ triggeredBy: "manual" });
  await logActivity(
    req.user!.id,
    "run_lead_scraper",
    `AutoTrader scrape: ${result.inserted} new, ${result.duplicates} duplicates, ${result.skippedNoPhone} without phone`,
  );
  // Keep the result in the body even on failure so the UI can show AutoTrader's
  // actual error rather than only a generic HTTP failure.
  res.json(result);
});

router.get("/leads/scrape-runs", requireAuth, requireSuperAdmin, async (_req, res) => {
  const runs = await db.select().from(leadScrapeRunsTable)
    .orderBy(desc(leadScrapeRunsTable.startedAt)).limit(10);
  res.json(runs.map(run => ({
    ...run,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
  })));
});

router.delete("/leads/:id", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const leadId = Number(req.params.id);
  if (!Number.isInteger(leadId) || leadId <= 0) {
    res.status(400).json({ error: "Invalid lead id" });
    return;
  }
  await db.delete(leadsTable).where(eq(leadsTable.id, leadId));
  await logActivity(req.user!.id, "delete_lead", `Deleted lead ID ${leadId}`);
  res.status(204).send();
});

export default router;