import { useState } from "react";
import {
  useListPhones, useAddPhone, useDeletePhone, useAssignPhone, useUnassignPhone,
  useAssignPhoneToAdmin, useListUsers, getListPhonesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { isSuperAdmin } from "@/lib/roles";
import { safeStorage } from "@/lib/safeStorage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, UserPlus, UserMinus, Phone, RefreshCw, ShieldCheck } from "lucide-react";

type AssignTarget = { id: number; number: string; mode: "admin" | "agent" };

function errorMessage(error: unknown, fallback: string): string {
  return (error as { data?: { error?: string } })?.data?.error
    || (error instanceof Error ? error.message : fallback);
}

export default function PhonesPage() {
  const { user } = useAuth();
  const superAdmin = isSuperAdmin(user?.role);
  const [showAdd, setShowAdd] = useState(false);
  const [assignTarget, setAssignTarget] = useState<AssignTarget | null>(null);
  const [number, setNumber] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [syncing, setSyncing] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: phones, isLoading } = useListPhones();
  const { data: users } = useListUsers();
  const addPhone = useAddPhone();
  const deletePhone = useDeletePhone();
  const assignPhone = useAssignPhone();
  const assignPhoneToAdmin = useAssignPhoneToAdmin();
  const unassignPhone = useUnassignPhone();

  const admins = users?.filter(u => u.role === "admin") ?? [];
  const agents = users?.filter(u => u.role === "agent") ?? [];

  function refresh() {
    queryClient.invalidateQueries({ queryKey: getListPhonesQueryKey() });
  }

  async function handleSyncTelnyx() {
    setSyncing(true);
    try {
      const token = safeStorage.getItem("auth_token");
      const res = await fetch("/api/phones/sync-telnyx", {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      });
      const json = await res.json() as { synced?: number; total?: number; error?: string };
      if (!res.ok) throw new Error(json.error || "Could not sync from Telnyx");
      refresh();
      toast({
        title: "Sync complete!",
        description: json.total === 0
          ? "No phone numbers found in this Telnyx account"
          : json.synced === 0
            ? `All numbers already exist (${json.total} total)`
            : `${json.synced} new number(s) imported from Telnyx`,
      });
    } catch (error) {
      toast({
        title: "Sync failed",
        description: error instanceof Error ? error.message : "Could not sync from Telnyx",
        variant: "destructive",
      });
    } finally {
      setSyncing(false);
    }
  }

  function handleAdd() {
    if (!number.trim()) { toast({ title: "Error", description: "Phone number required", variant: "destructive" }); return; }
    addPhone.mutate(
      { data: { number: number.trim() } },
      {
        onSuccess: () => { setShowAdd(false); setNumber(""); refresh(); },
        onError: (error) => toast({ title: "Could not add number", description: errorMessage(error, "Add failed"), variant: "destructive" }),
      },
    );
  }

  function openAssign(id: number, phone: string, mode: "admin" | "agent") {
    setSelectedUserId("");
    setAssignTarget({ id, number: phone, mode });
  }

  function handleAssign() {
    if (!assignTarget || !selectedUserId) return;
    const id = assignTarget.id;
    if (assignTarget.mode === "admin") {
      assignPhoneToAdmin.mutate(
        { id, data: { adminId: Number(selectedUserId) } },
        {
          onSuccess: () => { setAssignTarget(null); refresh(); toast({ title: "Number allocated to admin" }); },
          onError: (error) => toast({ title: "Allocation failed", description: errorMessage(error, "Could not assign admin"), variant: "destructive" }),
        },
      );
    } else {
      assignPhone.mutate(
        { id, data: { agentId: Number(selectedUserId) } },
        {
          onSuccess: () => { setAssignTarget(null); refresh(); toast({ title: "Number assigned to agent" }); },
          onError: (error) => toast({ title: "Assignment failed", description: errorMessage(error, "Could not assign agent"), variant: "destructive" }),
        },
      );
    }
  }

  function handleUnassign(id: number) {
    unassignPhone.mutate(
      { id },
      {
        onSuccess: refresh,
        onError: (error) => toast({ title: "Unassign failed", description: errorMessage(error, "Could not unassign"), variant: "destructive" }),
      },
    );
  }

  function handleDelete(id: number) {
    if (!confirm("Delete this phone number?")) return;
    deletePhone.mutate(
      { id },
      {
        onSuccess: refresh,
        onError: (error) => toast({ title: "Delete failed", description: errorMessage(error, "Could not delete number"), variant: "destructive" }),
      },
    );
  }

  const choices = assignTarget?.mode === "admin" ? admins : agents;

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">Phone Numbers</h1>
          <p className="text-xs text-muted-foreground">
            {superAdmin
              ? `${phones?.length ?? 0} numbers · allocate to admins or assign directly to agents`
              : `${phones?.length ?? 0} allocated numbers · assign them to your agents`}
          </p>
        </div>
        {superAdmin && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" className="gap-1.5" onClick={handleSyncTelnyx} disabled={syncing}>
              <RefreshCw className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} />
              Telnyx Sync
            </Button>
            <Button size="sm" className="gap-1.5" onClick={() => setShowAdd(true)}>
              <Plus className="w-4 h-4" /> Add Number
            </Button>
          </div>
        )}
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
                  <div className="flex items-center gap-2 flex-wrap mt-0.5">
                    {p.ownerAdmin && (
                      <span className="text-xs text-muted-foreground">
                        Admin: {p.ownerAdmin.name || p.ownerAdmin.username}
                      </span>
                    )}
                    {p.assignedAgent ? (
                      <span className="text-xs text-primary">
                        Agent: {p.assignedAgent.name || p.assignedAgent.username}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">No agent assigned</span>
                    )}
                  </div>
                </div>
                <Badge variant={p.assignedAgentId ? "default" : p.ownerAdminId ? "outline" : "secondary"} className="text-xs">
                  {p.assignedAgentId ? "With Agent" : p.ownerAdminId ? "With Admin" : "Unassigned"}
                </Badge>
                <div className="flex items-center gap-1">
                  {superAdmin && (
                    <Button
                      size="sm" variant="outline" className="gap-1.5 h-8 text-xs"
                      onClick={() => openAssign(p.id, p.number, "admin")}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" /> {p.ownerAdminId ? "Change Admin" : "Assign Admin"}
                    </Button>
                  )}
                  {p.assignedAgentId ? (
                    <Button size="icon" variant="ghost" className="h-8 w-8" title="Remove agent assignment" onClick={() => handleUnassign(p.id)}>
                      <UserMinus className="w-4 h-4 text-orange-500" />
                    </Button>
                  ) : (
                    <Button
                      size="sm" variant="outline" className="gap-1.5 h-8 text-xs"
                      onClick={() => openAssign(p.id, p.number, "agent")}
                      disabled={!superAdmin && !p.ownerAdminId}
                    >
                      <UserPlus className="w-3.5 h-3.5 text-green-500" /> Assign Agent
                    </Button>
                  )}
                  {superAdmin && (
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive hover:text-destructive" title="Delete number" onClick={() => handleDelete(p.id)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {phones?.length === 0 && (
              <div className="text-center py-16 text-muted-foreground">
                <Phone className="w-10 h-10 mx-auto mb-3 opacity-20" />
                <p className="text-sm font-medium">
                  {superAdmin ? "No phone numbers added yet" : "No numbers allocated to you yet"}
                </p>
                {superAdmin && <p className="text-xs mt-1">Use Telnyx Sync or Add Number to import numbers</p>}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add dialog (Super Admin only) */}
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
      <Dialog open={!!assignTarget} onOpenChange={v => !v && setAssignTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {assignTarget?.mode === "admin" ? "Allocate to Admin" : "Assign to Agent"}: {assignTarget?.number}
            </DialogTitle>
          </DialogHeader>
          <div className="py-2">
            <Label>{assignTarget?.mode === "admin" ? "Select admin" : "Select agent"}</Label>
            <Select value={selectedUserId} onValueChange={setSelectedUserId}>
              <SelectTrigger className="mt-1"><SelectValue placeholder="Select user" /></SelectTrigger>
              <SelectContent>
                {choices.map(u => (
                  <SelectItem key={u.id} value={String(u.id)}>{u.name || u.username}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {choices.length === 0 && (
              <p className="text-xs text-muted-foreground mt-2">
                {assignTarget?.mode === "admin" ? "Create an admin first." : "Create an agent first."}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAssignTarget(null)}>Cancel</Button>
            <Button
              onClick={handleAssign}
              disabled={assignPhone.isPending || assignPhoneToAdmin.isPending || !selectedUserId}
            >
              {assignTarget?.mode === "admin" ? "Allocate" : "Assign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
