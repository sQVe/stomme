---
"@sqve/stomme-ts-style": major
"@sqve/stomme-ts-imports": minor
---

The style package now loads `@sqve/stomme-ts-imports` and turns on `stomme-imports/module-boundaries`
and `stomme-imports/role-imports` in every project, with or without `STOMME_STYLE`. A project whose
`stomme.toml` has module rows or roles now fails lint on an import that breaks them.

Module rows use `path` instead of `entry`. A row claims a file or a whole folder, and `open = true`
makes every file of a folder module public. Imports between `[roles]` paths follow the shared role
directions. Without a `stomme.toml`, the plugin reports nothing. Rewrite each row: `entry =
"src/config/config.ts"` becomes `path = "src/config"`, and `entry = "src/errors.ts"` becomes `path =
"src/errors.ts"`.
