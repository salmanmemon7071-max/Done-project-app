import { io, type Socket } from "socket.io-client";

let socket: Socket | null = null;

export function getSocket(userId?: number): Socket {
  if (!socket) {
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    socket = io(window.location.origin, {
      path: `${base}/api/socket.io`,
      query: userId ? { userId } : {},
      transports: ["websocket", "polling"],
    });
  }
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}
