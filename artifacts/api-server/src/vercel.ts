import type { IncomingMessage, ServerResponse } from "node:http";
import app from "./app";

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

// Vercel rewrites /api/* to this single function. Regular Vercel functions
// normally receive the original URL; the fallbacks keep Express routing working
// if the platform exposes the function path instead.
export default function handler(req: IncomingMessage, res: ServerResponse) {
  const originalUrl =
    firstHeader(req.headers["x-vercel-original-url"]) ??
    firstHeader(req.headers["x-original-url"]) ??
    firstHeader(req.headers["x-forwarded-uri"]);

  if (originalUrl?.startsWith("/")) {
    req.url = originalUrl;
  } else if (req.url && !req.url.startsWith("/api")) {
    req.url = `/api${req.url.startsWith("/") ? "" : "/"}${req.url}`;
  } else if (req.url?.startsWith("/api/index.mjs")) {
    req.url = `/api${req.url.slice("/api/index.mjs".length)}`;
  }

  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
