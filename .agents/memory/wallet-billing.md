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

# Billing mode selector (3 tiers: high / low / cost)
- Global admin setting stored in settings table key `billing_mode` = "high" (default) | "low" | "cost". Read via `getBillingMode()` in api-server billing-mode lib; defaults to "high" when missing/invalid. LEGACY value "profit" maps to "high".
- SMS rate per tier: high=SMS_RATE_PER_PART ($0.015), low=SMS_RATE_LOW_PER_PART ($0.010), cost=SMS_COST_PER_PART (≈$0.0096, Telnyx pass-through, zero margin). MMS: only "cost" drops to MMS_COST (≈$0.005); "high" & "low" both keep MMS_RATE ($0.15).
- `smsCost(parts, mode)` / `mmsCost(mode)` are mode-aware (default "high"); charging code in messages.ts (outbound) + webhook.ts (inbound SMS+MMS) calls getBillingMode() then passes mode.
- Super-admin-only endpoints: `GET/POST /settings/billing-mode` (requireAuth+requireSuperAdmin), return {mode, smsHigh, smsLow, smsCost, mmsRate, mmsCost}. Tenant admins must NOT see or set rates. Input mode enum [high,low,cost]. UI = 3 buttons in settings.tsx, visible only to super_admin.
- **Why:** owner wanted to pick between full profit, a tighter margin, or run at cost. Rates are fixed approximations of measured Telnyx cost, NOT per-message actuals. When adding a 4th tier: add rate const + extend BillingMode union + normalizeMode + openapi enum + regen + UI button.

# Country-prefix SMS rate override (destination pricing)
- SMS rate can be overridden per country by the APP number's dial prefix, BEFORE the mode rate. In billing.ts: `COUNTRY_SMS_RATES` (array of {prefix, rate}) + `smsRateFor(mode, fromNumber)`; `smsCost(parts, mode, fromNumber?)` takes the app number. Netherlands `+31` = $0.018/part flat.
- The override wins over billing_mode (high/low/cost) — a +31 number bills $0.018 even in cost/low mode.
- **Prefix is matched on the APP's own number (`conv.fromNumber`), NOT the contact.** Inbound webhook stores `fromNumber: to` (our Telnyx number), so both inbound (webhook.ts) and outbound (messages.ts) pass `conv.fromNumber`. MMS is NOT overridden (stays flat MMS_RATE).
- **Why:** Europe (esp. NL) real Telnyx cost is far higher than US/CA ($0.03–0.10+/part vs ~$0.0096), so a flat global rate loses money abroad. NOTE: $0.018 may still be below NL real cost — owner chose it explicitly; re-verify real cost via GET /v2/messages if margin matters.
- **How to add a country:** append `{ prefix, rate }` to COUNTRY_SMS_RATES. No schema/UI change needed (rates are code constants).

# MMS billing (inbound only)
- MMS = flat MMS_RATE ($0.15), NOT per-part. App does NOT send MMS yet — only inbound MMS is billed.
- Detect via isMmsPayload: payload.type === "MMS" OR payload.media[] non-empty (Telnyx inbound webhook).
- Inbound MMS with no caption has empty text → store body "[Picture]" placeholder (media display not built yet).

# Zero-balance & negative wallets
- Outbound send is BLOCKED for admins/agents when balance <= 0 (precheck returns 402). Super Admin is exempt because its wallet is unlimited.
- Deductions (outbound SMS, inbound SMS/MMS) do NOT clamp at 0 — wallet may go NEGATIVE so the agent's debt is visible.
- **Why:** user wants incoming messages always received & charged even at zero balance; admin recharge later nets against the negative.
- Recharge has no 500 cap. New admins/agents start at 0 and stay there until funded.

# Agent ledger visibility (must be server-side)
- Agents can see wallet credits, transfers, and manual deductions. Automatic SMS usage charges are hidden from agent wallet history. Notes/balances/admin metadata stay private.
- **Why:** hiding it only in the frontend still leaks the full ledger via the network response/devtools.
- **How to apply:** enforce in `GET /wallets/:userId/transactions` — if role === "agent", return their own rows with minimal fields only (id, type, amount, createdAt), filtering out type `sms_usage`. Tenant admins are scoped to their own and their agents' wallets; super admin sees all.

# Ownership no longer blocks sending (July 2026 owner decision)
- Any agent may SMS any customer from their OWN assigned number — the 403 "assigned to another agent" block was removed by owner request (no chat-transfer needed).
- Attribution rule: a SUCCESSFUL outbound send reassigns conversations.assignedAgentId to the sender (inbound charges follow the last replier); contact.ownerAgentId is only a first-time fallback. Failed sends must NEVER change either — that was a caught regression.
- **Why:** owner wants agents to freely work the same customer; ownership retained purely for inbound billing attribution.

# Super Admin -> Admin -> Agent wallets/numbers
- Super Admin creates tenant admins, allocates phone numbers to them, and funds
  admin wallets from the super admin's own wallet (`POST /wallets/:userId/transfer`).
- Tenant admins create/manage only their own agents, assign only their allocated
  numbers, and fund agents from their own wallet. They cannot mint/recharge,
  set billing rates, add/import/delete global numbers, or access another tenant.
- Super Admin wallet is unlimited (`Wallet.unlimited` in API, role-derived).
  Transfers from Super Admin credit the receiver without checking or debiting
  the Super Admin balance; the numeric balance is irrelevant. Sending SMS and
  inbound billing skip Super Admin wallets entirely.
- Admins and agents are charged the SAME Super-Admin-configured billing rate
  for outbound/inbound SMS; Super Admin does not get charged.
- Direct `recharge`/`deduct` are super-admin-only. Transfers write paired
  `transfer_out`/`transfer_in` ledger rows in one DB transaction. Tenant admin
  transfers require sufficient sender balance; Super Admin transfers do not.
