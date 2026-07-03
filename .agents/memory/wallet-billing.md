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
- **Telnyx returns real per-message cost via `GET /v2/messages/{id}`, but the field differs by direction: OUTBOUND → `data.cost.amount`; INBOUND → `data.cost.cost`.** (Reading `cost.amount` on inbound returns null — that's why it looked missing.) Also `data.parts` for part count. Use to audit real cost vs. charged rate.

# Profit floor — the flat SMS rate MUST stay above real Telnyx cost
- Measured (US/Canada, July 2026): Telnyx real cost ≈ **$0.0096/part average**, up to **~$0.0113/part** for US A2P (10DLC carrier pass-through fees). Canada similar.
- The app's flat destination-agnostic rate must exceed the *most expensive* destination in use or the owner loses money. At $0.008 the owner was running a per-part LOSS; raised to **$0.015/part** for a safe margin on US/CA.
- **Why:** owner's whole business is the markup (agent rate − Telnyx cost). A flat rate below any active destination's real cost silently drains the Telnyx balance.
- **How to apply:** before lowering SMS_RATE_PER_PART or enabling new destinations (esp. Europe, ~$0.03–0.10+/part), re-check real cost via the GET /messages cost field. MMS ($0.15 flat, inbound only) has huge margin — inbound MMS real cost ~$0.005–0.01.

# Billing mode toggle (profit vs cost pass-through)
- Global admin toggle stored in settings table key `billing_mode` = "profit" (default) | "cost". Read via `getBillingMode()` in api-server billing-mode lib; defaults to "profit" when missing/invalid.
- "profit" → charge agents the marked-up rate (SMS_RATE_PER_PART, MMS_RATE). "cost" → charge Telnyx real cost (SMS_COST_PER_PART ≈0.0096/part, MMS_COST ≈0.005) = pass-through, zero margin.
- `smsCost(parts, mode)` and `mmsCost(mode)` are mode-aware; charging code in messages.ts (outbound) + webhook.ts (inbound SMS+MMS) must call getBillingMode() then pass mode.
- Admin-only endpoints: `GET/POST /settings/billing-mode` (requireAuth+requireAdmin), return {mode, smsRate, mmsRate, smsCost, mmsCost}. UI = Switch in settings.tsx (ON=profit).
- **Why:** owner wanted a one-button switch to optionally run at cost (no markup) for some periods. Cost rates are fixed approximations of measured Telnyx cost, NOT per-message actuals.

# MMS billing (inbound only)
- MMS = flat MMS_RATE ($0.15), NOT per-part. App does NOT send MMS yet — only inbound MMS is billed.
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
