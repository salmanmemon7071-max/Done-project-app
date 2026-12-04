import { createRequire } from "node:module";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set before seeding the admin user.");
}

const requireFromDb = createRequire(
  new URL("../../lib/db/package.json", import.meta.url),
);
const requireFromApi = createRequire(new URL("./package.json", import.meta.url));

const pg = requireFromDb("pg");
const bcrypt = requireFromApi("bcryptjs");

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

try {
  const existing = await pool.query(
    "SELECT id FROM users WHERE role = 'super_admin' LIMIT 1",
  );

  if (existing.rowCount === 0) {
    const passwordHash = await bcrypt.hash("admin123", 10);
    const inserted = await pool.query(
      `INSERT INTO users (username, password_hash, name, role, status)
       VALUES ('admin', $1, 'Administrator', 'super_admin', 'active')
       RETURNING id`,
      [passwordHash],
    );
    const adminId = inserted.rows[0].id;
    await pool.query(
      `INSERT INTO wallets (user_id, balance)
       VALUES ($1, '500')
       ON CONFLICT (user_id) DO NOTHING`,
      [adminId],
    );
    console.log("Default super admin created: username=admin, password=admin123");
  } else {
    console.log("Admin user already exists; seed skipped.");
  }
} finally {
  await pool.end();
}
