import { Router } from "express";
import { db } from "@workspace/db";
import { phonesTable, usersTable, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  requireAuth, requireAdmin, requireSuperAdmin, type AuthRequest,
} from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import {
  canAccessPhoneRecord, getManagedAgentIds, isSuperAdmin, isTenantAdmin,
} from "../lib/access.js";

const router = Router();

async function formatPhone(p: typeof phonesTable.$inferSelect) {
  let ownerAdmin = null;
  if (p.ownerAdminId) {
    const [admin] = await db.select().from(usersTable).where(eq(usersTable.id, p.ownerAdminId)).limit(1);
    if (admin) ownerAdmin = { id: admin.id, username: admin.username, name: admin.name, role: admin.role };
  }
  let assignedAgent = null;
  if (p.assignedAgentId) {
    const [agent] = await db.select().from(usersTable).where(eq(usersTable.id, p.assignedAgentId)).limit(1);
    if (agent) assignedAgent = { id: agent.id, username: agent.username, name: agent.name, role: agent.role };
  }
  return {
    id: p.id, number: p.number,
    ownerAdminId: p.ownerAdminId, ownerAdmin,
    assignedAgentId: p.assignedAgentId, assignedAgent,
    createdAt: p.createdAt.toISOString(),
  };
}

async function loadPhone(id: number) {
  const [phone] = await db.select().from(phonesTable).where(eq(phonesTable.id, id)).limit(1);
  return phone;
}

router.get("/phones", requireAuth, async (req: AuthRequest, res) => {
  let phones;
  if (isSuperAdmin(req.user!)) {
    phones = await db.select().from(phonesTable);
  } else if (isTenantAdmin(req.user!)) {
    phones = await db.select().from(phonesTable)
      .where(eq(phonesTable.ownerAdminId, req.user!.id));
  } else {
    phones = await db.select().from(phonesTable)
      .where(eq(phonesTable.assignedAgentId, req.user!.id));
  }
  res.json(await Promise.all(phones.map(formatPhone)));
});

router.post("/phones", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const { number } = req.body;
  if (!number) { res.status(400).json({ error: "number required" }); return; }
  const [phone] = await db.insert(phonesTable).values({ number }).returning();
  await logActivity(req.user!.id, "add_phone", `Added phone number ${number}`);
  res.status(201).json(await formatPhone(phone));
});

router.delete("/phones/:id", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  await db.delete(phonesTable).where(eq(phonesTable.id, id));
  res.status(204).send();
});

// Super admin assigns a number to a tenant admin.
router.post("/phones/:id/assign-admin", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const phone = await loadPhone(id);
  if (!phone) { res.status(404).json({ error: "Not found" }); return; }

  const rawAdminId = req.body.adminId;
  const adminId = rawAdminId == null ? null : Number(rawAdminId);
  if (adminId !== null) {
    const [admin] = await db.select().from(usersTable).where(eq(usersTable.id, adminId)).limit(1);
    if (!admin || admin.role !== "admin") {
      res.status(400).json({ error: "adminId must belong to an admin" }); return;
    }
  }

  const [updated] = await db.update(phonesTable)
    .set({
      ownerAdminId: adminId,
      // Moving a number to another tenant must not leave it with the old agent.
      assignedAgentId: phone.ownerAdminId === adminId ? phone.assignedAgentId : null,
    })
    .where(eq(phonesTable.id, id))
    .returning();
  await logActivity(req.user!.id, "assign_phone_admin", `Assigned phone ${phone.number} to admin ${adminId}`);
  res.json(await formatPhone(updated));
});

// Admin assigns one of their numbers to their own agent; super admin may assign
// a number directly to any agent.
router.post("/phones/:id/assign", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const { agentId } = req.body;
  const phone = await loadPhone(id);
  if (!phone || !(await canAccessPhoneRecord(req.user!, phone))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  const [agent] = await db.select().from(usersTable).where(eq(usersTable.id, Number(agentId))).limit(1);
  if (!agent || agent.role !== "agent") {
    res.status(400).json({ error: "agentId must belong to an agent" }); return;
  }
  if (isTenantAdmin(req.user!)) {
    const ownAgents = await getManagedAgentIds(req.user!);
    if (!ownAgents.includes(agent.id)) {
      res.status(403).json({ error: "You can only assign numbers to your own agents" }); return;
    }
  }

  const [updated] = await db.update(phonesTable)
    .set({
      assignedAgentId: agent.id,
      ownerAdminId: isTenantAdmin(req.user!) ? req.user!.id : agent.parentAdminId,
    })
    .where(eq(phonesTable.id, id))
    .returning();
  await logActivity(req.user!.id, "assign_phone", `Assigned phone ${phone.number} to agent ${agent.id}`);
  res.json(await formatPhone(updated));
});

router.post("/phones/:id/unassign", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const phone = await loadPhone(id);
  if (!phone || !(await canAccessPhoneRecord(req.user!, phone))) {
    res.status(404).json({ error: "Not found" }); return;
  }
  const [updated] = await db.update(phonesTable)
    .set({ assignedAgentId: null })
    .where(eq(phonesTable.id, id))
    .returning();
  res.json(await formatPhone(updated));
});

router.get("/settings/telnyx", requireAuth, requireSuperAdmin, async (req, res) => {
  const [setting] = await db.select().from(settingsTable).where(eq(settingsTable.key, "telnyx_api_key")).limit(1);
  res.json({
    hasApiKey: !!setting?.value,
    webhookUrl: `${req.protocol}://${req.get("host")}/api/webhook/telnyx`,
  });
});

router.post("/phones/sync-telnyx", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const [setting] = await db.select().from(settingsTable).where(eq(settingsTable.key, "telnyx_api_key")).limit(1);
  if (!setting?.value) { res.status(400).json({ error: "Telnyx API key not configured" }); return; }
  try {
    const response = await fetch("https://api.telnyx.com/v2/phone_numbers?page[size]=50", {
      headers: { "Authorization": `Bearer ${setting.value}` }
    });
    const json = await response.json() as {
      data?: { phone_number: string; status: string }[];
      errors?: { detail?: string; title?: string }[];
    };
    if (!response.ok) {
      const detail = json.errors?.map(e => e.detail || e.title).filter(Boolean).join("; ");
      res.status(400).json({
        error: detail || `Telnyx API returned HTTP ${response.status}`,
      });
      return;
    }
    const telnyxNumbers = json.data ?? [];
    let added = 0;
    for (const n of telnyxNumbers) {
      const existing = await db.select().from(phonesTable).where(eq(phonesTable.number, n.phone_number)).limit(1);
      if (!existing[0]) {
        await db.insert(phonesTable).values({ number: n.phone_number });
        added++;
      }
    }
    await logActivity(req.user!.id, "sync_phones", `Synced ${added} new number(s) from Telnyx`);
    res.json({ synced: added, total: telnyxNumbers.length });
  } catch (err) {
    console.error("Telnyx sync error:", err);
    res.status(500).json({ error: "Failed to sync from Telnyx" });
  }
});

router.post("/settings/telnyx", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const { apiKey } = req.body;
  if (!apiKey) { res.status(400).json({ error: "apiKey required" }); return; }
  const existing = await db.select().from(settingsTable).where(eq(settingsTable.key, "telnyx_api_key")).limit(1);
  if (existing[0]) {
    await db.update(settingsTable).set({ value: apiKey, updatedAt: new Date() }).where(eq(settingsTable.key, "telnyx_api_key"));
  } else {
    await db.insert(settingsTable).values({ key: "telnyx_api_key", value: apiKey });
  }
  await logActivity(req.user!.id, "update_telnyx_key", "Updated Telnyx API key");
  res.json({ hasApiKey: true, webhookUrl: `${req.protocol}://${req.get("host")}/api/webhook/telnyx` });
});

export default router;
