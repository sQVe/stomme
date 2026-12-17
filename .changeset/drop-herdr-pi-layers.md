---
"@sqve/stomme": minor
---

Remove the `herdr` and `pi` layers. `stomme init` and `stomme check` now refuse them as unknown
layers, and `stomme check` no longer reports a project that uses Herdr or Pi without listing the
layer. Remove `herdr` and `pi` from `layers` in `stomme.toml` before you update.
