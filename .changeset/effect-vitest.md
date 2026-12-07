---
"@sqve/stomme-ts-style": minor
---

Support `@effect/vitest` in the `vitest` preset. `vitest/no-standalone-expect` now treats
`it.effect` and `it.live`, with their `each`, `fails`, `prop`, `runIf`, and `skipIf` forms, as test
blocks. The new `stomme-tests/no-focused-or-skipped-effect-tests` rule bans `.only` and `.skip` on
`it.effect` and `it.live`, which the Vitest rules do not see. It loads without the house rules.
