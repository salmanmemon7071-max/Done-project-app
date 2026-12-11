import { useState, useEffect, useRef } from "react";
import {
  useListConversations, useGetMessages, useSendMessage,
  useMarkConversationRead,
  useListNotes, useCreateNote, useDeleteNote, useListPhones, useDeleteConversation,
  useUpdateContact,
  getListConversationsQueryKey, getGetMessagesQueryKey, getListNotesQueryKey,
} from "@workspace/api-client-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import { useSearch } from "wouter";
import { getSocket } from "@/lib/socket";
import { safeStorage } from "@/lib/safeStorage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Search, Send, MessageSquare, AlertTriangle, StickyNote, Trash2, Plus, Phone, ArrowLeft, Pencil, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { isManager } from "@/lib/roles";
import { formatDistanceToNow } from "date-fns";

let beepCtx: AudioContext | null = null;
let lastBeepMsgId: number | null = null;
function playBeep(messageId?: number) {
  // Dedupe by message id (not by time) so two distinct SMS still beep twice,
  // while a duplicate delivery of the same message beeps only once.
  if (messageId != null) {
    if (messageId === lastBeepMsgId) return;
    lastBeepMsgId = messageId;
  }
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    beepCtx = beepCtx || new Ctx();
    if (beepCtx.state === "suspended") void beepCtx.resume();
    const osc = beepCtx.createOscillator();
    const gain = beepCtx.createGain();
    osc.connect(gain);
    gain.connect(beepCtx.destination);
    // Louder + sharper "ding-ding": triangle carries more high harmonics than sine,
    // stepping 988Hz -> 1319Hz makes it cut through, at ~3x the previous volume.
    osc.type = "triangle";
    const t = beepCtx.currentTime;
    osc.frequency.setValueAtTime(988, t);
    osc.frequency.setValueAtTime(1319, t + 0.14);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    osc.start(t);
    osc.stop(t + 0.34);
  } catch {
    // audio not available — ignore
  }
}

type FilterType = "all" | "unread" | "assigned_to_me" | "recent";

type ConvType = {
  id: number; contactPhone: string; contactName?: string | null;
  lastMessage?: string | null; lastMessageAt?: string | null;
  unreadCount: number; isRead: boolean; contactId?: number | null;
  assignedAgentId?: number | null; fromNumber?: string | null;
  assignedAgent?: { username: string; name?: string | null } | null;
};

// A new chat that has not been persisted yet. It becomes a real conversation
// only when the first message is sent.
type DraftType = {
  contactPhone: string;
  contactName?: string | null;
  contactId?: number | null;
  fromNumber?: string | null;
  assignedAgentId?: number | null;
  assignedAgent?: { username: string; name?: string | null } | null;
};

function ConvItem({ conv, active, onClick }: { conv: ConvType; active: boolean; onClick: () => void }) {
  const displayName = conv.contactName || conv.contactPhone;
  const time = conv.lastMessageAt ? formatDistanceToNow(new Date(conv.lastMessageAt), { addSuffix: true }) : "";
  return (
    <button
      onClick={onClick}
      className={cn(
        "w-full flex items-start gap-3 px-3 py-3 hover:bg-accent/60 transition-colors text-left border-b border-border/50",
        active && "bg-primary/10 border-l-2 border-l-primary"
      )}
    >
      <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0 text-sm font-bold text-primary">
        {displayName.charAt(0).toUpperCase()}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold truncate">{displayName}</span>
          <span className="text-xs text-muted-foreground whitespace-nowrap">{time}</span>
        </div>
        <p className="text-xs text-muted-foreground truncate mt-0.5">{conv.lastMessage || "No messages yet"}</p>
        {conv.fromNumber && (
          <p className="text-[10px] text-muted-foreground/70 mt-0.5 truncate font-mono">via {conv.fromNumber}</p>
        )}
        {conv.assignedAgent && (
          <p className="text-xs text-primary/70 mt-0.5 truncate">@{conv.assignedAgent.name || conv.assignedAgent.username}</p>
        )}
      </div>
      {conv.unreadCount > 0 && (
        <Badge className="bg-primary text-primary-foreground text-xs px-1.5 h-5 flex-shrink-0">
          {conv.unreadCount}
        </Badge>
      )}
    </button>
  );
}

type MsgType = {
  id: number; direction: string; body: string; status: string;
  fromNumber?: string | null; mediaUrl?: string | null; createdAt: string;
};

function MessageBubble({ msg }: { msg: MsgType }) {
  const isOut = msg.direction === "outbound";
  const time = formatDistanceToNow(new Date(msg.createdAt), { addSuffix: true });
  return (
    <div className={cn("flex mb-2", isOut ? "justify-end" : "justify-start")}>
      {!isOut && (
        <div className="w-7 h-7 rounded-full bg-green-500/20 flex items-center justify-center flex-shrink-0 mr-2 mt-1">
          <Phone className="w-3.5 h-3.5 text-green-600" />
        </div>
      )}
      <div className={cn(
        "max-w-[70%] rounded-2xl px-3 py-2 text-sm",
        isOut
          ? "bg-primary text-primary-foreground rounded-br-sm"
          : "bg-card border border-border rounded-bl-sm"
      )}>
        {msg.mediaUrl && (
          <a href={msg.mediaUrl} target="_blank" rel="noreferrer">
            <img
              src={msg.mediaUrl}
              alt="attachment"
              className="rounded-lg max-w-full max-h-64 object-cover mb-1"
              loading="lazy"
              referrerPolicy="no-referrer"
            />
          </a>
        )}
        {msg.body && !(msg.mediaUrl && msg.body === "[Picture]") && (
          <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.body}</p>
        )}
        <div className={cn(
          "flex items-center gap-1 mt-1 text-xs",
          isOut ? "justify-end text-primary-foreground/60" : "text-muted-foreground"
        )}>
          <span>{time}</span>
          {isOut && (
            <span className={cn(
              msg.status === "failed" ? "text-red-300" :
              msg.status === "delivered" ? "text-green-300" : "text-primary-foreground/60"
            )}>
              • {msg.status}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

type NoteType = { id: number; agentName?: string | null; body: string };

export default function ConversationsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const searchString = useSearch();
  const [filter, setFilter] = useState<FilterType>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [openedConv, setOpenedConv] = useState<ConvType | null>(null);
  const [draft, setDraft] = useState<DraftType | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [messageText, setMessageText] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newFromNumber, setNewFromNumber] = useState("");
  const [newNoteText, setNewNoteText] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [editNameValue, setEditNameValue] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const handledPhoneRef = useRef<string | null>(null);

  const { data: conversations, isLoading: convsLoading } = useListConversations({ filter, search: search || undefined });
  const { data: messages, isLoading: msgsLoading } = useGetMessages(selectedId ?? 0, {
    query: { enabled: !!selectedId, queryKey: getGetMessagesQueryKey(selectedId ?? 0) },
  });

  const selectedConv = (conversations as ConvType[] | undefined)?.find(c => c.id === selectedId)
    ?? (openedConv?.id === selectedId ? openedConv : undefined);
  const contactId = selectedConv?.contactId ?? null;
  const displayName = selectedConv?.contactName || selectedConv?.contactPhone
    || draft?.contactName || draft?.contactPhone || "";
  const activeContactPhone = selectedConv?.contactPhone ?? draft?.contactPhone ?? "";
  const activeFromNumber = selectedConv?.fromNumber ?? draft?.fromNumber ?? null;
  const activeAssignedAgent = selectedConv?.assignedAgent ?? draft?.assignedAgent ?? null;
  const chatOpen = !!selectedId || !!draft;

  const { data: notes } = useListNotes(contactId ?? 0, {
    query: { enabled: !!contactId, queryKey: getListNotesQueryKey(contactId ?? 0) },
  });

  const sendMessage = useSendMessage();
  const markRead = useMarkConversationRead();
  const createNote = useCreateNote();
  const deleteNote = useDeleteNote();
  const deleteConversation = useDeleteConversation();
  const updateContact = useUpdateContact();
  const { data: phones } = useListPhones();

  const manager = isManager(user?.role);

  // Managers can send from their tenant's numbers. Agents only see numbers
  // explicitly assigned to them by their admin.
  const availablePhones = (phones as { id: number; number: string; assignedAgentId: number | null }[] | undefined)?.filter(
    p => manager || p.assignedAgentId === user?.id
  ) ?? [];

  // Ownership no longer blocks sending — any agent may message any customer
  // from their own number (owner requirement, July 2026).
  const isOwnedByOther = false;

  // Default the "new chat" from-number to the first available number.
  useEffect(() => {
    if (!newFromNumber && availablePhones.length > 0) {
      setNewFromNumber(availablePhones[0].number);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availablePhones.length]);

  // Real-time socket
  useEffect(() => {
    const socket = getSocket();
    const handleNewMsg = (msg: { conversationId: number }) => {
      queryClient.invalidateQueries({ queryKey: getGetMessagesQueryKey(msg.conversationId) });
      queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
    };
    const handleConvUpdated = (payload?: { conversationId?: number; direction?: string; messageId?: number }) => {
      queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
      if (payload?.conversationId != null) {
        queryClient.invalidateQueries({ queryKey: getGetMessagesQueryKey(payload.conversationId) });
      }
      if (payload?.direction === "inbound") playBeep(payload.messageId);
    };
    socket.on("new_message", handleNewMsg);
    socket.on("conversation_updated", handleConvUpdated);
    return () => {
      socket.off("new_message", handleNewMsg);
      socket.off("conversation_updated", handleConvUpdated);
    };
  }, [user?.id, queryClient]);

  // Serverless deployments have no persistent Socket.IO connection, so poll
  // the active conversation and list every few seconds instead.
  useEffect(() => {
    if (import.meta.env.VITE_DISABLE_SOCKET !== "true") return;
    const poll = () => {
      queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
      if (selectedId) {
        queryClient.invalidateQueries({ queryKey: getGetMessagesQueryKey(selectedId) });
      }
    };
    const interval = window.setInterval(poll, 5000);
    return () => window.clearInterval(interval);
  }, [selectedId, queryClient]);

  useEffect(() => {
    if (selectedId) {
      markRead.mutate({ id: selectedId });
      queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Open an existing chat or a local draft. No DB row is created here; the
  // conversation is persisted by the first message (POST /conversations/start).
  async function openChatForPhone(phone: string, fromNumber?: string) {
    try {
      const token = safeStorage.getItem("auth_token");
      const res = await fetch(`/api/conversations`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ contactPhone: phone, fromNumber: fromNumber || undefined }),
      });
      const conv = await res.json();
      if (!res.ok) throw new Error(conv?.error || "Conversation open nahi hua");
      if (conv.id != null) {
        setDraft(null);
        setOpenedConv(conv as ConvType);
        setSelectedId(conv.id);
        setFilter("all");
        setSearch("");
        queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
      } else {
        setSelectedId(null);
        setOpenedConv(null);
        setDraft({
          contactPhone: conv.contactPhone,
          contactName: conv.contactName,
          contactId: conv.contactId,
          fromNumber: conv.fromNumber,
          assignedAgentId: conv.assignedAgentId,
          assignedAgent: conv.assignedAgent,
        });
      }
    } catch (err: unknown) {
      const msg = (err as Error)?.message || "Conversation open nahi hua";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  }

  // Contacts page links here with ?phone=... so it can open the chat/draft
  // without creating an empty conversation first.
  useEffect(() => {
    const phone = new URLSearchParams(searchString).get("phone");
    if (!phone) {
      handledPhoneRef.current = null;
      return;
    }
    if (handledPhoneRef.current === phone) return;
    handledPhoneRef.current = phone;
    void openChatForPhone(phone);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchString]);

  function handleSelectConv(id: number) {
    const socket = getSocket();
    if (selectedId) socket.emit("leave_conversation", selectedId);
    socket.emit("join_conversation", id);
    setDraft(null);
    setOpenedConv(null);
    setSelectedId(id);
    setShowNotes(false);
    setEditingName(false);
  }

  function handleSend() {
    const text = messageText.trim();
    if (!text || sendMessage.isPending || isStarting) return;

    // First message of a new chat: create the conversation and send in one
    // request. If it fails, no blank conversation is left behind.
    if (!selectedId && draft) {
      const currentDraft = draft;
      setIsStarting(true);
      (async () => {
        try {
          const token = safeStorage.getItem("auth_token");
          const res = await fetch(`/api/conversations/start`, {
            method: "POST",
            headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              contactPhone: currentDraft.contactPhone,
              fromNumber: currentDraft.fromNumber || undefined,
              body: text,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data?.error || "Failed to send message");
          setMessageText("");
          setDraft(null);
          setOpenedConv(data.conversation as ConvType);
          setSelectedId(data.conversation.id);
          setFilter("all");
          setSearch("");
          queryClient.invalidateQueries({ queryKey: getGetMessagesQueryKey(data.conversation.id) });
          queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
        } catch (err: unknown) {
          const msg = (err as Error)?.message || "Failed to send message";
          toast({ title: "Error", description: msg, variant: "destructive" });
        } finally {
          setIsStarting(false);
        }
      })();
      return;
    }

    if (!selectedId) return;
    sendMessage.mutate(
      { conversationId: selectedId, data: { body: text } },
      {
        onSuccess: () => {
          setMessageText("");
          queryClient.invalidateQueries({ queryKey: getGetMessagesQueryKey(selectedId) });
          queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
        },
        onError: (err: unknown) => {
          const msg = (err as { data?: { error?: string } })?.data?.error || "Failed to send message";
          toast({ title: "Error", description: msg, variant: "destructive" });
        },
      },
    );
  }

  function formatPhone(input: string): string | null {
    const raw = input.trim().replace(/[\s\-().]/g, "");
    if (!raw) return null;
    let phone: string;
    if (raw.startsWith("+")) {
      phone = raw;
    } else if (/^\d{10}$/.test(raw)) {
      phone = `+1${raw}`; // US/Canada 10-digit
    } else if (/^1\d{10}$/.test(raw)) {
      phone = `+${raw}`; // US/Canada with leading 1
    } else if (/^\d{11,14}$/.test(raw)) {
      phone = `+${raw}`; // international without +
    } else {
      return null; // can't determine
    }
    // Must match E.164 strictly: + then 7-15 digits total
    return /^\+[1-9]\d{6,14}$/.test(phone) ? phone : null;
  }

  const previewPhone = formatPhone(newPhone);

  function handleNewChat() {
    if (!newPhone.trim()) return;
    const phone = formatPhone(newPhone);
    if (!phone) {
      toast({
        title: "Galat number",
        description: "US/Canada: 10 digits likhein (e.g. 3197107051). Pakistan: +923001234567",
        variant: "destructive",
      });
      return;
    }
    setNewPhone("");
    void openChatForPhone(phone, newFromNumber || undefined);
  }

  function handleDeleteConversation() {
    if (!selectedId) return;
    if (!window.confirm("Is conversation ko delete karein? Saare messages permanently hat jayenge.")) return;
    deleteConversation.mutate(
      { id: selectedId },
      {
        onSuccess: () => {
          setSelectedId(null);
          setOpenedConv(null);
          setDraft(null);
          queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
          toast({ title: "Deleted", description: "Conversation delete ho gayi." });
        },
        onError: (err: unknown) => {
          const msg = (err as { data?: { error?: string } })?.data?.error || "Delete nahi hua";
          toast({ title: "Error", description: msg, variant: "destructive" });
        },
      },
    );
  }

  function startEditName() {
    setEditNameValue(selectedConv?.contactName || "");
    setEditingName(true);
  }

  function handleSaveName() {
    if (!contactId) return;
    updateContact.mutate(
      { id: contactId, data: { name: editNameValue.trim() } },
      {
        onSuccess: () => {
          setEditingName(false);
          queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
          toast({ title: "Saved", description: "Naam update ho gaya." });
        },
        onError: (err: unknown) => {
          const msg = (err as { data?: { error?: string } })?.data?.error || "Naam save nahi hua";
          toast({ title: "Error", description: msg, variant: "destructive" });
        },
      },
    );
  }

  function handleAddNote() {
    if (!newNoteText.trim() || !contactId) return;
    createNote.mutate(
      { contactId, data: { body: newNoteText.trim() } },
      {
        onSuccess: () => {
          setNewNoteText("");
          queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(contactId) });
        },
      },
    );
  }

  const filteredConvs = (conversations as ConvType[] | undefined)?.filter(c => {
    if (!search) return true;
    const s = search.toLowerCase();
    return c.contactPhone.includes(s) || (c.contactName || "").toLowerCase().includes(s);
  });

  return (
    <div className="flex h-full overflow-hidden">
      {/* ── Conversation list ── */}
      <div className={cn(
        "flex-shrink-0 flex flex-col border-r border-border bg-card",
        "w-72",
        chatOpen ? "hidden md:flex" : "flex w-full md:w-72"
      )}>
        {/* Search */}
        <div className="p-2 border-b border-border">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search conversations..."
              className="pl-8 h-8 text-sm bg-background"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* Filters */}
        <div className="px-2 py-1.5 border-b border-border flex gap-1">
          {(["all", "unread", "assigned_to_me", "recent"] as FilterType[]).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                "text-xs px-2 py-1 rounded-md transition-colors font-medium",
                filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"
              )}
            >
              {f === "all" ? "All" : f === "unread" ? "Unread" : f === "assigned_to_me" ? "Mine" : "Recent"}
            </button>
          ))}
        </div>

        {/* New chat */}
        <div className="p-2 border-b border-border space-y-1">
          <div className="flex gap-1.5">
            <Input
              placeholder="3197107051 ya +13197107051"
              className="h-7 text-xs bg-background flex-1 min-w-0"
              value={newPhone}
              onChange={e => setNewPhone(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleNewChat()}
            />
            <Button size="icon" className="h-7 w-7 flex-shrink-0" onClick={handleNewChat} title="Start new chat">
              <Plus className="w-3.5 h-3.5" />
            </Button>
          </div>
          {availablePhones.length > 0 && (
            <Select value={newFromNumber} onValueChange={setNewFromNumber}>
              <SelectTrigger className="h-7 text-xs w-full gap-1.5 px-2 border-primary/40" title="Kis number se bhejein">
                <Phone className="w-3 h-3 text-primary flex-shrink-0" />
                <SelectValue placeholder="Kis number se bhejein?" />
              </SelectTrigger>
              <SelectContent>
                {availablePhones.map(p => (
                  <SelectItem key={p.id} value={p.number} className="text-xs font-mono">{p.number}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {newPhone.trim() && (
            <p className={`text-xs px-1 ${previewPhone ? "text-green-500" : "text-red-400"}`}>
              {previewPhone ? `✓ Dial: ${previewPhone}` : "✗ Adhoora number — US: 10 digits, PK: +923xxxxxxxxx"}
            </p>
          )}
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          {convsLoading ? (
            Array(5).fill(0).map((_, i) => <Skeleton key={i} className="h-16 mx-2 my-1 rounded-lg" />)
          ) : filteredConvs?.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
              <MessageSquare className="w-8 h-8 mb-2 opacity-30" />
              <p className="text-xs">No conversations yet</p>
            </div>
          ) : (
            filteredConvs?.map(conv => (
              <ConvItem
                key={conv.id}
                conv={conv}
                active={conv.id === selectedId}
                onClick={() => handleSelectConv(conv.id)}
              />
            ))
          )}
        </div>
      </div>

      {/* ── Right panel ── */}
      {!chatOpen ? (
        <div className="flex-1 hidden md:flex flex-col items-center justify-center text-muted-foreground">
          <MessageSquare className="w-16 h-16 mb-4 opacity-20" />
          <p className="text-base font-medium">Select a conversation</p>
          <p className="text-sm opacity-60">Choose from the list or start a new chat</p>
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">
          {/* Header */}
          <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card flex-shrink-0">
            <button
              className="md:hidden flex-shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => { setSelectedId(null); setOpenedConv(null); setDraft(null); }}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0 text-sm font-bold text-primary">
              {displayName.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              {editingName ? (
                <div className="flex items-center gap-1.5">
                  <Input
                    autoFocus
                    value={editNameValue}
                    onChange={e => setEditNameValue(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter") handleSaveName();
                      if (e.key === "Escape") setEditingName(false);
                    }}
                    placeholder="Contact ka naam"
                    className="h-7 text-sm bg-background"
                  />
                  <Button size="icon" className="h-7 w-7 flex-shrink-0" onClick={handleSaveName} disabled={updateContact.isPending} title="Save">
                    <Check className="w-3.5 h-3.5" />
                  </Button>
                  <Button size="icon" variant="outline" className="h-7 w-7 flex-shrink-0" onClick={() => setEditingName(false)} title="Cancel">
                    <X className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="font-semibold text-sm truncate">{displayName}</p>
                    {contactId && (
                      <button
                        onClick={startEditName}
                        className="flex-shrink-0 text-muted-foreground hover:text-foreground"
                        title="Naam edit karein"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground truncate">{activeContactPhone}</p>
                </>
              )}
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {activeAssignedAgent && (
                <span className="text-xs text-primary hidden sm:block">
                  @{activeAssignedAgent.name || activeAssignedAgent.username}
                </span>
              )}
              {contactId && (
                <Button
                  size="sm"
                  variant={showNotes ? "default" : "outline"}
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => setShowNotes(!showNotes)}
                >
                  <StickyNote className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Notes</span>
                </Button>
              )}
              {manager && selectedId && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs text-red-500 hover:text-red-600 hover:bg-red-500/10 border-red-500/30"
                  onClick={handleDeleteConversation}
                  disabled={deleteConversation.isPending}
                  title="Delete conversation"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Delete</span>
                </Button>
              )}
            </div>
          </div>

          {/* Ownership warning */}
          {isOwnedByOther && (
            <div className="flex items-center gap-2 px-4 py-2 bg-yellow-500/10 border-b border-yellow-500/30 text-yellow-600 dark:text-yellow-400 flex-shrink-0">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <p className="text-xs">This customer is assigned to another agent. You cannot send messages.</p>
            </div>
          )}

          <div className="flex flex-1 overflow-hidden">
            {/* Messages */}
            <div className="flex-1 flex flex-col overflow-hidden min-w-0">
              <div className="flex-1 overflow-y-auto px-4 py-4">
                {msgsLoading ? (
                  <div className="space-y-3">
                    {Array(4).fill(0).map((_, i) => (
                      <div key={i} className={cn("flex", i % 2 === 0 ? "justify-end" : "justify-start")}>
                        <Skeleton className="h-12 w-48 rounded-2xl" />
                      </div>
                    ))}
                  </div>
                ) : (messages as MsgType[] | undefined)?.length === 0 ? (
                  <div className="flex items-center justify-center h-full text-muted-foreground">
                    <div className="text-center">
                      <MessageSquare className="w-10 h-10 mx-auto mb-2 opacity-20" />
                      <p className="text-sm">No messages yet. Say hello!</p>
                    </div>
                  </div>
                ) : (
                  (messages as MsgType[] | undefined)?.map(msg => <MessageBubble key={msg.id} msg={msg} />)
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Send box */}
              <div className="border-t border-border p-3 bg-card flex-shrink-0">
                <div className="flex gap-2 items-end">
                  <Textarea
                    ref={textareaRef}
                    placeholder={isOwnedByOther ? "Cannot send — assigned to another agent" : "Type a message... (Enter to send)"}
                    className="flex-1 min-h-[44px] max-h-28 resize-none bg-background text-sm leading-relaxed"
                    value={messageText}
                    onChange={e => setMessageText(e.target.value)}
                    disabled={!!isOwnedByOther}
                    onKeyDown={e => {
                      if (e.key === "Enter" && !e.shiftKey && !e.repeat) { e.preventDefault(); handleSend(); }
                    }}
                  />
                  <Button
                    onClick={handleSend}
                    disabled={!messageText.trim() || sendMessage.isPending || isStarting || !!isOwnedByOther}
                    size="icon"
                    className="h-10 w-10 flex-shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </Button>
                </div>
                <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                  <span className="text-xs text-muted-foreground">Bhej rahe hain is number se:</span>
                  <span className="flex items-center gap-1 text-xs font-mono text-primary border border-primary/40 rounded px-2 py-0.5">
                    <Phone className="w-3 h-3" />
                    {activeFromNumber || "—"}
                  </span>
                  <span className="text-xs text-muted-foreground">· Shift+Enter = nai line</span>
                </div>
              </div>
            </div>

            {/* Notes panel */}
            {showNotes && contactId && (
              <div className="w-60 border-l border-border flex flex-col bg-card flex-shrink-0">
                <div className="px-3 py-2.5 border-b border-border flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <StickyNote className="w-3.5 h-3.5 text-primary" />
                    <span className="text-xs font-semibold">Private Notes</span>
                  </div>
                  <button onClick={() => setShowNotes(false)} className="text-muted-foreground hover:text-foreground text-xs">✕</button>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-2">
                  {(notes as NoteType[] | undefined)?.map(note => (
                    <div key={note.id} className="bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-2.5 group">
                      <p className="text-xs text-foreground whitespace-pre-wrap">{note.body}</p>
                      <div className="flex items-center justify-between mt-1.5">
                        <span className="text-xs text-muted-foreground">{note.agentName || "You"}</span>
                        <button
                          onClick={() => {
                            deleteNote.mutate({ contactId, id: note.id });
                            queryClient.invalidateQueries({ queryKey: getListNotesQueryKey(contactId) });
                          }}
                          className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {(!(notes as NoteType[] | undefined) || (notes as NoteType[] | undefined)!.length === 0) && (
                    <p className="text-xs text-muted-foreground text-center py-6">No notes yet</p>
                  )}
                </div>
                <div className="p-2 border-t border-border">
                  <Textarea
                    placeholder="Add a private note..."
                    className="min-h-[56px] resize-none bg-background text-xs"
                    value={newNoteText}
                    onChange={e => setNewNoteText(e.target.value)}
                  />
                  <Button
                    size="sm"
                    className="w-full mt-1.5 h-7 text-xs"
                    onClick={handleAddNote}
                    disabled={!newNoteText.trim() || createNote.isPending}
                  >
                    Add Note
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
