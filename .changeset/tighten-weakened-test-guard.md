---
"@sqve/stomme": minor
---

Extend `weakened-test` in `stomme check` to catch three more ways tests are weakened. Existing
projects may fail after updating:

- Deleted property test declarations (`prop(`, `it.prop(`, `test.prop(`, `it.effect.prop(`,
  `it.live.prop(`, `it.scoped.prop(`, `it.scopedLive.prop(`, and their `.skip`/`.only` variants) are
  now reported, and added `.skip` property forms fail as test skips.
- Added `.todo(` calls (`it.todo(`, `test.todo(`, `describe.todo(`, `suite.todo(`, and Effect
  `.todo(` variants) now fail as test skips.
- Added `// Stryker disable` and `/* Stryker disable` comments now fail as suppressions.
