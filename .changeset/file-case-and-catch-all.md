---
"@sqve/stomme": minor
---

`stomme check` now enforces `typescript-file-case` and `typescript-catch-all-name` again. A
TypeScript file name must be camelCase, or PascalCase when the file exports a class of that name.
A test of such a class file, or of a `.tsx` component, may be PascalCase too. With the `react`
layer selected, `.tsx` files are left to that layer. A TypeScript file or a folder that holds
TypeScript files must not be named `shared`, `utils`, `helpers`, `common` or `types`. The check no
longer reads `skeleton`, `vendor` or `target` folders.
