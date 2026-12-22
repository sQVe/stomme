---
"@sqve/stomme-style": minor
"@sqve/stomme": minor
---

Projects that write their own CSS can opt in to shared Stylelint rules. Extend
`@sqve/stomme-style/stylelint` in `stylelint.config.ts`, install `stylelint` and
`stylelint-config-standard`, and pass `--css` to `stomme-style`. The style check then covers CSS,
and `--fix` fixes what Stylelint can fix. Projects that do not pass `--css` need no change.

`stomme sync` adds a stylesheet guide, which agents read when they add or edit CSS.
