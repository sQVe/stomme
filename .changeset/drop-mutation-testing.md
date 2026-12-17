---
"@sqve/stomme": minor
---

Drop mutation testing from the shared foundation. Shared ADR 0009 now covers only the size and
structure review signals, and the release no longer pins `@sqve/mutation`, so `stomme sync` leaves
that package alone. Remove `@sqve/mutation` and its Stryker setup from projects that still use it.
