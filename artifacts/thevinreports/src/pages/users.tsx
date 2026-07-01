import { useState } from "react";
import {
  useListUsers, useCreateUser, useUpdateUserStatus, useDeleteUser,
  useGetWallet, useRechargeWallet, useDeductWallet,
  getListUsersQueryKey, getGetWalletQueryKey,
  UserInputRole,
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
import { Plus, Trash2, Wallet, UserCheck, UserX, KeyRound } from "lucide-react";

function WalletDialog({ userId, username, onClose }: { userId: number; username: string; onClose: () => void }) {
  const { data: wallet } = useGetWallet(userId, {
    query: { queryKey: getGetWalletQueryKey(userId) },
  });
  const recharge = useRechargeWallet();
  const deduct = useDeductWallet();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  function handle(type: "recharge" | "deduct") {
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) return;
    const fn = type === "recharge" ? recharge : deduct;
    fn.mutate(
      { userId, data: { amount: amt, note } },
      { onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetWalletQueryKey(userId) }); setAmount(""); setNote(""); } },
    );
  }

  return (
    <DialogContent>
      <DialogHeader><DialogTitle>Wallet — {username}</DialogTitle></DialogHeader>
      <div className="space-y-4 py-2">
        <div className="text-center p-4 rounded-xl bg-primary/10">
          <p className="text-xs text-muted-foreground">Current Balance</p>
          <p className="text-3xl font-bold text-primary">${wallet?.balance?.toFixed(2) ?? "0.00"}</p>
        </div>
        <div><Label>Amount ($)</Label><Input type="number" min="0" step="0.01" placeholder="10.00" value={amount} onChange={e => setAmount(e.target.value)} className="mt-1" /></div>
        <div><Label>Note</Label><Input placeholder="Optional note" value={note} onChange={e => setNote(e.target.value)} className="mt-1" /></div>
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => handle("recharge")} disabled={recharge.isPending}>+ Recharge</Button>
          <Button variant="destructive" className="flex-1" onClick={() => handle("deduct")} disabled={deduct.isPending}>- Deduct</Button>
        </div>
      </div>
      <DialogFooter><Button variant="ghost" onClick={onClose}>Close</Button></DialogFooter>
    </DialogContent>
  );
}

export default function UsersPage() {
  const [showCreate, setShowCreate] = useState(false);
  const [walletUser, setWalletUser] = useState<{ id: number; username: string } | null>(null);
  const [pwUser, setPwUser] = useState<{ id: number; username: string } | null>(null);
  const [newPw, setNewPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserInputRole>("agent");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: users, isLoading } = useListUsers();
  const createUser = useCreateUser();
  const updateStatus = useUpdateUserStatus();
  const deleteUser = useDeleteUser();

  function handleCreate() {
    if (!username.trim() || !password.trim()) {
      toast({ title: "Error", description: "Username and password required", variant: "destructive" });
      return;
    }
    createUser.mutate(
      { data: { username, password, name, email, role } },
      {
        onSuccess: () => {
          setShowCreate(false);
          setUsername(""); setPassword(""); setName(""); setEmail("");
          queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
        },
        onError: () => toast({ title: "Error", description: "Failed to create user", variant: "destructive" }),
      },
    );
  }

  function handleToggleStatus(u: { id: number; status: string }) {
    const newStatus = u.status === "active" ? "disabled" : "active";
    updateStatus.mutate(
      { id: u.id, data: { status: newStatus } },
      { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() }) },
    );
  }

  function handleDelete(id: number) {
    if (!confirm("Delete this agent?")) return;
    deleteUser.mutate({ id }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() }) });
  }

  async function handleChangePassword() {
    if (!pwUser) return;
    if (newPw.trim().length < 4) {
      toast({ title: "Error", description: "Password kam az kam 4 characters ka hona chahiye", variant: "destructive" });
      return;
    }
    setPwSaving(true);
    try {
      const token = safeStorage.getItem("auth_token");
      const res = await fetch(`/api/users/${pwUser.id}`, {
        method: "PATCH",
        headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPw }),
      });
      if (!res.ok) throw new Error();
      toast({ title: "Password badal gaya", description: `${pwUser.username} ka naya password set ho gaya` });
      setPwUser(null);
      setNewPw("");
    } catch {
      toast({ title: "Error", description: "Password change nahi hua", variant: "destructive" });
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold">Agents</h1>
          <p className="text-xs text-muted-foreground">{users?.length ?? 0} users</p>
        </div>
        <Button size="sm" className="gap-1.5" onClick={() => setShowCreate(true)}>
          <Plus className="w-4 h-4" /> Add Agent
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="space-y-2">{Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
        ) : (
          <div className="space-y-1.5">
            {users?.map(u => (
              <div key={u.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card hover:bg-accent/40 transition-colors">
                <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
                  {(u.name || u.username).charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{u.name || u.username}</p>
                  <div className="flex items-center gap-2">
                    <p className="text-xs text-muted-foreground">@{u.username}</p>
                    {u.email && <span className="text-xs text-muted-foreground">• {u.email}</span>}
                  </div>
                </div>
                <Badge variant={u.role === "admin" ? "default" : "secondary"} className="text-xs capitalize">{u.role}</Badge>
                <Badge variant={u.status === "active" ? "outline" : "destructive"} className="text-xs capitalize">{u.status}</Badge>
                <div className="flex items-center gap-1">
                  {u.role !== "admin" && (
                    <Button
                      size="icon" variant="ghost" className="h-7 w-7"
                      title="Manage wallet"
                      onClick={() => setWalletUser({ id: u.id, username: u.username })}
                    >
                      <Wallet className="w-3.5 h-3.5" />
                    </Button>
                  )}
                  <Button
                    size="icon" variant="ghost" className="h-7 w-7"
                    title="Change password"
                    onClick={() => { setPwUser({ id: u.id, username: u.username }); setNewPw(""); }}
                  >
                    <KeyRound className="w-3.5 h-3.5 text-blue-500" />
                  </Button>
                  <Button
                    size="icon" variant="ghost" className="h-7 w-7"
                    title={u.status === "active" ? "Disable" : "Activate"}
                    onClick={() => handleToggleStatus(u)}
                  >
                    {u.status === "active"
                      ? <UserX className="w-3.5 h-3.5 text-orange-500" />
                      : <UserCheck className="w-3.5 h-3.5 text-green-500" />}
                  </Button>
                  <Button
                    size="icon" variant="ghost" className="h-7 w-7 text-destructive"
                    onClick={() => handleDelete(u.id)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            {users?.length === 0 && (
              <div className="text-center py-16 text-muted-foreground"><p className="text-sm">No users found</p></div>
            )}
          </div>
        )}
      </div>

      {/* Create dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add Agent</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div><Label>Username *</Label><Input placeholder="johndoe" value={username} onChange={e => setUsername(e.target.value)} className="mt-1" /></div>
            <div><Label>Password *</Label><Input type="password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} className="mt-1" /></div>
            <div><Label>Full Name</Label><Input placeholder="John Doe" value={name} onChange={e => setName(e.target.value)} className="mt-1" /></div>
            <div><Label>Email</Label><Input placeholder="john@example.com" value={email} onChange={e => setEmail(e.target.value)} className="mt-1" /></div>
            <div>
              <Label>Role</Label>
              <Select value={role} onValueChange={v => setRole(v as UserInputRole)}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={UserInputRole.agent}>Agent</SelectItem>
                  <SelectItem value={UserInputRole.admin}>Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={createUser.isPending}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Wallet dialog */}
      <Dialog open={!!walletUser} onOpenChange={v => !v && setWalletUser(null)}>
        {walletUser && <WalletDialog userId={walletUser.id} username={walletUser.username} onClose={() => setWalletUser(null)} />}
      </Dialog>

      {/* Change password dialog */}
      <Dialog open={!!pwUser} onOpenChange={v => !v && setPwUser(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Change Password — {pwUser?.username}</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>New Password</Label>
              <Input
                type="text"
                placeholder="Naya password likhein"
                value={newPw}
                onChange={e => setNewPw(e.target.value)}
                className="mt-1"
              />
              <p className="text-xs text-muted-foreground mt-1">Yeh password agent ko de dein taake woh login kar sake.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPwUser(null)}>Cancel</Button>
            <Button onClick={handleChangePassword} disabled={pwSaving}>{pwSaving ? "Saving..." : "Save Password"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
