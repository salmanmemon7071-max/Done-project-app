import { useState } from "react";
import {
  useListPhones, useAddPhone, useDeletePhone, useAssignPhone, useUnassignPhone, useListUsers,
  getListPhonesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { safeStorage } from "@/lib/safeStorage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, UserPlus, UserMinus, Phone, RefreshCw } from "lucide-react";

export default function PhonesPage() {
  const [showAdd, setShowAdd] = useState(false);
  const [showAssign, setShowAssign] = useState<{ id: number; number: string } | null>(null);
  const [number, setNumber] = useState("");
  const [agentId, setAgentId] = useState("");
  const [syncing, setSyncing] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: phones, isLoading } = useListPhones();
  const { data: users } = useListUsers();
  const addPhone = useAddPhone();
  const deletePhone = useDeletePhone();
  const assignPhone = useAssignPhone();
  const unassignPhone = useUnassignPhone();

  const agents = users?.filter(u => u.role === "agent") ?? [];

  async function handleSyncTelnyx() {
    setSyncing(true);
    try {
      const token = safeStorage.getItem("auth_token");
      const res = await fetch("/api/phones/sync-telnyx", {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      });
      const json = await res.json() as { synced?: number; total?: number; error?: string };
      if (!res.ok) throw new Error(json.error);
      queryClient.invalidateQueries({ queryKey: getListPhonesQueryKey() });
      toast({
        title: "Sync complete!",
        description: json.synced === 0
          ? `Sab numbers already hain (${json.total} total)`
          : `${json.synced} naya number add hua Telnyx se`,
      });
    } catch {
      toast({ title: "Sync failed", description: "Telnyx se sync nahi hua", variant: "destructive" });
    } finally {
      setSyncing(false);
    }
  }

  function handleAdd() {
    if (!number.trim()) { toast({ title: "Error", description: "Phone number required", variant: "destructive" }); return; }
    addPhone.mutate(
      { data: { number: number.trim() } },
      { onSuccess: () => { setShowAdd(false); setNumber(""); queryClient.invalidateQueries({ queryKey: getListPhonesQueryKey() }); } },
    );
  }

  function handleAssign() {
    if (!showAssign || !agentId) return;
    assignPhone.mutate(
      { id: showAssign.id, data: { agentId: parseInt(agentId) } },
      { onSuccess: () => { setShowAssign(null); setAgentId(""); queryClient.invalidateQueries({ queryKey: getListPhonesQueryKey() }); } },
    );
  }

  function handleUnassign(id: number) {
    unassignPhone.mutate({ id }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListPhonesQueryKey() }) });
  }

  function handleDelete(id: number) {
    if (!confirm("Delete this phone number?")) return;
    deletePhone.mutate({ id }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListPhonesQueryKey() }) });
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">Phone Numbers</h1>
          <p className="text-xs text-muted-foreground">{phones?.length ?? 0} numbers</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={handleSyncTelnyx}
            disabled={syncing}
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
            Telnyx se Sync
          </Button>
          <Button size="sm" className="gap-1.5" onClick={() => setShowAdd(true)}>
            <Plus className="w-4 h-4" /> Add Number
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="space-y-2">{Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
        ) : (
          <div className="space-y-2">
            {phones?.map(p => (
              <div key={p.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card hover:bg-accent/40 transition-colors">
                <div className="w-10 h-10 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0">
                  <Phone className="w-4 h-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-mono font-semibold">{p.number}</p>
                  {p.assignedAgent ? (
                    <p className="text-xs text-primary mt-0.5">
                      ✅ Assigned to: {(p.assignedAgent as { name?: string | null; username: string }).name || (p.assignedAgent as { name?: string | null; username: string }).username}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground mt-0.5">⚪ Unassigned — click to assign</p>
                  )}
                </div>
                <Badge variant={p.assignedAgentId ? "default" : "secondary"} className="text-xs">
                  {p.assignedAgentId ? "Assigned" : "Free"}
                </Badge>
                <div className="flex items-center gap-1">
                  {p.assignedAgentId ? (
                    <Button size="icon" variant="ghost" className="h-8 w-8" title="Remove assignment" onClick={() => handleUnassign(p.id)}>
                      <UserMinus className="w-4 h-4 text-orange-500" />
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 h-8 text-xs"
                      onClick={() => setShowAssign({ id: p.id, number: p.number })}
                    >
                      <UserPlus className="w-3.5 h-3.5 text-green-500" /> Assign
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => handleDelete(p.id)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            {phones?.length === 0 && (
              <div className="text-center py-16 text-muted-foreground">
                <Phone className="w-10 h-10 mx-auto mb-3 opacity-20" />
                <p className="text-sm font-medium">No phone numbers added yet</p>
                <p className="text-xs mt-1">"Telnyx se Sync" button se automatically import karo</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add dialog */}
      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add Phone Number</DialogTitle></DialogHeader>
          <div className="py-2">
            <Label>Phone Number *</Label>
            <Input placeholder="+12025551234" value={number} onChange={e => setNumber(e.target.value)} className="mt-1" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={handleAdd} disabled={addPhone.isPending}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Assign dialog */}
      <Dialog open={!!showAssign} onOpenChange={v => !v && setShowAssign(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Assign: {showAssign?.number}</DialogTitle></DialogHeader>
          <div className="py-2">
            <Label>Agent chunein</Label>
            <Select value={agentId} onValueChange={setAgentId}>
              <SelectTrigger className="mt-1"><SelectValue placeholder="Agent select karein" /></SelectTrigger>
              <SelectContent>
                {agents.map(a => (
                  <SelectItem key={a.id} value={String(a.id)}>
                    {a.name || a.username}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowAssign(null)}>Cancel</Button>
            <Button onClick={handleAssign} disabled={assignPhone.isPending || !agentId}>Assign Karen</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
