---
"@sqve/stomme": minor
"@sqve/stomme-ts-imports": minor
---

Release stomme as a TypeScript CLI on npm. Add `@sqve/stomme` as an exact development dependency
and run `stomme check`. The mise pin is gone. `stomme.toml` no longer takes `language` or
`version`, and it names the project's full check in `full_check`. The imports plugin reads the new
`stomme.toml`.

To move a project to 0.3:

1. Remove the stomme mise pin, and `language` and `version` from `stomme.toml`. Add `full_check`
   to `stomme.toml`: the argument list of the project's full check, such as
   `["pnpm", "run", "check"]`.
2. Add `@sqve/stomme` as an exact development dependency and replace `mise exec -- stomme check`
   with `stomme check`.
3. Pin the `sync-update.yml` and `ocr-review.yml` calls to the 0.3.0 release commit with a
   `# v0.3.0` comment.
4. Delete `docs/stomme/`, run `stomme sync` through the package manager, such as
   `pnpm exec stomme sync`, then install again, because `sync` moves the pins of the other stomme
   packages.
