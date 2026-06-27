import { useState } from "react";
import { useListBlocked, useBlockNumber, useUnblockNumber, getListBlockedQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, Shield } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

export default function BlockedPage() {
  const [showBlock, setShowBlock] = useState(false);
  const [phone, setPhone] = useState("");
  const [reason, setReason] = useState("");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: blocked, isLoading } = useListBlocked();
  const blockNumber = useBlockNumber();
  const unblockNumber = useUnblockNumber();

  function handleBlock() {
    if (!phone.trim()) { toast({ title: "Error", description: "Phone number required", variant: "destructive" }); return; }
    blockNumber.mutate(
      { data: { phone: phone.trim(), reason } },
      { onSuccess: () => { setShowBlock(false); setPhone(""); setReason(""); queryClient.invalidateQueries({ queryKey: getListBlockedQueryKey() }); } },
    );
  }

  function handleUnblock(id: number) {
    unblockNumber.mutate({ id }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListBlockedQueryKey() }) });
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between">
        <div><h1 className="text-lg font-bold">Blocked Numbers</h1><p className="text-xs text-muted-foreground">{blocked?.length ?? 0} blocked</p></div>
        <Button size="sm" className="gap-1.5" onClick={() => setShowBlock(true)}><Plus className="w-4 h-4" /> Block Number</Button>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="space-y-2">{Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
        ) : (
          <div className="space-y-1.5">
            {blocked?.map(b => (
              <div key={b.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card hover:bg-accent/40 transition-colors">
                <div className="w-9 h-9 rounded-full bg-destructive/20 flex items-center justify-center flex-shrink-0">
                  <Shield className="w-4 h-4 text-destructive" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-mono font-medium">{b.phone}</p>
                  {b.reason && <p className="text-xs text-muted-foreground truncate">{b.reason}</p>}
                </div>
                <span className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(b.createdAt), { addSuffix: true })}</span>
                <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => handleUnblock(b.id)}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
            {(!blocked || blocked.length === 0) && (
              <div className="text-center py-16 text-muted-foreground"><p className="text-sm">No blocked numbers</p></div>
            )}
          </div>
        )}
      </div>

      <Dialog open={showBlock} onOpenChange={setShowBlock}>
        <DialogContent>
          <DialogHeader><DialogTitle>Block Number</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div><Label>Phone Number *</Label><Input placeholder="+12025551234" value={phone} onChange={e => setPhone(e.target.value)} className="mt-1" /></div>
            <div><Label>Reason</Label><Input placeholder="Spam, abuse, etc." value={reason} onChange={e => setReason(e.target.value)} className="mt-1" /></div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowBlock(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleBlock} disabled={blockNumber.isPending}>Block</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
