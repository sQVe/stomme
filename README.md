# stomme

A shared foundation for TypeScript project structure, coding rules, and documentation.

stomme ships versioned coding guides, shared ADRs, starter files, and checks as npm packages. Each
project owns its capability modules, import table, and local decisions.

## Quick start

Create a new project in an empty directory with the CLI:

```sh
pnpm dlx @sqve/stomme init --name demo --layers react
```

In an existing project, install the CLI as an exact development dependency:

```sh
pnpm add --save-dev --save-exact @sqve/stomme
```

## Packages and documentation

- [stomme CLI (`@sqve/stomme`)](packages/cli/README.md): installation, `stomme.toml`, CLI commands,
  the Renovate sync workflow, and Open Code Review setup.
- [stomme-style (`@sqve/stomme-style`)](packages/style/README.md): zero-config Oxlint house style,
  framework presets, and module import rules.
- [stomme-ui-library (`@sqve/stomme-ui-library`)](packages/ui-library/README.md): a development page
  that shows each UI component in all its states, with checks and before and after pictures.
- [Documentation](docs/README.md): repository development guide, shared coding guides, and
  architecture decision records.
