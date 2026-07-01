import { Server as SocketIOServer } from "socket.io";
import type { Server as HttpServer } from "http";
import { db } from "@workspace/db";
import { conversationsTable, phonesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { verifyToken } from "./auth.js";

let io: SocketIOServer | null = null;

interface SocketUser { id: number; username: string; role: string; }

// A conversation belongs to whoever its fromNumber is assigned to.
async function ownerAgentOf(fromNumber: string | null): Promise<number | null> {
  if (!fromNumber) return null;
  const [phone] = await db.select().from(phonesTable)
    .where(eq(phonesTable.number, fromNumber)).limit(1);
  return phone?.assignedAgentId ?? null;
}

export function initSocket(server: HttpServer): SocketIOServer {
  io = new SocketIOServer(server, {
    cors: { origin: "*", methods: ["GET", "POST"] },
    path: "/api/socket.io",
  });

  // Authenticate every socket connection via JWT. Never trust a client-sent userId.
  io.use((socket, next) => {
    const token = (socket.handshake.auth?.token
      || socket.handshake.query?.token) as string | undefined;
    const payload = token ? verifyToken(token) : null;
    if (!payload) { next(new Error("Unauthorized")); return; }
    (socket.data as { user: SocketUser }).user = {
      id: payload.userId, username: payload.username, role: payload.role,
    };
    next();
  });

  io.on("connection", (socket) => {
    const user = (socket.data as { user: SocketUser }).user;
    socket.join(`user:${user.id}`);
    if (user.role === "admin") socket.join("admins");

    socket.on("join_conversation", async (conversationId: number) => {
      const [conv] = await db.select().from(conversationsTable)
        .where(eq(conversationsTable.id, conversationId)).limit(1);
      if (!conv) return;
      if (user.role !== "admin" && (await ownerAgentOf(conv.fromNumber)) !== user.id) return;
      socket.join(`conversation:${conversationId}`);
    });

    socket.on("leave_conversation", (conversationId: number) => {
      socket.leave(`conversation:${conversationId}`);
    });

    socket.on("disconnect", () => {});
  });

  return io;
}

export function getIo(): SocketIOServer | null {
  return io;
}

// new_message goes only to the (authorized) conversation room. conversation_updated
// is scoped to the owning agent + admins — never broadcast globally.
export async function emitNewMessage(conversationId: number, message: unknown, fromNumber: string | null) {
  io?.to(`conversation:${conversationId}`).emit("new_message", message);
  const owner = await ownerAgentOf(fromNumber);
  if (owner) io?.to(`user:${owner}`).emit("conversation_updated", { conversationId });
  io?.to("admins").emit("conversation_updated", { conversationId });
}

export async function emitConversationUpdated(conversationId: number, fromNumber: string | null, data: unknown) {
  const owner = await ownerAgentOf(fromNumber);
  if (owner) io?.to(`user:${owner}`).emit("conversation_updated", { conversationId, ...data as object });
  io?.to("admins").emit("conversation_updated", { conversationId, ...data as object });
}
