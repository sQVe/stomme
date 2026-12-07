# stomme-ts-imports

stomme-ts-imports reads the module table in `stomme.toml` and checks TypeScript imports against it.
It runs through [Vite Plus](https://viteplus.dev) on Node 24 and Bun 1.4.

The package is public. The release publishes it to npm.

## Module table

`stomme.toml` declares each module by the file or folder it claims, and the modules it `imports`. A
closed folder module makes its entry file, `<folder>/<folder>.ts`, and the files in `public`
available to other modules. An open folder module makes every file available.

```toml
schema = 1
full_check = ["pnpm", "run", "check"]

[modules.errors]
path = "src/errors.ts"

[modules.config]
path = "src/config"
public = ["src/config/models.ts"]
imports = ["errors"]

[modules.core]
path = "src/core"
open = true
```

Paths are relative to the folder that holds `stomme.toml`. Without a `stomme.toml`, the plugin
reports nothing.

## Rules

- `stomme-imports/module-boundaries` checks imports against the module table.
- `stomme-imports/role-imports` checks relative imports between the paths in `[roles]` against the
  shared role directions, with or without module rows. An import by package name is not checked.

`@sqve/stomme-ts-style` loads this plugin, so a project that uses the style package needs no setup.

## Development

From the repository root:

```sh
pnpm install
pnpm --filter @sqve/stomme-ts-imports run check
```

`check` runs typechecking, the self-lint through `stomme-ts-style`, the format check, the build, and
all tests.

Decisions and their reasons are in [docs/adr](../../docs/adr/README.md).

## License

[MIT](LICENSE).
