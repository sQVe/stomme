---
"@sqve/stomme-ts-style": patch
---

Turn off `unicorn/no-array-method-this-argument`. It reported the callback of
`Effect.forEach(items, run)` as a `thisArg`. Delete any disable directive for the rule, because the
house style reports an unused directive as an error.
