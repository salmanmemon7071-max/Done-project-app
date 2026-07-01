# Memory Index

- [Conversation identity](conversation-identity.md) — conversations keyed by (fromNumber, contactPhone) pair; agents may only use own/unassigned numbers; from-number "chat transfer" feature removed on purpose.
- [Wallet & billing](wallet-billing.md) — per-part SMS + flat MMS rates, recharge-only agent history, negative-balance rules.
- [Telnyx two-way SMS](telnyx-two-way-sms.md) — webhook versions (v1/v2), inbound/outbound send flow.
- [Dev/prod DB separation](dev-prod-db.md) — dev DB separate from autoscale prod; changes need re-publish; executeSql prod is read-only.
- [Tool output scrambling](tool-output-obfuscation.md) — grep/bash/explore TEXT output scrambles identifiers (switch→ln, transfer→n); trust read/edit, not grep.
- [Blocked-storage resilience](blocked-storage-resilience.md) — browsers can throw on localStorage; use safeStorage everywhere + keep api-client token getter pointed at the same store or blocked sessions 401.
