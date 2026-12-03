import { Router } from "express";
import { db } from "@workspace/db";
import { phonesTable, usersTable, settingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";

const router = Router();

async function formatPhone(p: typeof phonesTable.$inferSelect) {
  let assignedAgent = null;
  if (p.assignedAgentId) {
    const [agent] = await db.select().from(usersTable).where(eq(usersTable.id, p.assignedAgentId)).limit(1);
    if (agent) assignedAgent = { id: agent.id, username: agent.username, name: agent.name, role: agent.role };
  }
  return { id: p.id, number: p.number, assignedAgentId: p.assignedAgentId, assignedAgent, createdAt: p.createdAt.toISOString() };
}

router.get("/phones", requireAuth, async (req: AuthRequest, res) => {
  const all = await db.select().from(phonesTable);
  // Agents only see numbers assigned to them; admins see every number.
  const visible = req.user!.role === "admin"
    ? all
    : all.filter(p => p.assignedAgentId === req.user!.id);
  res.json(await Promise.all(visible.map(formatPhone)));
});

router.post("/phones", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const { number } = req.body;
  if (!number) { res.status(400).json({ error: "number required" }); return; }
  const [phone] = await db.insert(phonesTable).values({ number }).returning();
  await logActivity(req.user!.id, "add_phone", `Added phone number ${number}`);
  res.status(201).json(await formatPhone(phone));
});

router.delete("/phones/:id", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  await db.delete(phonesTable).where(eq(phonesTable.id, id));
  res.status(204).send();
});

router.post("/phones/:id/assign", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const { agentId } = req.body;
  const [phone] = await db.update(phonesTable).set({ assignedAgentId: agentId }).where(eq(phonesTable.id, id)).returning();
  if (!phone) { res.status(404).json({ error: "Not found" }); return; }
  await logActivity(req.user!.id, "assign_phone", `Assigned phone ${phone.number} to agent ${agentId}`);
  res.json(await formatPhone(phone));
});

router.post("/phones/:id/unassign", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const id = parseInt(req.params.id as string, 10);
  const [phone] = await db.update(phonesTable).set({ assignedAgentId: null }).where(eq(phonesTable.id, id)).returning();
  if (!phone) { res.status(404).json({ error: "Not found" }); return; }
  res.json({ message: "Unassigned" });
});

router.get("/settings/telnyx", requireAuth, async (req, res) => {
  const [setting] = await db.select().from(settingsTable).where(eq(settingsTable.key, "telnyx_api_key")).limit(1);
  res.json({
    hasApiKey: !!setting?.value,
    webhookUrl: `${req.protocol}://${req.get("host")}/api/webhook/telnyx`,
  });
});

router.post("/phones/sync-telnyx", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const [setting] = await db.select().from(settingsTable).where(eq(settingsTable.key, "telnyx_api_key")).limit(1);
  if (!setting?.value) { res.status(400).json({ error: "Telnyx API key not configured" }); return; }
  try {
    const response = await fetch("https://api.telnyx.com/v2/phone_numbers?page[size]=50", {
      headers: { "Authorization": `Bearer ${setting.value}` }
    });
    const json = await response.json() as { data?: { phone_number: string; status: string }[] };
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

router.post("/settings/telnyx", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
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
