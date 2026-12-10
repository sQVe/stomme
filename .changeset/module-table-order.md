---
"@sqve/stomme": minor
"@sqve/stomme-style": patch
---

`stomme check` now enforces `module-table-order`. Consumers may need to sort module rows and
their `imports` and `public` lists in `stomme.toml` when they upgrade. The audits found order
violations in fyr (G2) and secondbench (G11).

The CLI and the imports plugin share a module table reader that preserves numeric row names.
