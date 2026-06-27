import { Server as SocketIOServer } from "socket.io";
import type { Server as HttpServer } from "http";

let io: SocketIOServer | null = null;

export function initSocket(server: HttpServer): SocketIOServer {
  io = new SocketIOServer(server, {
    cors: { origin: "*", methods: ["GET", "POST"] },
    path: "/api/socket.io",
  });

  io.on("connection", (socket) => {
    const userId = socket.handshake.query.userId;
    if (userId) {
      socket.join(`user:${userId}`);
    }

    socket.on("join_conversation", (conversationId: number) => {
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

export function emitNewMessage(conversationId: number, message: unknown) {
  io?.to(`conversation:${conversationId}`).emit("new_message", message);
  io?.emit("conversation_updated", { conversationId });
}

export function emitConversationUpdated(conversationId: number, data: unknown) {
  io?.emit("conversation_updated", { conversationId, ...data as object });
}
