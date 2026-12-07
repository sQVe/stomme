---
"@sqve/stomme": minor
---

`stomme check` now checks file names. `folder-noun-repeat` fails a file that repeats its folder's
name, such as `horse/horseSaddle.ts`. `entry-outside-folder` fails `x.ts` beside a folder `x/`
that has no `x/x.ts`. `no-index-file` and `test-file-name` are now enforced. Each problem's key is
the file name, so a project can record a hit in `[[violations]]` until it renames the file.

The new `stomme signals [--json]` command lists four or more files in one folder that share a noun
and have no folder of their own. A signal never fails it. It exits 1 only when it cannot read the
project.
