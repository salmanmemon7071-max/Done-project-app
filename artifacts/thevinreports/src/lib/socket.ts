import { io, type Socket } from "socket.io-client";
import { safeStorage } from "./safeStorage";

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    // Vercel serverless functions cannot host a persistent Socket.IO server.
    // In that deployment we use short polling instead (see conversations page).
    if (import.meta.env.VITE_DISABLE_SOCKET === "true") {
      socket = {
        on() { return this; },
        off() { return this; },
        emit() { return this; },
        disconnect() { return this; },
      } as unknown as Socket;
      return socket;
    }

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
