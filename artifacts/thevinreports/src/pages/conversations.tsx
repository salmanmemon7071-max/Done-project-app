import { useState, useEffect, useRef } from "react";
import {
  useListConversations, useGetMessages, useSendMessage,
  useMarkConversationRead, useCreateConversation,
  useListNotes, useCreateNote, useDeleteNote,
  getListConversationsQueryKey, getGetMessagesQueryKey, getListNotesQueryKey,
} from "@workspace/api-client-react";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import { getSocket } from "@/lib/socket";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Search, Send, MessageSquare, AlertTriangle, Phone, StickyNote, Trash2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDistanceToNow } from "date-fns";

type FilterType = "all" | "unread" | "assigned_to_me" | "recent";

type ConvType = {
  id: number; contactPhone: string; contactName?: string | null;
  lastMessage?: string | null; lastMessageAt?: string | null;
  unreadCount: number; isRead: boolean; contactId?: number | null;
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
      <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center flex-shrink-0 text-xs font-bold text-primary">
        {displayName.charAt(0).toUpperCase()}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1">
          <span className="text-sm font-medium truncate">{displayName}</span>
          <span className="text-xs text-muted-foreground flex-shrink-0">{time}</span>
        </div>
        <p className="text-xs text-muted-foreground truncate mt-0.5">{conv.lastMessage || "No messages"}</p>
        {conv.assignedAgent && (
          <p className="text-xs text-primary/70 mt-0.5">@{conv.assignedAgent.name || conv.assignedAgent.username}</p>
        )}
      </div>
      {conv.unreadCount > 0 && (
        <Badge className="bg-primary text-primary-foreground text-xs px-1.5 py-0.5 flex-shrink-0">
          {conv.unreadCount}
        </Badge>
      )}
    </button>
  );
}

type MsgType = {
  id: number; direction: string; body: string; status: string;
  fromNumber?: string | null; createdAt: string;
};

function MessageBubble({ msg }: { msg: MsgType }) {
  const isOut = msg.direction === "outbound";
  const time = formatDistanceToNow(new Date(msg.createdAt), { addSuffix: true });
  const statusColor = msg.status === "failed" ? "text-destructive" : msg.status === "delivered" ? "text-green-500" : "text-muted-foreground";
  return (
    <div className={cn("flex mb-3", isOut ? "justify-end" : "justify-start")}>
      <div className={cn(
        "max-w-xs md:max-w-md rounded-2xl px-3 py-2 text-sm",
        isOut ? "bg-primary text-primary-foreground rounded-br-sm" : "bg-card border border-border rounded-bl-sm"
      )}>
        <p className="whitespace-pre-wrap break-words">{msg.body}</p>
        <div className={cn("flex items-center gap-1 mt-1 text-xs", isOut ? "justify-end text-primary-foreground/70" : "text-muted-foreground")}>
          <span>{time}</span>
          {isOut && <span className={statusColor}>• {msg.status}</span>}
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
  const [filter, setFilter] = useState<FilterType>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [messageText, setMessageText] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newNoteText, setNewNoteText] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const { data: conversations, isLoading: convsLoading } = useListConversations({ filter, search: search || undefined });
  const { data: messages, isLoading: msgsLoading } = useGetMessages(selectedId ?? 0, {
    query: { enabled: !!selectedId, queryKey: getGetMessagesQueryKey(selectedId ?? 0) },
  });

  const selectedConv = (conversations as ConvType[] | undefined)?.find(c => c.id === selectedId);
  const contactId = selectedConv?.contactId ?? null;

  const { data: notes } = useListNotes(contactId ?? 0, {
    query: { enabled: !!contactId, queryKey: getListNotesQueryKey(contactId ?? 0) },
  });

  const sendMessage = useSendMessage();
  const markRead = useMarkConversationRead();
  const createConversation = useCreateConversation();
  const createNote = useCreateNote();
  const deleteNote = useDeleteNote();

  const isOwnedByOther = user?.role === "agent" && selectedConv?.assignedAgentId && selectedConv.assignedAgentId !== user.id;

  // Real-time socket
  useEffect(() => {
    const socket = getSocket(user?.id);
    const handleNewMsg = (msg: { conversationId: number }) => {
      queryClient.invalidateQueries({ queryKey: getGetMessagesQueryKey(msg.conversationId) });
      queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
    };
    const handleConvUpdated = () => {
      queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
    };
    socket.on("new_message", handleNewMsg);
    socket.on("conversation_updated", handleConvUpdated);
    return () => {
      socket.off("new_message", handleNewMsg);
      socket.off("conversation_updated", handleConvUpdated);
    };
  }, [user?.id, queryClient]);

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

  function handleSelectConv(id: number) {
    const socket = getSocket(user?.id);
    if (selectedId) socket.emit("leave_conversation", selectedId);
    socket.emit("join_conversation", id);
    setSelectedId(id);
  }

  function handleSend() {
    if (!messageText.trim() || !selectedId) return;
    sendMessage.mutate(
      { conversationId: selectedId, data: { body: messageText.trim() } },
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

  function handleNewChat() {
    if (!newPhone.trim()) return;
    createConversation.mutate(
      { data: { contactPhone: newPhone.trim() } },
      {
        onSuccess: (conv: { id: number }) => {
          setNewPhone("");
          setSelectedId(conv.id);
          queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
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
      {/* Conversation list sidebar */}
      <div className="w-72 flex-shrink-0 flex flex-col border-r border-border bg-card">
        <div className="p-3 border-b border-border">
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
        <div className="px-2 py-1 border-b border-border flex gap-1 flex-wrap">
          {(["all", "unread", "assigned_to_me", "recent"] as FilterType[]).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                "text-xs px-2 py-1 rounded transition-colors",
                filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"
              )}
            >
              {f === "all" ? "All" : f === "unread" ? "Unread" : f === "assigned_to_me" ? "Mine" : "Recent"}
            </button>
          ))}
        </div>

        {/* New chat input */}
        <div className="p-2 border-b border-border flex gap-1">
          <Input
            placeholder="+1234567890"
            className="h-7 text-xs bg-background flex-1"
            value={newPhone}
            onChange={e => setNewPhone(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleNewChat()}
          />
          <Button size="icon" className="h-7 w-7" onClick={handleNewChat} title="Start new chat">
            <Plus className="w-3.5 h-3.5" />
          </Button>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          {convsLoading ? (
            Array(5).fill(0).map((_, i) => <Skeleton key={i} className="h-16 mx-2 my-1 rounded-lg" />)
          ) : filteredConvs?.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
              <MessageSquare className="w-8 h-8 mb-2 opacity-40" />
              <p className="text-xs">No conversations</p>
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

      {/* Right panel */}
      {!selectedId ? (
        <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground">
          <MessageSquare className="w-16 h-16 mb-4 opacity-20" />
          <p className="text-base font-medium">Select a conversation</p>
          <p className="text-sm opacity-70">Choose from the list or start a new chat</p>
        </div>
      ) : (
        <div className="flex-1 flex overflow-hidden">
          {/* Chat area */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card">
              <div>
                <p className="font-semibold text-sm">{selectedConv?.contactName || selectedConv?.contactPhone}</p>
                <div className="flex items-center gap-2">
                  <p className="text-xs text-muted-foreground">{selectedConv?.contactPhone}</p>
                  {selectedConv?.assignedAgent && (
                    <span className="text-xs text-primary">
                      @{selectedConv.assignedAgent.name || selectedConv.assignedAgent.username}
                    </span>
                  )}
                </div>
              </div>
              <a href={`tel:${selectedConv?.contactPhone}`} className="flex items-center gap-1.5 text-xs text-primary hover:underline">
                <Phone className="w-3.5 h-3.5" /><span>Call</span>
              </a>
            </div>

            {/* Ownership warning */}
            {isOwnedByOther && (
              <div className="flex items-center gap-2 px-4 py-2 bg-yellow-500/10 border-b border-yellow-500/30 text-yellow-600 dark:text-yellow-400">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                <p className="text-xs">This customer is assigned to another agent. You cannot send messages.</p>
              </div>
            )}

            {/* Messages */}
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
                  <p className="text-sm">No messages yet. Say hello!</p>
                </div>
              ) : (
                (messages as MsgType[] | undefined)?.map(msg => <MessageBubble key={msg.id} msg={msg} />)
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Send box */}
            <div className="border-t border-border p-3">
              <div className="flex gap-2">
                <Textarea
                  placeholder={isOwnedByOther ? "Cannot send — customer belongs to another agent" : "Type a message... (Enter to send, Shift+Enter for newline)"}
                  className="min-h-[60px] max-h-32 resize-none bg-background text-sm"
                  value={messageText}
                  onChange={e => setMessageText(e.target.value)}
                  disabled={!!isOwnedByOther}
                  onKeyDown={e => {
                    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
                  }}
                />
                <Button
                  onClick={handleSend}
                  disabled={!messageText.trim() || sendMessage.isPending || !!isOwnedByOther}
                  size="icon"
                  className="h-auto"
                >
                  <Send className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>

          {/* Notes panel */}
          {contactId && (
            <div className="w-64 border-l border-border flex flex-col bg-card">
              <div className="px-3 py-3 border-b border-border flex items-center gap-2">
                <StickyNote className="w-4 h-4 text-primary" />
                <span className="text-sm font-medium">Private Notes</span>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {(notes as NoteType[] | undefined)?.map(note => (
                  <div key={note.id} className="bg-background rounded-lg p-2.5 border border-border group">
                    <p className="text-xs text-foreground whitespace-pre-wrap">{note.body}</p>
                    <div className="flex items-center justify-between mt-1.5">
                      <span className="text-xs text-muted-foreground">{note.agentName || "Unknown"}</span>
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
                  <p className="text-xs text-muted-foreground text-center py-4">No notes yet</p>
                )}
              </div>
              <div className="p-2 border-t border-border">
                <Textarea
                  placeholder="Add a private note..."
                  className="min-h-[60px] resize-none bg-background text-xs"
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
      )}
    </div>
  );
}
