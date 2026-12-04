import { useState } from "react";
import {
  useListTransferRequests, useCreateTransferRequest, useApproveTransfer, useRejectTransfer,
  useListContacts, getListTransferRequestsQueryKey,
} from "@workspace/api-client-react";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Plus, Check, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { isManager } from "@/lib/roles";

const STATUS_BADGE: Record<string, { variant: "default" | "secondary" | "destructive" | "outline"; label: string }> = {
  pending: { variant: "outline", label: "Pending" },
  approved: { variant: "default", label: "Approved" },
  rejected: { variant: "destructive", label: "Rejected" },
};

export default function TransfersPage() {
  const { user } = useAuth();
  const [showRequest, setShowRequest] = useState(false);
  const [contactId, setContactId] = useState("");
  const [reason, setReason] = useState("");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: transfers, isLoading } = useListTransferRequests();
  const { data: contacts } = useListContacts({});
  const createTransferRequest = useCreateTransferRequest();
  const approveTransfer = useApproveTransfer();
  const rejectTransfer = useRejectTransfer();

  const myContacts = contacts?.filter(c => (c as { ownerAgentId?: number | null }).ownerAgentId === user?.id) ?? [];

  function handleRequest() {
    if (!contactId) { toast({ title: "Error", description: "Please select a contact", variant: "destructive" }); return; }
    createTransferRequest.mutate(
      { data: { contactId: parseInt(contactId), reason } },
      {
        onSuccess: () => { setShowRequest(false); setContactId(""); setReason(""); queryClient.invalidateQueries({ queryKey: getListTransferRequestsQueryKey() }); },
        onError: () => toast({ title: "Error", description: "Failed to submit request", variant: "destructive" }),
      },
    );
  }

  function handleApprove(id: number) {
    approveTransfer.mutate({ id }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListTransferRequestsQueryKey() }) });
  }

  function handleReject(id: number) {
    rejectTransfer.mutate({ id }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: getListTransferRequestsQueryKey() }) });
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between">
        <div><h1 className="text-lg font-bold">Transfer Requests</h1><p className="text-xs text-muted-foreground">{transfers?.length ?? 0} requests</p></div>
        {user?.role === "agent" && (
          <Button size="sm" className="gap-1.5" onClick={() => setShowRequest(true)}><Plus className="w-4 h-4" /> Request Transfer</Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="space-y-2">{Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
        ) : (
          <div className="space-y-1.5">
            {transfers?.map(t => {
              const status = STATUS_BADGE[t.status] || STATUS_BADGE.pending;
              return (
                <div key={t.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium">{(t as { contactPhone?: string | null }).contactPhone || `Contact #${t.contactId}`}</p>
                      <Badge variant={status.variant} className="text-xs">{status.label}</Badge>
                    </div>
                    {t.reason && <p className="text-xs text-muted-foreground truncate mt-0.5">{t.reason}</p>}
                    <p className="text-xs text-muted-foreground mt-0.5">
                      From agent #{t.fromAgentId} •{" "}
                      {formatDistanceToNow(new Date(t.createdAt), { addSuffix: true })}
                    </p>
                  </div>
                  {isManager(user?.role) && t.status === "pending" && (
                    <div className="flex items-center gap-1">
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-green-500" onClick={() => handleApprove(t.id)}>
                        <Check className="w-3.5 h-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => handleReject(t.id)}>
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
            {(!transfers || transfers.length === 0) && (
              <div className="text-center py-16 text-muted-foreground"><p className="text-sm">No transfer requests</p></div>
            )}
          </div>
        )}
      </div>

      <Dialog open={showRequest} onOpenChange={setShowRequest}>
        <DialogContent>
          <DialogHeader><DialogTitle>Request Transfer</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>Contact *</Label>
              <Select value={contactId} onValueChange={setContactId}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select a contact" /></SelectTrigger>
                <SelectContent>
                  {myContacts.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name || c.phone}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><Label>Reason</Label><Textarea placeholder="Why do you want to transfer this contact?" value={reason} onChange={e => setReason(e.target.value)} className="mt-1" /></div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowRequest(false)}>Cancel</Button>
            <Button onClick={handleRequest} disabled={createTransferRequest.isPending}>Submit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
