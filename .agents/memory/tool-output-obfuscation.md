---
name: Tool output word-scrambling (grep/bash text)
description: bash/rg/explore TEXT output scrambles certain identifiers; read/edit tools show truth
---
Some tool TEXT output (bash `rg`/`grep`, explore summaries) scrambles certain
identifiers in TheVinreports repo: e.g. "switch"→"ln", "transfer"→"n",
"conversations"→"ln" appear in grep output, but the ACTUAL files are correct
(verified: `switch.tsx` raw shows `SwitchPrimitives`/`@radix-ui/react-switch`).

**Why:** Caused wasted time chasing non-existent "obfuscated" identifiers.
**How to apply:** Trust the `read`/`edit` tools (and `sed | cat -A`) for real
identifier names. Do NOT trust `rg`/grep/explore text output for exact names in
this repo. Verify any name via `read` before editing.
