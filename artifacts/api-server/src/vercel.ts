import type { IncomingMessage, ServerResponse } from "node:http";
import app from "./app";

// Vercel's catch-all API function forwards the original /api/* request here.
export default function handler(req: IncomingMessage, res: ServerResponse) {
  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
