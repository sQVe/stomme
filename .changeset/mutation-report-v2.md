---
"@sqve/stomme": minor
---

Pin `@sqve/mutation` to 0.3.0. Regenerate reports in version 2 and set the report action's
`command` to `npx --yes @sqve/mutation@0.3.0`.

Survivors exit 0 in changed mode. Update CI that expects exit 2 and remove `|| true` to surface errors.
Ignore `.stryker/` and review the [new Stryker defaults](https://github.com/sQVe/mutation/blob/v0.3.0/CHANGELOG.md#030).
