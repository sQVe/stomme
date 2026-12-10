# Herdr mod setup

Complete the [development guide setup](development.md#set-up) through `mise install` first.

## Prerequisites (before `pnpm install`)

- **Linux:** `mise install` already installed Bun and the pinned `herdr-app` from `mise.toml`.
- **macOS (Apple Silicon):** Install the Herdr app with:

  ```sh
  curl -fsSL https://releases.herdr.dev/app/install.sh | sh
  ```

  The installer rejects Intel Macs (build Herdr from source instead) and links `herdr-app` into
  `~/.local/bin`. Add `~/.local/bin` to `PATH` and verify `command -v herdr-app` prints a path
  before running `pnpm install`.

## Build, check, and install

After finishing `pnpm install` from the development guide (which generates gitignored
`mods/{{name}}/gpui-kit.d.ts`; re-run `pnpm install` after upgrading Herdr):

1. Run `pnpm run build` to bundle the mod into `mods/{{name}}/main.js`.
2. Run `herdr-app check mods/{{name}}` to confirm Herdr loads the bundle (exits `0`).
3. Run `pnpm run check` to run the full check, including `check:layer:herdr`.
4. Run `pnpm run mod:install` to build and copy `main.js` and `mod.json` into Herdr's mods folder
   (`$HERDR_APP_HOME/mods/{{name}}`, else `$XDG_CONFIG_HOME/herdr-app/mods/{{name}}`, else
   `~/.config/herdr-app/mods/{{name}}`). Herdr docks the mod on first install and reloads it on
   later runs.
