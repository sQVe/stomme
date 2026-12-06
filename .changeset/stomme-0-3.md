---
"@sqve/stomme": minor
"@sqve/stomme-ts-imports": minor
---

Release stomme as a TypeScript CLI on npm. Add `@sqve/stomme` as an exact development dependency
and run `stomme check`. The mise pin is gone. `stomme.toml` no longer takes `language` or
`version`, and it names the project's full check in `full_check`. The imports plugin reads the new
`stomme.toml`. A project moves to 0.3 by deleting `docs/stomme/` and running `stomme sync`.
