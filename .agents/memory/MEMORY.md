# Memory Index

- [Conversation identity & ownership](conversation-identity.md) — keyed by assigned user + customer; per-agent conversations across sender numbers; tenant-scoped REST/socket access.
- [Wallet & billing](wallet-billing.md) — per-part SMS + flat MMS rates, credit-only agent history, super-admin/admin wallet transfers, negative-balance rules.
- [Telnyx two-way SMS](telnyx-two-way-sms.md) — webhook versions (v1/v2), inbound/outbound send flow.
- [Dev/prod DB separation](dev-prod-db.md) — dev DB separate from autoscale prod; changes need re-publish; executeSql prod is read-only.
- [Tool output scrambling](tool-output-obfuscation.md) — grep/bash/explore TEXT output scrambles identifiers (switch→ln, transfer→n); trust read/edit, not grep.
- [Blocked-storage resilience](blocked-storage-resilience.md) — browsers can throw on localStorage; use safeStorage everywhere + keep api-client token getter pointed at the same store or blocked sessions 401.
- [Agent Performance stats & reset](agent-performance-stats.md) — daily/weekly reset at 4 AM PKT (Asia/Karachi); agent.name is often "" not NULL so fall back with truthy check, not `??`.
- [Session invalidation](session-invalidation.md) — password change bumps users.tokenVersion; JWT carries it, requireAuth+socket handshake reject mismatches, disconnectUser drops live sockets. Use version not iat timestamp.
- [Chat retention & cleanup](chat-retention-cleanup.md) — 120h/5-day auto-delete keyed on last activity (coalesce lastMessageAt,createdAt); keep GET /conversations a single JOIN with SQL-side filters (no N+1) or agents hang.
- [Per-agent contact lists](contact-isolation.md) — one contact/name per agent per phone; admins see their own agents; super admins see all; conversations resolve names via owner-scoped join.
