---
name: wallet billing (SMS costing & agent visibility)
description: Money-column precision, per-part SMS billing rules, and agent-facing ledger filtering for TheVinreports wallets.
---

# Wallet money-column precision
- All wallet money columns (balance, totalSpent, totalSmsUsage, totalVoipMinutes, and wallet_transactions amount/balanceBefore/balanceAfter) must be `numeric(12,4)`, NOT `(10,2)`.
- **Why:** per-part SMS rate is $0.007; at scale (2 decimals) it rounds to 0.01 and mis-bills. 4 decimals stores 0.007 exactly.
- **How to apply:** any new money column or rate change under $0.01 granularity → keep 4-decimal scale and re-run `pnpm --filter @workspace/db run push`.

# Per-part SMS billing
- Rate is per Telnyx *part*, same inbound & outbound. cost = rate × parts. Helpers live in api-server billing lib (SMS_RATE_PER_PART, computeParts, smsCost).
- Prefer Telnyx-reported part count from the send response; fall back to length-based part calc when absent.
- Outbound: only charge when the send actually succeeded (msgStatus === "sent"), else agents get billed for failed SMS.
- Inbound: charge the owning/assigned agent (assignedAgentId ?? contact.ownerAgentId).
- Telnyx does NOT return real per-message cost via API (GET /messages cost=null); real cost only in message.finalized webhook / billing reports.

# MMS billing (inbound only)
- MMS = flat MMS_RATE ($0.10), NOT per-part. App does NOT send MMS yet — only inbound MMS is billed.
- Detect via isMmsPayload: payload.type === "MMS" OR payload.media[] non-empty (Telnyx inbound webhook).
- Inbound MMS with no caption has empty text → store body "[Picture]" placeholder (media display not built yet).

# Zero-balance & negative wallets
- Outbound send is BLOCKED when agent balance <= 0 (precheck returns 402). Agent cannot send while broke/negative.
- Deductions (outbound SMS, inbound SMS/MMS) do NOT clamp at 0 — wallet may go NEGATIVE so the agent's debt is visible.
- **Why:** user wants incoming messages always received & charged even at zero balance; admin recharge later nets against the negative.
- Recharge caps at 500 (Math.min), which still works from a negative starting balance.

# Agent ledger visibility (must be server-side)
- Agents must NOT see deductions/usage/notes/balances — only admin deposits (type==="recharge").
- **Why:** hiding it only in the frontend still leaks the full ledger via the network response/devtools.
- **How to apply:** enforce in `GET /wallets/:userId/transactions` — if role !== "admin", return recharge rows with minimal fields only. Keep the frontend filter too as defense-in-depth.
