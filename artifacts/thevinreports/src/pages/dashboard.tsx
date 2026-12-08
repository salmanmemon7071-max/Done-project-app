import { useGetDashboardStats, useGetAgentStats, useGetWallet, getGetWalletQueryKey, useGetLeadStats } from "@workspace/api-client-react";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { MessageSquare, Users, Phone, Wallet, ArrowUp, ArrowDown, AlertTriangle, Car } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { isManager } from "@/lib/roles";

function StatCard({ title, value, icon: Icon, sub }: {
  title: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  sub?: string;
}) {
  return (
    <Card className="bg-card border-border">
      <CardContent className="pt-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wider">{title}</p>
            <p className="text-2xl font-bold text-foreground mt-1">{value}</p>
            {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
          </div>
          <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
            <Icon className="w-4 h-4 text-primary" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { data: stats, isLoading: statsLoading } = useGetDashboardStats();
  const { data: agentStats, isLoading: agentLoading } = useGetAgentStats();
  const { data: leadStats } = useGetLeadStats();
  const userId = user?.id ?? 0;
  const { data: wallet } = useGetWallet(userId, {
    query: { enabled: !!user, queryKey: getGetWalletQueryKey(userId) },
  });

  const walletBalance = wallet?.balance ?? 0;
  const unlimited = wallet?.unlimited ?? false;
  const chargeable = user?.role === "agent" || user?.role === "admin";
  const lowBalance = chargeable && !unlimited && walletBalance <= 2;
  const zeroBalance = chargeable && !unlimited && walletBalance <= 0;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-bold text-foreground">Dashboard</h1>
          <p className="text-sm text-muted-foreground">Welcome back, {user?.name || user?.username}</p>
        </div>

        {lowBalance && (
          <div className={`flex items-center gap-3 p-3 rounded-lg border ${zeroBalance ? "bg-destructive/10 border-destructive text-destructive" : "bg-yellow-500/10 border-yellow-500/50 text-yellow-600 dark:text-yellow-400"}`}>
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <p className="text-sm font-medium">
              {zeroBalance
                ? "Your wallet balance is $0. SMS sending is disabled."
                : `Warning: Your wallet balance is low ($${walletBalance.toFixed(2)}). Please contact ${user?.role === "admin" ? "Super Admin" : "Admin"}.`}
            </p>
          </div>
        )}

        {statsLoading ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {Array(7).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
          </div>
        ) : stats ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard title="SMS Sent" value={stats.totalSmsSent ?? 0} icon={ArrowUp} />
            <StatCard title="SMS Received" value={stats.totalSmsReceived ?? 0} icon={ArrowDown} />
            <StatCard title="Conversations" value={stats.activeConversations ?? 0} icon={MessageSquare} />
            <StatCard title="Unread" value={stats.unreadConversations ?? 0} icon={MessageSquare} />
            <StatCard title="Agents" value={stats.totalAgents ?? 0} icon={Users} />
            <StatCard title="Contacts" value={stats.totalContacts ?? 0} icon={Users} />
            <StatCard title="Available Leads" value={leadStats?.available ?? 0} icon={Car} />
            <StatCard
              title={user?.role === "agent" ? "My Leads" : user?.role === "admin" ? "Team Leads" : "Claimed Leads"}
              value={leadStats?.claimed ?? 0}
              icon={Car}
            />
            <StatCard title="Assigned Numbers" value={stats.assignedNumbers ?? 0} icon={Phone} />
            {(user?.role === "agent" || isManager(user?.role)) && (
              <StatCard title="My Wallet" value={unlimited ? "Unlimited" : `$${walletBalance.toFixed(2)}`} icon={Wallet} />
            )}
          </div>
        ) : null}

        {isManager(user?.role) && (
          <Card className="bg-card border-border">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold">Agent Performance</CardTitle>
                <span className="text-xs text-muted-foreground">Daily/Weekly reset: 4:00 AM PKT</span>
              </div>
            </CardHeader>
            <CardContent>
              {agentLoading ? (
                <div className="space-y-2">
                  {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <div className="flex items-center gap-4 pb-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><ArrowUp className="h-3 w-3 text-emerald-500" /> Sent</span>
                    <span className="inline-flex items-center gap-1"><ArrowDown className="h-3 w-3 text-sky-500" /> Received</span>
                    <span>· counted by SMS parts (matches billing)</span>
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left border-b border-border">
                        <th className="pb-2 font-medium text-muted-foreground">Agent</th>
                        <th className="pb-2 font-medium text-muted-foreground text-right">Daily</th>
                        <th className="pb-2 font-medium text-muted-foreground text-right">Weekly</th>
                        <th className="pb-2 font-medium text-muted-foreground text-right">Total</th>
                        <th className="pb-2 font-medium text-muted-foreground text-right">Conversations</th>
                        <th className="pb-2 font-medium text-muted-foreground text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {agentStats?.map(a => {
                        const cell = (sent: number, recv: number, bold?: boolean) => (
                          <div className="flex flex-col items-end gap-0.5">
                            <span className={`inline-flex items-center gap-1 ${bold ? "font-semibold text-foreground" : "text-foreground/80"}`}>
                              <ArrowUp className="h-3 w-3 text-emerald-500" />{sent}
                            </span>
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <ArrowDown className="h-3 w-3 text-sky-500" />{recv}
                            </span>
                          </div>
                        );
                        return (
                          <tr key={a.agentId} className="border-b border-border/50 last:border-0">
                            <td className="py-2.5 font-medium align-top">{a.agentName}</td>
                            <td className="py-2.5 text-right">{cell(a.dailySmsSent ?? 0, a.dailySmsReceived ?? 0, true)}</td>
                            <td className="py-2.5 text-right">{cell(a.weeklySmsSent ?? 0, a.weeklySmsReceived ?? 0)}</td>
                            <td className="py-2.5 text-right">{cell(a.smsSent, a.smsReceived ?? 0)}</td>
                            <td className="py-2.5 text-right text-muted-foreground align-top">{a.activeConversations}</td>
                            <td className="py-2.5 text-right align-top">
                              <Badge variant={a.walletBalance <= 2 ? "destructive" : "secondary"} className="text-xs">
                                ${a.walletBalance.toFixed(2)}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
