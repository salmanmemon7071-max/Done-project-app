---
name: dev vs prod database & publishing
description: TheVinreports has separate dev and production Postgres DBs; how changes reach prod.
---

# Dev vs prod database separation
- The published (autoscale) deployment uses a SEPARATE Postgres DB from the dev workspace. Data, admin passwords, and rows differ between them.
- `executeSql`/database tool against **production is READ-ONLY** — you cannot mutate prod data (e.g. reset an admin password) directly from here.
- **How to apply:** schema changes (`db push`) and code changes only affect dev until the user RE-PUBLISHES. After schema/billing changes, remind the user to re-publish so production picks them up.
- The dev link (sisko.replit.dev) only serves while the workspace is running; the live app is the `.replit.app` autoscale URL.
