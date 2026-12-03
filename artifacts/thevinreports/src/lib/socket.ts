import { io, type Socket } from "socket.io-client";
import { safeStorage } from "./safeStorage";

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)
      ?.trim()
      .replace(/\/+$/, "");
    const token = safeStorage.getItem("auth_token") || "";
    socket = io(apiBaseUrl || window.location.origin, {
      path: `${apiBaseUrl ? "" : base}/api/socket.io`,
      auth: { token },
      transports: ["websocket", "polling"],
    });
  }
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}
