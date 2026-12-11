import { useState } from "react";
import {
  useGetWallet, useRechargeWallet, useDeductWallet, useTransferWallet,
  getGetWalletQueryKey, getGetWalletTransactionsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { isSuperAdmin, isTenantAdmin } from "@/lib/roles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

function errorMessage(error: unknown, fallback: string): string {
  return (error as { data?: { error?: string } })?.data?.error
    || (error instanceof Error ? error.message : fallback);
}

export default function WalletActionDialog({
  targetId,
  targetName,
  onClose,
}: {
  targetId: number;
  targetName: string;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const { data: targetWallet } = useGetWallet(targetId, {
    query: { queryKey: getGetWalletQueryKey(targetId) },
  });
  const { data: myWallet } = useGetWallet(user?.id ?? 0, {
    query: { enabled: !!user, queryKey: getGetWalletQueryKey(user?.id ?? 0) },
  });

  const recharge = useRechargeWallet();
  const deduct = useDeductWallet();
  const transfer = useTransferWallet();

  const self = user?.id === targetId;
  const superAdmin = isSuperAdmin(user?.role);
  const tenantAdmin = isTenantAdmin(user?.role);
  const canMint = self && superAdmin;
  const unlimited = targetWallet?.unlimited ?? false;
  const pending = recharge.isPending || deduct.isPending || transfer.isPending;

  function refresh() {
    queryClient.invalidateQueries({ queryKey: getGetWalletQueryKey(targetId) });
    queryClient.invalidateQueries({ queryKey: getGetWalletTransactionsQueryKey(targetId) });
    if (user?.id) {
      queryClient.invalidateQueries({ queryKey: getGetWalletQueryKey(user.id) });
      queryClient.invalidateQueries({ queryKey: getGetWalletTransactionsQueryKey(user.id) });
    }
  }

  function parsedAmount(): number | null {
    const value = parseFloat(amount);
    if (isNaN(value) || value <= 0) {
      toast({ title: "Invalid amount", description: "Enter an amount greater than zero", variant: "destructive" });
      return null;
    }
    return value;
  }

  function handleMint(kind: "recharge" | "deduct") {
    const value = parsedAmount();
    if (value === null) return;
    const mutation = kind === "recharge" ? recharge : deduct;
    mutation.mutate(
      { userId: targetId, data: { amount: value, note: note.trim() || undefined } },
      {
        onSuccess: () => {
          toast({ title: kind === "recharge" ? "Funds added" : "Funds deducted" });
          setAmount(""); setNote(""); refresh();
        },
        onError: (error) => toast({
          title: "Wallet update failed",
          description: errorMessage(error, "Could not update wallet"),
          variant: "destructive",
        }),
      },
    );
  }

  function handleTransfer() {
    const value = parsedAmount();
    if (value === null) return;
    transfer.mutate(
      { userId: targetId, data: { amount: value, note: note.trim() || undefined } },
      {
        onSuccess: () => {
          toast({ title: "Transfer complete", description: `$${value.toFixed(2)} sent to ${targetName}` });
          setAmount(""); setNote(""); refresh();
        },
        onError: (error) => toast({
          title: "Transfer failed",
          description: errorMessage(error, "Could not transfer balance"),
          variant: "destructive",
        }),
      },
    );
  }

  return (
    <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>
          {canMint ? "My Wallet" : superAdmin || tenantAdmin ? `Manage ${targetName}` : `Fund ${targetName}`}
        </DialogTitle>
      </DialogHeader>
      <div className="space-y-4 py-2">
        <div className="text-center p-4 rounded-xl bg-primary/10">
          <p className="text-xs text-muted-foreground">
            {canMint ? "Current Balance" : `${targetName}'s Balance`}
          </p>
          <p className="text-3xl font-bold text-primary">
            {unlimited ? "Unlimited" : `$${targetWallet?.balance?.toFixed(2) ?? "0.00"}`}
          </p>
        </div>

        {unlimited ? (
          <p className="text-sm text-center text-muted-foreground py-2">
            This wallet is unlimited. Balance changes are not needed.
          </p>
        ) : (
          <>
        {!canMint && !self && (
          <div className="rounded-lg border border-border bg-background px-3 py-2 text-xs text-muted-foreground">
            Transfer from your wallet. Available: <span className="font-semibold text-foreground">
              {myWallet?.unlimited ? "Unlimited" : `$${myWallet?.balance?.toFixed(2) ?? "0.00"}`}
            </span>
            {superAdmin && <span className="block mt-1">Super Admin can also deduct funds directly from this wallet.</span>}
            {tenantAdmin && <span className="block mt-1">Deducting returns the amount to your wallet.</span>}
          </div>
        )}
        {self && !canMint && (
          <p className="text-xs text-muted-foreground">
            Ask your Super Admin to add funds to your wallet.
          </p>
        )}

        <div>
          <Label>Amount ($)</Label>
          <Input type="number" min="0" step="0.01" placeholder="10.00" value={amount} onChange={e => setAmount(e.target.value)} className="mt-1" />
        </div>
        <div>
          <Label>Note</Label>
          <Input placeholder="Optional note" value={note} onChange={e => setNote(e.target.value)} className="mt-1" />
        </div>

        {canMint ? (
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => handleMint("recharge")} disabled={pending}>+ Add Funds</Button>
            <Button variant="destructive" className="flex-1" onClick={() => handleMint("deduct")} disabled={pending}>- Deduct</Button>
          </div>
        ) : !self ? (
          <div className="flex gap-2">
            <Button className="flex-1" onClick={handleTransfer} disabled={pending}>
              {pending ? "Processing..." : "Transfer from My Wallet"}
            </Button>
            {(superAdmin || tenantAdmin) && (
              <Button variant="destructive" className="flex-1" onClick={() => handleMint("deduct")} disabled={pending}>
                - Deduct
              </Button>
            )}
          </div>
        ) : null}
          </>
        )}
      </div>
      <DialogFooter><Button variant="ghost" onClick={onClose}>Close</Button></DialogFooter>
    </DialogContent>
  );
}
