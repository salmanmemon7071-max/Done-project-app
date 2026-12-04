import { createServer } from "http";
import app from "./app.js";
import { logger } from "./lib/logger.js";
import { initSocket } from "./lib/socket.js";
import { startCleanupJob } from "./lib/cleanup.js";
import { db } from "@workspace/db";
import { usersTable, walletsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import bcrypt from "bcryptjs";

const rawPort = process.env["PORT"];
if (!rawPort) throw new Error("PORT environment variable is required but was not provided.");
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) throw new Error(`Invalid PORT value: "${rawPort}"`);

const server = createServer(app);
initSocket(server);

async function seedAdminIfNeeded() {
  const existing = await db.select().from(usersTable).where(eq(usersTable.role, "super_admin")).limit(1);
  if (existing.length === 0) {
    const passwordHash = await bcrypt.hash("admin123", 10);
    const [admin] = await db.insert(usersTable).values({
      username: "admin", passwordHash, name: "Administrator", role: "super_admin", status: "active",
    }).returning();
    const walletExists = await db.select().from(walletsTable).where(eq(walletsTable.userId, admin.id)).limit(1);
    if (!walletExists.length) {
      await db.insert(walletsTable).values({ userId: admin.id, balance: "500" });
    }
    logger.info("Default super admin created: username=admin, password=admin123");
  }
}

server.listen(port, async (err?: Error) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
  await seedAdminIfNeeded().catch(e => logger.error(e, "Seed error"));
  startCleanupJob();
});
