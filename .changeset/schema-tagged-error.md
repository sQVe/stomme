---
'@sqve/stomme-ts-style': patch
---

Turn off `unicorn/throw-new-error`. It reported every call of a function named like an error, such
as Effect's `Schema.TaggedError<Self>()` factory in a class's `extends` clause.
`unicorn/new-for-builtins` still requires `new Error()`.
