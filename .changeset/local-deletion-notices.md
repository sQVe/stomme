---
"@sqve/stomme": patch
---

Report deleted tests as notices outside pull requests so pre-commit hooks can pass.
Pull request checks still require the `stomme:deleted-tests` label for deletions.
