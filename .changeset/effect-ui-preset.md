---
'@sqve/stomme-ts-style': minor
---

Add the `effectUi` preset. It lets a `const` made by a call on an `effect` or `@effect/ui` import,
or by `.pipe` on a PascalCase value, use a PascalCase name, as Effect UI components, mounts, and
schemas do. The `naming-convention` rule takes this list as its `pascalCaseCallModules` option.
