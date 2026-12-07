---
"@sqve/stomme": patch
---

`adr-retired-number` reads the four-digit number in a Retired table cell, so a cell written as
`ADR 0011` still blocks a new ADR from reusing `0011`.
