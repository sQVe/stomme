export const adrIndex = `# Architecture decision records

## Index

- [0001: One](./0001-one.md)

## Retired

| ADR | Title | Replaced by | Last commit |
| --- | ----- | ----------- | ----------- |
`;

export const minimalConfigText = 'schema = 1\nfull_check = ["pnpm", "run", "check"]\n';

// The files of a project that passes every check, keyed by path.
export const completeProject: Readonly<Record<string, string>> = {
  'stomme.toml': `${minimalConfigText}\n[roles]\ncli = "src/cli"\n`,
  'src/cli/cli.ts': '',
  'docs/README.md': '# Documentation\n',
  'docs/development.md': '# Development\n',
  'docs/adr/README.md': adrIndex,
  'docs/adr/TEMPLATE.md': '# ADR NNNN: Title\n',
  'docs/adr/0001-one.md': '# ADR 0001: One\n',
  'AGENTS.md': '# Project\n',
  'renovate.json': '{}\n',
  LICENSE: 'MIT License\n',
};
