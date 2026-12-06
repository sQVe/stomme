---
'@sqve/stomme-ts-style': minor
---

Add the `effectUi` preset. It lets a `const` made by a call on an `effect` or `effect/*` import, or
by `.pipe` on a PascalCase value, use a PascalCase name, as Effect UI components, mounts, and
schemas do. The `naming-convention` rule takes the modules as its `pascalCaseCallModules` option and
the methods, such as `pipe`, as its `pascalCaseMethods` option. The preset also lets a call chain
that starts at the view builder `h`, or whose first call takes an `h` element directly or as an
option, stay inline as an argument, through the new `chainRoots` option of `no-unnamed-arguments`.
