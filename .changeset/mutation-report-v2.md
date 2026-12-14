---
"@sqve/stomme": minor
---

Pin `@sqve/mutation` to 0.3.0. Changed and audit runs write report version 2. Use a version 2
reader and regenerate version 1 reports.

Changed runs exit 0 when mutants survive. Update CI that expects exit 2, and ignore `.stryker/`
in Git when using the default incremental cache.
