---
"@sqve/stomme": minor
---

`stomme check` now enforces `layer-declared` again. A project must list the layer of each
framework it uses: `effect` or `react` for a dependency in the root `package.json`, `pi` for a
`pi` field in it, and `herdr` for a `mod.json` beside a `main.ts`.
