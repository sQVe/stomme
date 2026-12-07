# @sqve/stomme-ts-imports

## 0.3.0

### Minor Changes

- [#162](https://github.com/sQVe/stomme/pull/162)
  [`eb9aa6f`](https://github.com/sQVe/stomme/commit/eb9aa6f660751c852b2e3412639327f71f4d2de8) Thanks
  [@sQVe](https://github.com/sQVe)! - The style package now loads `@sqve/stomme-ts-imports` and
  turns on `stomme-imports/module-boundaries` and `stomme-imports/role-imports` in every project,
  with or without `STOMME_STYLE`. A project whose `stomme.toml` has module rows or roles now fails
  lint on an import that breaks them.

  Module rows use `path` instead of `entry`. A row claims a file or a whole folder, and
  `open = true` makes every file of a folder module public. Imports between `[roles]` paths follow
  the shared role directions. Without a `stomme.toml`, the plugin reports nothing. Rewrite each row:
  `entry = "src/config/config.ts"` becomes `path = "src/config"`, and `entry = "src/errors.ts"`
  becomes `path = "src/errors.ts"`.

- [#165](https://github.com/sQVe/stomme/pull/165)
  [`01b2d5e`](https://github.com/sQVe/stomme/commit/01b2d5e2b92f76cbd3f1accd56a1745ceafaa95d) Thanks
  [@sQVe](https://github.com/sQVe)! - Release stomme as a TypeScript CLI on npm. Add `@sqve/stomme`
  as an exact development dependency and run `stomme check`. The mise pin is gone. `stomme.toml` no
  longer takes `language` or `version`, and it names the project's full check in `full_check`. The
  imports plugin reads the new `stomme.toml`.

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
