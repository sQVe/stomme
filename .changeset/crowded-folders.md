---
"@sqve/stomme": minor
---

`stomme check` now fails a change that adds names to a folder with more than 20. A file, its tests,
and its CSS count as one name, and test folders count too. The check compares with the target branch,
so folders that are already crowded need no entry in `stomme.toml` and pass until they grow. The
failure lists files in the folder that share a first word.

The `stomme signals` command is gone. Remove any call to it.
