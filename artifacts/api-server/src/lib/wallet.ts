import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

// Super Admin wallets are unlimited. This is a role-level property, so no
// balance migration or sentinel number is needed.
export async function isUnlimitedWalletUser(userId: number): Promise<boolean> {
  const [user] = await db.select({ role: usersTable.role })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  return user?.role === "super_admin";
}
