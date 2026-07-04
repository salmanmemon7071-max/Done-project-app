---
name: Session invalidation on password change
description: How JWT sessions are revoked when a password changes (tokenVersion scheme)
---

# Revoking sessions on password change

Password change (self-service `/auth/change-password` OR admin `PATCH /users/:id` with a password) must invalidate every previously-issued JWT for that user, forcing re-login with the new password.

## Mechanism: tokenVersion (NOT timestamp)
- `users.tokenVersion` integer column (default 0). JWT payload carries `tokenVersion` at sign time (login + change-password sign with the CURRENT version).
- `requireAuth` middleware rejects (401) when `payload.tokenVersion !== dbUser.tokenVersion`.
- Any password change increments `tokenVersion` (`sql\`token_version + 1\``), so all old tokens instantly mismatch. Self-change signs & returns a fresh token with the new version; frontend saves it to `auth_token` storage so the self-changer stays logged in.

**Why tokenVersion, not a `passwordChangedAt` timestamp + JWT `iat` comparison:** JWT `iat` is second-granularity. If login and password-change land in the same second, `iat === changedSec` and the stale token survives — a real, reproduced gap. tokenVersion is deterministic with zero timing window. (An earlier passwordChangedAt attempt was scrapped for this reason.)

## Sockets must be covered too
- Socket.IO `io.use` handshake only runs at connect — a live socket keeps its authorization after a password change. So: handshake now also re-checks `tokenVersion` + `status==="active"` against the DB, AND both password-change routes call `disconnectUser(userId)` (`io.in(\`user:${id}\`).disconnectSockets(true)`) to force-drop live sockets immediately.

## Gotchas
- After editing `lib/db/src/schema`, run `pnpm -w run typecheck:libs` (tsc --build) to refresh `@workspace/db` declaration output, or api-server typecheck still sees the OLD inferred row type.
- `drizzle-kit push` needs a TTY for add+drop column (reads it as a rename prompt) and fails non-interactively — apply such column swaps with raw `psql "$DATABASE_URL"` ALTER TABLE, then `push` shows "No changes detected".
- Pre-existing unrelated typecheck errors live in api-server `routes/wallets.ts` (req.params string|string[]) — not from this work.
