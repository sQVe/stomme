---
'@sqve/stomme-style': major
---

Upgrade `vite-plus` from 1.8.0 to 1.12.0, and the tools pinned with it: `oxlint` and
`@oxlint/plugins` to 1.99.0, and `vitest` to 5.1.2. `vite-plus` is a peer dependency, so consumers
must upgrade to 1.12.0 as well. This fixes five high severity advisories in `vite-plus`.

Upgrade `@stylistic/eslint-plugin` from 5.10.0 to 6.1.1. It no longer needs ESLint, so consumers stop
installing ESLint and its vulnerable `cross-spawn` and `minimatch` versions through this package.
