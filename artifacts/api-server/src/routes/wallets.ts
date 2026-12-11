import { Router } from "express";
import { db } from "@workspace/db";
import { usersTable, walletsTable, walletTransactionsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import {
  requireAuth, requireSuperAdmin, type AuthRequest,
} from "../middlewares/auth.js";
import { logActivity } from "../lib/log.js";
import {
  canAccessUserRecord, isManager, isSuperAdmin, isTenantAdmin,
} from "../lib/access.js";

const router = Router();

function formatWallet(w: typeof walletsTable.$inferSelect, unlimited = false) {
  return {
    id: w.id, userId: w.userId, balance: parseFloat(w.balance),
    totalSmsUsage: parseFloat(w.totalSmsUsage), totalVoipMinutes: parseFloat(w.totalVoipMinutes),
    totalSpent: parseFloat(w.totalSpent), createdAt: w.createdAt.toISOString(),
    unlimited,
  };
}

async function loadUser(id: number) {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
  return user;
}

async function loadWallet(userId: number) {
  const [wallet] = await db.select().from(walletsTable)
    .where(eq(walletsTable.userId, userId)).limit(1);
  if (wallet) return wallet;
  const [created] = await db.insert(walletsTable).values({ userId, balance: "0" }).returning();
  return created;
}

router.get("/wallets/:userId", requireAuth, async (req: AuthRequest, res) => {
  const userId = parseInt(req.params.userId as string, 10);
  const target = await loadUser(userId);
  if (!target || !(await canAccessUserRecord(req.user!, target))) {
    res.status(404).json({ error: "Wallet not found" }); return;
  }
  const wallet = await loadWallet(userId);
  res.json(formatWallet(wallet, target.role === "super_admin"));
});

router.get("/wallets/:userId/transactions", requireAuth, async (req: AuthRequest, res) => {
  const userId = parseInt(req.params.userId as string, 10);
  const target = await loadUser(userId);
  if (!target || !(await canAccessUserRecord(req.user!, target))) {
    res.status(404).json({ error: "Wallet not found" }); return;
  }
  const [wallet] = await db.select().from(walletsTable)
    .where(eq(walletsTable.userId, userId)).limit(1);
  if (!wallet) { res.json([]); return; }
  const txns = await db.select().from(walletTransactionsTable)
    .where(eq(walletTransactionsTable.walletId, wallet.id))
    .orderBy(desc(walletTransactionsTable.createdAt));

  // Agents see their own credits, transfers and manual deductions.
  // Automatic SMS usage charges stay hidden from their wallet history.
  // Notes, running balances and admin metadata remain private.
  if (req.user!.role === "agent") {
    res.json(
      txns
        .filter(t => t.type !== "sms_usage")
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

// Super-admin-only direct recharge (mint). Tenant admins fund agents via transfer.
router.post("/wallets/:userId/recharge", requireAuth, requireSuperAdmin, async (req: AuthRequest, res) => {
  const userId = parseInt(req.params.userId as string, 10);
  const target = await loadUser(userId);
  if (!target) { res.status(404).json({ error: "Wallet not found" }); return; }
  const { amount, note } = req.body;
  const amt = parseFloat(amount);
  if (isNaN(amt) || amt <= 0) { res.status(400).json({ error: "Invalid amount" }); return; }
  const wallet = await loadWallet(userId);
  if (target.role === "super_admin") {
    res.json(formatWallet(wallet, true));
    return;
  }
  const newBalance = parseFloat(wallet.balance) + amt;
  const [updated] = await db.update(walletsTable).set({ balance: String(newBalance) })
    .where(eq(walletsTable.id, wallet.id)).returning();
  await db.insert(walletTransactionsTable).values({
    walletId: wallet.id, type: "recharge", amount: String(amt),
    balanceBefore: wallet.balance, balanceAfter: String(newBalance),
    note: note || "Super admin recharge", adminId: req.user!.id,
  });
  await logActivity(req.user!.id, "wallet_recharge", `Recharged wallet for user ${userId} by $${amt}`);
  res.json(formatWallet(updated));
});

// Super Admin can directly deduct any non-Super-Admin wallet. Tenant Admins
// can take funds back from their own agents; that amount is credited to the
// admin's wallet (a reverse transfer), so money is never created/destroyed.
router.post("/wallets/:userId/deduct", requireAuth, async (req: AuthRequest, res) => {
  const userId = parseInt(req.params.userId as string, 10);
  const target = await loadUser(userId);
  if (!target) { res.status(404).json({ error: "Wallet not found" }); return; }
  const { amount, note } = req.body;
  const amt = parseFloat(amount);
  if (isNaN(amt) || amt <= 0) { res.status(400).json({ error: "Invalid amount" }); return; }

  if (isTenantAdmin(req.user!)) {
    if (!(target.role === "agent" && target.parentAdminId === req.user!.id)) {
      res.status(403).json({ error: "Admins can only deduct from their own agents" });
      return;
    }
    const agentWallet = await loadWallet(userId);
    const agentBalance = parseFloat(agentWallet.balance);
    if (agentBalance < amt) {
      res.status(400).json({ error: "Insufficient agent wallet balance" });
      return;
    }
    const adminWallet = await loadWallet(req.user!.id);
    const adminBalance = parseFloat(adminWallet.balance);
    const agentAfter = agentBalance - amt;
    const adminAfter = adminBalance + amt;

    const result = await db.transaction(async (tx) => {
      const [agent] = await tx.update(walletsTable)
        .set({ balance: agentAfter.toFixed(4) })
        .where(eq(walletsTable.id, agentWallet.id)).returning();
      const [admin] = await tx.update(walletsTable)
        .set({ balance: adminAfter.toFixed(4) })
        .where(eq(walletsTable.id, adminWallet.id)).returning();
      await tx.insert(walletTransactionsTable).values({
        walletId: agentWallet.id, type: "deduction", amount: String(amt),
        balanceBefore: agentWallet.balance, balanceAfter: agentAfter.toFixed(4),
        note: note || `Deducted by ${req.user!.username}`, adminId: req.user!.id,
      });
      await tx.insert(walletTransactionsTable).values({
        walletId: adminWallet.id, type: "transfer_in", amount: String(amt),
        balanceBefore: adminWallet.balance, balanceAfter: adminAfter.toFixed(4),
        note: note || `Withdrawn from ${target.username}`, adminId: req.user!.id,
      });
      return { agent, admin };
    });

    await logActivity(
      req.user!.id,
      "wallet_deduct",
      `Withdrew $${amt} from agent ${userId} wallet to admin wallet`,
    );
    res.json(formatWallet(result.agent));
    return;
  }

  if (!isSuperAdmin(req.user!)) {
    res.status(403).json({ error: "Only admins can deduct wallet funds" });
    return;
  }

  const wallet = await loadWallet(userId);
  if (target.role === "super_admin") {
    res.json(formatWallet(wallet, true));
    return;
  }
  const newBalance = Math.max(0, parseFloat(wallet.balance) - amt);
  const [updated] = await db.update(walletsTable).set({ balance: String(newBalance) })
    .where(eq(walletsTable.id, wallet.id)).returning();
  await db.insert(walletTransactionsTable).values({
    walletId: wallet.id, type: "deduction", amount: String(amt),
    balanceBefore: wallet.balance, balanceAfter: String(newBalance),
    note: note || "Super admin deduction", adminId: req.user!.id,
  });
  await logActivity(req.user!.id, "wallet_deduct", `Deducted $${amt} from user ${userId} wallet`);
  res.json(formatWallet(updated));
});

// Move balance from the logged-in super admin/admin wallet to a managed user.
router.post("/wallets/:userId/transfer", requireAuth, async (req: AuthRequest, res) => {
  if (!isManager(req.user!)) {
    res.status(403).json({ error: "Only admins can transfer balance" }); return;
  }
  const targetId = parseInt(req.params.userId as string, 10);
  if (targetId === req.user!.id) {
    res.status(400).json({ error: "Choose another user to transfer balance" }); return;
  }
  const target = await loadUser(targetId);
  if (!target || !(await canAccessUserRecord(req.user!, target))) {
    res.status(404).json({ error: "User not found" }); return;
  }
  if (isTenantAdmin(req.user!)
      && !(target.role === "agent" && target.parentAdminId === req.user!.id)) {
    res.status(403).json({ error: "Admins can only fund their own agents" }); return;
  }

  const { amount, note } = req.body;
  const amt = parseFloat(amount);
  if (isNaN(amt) || amt <= 0) { res.status(400).json({ error: "Invalid amount" }); return; }

  const senderWallet = await loadWallet(req.user!.id);
  const senderUnlimited = req.user!.role === "super_admin";
  const senderBalance = parseFloat(senderWallet.balance);
  if (!senderUnlimited && senderBalance < amt) {
    res.status(400).json({ error: "Insufficient wallet balance" }); return;
  }
  const receiverWallet = await loadWallet(targetId);
  const receiverBalance = parseFloat(receiverWallet.balance);
  const senderAfter = senderUnlimited ? senderBalance : senderBalance - amt;
  const receiverAfter = receiverBalance + amt;
  const transferNote = note || `Transfer to ${target.username}`;

  const result = await db.transaction(async (tx) => {
    let sender = senderWallet;
    if (!senderUnlimited) {
      [sender] = await tx.update(walletsTable)
        .set({ balance: senderAfter.toFixed(4) })
        .where(eq(walletsTable.id, senderWallet.id))
        .returning();
    }
    const [receiver] = await tx.update(walletsTable)
      .set({ balance: receiverAfter.toFixed(4) })
      .where(eq(walletsTable.id, receiverWallet.id))
      .returning();
    await tx.insert(walletTransactionsTable).values({
      walletId: senderWallet.id, type: "transfer_out", amount: String(amt),
      balanceBefore: senderWallet.balance,
      balanceAfter: senderUnlimited ? senderWallet.balance : senderAfter.toFixed(4),
      note: senderUnlimited ? `${transferNote} (unlimited wallet)` : transferNote,
      adminId: req.user!.id,
    });
    await tx.insert(walletTransactionsTable).values({
      walletId: receiverWallet.id, type: "transfer_in", amount: String(amt),
      balanceBefore: receiverWallet.balance, balanceAfter: receiverAfter.toFixed(4),
      note: note || `Transfer from ${req.user!.username}`, adminId: req.user!.id,
    });
    return { sender, receiver };
  });

  await logActivity(req.user!.id, "wallet_transfer", `Transferred $${amt} to user ${targetId}`);
  res.json({
    from: formatWallet(result.sender, senderUnlimited),
    to: formatWallet(result.receiver, target.role === "super_admin"),
  });
});

export default router;
