---
'@sqve/stomme-style': major
---

Upgrade `vite-plus` from 1.6.0 to 1.8.0, and the tools pinned with it: `oxlint` and
`@oxlint/plugins` to 1.94.0, and `vitest` to 5.1.1. `vite-plus` is a peer dependency, so consumers
must upgrade to 1.8.0 as well. `vp lint` 1.8.0 runs type-aware lint with its own `tsrs` checker, so
the package no longer pins `oxlint-tsgolint`. A consumer that lints only through `vp lint` can remove
it.
