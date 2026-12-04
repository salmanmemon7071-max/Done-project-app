import { Server as SocketIOServer } from "socket.io";
import type { Server as HttpServer } from "http";
import { db } from "@workspace/db";
import { conversationsTable, phonesTable, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { verifyToken } from "./auth.js";
import { canAccessConversation } from "./access.js";

let io: SocketIOServer | null = null;

interface SocketUser { id: number; username: string; role: string; }

/**
 * Resolve the users who should receive realtime notifications for a
 * conversation: the assigned agent, their tenant admin (and/or the admin who
 * owns the sender number), plus every Super Admin. Tenant admins never receive
 * events for another admin's conversations.
 */
async function notificationUserIds(
  conversationId: number,
  fromNumber: string | null,
): Promise<number[]> {
  const ids = new Set<number>();
  const [conv] = await db.select().from(conversationsTable)
    .where(eq(conversationsTable.id, conversationId)).limit(1);

  let phone: typeof phonesTable.$inferSelect | undefined;
  if (fromNumber) {
    [phone] = await db.select().from(phonesTable)
      .where(eq(phonesTable.number, fromNumber)).limit(1);
  }

  const assignedUserId = conv?.assignedAgentId ?? phone?.assignedAgentId ?? null;
  if (assignedUserId) ids.add(assignedUserId);
  if (phone?.ownerAdminId) ids.add(phone.ownerAdminId);

  const parentId = assignedUserId ?? phone?.assignedAgentId ?? null;
  if (parentId) {
    const [assignedUser] = await db.select({
      role: usersTable.role,
      parentAdminId: usersTable.parentAdminId,
    }).from(usersTable).where(eq(usersTable.id, parentId)).limit(1);
    if (assignedUser?.role === "agent" && assignedUser.parentAdminId) {
      ids.add(assignedUser.parentAdminId);
    }
  }

  return [...ids];
}

export function initSocket(server: HttpServer): SocketIOServer {
  io = new SocketIOServer(server, {
    cors: { origin: "*", methods: ["GET", "POST"] },
    path: "/api/socket.io",
  });

  // Authenticate every socket connection via JWT. Never trust a client-sent userId.
  // Also reject tokens whose version is stale (password changed since issue).
  io.use(async (socket, next) => {
    const token = (socket.handshake.auth?.token
      || socket.handshake.query?.token) as string | undefined;
    const payload = token ? verifyToken(token) : null;
    if (!payload) { next(new Error("Unauthorized")); return; }
    const [u] = await db.select().from(usersTable)
      .where(eq(usersTable.id, payload.userId)).limit(1);
    if (!u || u.status !== "active" || u.tokenVersion !== payload.tokenVersion) {
      next(new Error("Unauthorized")); return;
    }
    (socket.data as { user: SocketUser }).user = {
      id: u.id, username: u.username, role: u.role,
    };
    next();
  });

  io.on("connection", (socket) => {
    const user = (socket.data as { user: SocketUser }).user;
    socket.join(`user:${user.id}`);
    if (user.role === "super_admin") socket.join("super_admins");

    socket.on("join_conversation", async (conversationId: number) => {
      const [conv] = await db.select().from(conversationsTable)
        .where(eq(conversationsTable.id, conversationId)).limit(1);
      if (!conv) return;
      if (!(await canAccessConversation(user, conv))) return;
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

// Force-disconnect all live sockets for a user (e.g. after password change).
export function disconnectUser(userId: number): void {
  io?.in(`user:${userId}`).disconnectSockets(true);
}

async function emitConversationEvent(event: string, conversationId: number, fromNumber: string | null, payload: unknown) {
  if (!io) return;
  const userIds = await notificationUserIds(conversationId, fromNumber);
  const rooms = ["super_admins", ...userIds.map(id => `user:${id}`)];
  io.to(rooms).emit(event, payload);
}

// new_message goes only to the (authorized) conversation room. conversation_updated
// is scoped to the assigned agent + tenant admin + super admins — never to other
// tenants or the whole system.
export async function emitNewMessage(conversationId: number, message: unknown, fromNumber: string | null) {
  io?.to(`conversation:${conversationId}`).emit("new_message", message);
  const m = message as { direction?: string; id?: number } | null;
  await emitConversationEvent("conversation_updated", conversationId, fromNumber, {
    conversationId, direction: m?.direction, messageId: m?.id,
  });
}

export async function emitConversationUpdated(conversationId: number, fromNumber: string | null, data: unknown) {
  await emitConversationEvent("conversation_updated", conversationId, fromNumber, {
    conversationId, ...(data as object),
  });
}
