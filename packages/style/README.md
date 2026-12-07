# stomme-style

stomme-style is a zero-config Oxlint house style for TypeScript projects. It runs through
[Vite Plus](https://viteplus.dev) on Node 24 and Bun 1.4.

It ships three parts:

- `lint`: the rule set for `defineConfig({ lint })`. Every rule in it is on.
- `format`: the Oxfmt settings for `defineConfig({ fmt })`.
- `stomme-style`: the command that runs lint with the house rules, and formats in fix mode.

## Install

```sh
pnpm add --save-dev --save-exact @sqve/stomme-style vite-plus@1.8.0
```

With Bun:

```sh
bun add --dev --exact @sqve/stomme-style vite-plus@1.8.0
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
    "lint": "stomme-style",
    "lint:fix": "stomme-style --fix",
    "format": "vp fmt",
    "format:check": "vp fmt --check"
  }
}
```

`stomme-style [--fix] [paths...]` runs `vp lint --deny-warnings` with the house rules on. Warnings
fail the check. With `--fix` as the first argument, it fixes what it can, then runs `vp fmt` on the
same paths, even when some lint errors remain. Paths default to the whole project.

The command runs Vite Plus with the runtime that started it. Under Bun, run it with
`bun run --bun lint` so Vite Plus also runs on Bun.

### House rules

House rules check style: names, abbreviations, helper order, type placement, condition size,
ternaries and call chains passed as arguments, comments that cite tickets or reviews, disable
comments without a reason, and blank lines between statements. Rules ported from
[anti-slop](https://github.com/dmmulroy/anti-slop) reject object parameters, accumulator copies in
`reduce`, `Reflect.apply` and `Reflect.get`, type aliases that hide `unknown`, and widen-then-assert
casts. Outside tests, a type assertion needs a `SAFETY:` comment, or a one-line disable comment for
`typescript/no-unsafe-type-assertion` with a reason after `--` that covers the line where the
assertion starts. They load only when `STOMME_STYLE=1`, which the `stomme-style` command sets.
Editors and plain `vp lint` show the ordinary rules only.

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

- `react`: `react/rules-of-hooks` and `react/exhaustive-deps`, plus the React plugin's correctness
  rules.
- `effectUi`: lets a `const` made by a call on an `effect` or `effect/*` import, or by `.pipe` on a
  PascalCase value, use a PascalCase name, as Effect UI components, mounts, and schemas do. It also
  lets a call chain that starts at the view builder `h`, or whose first call takes an `h` element,
  stay inline as an argument.
- `vitest`: Oxlint's native Vitest rules for test files, plus `vitest/prefer-import-in-mock`. It
  treats `it.effect` and `it.live` from `@effect/vitest` as test blocks and bans their `.only` and
  `.skip` forms.

There is no Bun test preset. Oxlint's test rules do not recognize imports from `bun:test`.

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

Releases use [Changesets](https://github.com/changesets/changesets).

1. From the repository root, add a changeset with `pnpm changeset` for each user-facing change. A
   pull request that changes `packages/style/src/` fails CI without one.
2. When changesets reach `main`, the release workflow opens or updates a release pull request. It
   bumps the version and updates `CHANGELOG.md`.
3. Merging the release pull request runs the full check and publishes to npm through npm trusted
   publishing, with provenance. The workflow also creates the git tag and the GitHub release. No npm
   token is needed.

## License

[MIT](LICENSE). Notices for ported code are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
