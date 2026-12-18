---
"@sqve/stomme": minor
---

`stomme check` now reports broken links into `docs/stomme/` from a project's own Markdown files, under
the new `synced-link` rule. Existing projects may fail after updating. Point each reported link at an
existing file and heading in `docs/stomme/`, or remove it.
