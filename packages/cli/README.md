# stomme

The stomme CLI, published as `@sqve/stomme`. It checks a project against the shared stomme rules,
writes the shared guides into it, and creates new projects. It runs on Node 24 and Bun 1.4.

The package holds the guides, the starter files, and the versions of the stomme npm packages that
belong to its release, so it needs no checkout of the stomme repository.

## Install

Add the package as a development dependency with an exact version:

```sh
pnpm add --save-dev --save-exact @sqve/stomme
```

## Commands

| Command                                         | Purpose                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `stomme check`                                  | Check the project in the current directory.                                     |
| `stomme signals [--json]`                       | List structure signals for review. Signals never fail it.                       |
| `stomme sync`                                   | Write the shared guides, the OCR rule files, and the managed `AGENTS.md` block. |
| `stomme guides <dir>`                           | Write every guide to a folder, with no project needed.                          |
| `stomme init --name <name> [--layers <layers>]` | Create a project in the current, empty directory.                               |
| `stomme ocr-coverage <result-file>`             | Classify an Open Code Review result.                                            |

## Development

From the repository root:

```sh
pnpm install
pnpm --filter @sqve/stomme run check
```

`check` runs typechecking, the style check through `stomme-style`, the format check, the build, and
all tests.

Decisions and their reasons are in [docs/adr](../../docs/adr/README.md).
