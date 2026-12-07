---
"@sqve/stomme": minor
---

`stomme init` writes `@sqve/stomme-style` and the `stomme-style` scripts, and `stomme sync` pins
`@sqve/stomme-style`. `stomme check` fails when `package.json` declares `@sqve/stomme-ts-style` or
`@sqve/stomme-ts-imports` in `dependencies` or `devDependencies`, and names `@sqve/stomme-style` as
the replacement. `stomme sync` does not swap the old names, so replace them by hand as the
`@sqve/stomme-style` changelog describes.
