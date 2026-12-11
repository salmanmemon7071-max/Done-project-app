import { Router } from "express";
import { db } from "@workspace/db";
import { messagesTable, conversationsTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { requireAuth, type AuthRequest } from "../middlewares/auth.js";
import { canAccessConversation } from "../lib/access.js";
import { HttpError } from "../lib/http-error.js";
import { sendConversationMessage } from "../lib/send-message.js";

const router = Router();

router.get("/conversations/:conversationId/messages", requireAuth, async (req: AuthRequest, res) => {
  const conversationId = parseInt(req.params.conversationId as string, 10);
  const [conv] = await db.select().from(conversationsTable)
    .where(eq(conversationsTable.id, conversationId)).limit(1);
  if (!conv) { res.status(404).json({ error: "Conversation not found" }); return; }
  if (!(await canAccessConversation(req.user!, conv))) {
    res.status(403).json({ error: "You are not allowed to view this conversation." }); return;
  }
  const msgs = await db.select().from(messagesTable)
    .where(eq(messagesTable.conversationId, conversationId))
    .orderBy(desc(messagesTable.createdAt));
  res.json(msgs.map(m => ({
    id: m.id, conversationId: m.conversationId, direction: m.direction,
    body: m.body, status: m.status, fromNumber: m.fromNumber, toNumber: m.toNumber,
    agentId: m.agentId, telnyxMessageId: m.telnyxMessageId, mediaUrl: m.mediaUrl,
    createdAt: m.createdAt.toISOString(),
  })).reverse());
});

router.post("/conversations/:conversationId/messages", requireAuth, async (req: AuthRequest, res) => {
  const conversationId = parseInt(req.params.conversationId as string, 10);
  try {
    const formatted = await sendConversationMessage(req.user!, conversationId, req.body.body);
    res.status(201).json(formatted);
  } catch (err) {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    throw err;
  }
});

export default router;