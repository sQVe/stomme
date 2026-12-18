---
"@sqve/stomme": minor
---

Remove the `herdr` and `pi` layers. `stomme init` and `stomme check` now refuse them as unknown
layers, and `stomme check` no longer reports a project that uses Herdr or Pi without listing the
layer. Before you update a project whose `stomme.toml` names Herdr or Pi:

1. Remove `herdr` and `pi` from `layers`.
2. Remove each `[[violations]]` entry whose `rule` is `layer-declared` and whose `key` is `herdr` or
   `pi`, and each entry whose `rule` starts with `herdr-` or `pi-`.
3. In a Herdr project, remove the `postinstall`, `build`, `mod:install` and `check:layer:herdr`
   scripts from `package.json`, and the `http:herdr-app` tool from `mise.toml`, unless the project
   still needs them.
