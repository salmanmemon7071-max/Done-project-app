import { useState } from "react";
import {
  useListUsers, useGetWallet, useGetWalletTransactions,
  getGetWalletQueryKey, getGetWalletTransactionsQueryKey,
} from "@workspace/api-client-react";
import { useAuth } from "@/contexts/AuthContext";
import { isSuperAdmin, isTenantAdmin } from "@/lib/roles";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog } from "@/components/ui/dialog";
import { Wallet, ArrowDown, ArrowUp, Send } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import WalletActionDialog from "@/components/wallet/WalletActionDialog";

function MyWalletView({ userId, canTopUp, onTopUp }: { userId: number; canTopUp: boolean; onTopUp: () => void }) {
  const { user } = useAuth();
  const manager = isSuperAdmin(user?.role) || isTenantAdmin(user?.role);
  const { data: wallet } = useGetWallet(userId, { query: { queryKey: getGetWalletQueryKey(userId) } });
  const { data: transactions, isLoading } = useGetWalletTransactions(userId, {
    query: { queryKey: getGetWalletTransactionsQueryKey(userId) },
  });
  const balance = wallet?.balance ?? 0;
  const unlimited = wallet?.unlimited ?? false;
  const low = !unlimited && balance <= 2;
  const zero = !unlimited && balance <= 0;

  const history = transactions ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4 p-6 rounded-2xl border border-border bg-card">
        <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
          <Wallet className="w-7 h-7 text-primary" />
        </div>
        <div className="flex-1">
          <p className="text-xs text-muted-foreground">My Wallet Balance</p>
          <p className={`text-3xl font-bold ${unlimited ? "text-primary" : zero ? "text-destructive" : low ? "text-orange-500" : "text-foreground"}`}>
            {unlimited ? "Unlimited" : `$${balance.toFixed(2)}`}
          </p>
          {unlimited && <p className="text-xs text-muted-foreground mt-0.5">No balance limit or deductions</p>}
          {low && !zero && <p className="text-xs text-orange-500 mt-0.5">Low balance</p>}
          {zero && <p className="text-xs text-destructive mt-0.5">Balance empty</p>}
        </div>
        {canTopUp && !unlimited && <Button size="sm" onClick={onTopUp}>Add / Deduct Funds</Button>}
      </div>

      <div>
        <h2 className="text-sm font-semibold mb-3">
          {manager ? "Recent Transactions" : "Wallet History"}
        </h2>
        {isLoading ? (
          <div className="space-y-2">{Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>
        ) : (
          <div className="space-y-1.5">
            {history.map(t => {
              const credit = t.type === "recharge" || t.type === "transfer_in";
              return (
                <div key={t.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center ${credit ? "bg-green-500/20" : "bg-red-500/20"}`}>
                    {credit ? <ArrowDown className="w-3 h-3 text-green-500" /> : <ArrowUp className="w-3 h-3 text-red-500" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium capitalize">{t.type.replace(/_/g, " ")}</p>
                    {t.note && <p className="text-xs text-muted-foreground truncate">{t.note}</p>}
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-medium ${credit ? "text-green-500" : "text-red-500"}`}>
                      {credit ? "+" : "-"}${Number(t.amount).toFixed(2)}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(t.createdAt), { addSuffix: true })}</p>
                  </div>
                </div>
              );
            })}
            {history.length === 0 && (
              <div className="text-center py-10 text-muted-foreground"><p className="text-sm">No transactions yet</p></div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function UserWalletCard({ userId, name, onFund }: { userId: number; name: string; onFund: () => void }) {
  const { data: wallet } = useGetWallet(userId, { query: { queryKey: getGetWalletQueryKey(userId) } });
  const balance = wallet?.balance ?? 0;
  const unlimited = wallet?.unlimited ?? false;
  const low = !unlimited && balance <= 2;
  return (
    <div className="p-4 rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-medium">{name}</p>
        <Badge variant={unlimited ? "default" : low ? "destructive" : "outline"} className="text-xs">
          {unlimited ? "Unlimited" : `$${balance.toFixed(2)}`}
        </Badge>
      </div>
      <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground mb-3">
        <span>Total spent: ${wallet?.totalSpent?.toFixed(2) ?? "0.00"}</span>
        <span>SMS usage: ${wallet?.totalSmsUsage?.toFixed(2) ?? "0.00"}</span>
      </div>
      <Button size="sm" variant="outline" className="w-full gap-1.5" onClick={onFund}>
        <Send className="w-3.5 h-3.5" /> Transfer / Deduct
      </Button>
    </div>
  );
}

export default function WalletsPage() {
  const { user } = useAuth();
  const superAdmin = isSuperAdmin(user?.role);
  const tenantAdmin = isTenantAdmin(user?.role);
  const { data: users } = useListUsers();
  const [dialogUser, setDialogUser] = useState<{ id: number; name: string } | null>(null);

  if (!user) return null;

  const admins = users?.filter(u => u.role === "admin") ?? [];
  const agents = users?.filter(u => u.role === "agent") ?? [];

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-4xl mx-auto space-y-8">
        <div>
          <h1 className="text-lg font-bold mb-1">
            {superAdmin ? "Wallet Management" : tenantAdmin ? "My Wallet & Agent Wallets" : "My Wallet"}
          </h1>
          <p className="text-xs text-muted-foreground">
            {superAdmin
              ? "Your wallet is unlimited. Fund admins any amount; admins then fund their own agents."
              : tenantAdmin
                ? "Transfer funds to your agents or deduct them back into your wallet."
                : "Your balance and received funds."}
          </p>
        </div>

        <MyWalletView userId={user.id} canTopUp={superAdmin} onTopUp={() => setDialogUser({ id: user.id, name: user.username })} />

        {superAdmin && (
          <div>
            <h2 className="text-sm font-semibold mb-3">Admin Wallets</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {admins.map(a => (
                <UserWalletCard key={a.id} userId={a.id} name={a.name || a.username} onFund={() => setDialogUser({ id: a.id, name: a.name || a.username })} />
              ))}
              {admins.length === 0 && (
                <div className="col-span-2 text-center py-8 text-muted-foreground"><p className="text-sm">No admins created yet</p></div>
              )}
            </div>
          </div>
        )}

        {(superAdmin || tenantAdmin) && (
          <div>
            <h2 className="text-sm font-semibold mb-3">{superAdmin ? "All Agent Wallets" : "My Agent Wallets"}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {agents.map(a => (
                <UserWalletCard key={a.id} userId={a.id} name={a.name || a.username} onFund={() => setDialogUser({ id: a.id, name: a.name || a.username })} />
              ))}
              {agents.length === 0 && (
                <div className="col-span-2 text-center py-8 text-muted-foreground"><p className="text-sm">No agents found</p></div>
              )}
            </div>
          </div>
        )}
      </div>

      <Dialog open={!!dialogUser} onOpenChange={v => !v && setDialogUser(null)}>
        {dialogUser && (
          <WalletActionDialog
            targetId={dialogUser.id}
            targetName={dialogUser.name}
            onClose={() => setDialogUser(null)}
          />
        )}
      </Dialog>
    </div>
  );
}
