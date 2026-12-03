import { Router } from "express";
import { db } from "@workspace/db";
import { walletsTable, walletTransactionsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth, requireAdmin, type AuthRequest } from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";

const router = Router();

function formatWallet(w: typeof walletsTable.$inferSelect) {
  return {
    id: w.id, userId: w.userId, balance: parseFloat(w.balance),
    totalSmsUsage: parseFloat(w.totalSmsUsage), totalVoipMinutes: parseFloat(w.totalVoipMinutes),
    totalSpent: parseFloat(w.totalSpent), createdAt: w.createdAt.toISOString(),
  };
}

router.get("/wallets/:userId", requireAuth, async (req: AuthRequest, res) => {
  const userId = parseInt(req.params.userId as string, 10);
  if (req.user!.role !== "admin" && req.user!.id !== userId) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const [wallet] = await db.select().from(walletsTable).where(eq(walletsTable.userId, userId)).limit(1);
  if (!wallet) { res.status(404).json({ error: "Wallet not found" }); return; }
  res.json(formatWallet(wallet));
});

router.post("/wallets/:userId/recharge", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const userId = parseInt(req.params.userId as string, 10);
  const { amount, note } = req.body;
  const [wallet] = await db.select().from(walletsTable).where(eq(walletsTable.userId, userId)).limit(1);
  if (!wallet) { res.status(404).json({ error: "Wallet not found" }); return; }
  const amt = parseFloat(amount);
  if (isNaN(amt) || amt <= 0) { res.status(400).json({ error: "Invalid amount" }); return; }
  const newBalance = Math.min(500, parseFloat(wallet.balance) + amt);
  const [updated] = await db.update(walletsTable).set({ balance: String(newBalance) })
    .where(eq(walletsTable.id, wallet.id)).returning();
  await db.insert(walletTransactionsTable).values({
    walletId: wallet.id, type: "recharge", amount: String(amt),
    balanceBefore: wallet.balance, balanceAfter: String(newBalance),
    note: note || "Admin recharge", adminId: req.user!.id,
  });
  await logActivity(req.user!.id, "wallet_recharge", `Recharged wallet for user ${userId} by $${amt}`);
  res.json(formatWallet(updated));
});

router.post("/wallets/:userId/deduct", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const userId = parseInt(req.params.userId as string, 10);
  const { amount, note } = req.body;
  const [wallet] = await db.select().from(walletsTable).where(eq(walletsTable.userId, userId)).limit(1);
  if (!wallet) { res.status(404).json({ error: "Wallet not found" }); return; }
  const amt = parseFloat(amount);
  if (isNaN(amt) || amt <= 0) { res.status(400).json({ error: "Invalid amount" }); return; }
  const newBalance = Math.max(0, parseFloat(wallet.balance) - amt);
  const [updated] = await db.update(walletsTable).set({ balance: String(newBalance) })
    .where(eq(walletsTable.id, wallet.id)).returning();
  await db.insert(walletTransactionsTable).values({
    walletId: wallet.id, type: "deduction", amount: String(amt),
    balanceBefore: wallet.balance, balanceAfter: String(newBalance),
    note: note || "Admin deduction", adminId: req.user!.id,
  });
  await logActivity(req.user!.id, "wallet_deduct", `Deducted $${amt} from user ${userId} wallet`);
  res.json(formatWallet(updated));
});

router.get("/wallets/:userId/transactions", requireAuth, async (req: AuthRequest, res) => {
  const userId = parseInt(req.params.userId as string, 10);
  if (req.user!.role !== "admin" && req.user!.id !== userId) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const [wallet] = await db.select().from(walletsTable).where(eq(walletsTable.userId, userId)).limit(1);
  if (!wallet) { res.json([]); return; }
  const txns = await db.select().from(walletTransactionsTable)
    .where(eq(walletTransactionsTable.walletId, wallet.id))
    .orderBy(desc(walletTransactionsTable.createdAt));

  // Agents only see admin deposits (recharge) with minimal fields —
  // deductions, usage, notes and balances are never exposed to agents.
  if (req.user!.role !== "admin") {
    res.json(
      txns
        .filter(t => t.type === "recharge")
        .map(t => ({
          id: t.id, type: t.type, amount: parseFloat(t.amount),
          createdAt: t.createdAt.toISOString(),
        }))
    );
    return;
  }

  res.json(txns.map(t => ({
    id: t.id, walletId: t.walletId, type: t.type, amount: parseFloat(t.amount),
    balanceBefore: parseFloat(t.balanceBefore), balanceAfter: parseFloat(t.balanceAfter),
    note: t.note, adminId: t.adminId, createdAt: t.createdAt.toISOString(),
  })));
});

export default router;
