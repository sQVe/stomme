---
"@sqve/stomme-style": patch
---

Report focused and skipped Effect tests inside `layer()` blocks from `@effect/vitest`. Also report
a `layer()` block that is not called at once with an inline callback whose parameter is named `it`,
a copy of `layer`, a use of that `it`, or of a tester it returns such as `it.runIf(condition)`,
through a copy or a helper, and a member of that `it` chosen by a variable.
