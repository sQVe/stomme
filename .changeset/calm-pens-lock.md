---
'@sqve/stomme': patch
---

New projects start with pnpm 12.30.1, which fixes a critical security problem in pnpm 12.0 to 12.9
(GHSA-jg5c-8mvg-5wph). Existing projects keep their pin, so change it in `package.json` and `mise.toml`
yourself.
