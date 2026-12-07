---
"@sqve/stomme": minor
---

`stomme check` now enforces `weakened-test` again. A change may not add a test skip or a lint or
type-check suppression, or delete a test case, against the target branch. To delete a test case
with the behavior it covered, label the pull request `stomme:deleted-tests`. The check reads the
label from `GITHUB_EVENT_PATH`, so a project's CI must list the `labeled` and `unlabeled` pull
request types. The TypeScript starter's `ci.yml` now does.
