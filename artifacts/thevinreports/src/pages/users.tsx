import { useState } from "react";
import {
  useListUsers, useCreateUser, useUpdateUserStatus, useDeleteUser,
  getListUsersQueryKey, UserInputRole,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { isSuperAdmin, roleLabel } from "@/lib/roles";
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
import WalletActionDialog from "@/components/wallet/WalletActionDialog";

function errorMessage(error: unknown, fallback: string): string {
  return (error as { data?: { error?: string } })?.data?.error
    || (error instanceof Error ? error.message : fallback);
}

export default function UsersPage() {
  const { user } = useAuth();
  const superAdmin = isSuperAdmin(user?.role);
  const [showCreate, setShowCreate] = useState(false);
  const [walletUser, setWalletUser] = useState<{ id: number; username: string } | null>(null);
  const [pwUser, setPwUser] = useState<{ id: number; username: string } | null>(null);
  const [newPw, setNewPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserInputRole>(UserInputRole.agent);
  const [parentAdminId, setParentAdminId] = useState("");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: users, isLoading } = useListUsers();
  const createUser = useCreateUser();
  const updateStatus = useUpdateUserStatus();
  const deleteUser = useDeleteUser();

  const admins = users?.filter(u => u.role === UserInputRole.admin) ?? [];
  const adminName = (id?: number | null) => {
    if (!id) return null;
    const admin = users?.find(u => u.id === id);
    return admin ? (admin.name || admin.username) : null;
  };

  function openCreate() {
    setRole(superAdmin ? UserInputRole.admin : UserInputRole.agent);
    setParentAdminId("");
    setShowCreate(true);
  }

  function handleCreate() {
    if (!username.trim() || !password.trim()) {
      toast({ title: "Error", description: "Username and password required", variant: "destructive" });
      return;
    }
    const data: {
      username: string; password: string; name: string; email: string;
      role: UserInputRole; parentAdminId?: number | null;
    } = { username: username.trim(), password, name: name.trim(), email: email.trim(), role };
    if (superAdmin && role === UserInputRole.agent && parentAdminId) {
      data.parentAdminId = Number(parentAdminId);
    }
    createUser.mutate(
      { data },
      {
        onSuccess: () => {
          toast({ title: `${roleLabel(role)} created`, description: username.trim() });
          setShowCreate(false);
          setUsername(""); setPassword(""); setName(""); setEmail("");
          setParentAdminId("");
          queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
        },
        onError: (error) => toast({
          title: "Could not create user",
          description: errorMessage(error, "Failed to create user"),
          variant: "destructive",
        }),
      },
    );
  }

  function handleToggleStatus(u: { id: number; status: string }) {
    const newStatus = u.status === "active" ? "disabled" : "active";
    updateStatus.mutate(
      { id: u.id, data: { status: newStatus } },
      {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() }),
        onError: (error) => toast({
          title: "Status update failed",
          description: errorMessage(error, "Could not update status"),
          variant: "destructive",
        }),
      },
    );
  }

  function handleDelete(id: number) {
    if (!confirm("Delete this user? Their agents, numbers and contacts must be reassigned or removed first.")) return;
    deleteUser.mutate(
      { id },
      {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() }),
        onError: (error) => toast({
          title: "Delete failed",
          description: errorMessage(error, "Could not delete user"),
          variant: "destructive",
        }),
      },
    );
  }

  async function handleChangePassword() {
    if (!pwUser) return;
    if (newPw.trim().length < 4) {
      toast({ title: "Error", description: "Password must be at least 4 characters", variant: "destructive" });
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
      toast({ title: "Password changed", description: `${pwUser.username}'s password has been updated` });
      setPwUser(null);
      setNewPw("");
    } catch {
      toast({ title: "Error", description: "Password change failed", variant: "destructive" });
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold">{superAdmin ? "Admins & Agents" : "My Agents"}</h1>
          <p className="text-xs text-muted-foreground">
            {superAdmin
              ? `${admins.length} admins · ${users?.filter(u => u.role === "agent").length ?? 0} agents`
              : `${users?.filter(u => u.role === "agent").length ?? 0} agents`}
          </p>
        </div>
        <Button size="sm" className="gap-1.5" onClick={openCreate}>
          <Plus className="w-4 h-4" /> {superAdmin ? "Add User" : "Add Agent"}
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="space-y-2">{Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
        ) : (
          <div className="space-y-1.5">
            {users?.map(u => {
              const targetSuper = u.role === "super_admin";
              const parentName = adminName(u.parentAdminId);
              return (
                <div key={u.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card hover:bg-accent/40 transition-colors">
                  <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
                    {(u.name || u.username).charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{u.name || u.username}</p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs text-muted-foreground">@{u.username}</p>
                      {u.email && <span className="text-xs text-muted-foreground">• {u.email}</span>}
                      {parentName && u.role === "agent" && (
                        <span className="text-xs text-muted-foreground">• under {parentName}</span>
                      )}
                    </div>
                  </div>
                  <Badge variant={u.role === "agent" ? "secondary" : "default"} className="text-xs">
                    {roleLabel(u.role)}
                  </Badge>
                  <Badge variant={u.status === "active" ? "outline" : "destructive"} className="text-xs capitalize">{u.status}</Badge>
                  <div className="flex items-center gap-1">
                    {!targetSuper && u.id !== user?.id && (
                      <Button
                        size="icon" variant="ghost" className="h-7 w-7"
                        title="Fund wallet"
                        onClick={() => setWalletUser({ id: u.id, username: u.username })}
                      >
                        <Wallet className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    {(!targetSuper || u.id === user?.id) && (
                      <Button
                        size="icon" variant="ghost" className="h-7 w-7"
                        title="Change password"
                        onClick={() => { setPwUser({ id: u.id, username: u.username }); setNewPw(""); }}
                      >
                        <KeyRound className="w-3.5 h-3.5 text-blue-500" />
                      </Button>
                    )}
                    {!targetSuper && u.id !== user?.id && (
                      <>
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
                          title="Delete user"
                          onClick={() => handleDelete(u.id)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            {users?.length === 0 && (
              <div className="text-center py-16 text-muted-foreground"><p className="text-sm">No users found</p></div>
            )}
          </div>
        )}
      </div>

      {/* Create dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{superAdmin ? "Add Admin or Agent" : "Add Agent"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div><Label>Username *</Label><Input placeholder="johndoe" value={username} onChange={e => setUsername(e.target.value)} className="mt-1" /></div>
            <div><Label>Password *</Label><Input type="password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} className="mt-1" /></div>
            <div><Label>Full Name</Label><Input placeholder="John Doe" value={name} onChange={e => setName(e.target.value)} className="mt-1" /></div>
            <div><Label>Email</Label><Input placeholder="john@example.com" value={email} onChange={e => setEmail(e.target.value)} className="mt-1" /></div>
            {superAdmin && (
              <div>
                <Label>Role</Label>
                <Select value={role} onValueChange={v => setRole(v as UserInputRole)}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UserInputRole.admin}>Admin</SelectItem>
                    <SelectItem value={UserInputRole.agent}>Agent</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-1">
                  {role === UserInputRole.admin
                    ? "Admins have isolated agents, wallets and allocated numbers. They cannot set rates."
                    : "Agents can be assigned to an admin or left directly under Super Admin."}
                </p>
              </div>
            )}
            {superAdmin && role === UserInputRole.agent && (
              <div>
                <Label>Assign to Admin (optional)</Label>
                <Select
                  value={parentAdminId || "none"}
                  onValueChange={v => setParentAdminId(v === "none" ? "" : v)}
                >
                  <SelectTrigger className="mt-1"><SelectValue placeholder="Direct under Super Admin" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Direct under Super Admin</SelectItem>
                    {admins.map(a => (
                      <SelectItem key={a.id} value={String(a.id)}>{a.name || a.username}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={createUser.isPending}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Wallet dialog */}
      <Dialog open={!!walletUser} onOpenChange={v => !v && setWalletUser(null)}>
        {walletUser && (
          <WalletActionDialog
            targetId={walletUser.id}
            targetName={walletUser.username}
            onClose={() => setWalletUser(null)}
          />
        )}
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
                placeholder="Enter new password"
                value={newPw}
                onChange={e => setNewPw(e.target.value)}
                className="mt-1"
              />
              <p className="text-xs text-muted-foreground mt-1">Share this password securely with the user.</p>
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
