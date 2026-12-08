---
"@sqve/stomme": minor
---

`stomme check` now enforces `violation-stale` and `violation-growth` again. An entry in
`[[violations]]` that matches no problem fails the check. When the list has entries, the check
reads `stomme.toml` from the target branch and fails each entry that the target does not record.
The new `check --base <ref>` names the target. Without it, the check uses
`refs/remotes/origin/$GITHUB_BASE_REF`, or `refs/remotes/origin/main`. CI must fetch the target
branch.
