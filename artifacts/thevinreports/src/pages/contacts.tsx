import { useState } from "react";
import {
  useListContacts, useCreateContact, useUpdateContact, useDeleteContact,
  useCreateConversation, getListContactsQueryKey, getListConversationsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Search, Plus, Edit2, Trash2, MessageSquare, Phone } from "lucide-react";

interface ContactItem {
  id: number;
  name?: string | null;
  phone: string;
  email?: string | null;
  isBlocked?: boolean;
  ownerAgent?: { name?: string | null; username: string } | null;
  ownerAgentId?: number | null;
}

export default function ContactsPage() {
  const [search, setSearch] = useState("");
  const [showDialog, setShowDialog] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: contacts, isLoading } = useListContacts({ search: search || undefined });
  const createContact = useCreateContact();
  const updateContact = useUpdateContact();
  const deleteContact = useDeleteContact();
  const createConversation = useCreateConversation();

  function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : "Something went wrong";
  }

  function openCreate() {
    setEditId(null);
    setName(""); setPhone(""); setEmail("");
    setShowDialog(true);
  }

  function openEdit(c: ContactItem) {
    setEditId(c.id);
    setName(c.name || "");
    setPhone(c.phone);
    setEmail(c.email || "");
    setShowDialog(true);
  }

  function handleSave() {
    if (!phone.trim()) { toast({ title: "Error", description: "Phone is required", variant: "destructive" }); return; }
    if (editId !== null) {
      updateContact.mutate(
        { id: editId, data: { name, phone, email } },
        {
          onSuccess: () => { setShowDialog(false); queryClient.invalidateQueries({ queryKey: getListContactsQueryKey() }); },
          onError: (error) => toast({ title: "Could not save contact", description: errorMessage(error), variant: "destructive" }),
        },
      );
    } else {
      createContact.mutate(
        { data: { name, phone, email } },
        {
          onSuccess: () => { setShowDialog(false); queryClient.invalidateQueries({ queryKey: getListContactsQueryKey() }); },
          onError: (error) => toast({ title: "Could not save contact", description: errorMessage(error), variant: "destructive" }),
        },
      );
    }
  }

  function handleDelete(id: number) {
    if (!confirm("Delete this contact?")) return;
    deleteContact.mutate(
      { id },
      {
        onSuccess: () => queryClient.invalidateQueries({ queryKey: getListContactsQueryKey() }),
        onError: (error) => toast({ title: "Could not delete contact", description: errorMessage(error), variant: "destructive" }),
      },
    );
  }

  function handleChat(contactPhone: string) {
    createConversation.mutate(
      { data: { contactPhone } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
          setLocation("/conversations");
        },
        onError: (error) => toast({ title: "Could not open conversation", description: errorMessage(error), variant: "destructive" }),
      },
    );
  }

  const items = contacts as ContactItem[] | undefined;

  return (
    <div className="h-full flex flex-col">
      <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold">Contacts</h1>
          <p className="text-xs text-muted-foreground">{items?.length ?? 0} contacts</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search..." className="pl-8 h-8 w-52 text-sm" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <Button size="sm" onClick={openCreate} className="gap-1.5">
            <Plus className="w-4 h-4" /> Add Contact
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="space-y-2">{Array(5).fill(0).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
        ) : (
          <div className="space-y-1.5">
            {items?.map(c => (
              <div key={c.id} className="flex items-center gap-3 px-4 py-3 rounded-xl border border-border bg-card hover:bg-accent/40 transition-colors">
                <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0 text-xs font-bold text-primary">
                  {(c.name || c.phone).charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{c.name || "Unknown"}</p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <Phone className="w-3 h-3 text-muted-foreground" />
                    <p className="text-xs text-muted-foreground">{c.phone}</p>
                    {c.email && <span className="text-xs text-muted-foreground">• {c.email}</span>}
                  </div>
                </div>
                {c.isBlocked && <Badge variant="destructive" className="text-xs">Blocked</Badge>}
                {c.ownerAgent && (
                  <Badge variant="secondary" className="text-xs">
                    @{c.ownerAgent.name || c.ownerAgent.username}
                  </Badge>
                )}
                <div className="flex items-center gap-1">
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => handleChat(c.phone)} title="Open conversation">
                    <MessageSquare className="w-3.5 h-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEdit(c)} title="Edit">
                    <Edit2 className="w-3.5 h-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => handleDelete(c.id)} title="Delete">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            {items?.length === 0 && (
              <div className="text-center py-16 text-muted-foreground">
                <p className="text-sm">No contacts found</p>
              </div>
            )}
          </div>
        )}
      </div>

      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editId !== null ? "Edit Contact" : "Add Contact"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div><Label>Name</Label><Input placeholder="Full name" value={name} onChange={e => setName(e.target.value)} className="mt-1" /></div>
            <div><Label>Phone *</Label><Input placeholder="+1234567890" value={phone} onChange={e => setPhone(e.target.value)} className="mt-1" /></div>
            <div><Label>Email</Label><Input placeholder="email@example.com" value={email} onChange={e => setEmail(e.target.value)} className="mt-1" /></div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowDialog(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={createContact.isPending || updateContact.isPending}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
