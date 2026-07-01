---
name: Blocked-storage resilience
description: Why all localStorage access must be guarded and how the API token getter must stay in sync with the auth store.
---

# Blocked-storage resilience

Some browsers/contexts (privacy mode, blocked site data, sandboxed iframes) make
`window.localStorage` **throw** on access: `Failed to read the 'localStorage'
property from 'Window': Access is denied for this document.` An unguarded read in
a top-level provider (e.g. a theme/auth context initializer) crashes the whole app
at render, so login shows a runtime-error overlay.

## Rule
- Never touch `localStorage` directly in app code. Use the `safeStorage` helper
  (`artifacts/thevinreports/src/lib/safeStorage.ts`) — it probes availability once
  and falls back to an in-memory `Map`, guarding every get/set/remove in try/catch.
- The shared API client (`lib/api-client-react/src/custom-fetch.ts`) has its own
  default token getter that reads `localStorage`; it is now try/catch-guarded, but
  the web app **must override it** via `setAuthTokenGetter(() => safeStorage.getItem("auth_token"))`
  (done once at module load in `AuthContext.tsx`).

**Why:** If auth writes the token through `safeStorage` (in-memory when blocked)
but the API client reads raw `localStorage`, blocked-storage sessions get a token
in state yet every authenticated request 401s — login "succeeds" then everything
fails. Both sides must read/write the *same* store.

**How to apply:** Any new place that persists client state (tokens, prefs, flags)
goes through `safeStorage`. Any new API client init must keep its token getter
pointed at the same `safeStorage` key the auth layer writes.
