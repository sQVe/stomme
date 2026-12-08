---
"@sqve/stomme": minor
---

The reusable sync workflow takes an optional `after-sync` input: a shell command it runs after
`stomme sync` and commits the files it writes with the sync. A project that renders files from the synced
guides can refresh them on the Renovate branch, so CI does not fail there.
