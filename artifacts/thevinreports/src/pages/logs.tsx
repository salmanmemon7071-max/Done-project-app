import { useListActivityLogs } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { Search } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

const ACTION_COLORS: Record<string, string> = {
  login: "bg-green-500/20 text-green-600 dark:text-green-400",
  logout: "bg-gray-500/20 text-gray-500",
  send_sms: "bg-blue-500/20 text-blue-600 dark:text-blue-400",
  create_user: "bg-purple-500/20 text-purple-600 dark:text-purple-400",
  delete_user: "bg-red-500/20 text-red-600 dark:text-red-400",
  block_number: "bg-orange-500/20 text-orange-600 dark:text-orange-400",
  wallet_recharge: "bg-green-500/20 text-green-600 dark:text-green-400",
  wallet_deduct: "bg-red-500/20 text-red-600 dark:text-red-400",
  transfer_ownership: "bg-yellow-500/20 text-yellow-600 dark:text-yellow-400",
};

export default function LogsPage() {
  const [search, setSearch] = useState("");
  const { data: logs, isLoading } = useListActivityLogs();

  const filtered = logs?.filter(l => {
    if (!search) return true;
    const s = search.toLowerCase();
    return (l.action || "").includes(s) || (l.details || "").toLowerCase().includes(s) || ((l as { userName?: string | null }).userName || "").toLowerCase().includes(s);
  });

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-4">
        <div><h1 className="text-lg font-bold">Activity Logs</h1><p className="text-xs text-muted-foreground">{filtered?.length ?? 0} entries</p></div>
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Filter logs..." className="pl-8 h-8 w-52 text-sm" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="space-y-1.5">{Array(8).fill(0).map((_, i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>
        ) : (
          <div className="space-y-1.5">
            {filtered?.map(l => (
              <div key={l.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card text-sm">
                <span className={`px-2 py-0.5 rounded-md text-xs font-medium ${ACTION_COLORS[l.action || ""] || "bg-muted text-muted-foreground"}`}>
                  {(l.action || "").replace(/_/g, " ")}
                </span>
                <span className="flex-1 text-muted-foreground truncate">{l.details}</span>
                <span className="text-xs text-muted-foreground flex-shrink-0">
                  {(l as { userName?: string | null }).userName && <span className="font-medium text-foreground mr-2">{(l as { userName?: string | null }).userName}</span>}
                  {formatDistanceToNow(new Date(l.createdAt), { addSuffix: true })}
                </span>
              </div>
            ))}
            {(!filtered || filtered.length === 0) && (
              <div className="text-center py-16 text-muted-foreground"><p className="text-sm">No activity logs</p></div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
