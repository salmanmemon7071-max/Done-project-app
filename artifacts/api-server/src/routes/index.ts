import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import authRouter from "./auth.js";
import usersRouter from "./users.js";
import contactsRouter from "./contacts.js";
import conversationsRouter from "./conversations.js";
import messagesRouter from "./messages.js";
import notesRouter from "./notes.js";
import phonesRouter from "./phones.js";
import walletsRouter from "./wallets.js";
import ownershipRouter from "./ownership.js";
import transfersRouter from "./transfers.js";
import blockedRouter from "./blocked.js";
import logsRouter from "./logs.js";
import dashboardRouter from "./dashboard.js";
import webhookRouter from "./webhook.js";
import exportRouter from "./export.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(usersRouter);
router.use(contactsRouter);
router.use(conversationsRouter);
router.use(messagesRouter);
router.use(notesRouter);
router.use(phonesRouter);
router.use(walletsRouter);
router.use(ownershipRouter);
router.use(transfersRouter);
router.use(blockedRouter);
router.use(logsRouter);
router.use(dashboardRouter);
router.use(webhookRouter);
router.use(exportRouter);

export default router;
