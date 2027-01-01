# stomme-style

stomme-style is a zero-config Oxlint house style for TypeScript projects. It runs through
[Vite Plus](https://viteplus.dev) on Node 24 and Bun 1.4.

It ships four parts:

- `lint`: the rule set for `defineConfig({ lint })`. Every rule in it is on.
- `format`: the Oxfmt settings for `defineConfig({ fmt })`.
- `@sqve/stomme-style/stylelint`: the Stylelint config for projects that write their own CSS.
- `stomme-style`: the command that runs lint with the house rules, and formats in fix mode.

## Install

```sh
pnpm add --save-dev --save-exact @sqve/stomme-style vite-plus@1.12.0
```

With Bun:

```sh
bun add --dev --exact @sqve/stomme-style vite-plus@1.12.0
```

stomme-style pins the Vite Plus version it supports. Install that exact version.

## Use

Pass the configs to Vite Plus in `vite.config.ts`:

```ts
import { format, lint } from '@sqve/stomme-style';
import { defineConfig } from 'vite-plus';

export default defineConfig({ lint, fmt: format });
```

Add scripts to `package.json`:

```json
{
  "scripts": {
    "style:check": "stomme-style",
    "style:fix": "stomme-style --fix",
    "format": "vp fmt",
    "format:check": "vp fmt --check"
  }
}
```

`stomme-style [--css] [--fix] [paths...]` runs `vp lint --deny-warnings` with the house rules on.
Warnings fail the check. Flags come before paths. With `--fix`, it fixes what it can and then runs
`vp fmt` on the same paths, even when lint errors remain. Paths default to the whole project.

The command runs Vite Plus with the runtime that started it. Under Bun, run
`bun run --bun style:check` so Vite Plus also runs on Bun.

### House rules

House rules load only when `STOMME_STYLE=1`, which the `stomme-style` command sets. Editors and
plain `vp lint` show ordinary rules only.

- Style checks cover names, abbreviations, helper order, type placement, condition size, inline
  ternaries or call chains passed as arguments, comments citing tickets or reviews, disable comments
  without a reason, and blank lines between statements.
- Rules ported from [anti-slop](https://github.com/dmmulroy/anti-slop) reject object parameters,
  accumulator copies in `reduce`, `Reflect.apply`, `Reflect.get`, type aliases that hide `unknown`,
  and widen-then-assert casts.
- Outside tests, every type assertion (except `as const`) needs a `SAFETY:` comment, or a one-line
  disable comment for `typescript/no-unsafe-type-assertion` with a reason after `--` on the line
  where the assertion starts.

### Presets

Add a preset with `extends`:

```ts
import { format, lint, react, vitest } from '@sqve/stomme-style';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  lint: { extends: [lint, react, vitest] },
  fmt: format,
});
```

- `react`: enables `react/rules-of-hooks`, `react/exhaustive-deps`, and the React plugin's
  correctness rules.
- `effectUi`: allows PascalCase `const` names created from `effect` or `effect/*` imports, or from
  `.pipe` on a PascalCase value. It also allows inline call chains that start at the view builder
  `h` or pass an `h` element to the first call.
- `vitest`: enables Oxlint's native Vitest rules and `vitest/prefer-import-in-mock`. It treats
  `it.effect` and `it.live` from `@effect/vitest` as test blocks and bans their `.only` and `.skip`
  forms.

There is no Bun test preset. Oxlint's test rules do not recognize imports from `bun:test`.

### CSS

A project that writes its own CSS can opt in to the shared Stylelint rules. Other projects need
neither package below.

1. Install Stylelint and its standard rules:

   ```sh
   pnpm add --save-dev --save-exact stylelint@18.2.0 stylelint-config-standard@41.1.0
   ```

2. Add `stylelint.config.ts`:

   ```ts
   import type { Config } from 'stylelint';

   const config: Config = {
     extends: ['@sqve/stomme-style/stylelint'],
   };

   export default config;
   ```

3. Pass `--css` in both style scripts:

   ```json
   {
     "scripts": {
       "style:check": "stomme-style --css",
       "style:fix": "stomme-style --css --fix"
     }
   }
   ```

With `--css`, the command also runs Stylelint on every `.css` file, or on those in the paths it is
given. `--fix` fixes what Stylelint can fix. Stylelint skips files that the `.gitignore` or
`.stylelintignore` in the current folder ignores, and fails when that leaves none of the CSS files
it is given. The formatter does not read `.stylelintignore`, so also list files it must leave alone
under `ignorePatterns` in `fmt`.

The config extends `stylelint-config-standard`, limits nesting to one level, and writes imports as
strings. Every `stylelint-disable` comment needs a reason after `--` and must be in use. Class
names, hex color length, and blank lines between custom properties stay with the project. Add
project rules, such as rules for design tokens, under `rules` in `stylelint.config.ts`.

### Project settings

Settings that belong to one project, such as ignore patterns, go next to the shared config:

```ts
export default defineConfig({
  lint: { extends: [lint], ignorePatterns: ['generated/**'] },
  fmt: { ...format, ignorePatterns: ['pnpm-lock.yaml'] },
});
```

A project can add its own JS plugin next to stomme-style's. The plugin path is relative to
`vite.config.ts`, and its rules run in plain `vp lint` and through `stomme-style`:

```ts
export default defineConfig({
  lint: {
    extends: [lint],
    jsPlugins: ['./lint/localPlugin.js'],
    rules: { 'local/no-forbidden-name': 'error' },
  },
});
```

### Module table

The `lint` config always loads the `stomme-imports` plugin, which checks imports against the module
table in `stomme.toml`. `stomme.toml` declares each module by the file or folder it claims, and the
modules it `imports`. A closed folder module makes its entry file, `<folder>/<folder>.ts`, and the
files in `public` available to other modules. An open folder module makes every file available.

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

- `stomme-imports/module-boundaries` checks imports against the module table.
- `stomme-imports/role-imports` checks relative imports between the paths in `[roles]` against the
  shared role directions, with or without module rows. An import by package name is not checked.

These rules are not house rules, so they also run in editors and plain `vp lint`.

### Plugin

The `stomme-style` plugin is also exported on its own, as `@sqve/stomme-style/plugin`. Its rules are
named `stomme-style/<rule>`.

## Development

From the repository root:

```sh
pnpm install
pnpm --filter @sqve/stomme-style run check
```

`check` runs typechecking, the self-lint through `stomme-style`, the format check, the build, and
all tests. The end-to-end tests pack the package and install it into temporary projects with pnpm
and Bun. Node runs every end-to-end test. Bun runs the tests that load the config, plugin, and
presets. They need Bun on the path.

Decisions and their reasons are in [docs/adr](../../docs/adr/README.md).

## Release

`@sqve/stomme-style` releases together with `@sqve/stomme` on the gated release train
([ADR 0012](../../docs/adr/0012-release-train.md)). Add a changeset with `pnpm changeset` from the
repository root for every user-facing change under `packages/style/src/`. Merging the version pull
request updates versions and changelogs without publishing; pushing the `v<version>` tag triggers
publishing. See [Releases](../../docs/development.md#releases) for the full release steps.

## License

[MIT](LICENSE). Notices for ported code are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
