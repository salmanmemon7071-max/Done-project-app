import { useState } from "react";
import { useListUsers, useGetWallet, useGetWalletTransactions, useRechargeWallet, useDeductWallet, getGetWalletQueryKey, getGetWalletTransactionsQueryKey } from "@workspace/api-client-react";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Wallet, ArrowUp, ArrowDown } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

function AgentWalletCard({ userId, name }: { userId: number; name: string }) {
  const { data: wallet } = useGetWallet(userId);
  const balance = wallet?.balance ?? 0;
  const low = balance <= 2;
  return (
    <div className="p-4 rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-medium">{name}</p>
        <Badge variant={low ? "destructive" : "outline"} className="text-xs">${balance.toFixed(2)}</Badge>
      </div>
      <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground">
        <span>Total spent: ${wallet?.totalSpent?.toFixed(2) ?? "0.00"}</span>
        <span>SMS usage: ${wallet?.totalSmsUsage?.toFixed(2) ?? "0.00"}</span>
      </div>
    </div>
  );
}

function MyWalletView({ userId }: { userId: number }) {
  const { data: wallet } = useGetWallet(userId);
  const { data: transactions, isLoading } = useGetWalletTransactions(userId);
  const balance = wallet?.balance ?? 0;
  const low = balance <= 2;
  const zero = balance <= 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4 p-6 rounded-2xl border border-border bg-card">
        <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
          <Wallet className="w-7 h-7 text-primary" />
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Wallet Balance</p>
          <p className={`text-3xl font-bold ${zero ? "text-destructive" : low ? "text-orange-500" : "text-foreground"}`}>
            ${balance.toFixed(2)}
          </p>
          {low && !zero && <p className="text-xs text-orange-500 mt-0.5">Low balance — contact Admin</p>}
          {zero && <p className="text-xs text-destructive mt-0.5">Balance empty — SMS disabled</p>}
        </div>
        <div className="ml-auto text-right">
          <p className="text-xs text-muted-foreground">Total spent</p>
          <p className="text-lg font-semibold">${wallet?.totalSpent?.toFixed(2) ?? "0.00"}</p>
        </div>
      </div>

      <div>
        <h2 className="text-sm font-semibold mb-3">Transaction History</h2>
        {isLoading ? (
          <div className="space-y-2">{Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>
        ) : (
          <div className="space-y-1.5">
            {transactions?.map(t => (
              <div key={t.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card">
                <div className={`w-7 h-7 rounded-full flex items-center justify-center ${t.type === "recharge" ? "bg-green-500/20" : "bg-red-500/20"}`}>
                  {t.type === "recharge" ? <ArrowDown className="w-3 h-3 text-green-500" /> : <ArrowUp className="w-3 h-3 text-red-500" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium capitalize">{t.type.replace(/_/g, " ")}</p>
                  {t.note && <p className="text-xs text-muted-foreground truncate">{t.note}</p>}
                </div>
                <div className="text-right">
                  <p className={`text-sm font-medium ${t.type === "recharge" ? "text-green-500" : "text-red-500"}`}>
                    {t.type === "recharge" ? "+" : "-"}${Number(t.amount).toFixed(2)}
                  </p>
                  <p className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(t.createdAt), { addSuffix: true })}</p>
                </div>
              </div>
            ))}
            {(!transactions || transactions.length === 0) && (
              <div className="text-center py-10 text-muted-foreground"><p className="text-sm">No transactions yet</p></div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function WalletsPage() {
  const { user } = useAuth();
  const { data: users } = useListUsers();
  const agents = users?.filter(u => u.role === "agent") ?? [];

  if (user?.role === "agent") {
    return (
      <div className="h-full overflow-y-auto p-6">
        <div className="max-w-2xl mx-auto">
          <h1 className="text-lg font-bold mb-6">My Wallet</h1>
          <MyWalletView userId={user.id} />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-lg font-bold mb-2">Agent Wallets</h1>
        <p className="text-xs text-muted-foreground mb-6">Manage and monitor agent wallet balances</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {agents.map(a => (
            <AgentWalletCard key={a.id} userId={a.id} name={a.name || a.username} />
          ))}
          {agents.length === 0 && (
            <div className="col-span-2 text-center py-10 text-muted-foreground"><p className="text-sm">No agents found</p></div>
          )}
        </div>
      </div>
    </div>
  );
}
