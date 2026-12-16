---
"@sqve/stomme": minor
---

Close four gaps where `stomme check` passed silently. Existing projects may fail after updating:

- `weakened-test` now detects deleted test cases whose quoted name wraps onto the line after `(`
  (such as formatted `it.effect(\n  '...',\n)` calls). Keep the test case, or label the pull request
  `stomme:deleted-tests` when removing its behavior.
- `package-pin` now reports `@sqve/stomme` in the root `package.json` when it is declared under
  `dependencies` or when its `devDependencies` version is not the exact running version (such as
  `"^0.9.0"`). Pin `@sqve/stomme` to the exact version under `devDependencies` in `package.json`.
- `package-pin` now checks `vite-plus` against the release pin (`1.8.0`), `stomme sync` updates a
  declared `vite-plus` to that pin, and the shared Renovate preset disables standalone `vite-plus`
  updates. Run `stomme sync` and reinstall dependencies if `vite-plus` differs.
- `typescript-file-case` now checks `.tsx` files even when the `react` layer is selected. PascalCase
  component files (and their tests) and camelCase `.tsx` files still pass; rename invalid `.tsx`
  files such as snake_case or kebab-case names to camelCase, or PascalCase for a component or class
  file.
