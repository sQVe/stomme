---
"@sqve/stomme": minor
---

`stomme check` now fails a change that adds lines to a TypeScript file over its limit: 800 lines for
production files and 1,000 for tests and other files. The check compares with the target branch, so
files that are already large pass until they grow.

A project can give a file its own limit in `stomme.toml`, with a `[[large_files]]` entry that holds a
`path`, a number of `lines`, and a `reason`. A change that removes a listed file, or brings it back
under the shared limit, must remove the entry too.
