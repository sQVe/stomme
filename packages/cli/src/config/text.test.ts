import { expect, it } from 'vitest';

import { minimalConfigText } from '../../tests/completeProject.ts';
import { parseConfig } from './text.ts';
import type { Config } from './text.ts';

const minimalConfig: Config = {
  fullCheck: ['pnpm', 'run', 'check'],
  layers: [],
  roles: {},
  violations: [],
  largeFiles: [],
  extraDocs: [],
  modules: [],
};

const validConfig = (text: string) => {
  const parsed = parseConfig(text);

  if (parsed.kind !== 'valid') {
    throw new Error(`expected a valid config: ${parsed.reasons.join('; ')}`);
  }

  return parsed.config;
};

const reasons = (text: string) => {
  const parsed = parseConfig(text);

  return parsed.kind === 'broken' ? parsed.reasons : undefined;
};

it('parseConfig reads a file with only the required fields as a config with nothing selected', () => {
  expect(validConfig(minimalConfigText)).toEqual(minimalConfig);
});

it('parseConfig accepts a UTF-8 byte order mark before the first field', () => {
  expect(parseConfig(`\uFEFF${minimalConfigText}`).kind).toBe('valid');
});

it('parseConfig preserves the full-check command and each argument', () => {
  const parsed = parseConfig(
    'schema = 1\nfull_check = ["pnpm", "test", "", "src/*.ts", "two words"]\n',
  );

  expect(parsed).toMatchObject({
    kind: 'valid',
    config: { fullCheck: ['pnpm', 'test', '', 'src/*.ts', 'two words'] },
  });
});

it('parseConfig reads the layers, roles, violations, and extra documents', () => {
  const config = validConfig(`${minimalConfigText}layers = ["react", "effect"]

[roles]
core = "src/core"
cli = "src/cli"

[exceptions]
extra_docs = ["docs/vision.md"]

[[violations]]
path = "src"
rule = "role-path"
key = "cli:src"

[modules.errors]
path = "./src/errors.ts"

[modules.config]
path = "src/config/"
public = ["src/config//models.ts"]
imports = ["errors"]

[modules.core]
path = "src/core"
open = true
`);

  expect(config).toEqual({
    fullCheck: ['pnpm', 'run', 'check'],
    layers: ['effect', 'react'],
    roles: { core: 'src/core', cli: 'src/cli' },
    violations: [{ path: 'src', rule: 'role-path', key: 'cli:src' }],
    largeFiles: [],
    extraDocs: ['docs/vision.md'],
    modules: [
      { kind: 'file', name: 'errors', path: 'src/errors.ts', imports: [] },
      {
        kind: 'closed',
        name: 'config',
        path: 'src/config',
        public: [{ path: 'src/config/models.ts', written: 'src/config//models.ts' }],
        imports: ['errors'],
      },
      { kind: 'open', name: 'core', path: 'src/core', imports: [] },
    ],
  });
});

it.each([
  { name: 'a version', line: 'version = "0.3.0"', field: '`version`' },
  { name: 'a language', line: 'language = "typescript"', field: '`language`' },
  { name: 'a kind', line: 'kind = "cli"', field: '`kind`' },
])('parseConfig reports $name as a field it does not read', ({ line, field }) => {
  const found = reasons(`${minimalConfigText}${line}\n`);

  expect(found).toHaveLength(1);
  expect(found?.[0]).toContain(field);
});

it.each([
  { name: 'no schema', text: 'layers = []\n' },
  { name: 'another schema', text: 'schema = 2\n' },
  { name: 'a float schema', text: 'schema = 1.0\n' },
  { name: 'an exponent schema', text: 'schema = 1e0\n' },
  { name: 'a string schema', text: 'schema = "1"\n' },
])('parseConfig reports $name, naming the field', ({ text }) => {
  const found = reasons(`${text}full_check = ["pnpm", "run", "check"]\n`);

  expect(found).toHaveLength(1);
  expect(found?.[0]).toContain('`schema`');
});

it('parseConfig reports a TOML syntax error with its line', () => {
  const parsed = parseConfig(`${minimalConfigText}layers = [\n`);

  expect(parsed).toMatchObject({ kind: 'broken', line: 4 });
  expect(reasons(`${minimalConfigText}layers = [\n`)).toHaveLength(1);
});

it('parseConfig reports independent module errors together', () => {
  const found = reasons(`${minimalConfigText}
[modules.alpha]
path = "/alpha.ts"
imports = ["missing-alpha"]

[modules.beta]
path = "../beta.ts"
imports = ["missing-beta"]
`);

  expect(found).toHaveLength(4);
  expect(found?.join('\n')).toContain('`/alpha.ts`');
  expect(found?.join('\n')).toContain('`missing-alpha`');
  expect(found?.join('\n')).toContain('`../beta.ts`');
  expect(found?.join('\n')).toContain('`missing-beta`');
});

it('parseConfig reports multiple invalid fields in one module', () => {
  const found = reasons(`${minimalConfigText}[modules.alpha]\npath = 1\nopen = "yes"\n`);

  expect(found).toHaveLength(2);
  expect(found?.join('\n')).toContain('`modules.alpha.path`');
  expect(found?.join('\n')).toContain('`modules.alpha.open`');
});

it('parseConfig reports module errors alongside errors in the project schema', () => {
  const found = reasons(`${minimalConfigText}layers = "react"\n[modules.alpha]\npath = 1\n`);

  expect(found).toHaveLength(2);
  expect(found?.join('\n')).toContain('`layers`');
  expect(found?.join('\n')).toContain('`modules.alpha.path`');
});

it.each([
  { name: 'layers that are not a list', text: 'layers = "react"', field: '`layers`' },
  { name: 'a layer that is not a string', text: 'layers = [1]', field: '`layers[0]`' },
  { name: 'roles that are not a table', text: 'roles = ["cli"]', field: '`roles`' },
  { name: 'a role path that is not a string', text: '[roles]\ncli = 1', field: '`roles.cli`' },
  {
    name: 'an unknown exception field',
    text: '[exceptions]\nextra = []',
    field: '`exceptions.extra`',
  },
  {
    name: 'a module without a path',
    text: '[modules.a]\npublic = []',
    field: '`modules.a.path`',
  },
  {
    name: 'an unknown module row field',
    text: '[modules.a]\npath = "src/a.ts"\nexports = []',
    field: '`modules.a.exports`',
  },
  {
    name: 'a module that names an entry',
    text: '[modules.a]\npath = "src/a"\nentry = "src/a/a.ts"',
    field: '`modules.a.entry`',
  },
  {
    name: 'an open value that is not a boolean',
    text: '[modules.a]\npath = "src/a"\nopen = "yes"',
    field: '`modules.a.open`',
  },
  { name: 'violations that are not a list', text: 'violations = 3', field: '`violations`' },
  { name: 'a violation that is not a table', text: 'violations = [3]', field: '`violations[0]`' },
  {
    name: 'a violation without a rule',
    text: '[[violations]]\npath = "a"\nkey = "k"',
    field: '`violations[0].rule`',
  },
  {
    name: 'a violation with a path that is not a string',
    text: '[[violations]]\npath = 1\nrule = "role-path"\nkey = "k"',
    field: '`violations[0].path`',
  },
  {
    name: 'an unknown violation field',
    text: '[[violations]]\npath = "a"\nrule = "role-path"\nkey = "k"\nreason = "x"',
    field: '`violations[0].reason`',
  },
])('parseConfig reports $name, naming the field', ({ text, field }) => {
  const found = reasons(`${minimalConfigText}${text}\n`);

  expect(found).toHaveLength(1);
  expect(found?.[0]).toContain(field);
});

it.each([
  { name: 'a missing command', text: '', field: '`full_check`' },
  { name: 'a shell string', text: 'full_check = "pnpm run check"', field: '`full_check`' },
  { name: 'an empty list', text: 'full_check = []', field: '`full_check[0]`' },
  { name: 'an empty executable', text: 'full_check = ["", "check"]', field: '`full_check[0]`' },
  { name: 'a numeric argument', text: 'full_check = ["pnpm", 1]', field: '`full_check[1]`' },
  {
    name: 'an argument with a line feed',
    text: 'full_check = ["pnpm", "run\\ncheck"]',
    field: '`full_check[1]`',
  },
  {
    name: 'an argument with a carriage return',
    text: 'full_check = ["pnpm", "run\\rcheck"]',
    field: '`full_check[1]`',
  },
  {
    name: 'an argument with a line separator',
    text: 'full_check = ["pnpm", "run\\u2028check"]',
    field: '`full_check[1]`',
  },
  {
    name: 'an executable with a next-line character',
    text: 'full_check = ["make\\u0085all"]',
    field: '`full_check[0]`',
  },
  {
    name: 'an argument with a vertical tab',
    text: 'full_check = ["pnpm", "run\\u000Bcheck"]',
    field: '`full_check[1]`',
  },
  {
    name: 'an argument with a form feed',
    text: 'full_check = ["pnpm", "run\\u000Ccheck"]',
    field: '`full_check[1]`',
  },
  {
    name: 'an argument with a paragraph separator',
    text: 'full_check = ["pnpm", "run\\u2029check"]',
    field: '`full_check[1]`',
  },
  {
    name: 'an argument with a NUL byte',
    text: 'full_check = ["pnpm", "run\\u0000check"]',
    field: '`full_check[1]`',
  },
])('parseConfig reports $name as the full check, naming the field', ({ text, field }) => {
  const found = reasons(`schema = 1\n${text}\n`);

  expect(found).toHaveLength(1);
  expect(found?.[0]).toContain(field);
});

it('parseConfig reports every field that does not match the schema', () => {
  expect(
    reasons('schema = 2\nfull_check = ["pnpm", "run", "check"]\nversion = "1"\nlayers = [1]\n'),
  ).toHaveLength(3);
});

it('parseConfig reports a violation of an unknown rule, naming the rule', () => {
  const found = reasons(
    `${minimalConfigText}[[violations]]\npath = "src"\nrule = "unknown-file-case"\nkey = "k"\n`,
  );

  expect(found).toHaveLength(1);
  expect(found?.[0]).toContain('`unknown-file-case`');
});

it('parseConfig reports a violation that is recorded twice', () => {
  const entry = '[[violations]]\npath = "src"\nrule = "role-path"\nkey = "cli:src"\n';
  const other = '[[violations]]\npath = "src"\nrule = "role-path"\nkey = "ui:src"\n';

  expect(reasons(`${minimalConfigText}${entry}${other}${entry}`)).toHaveLength(1);
  expect(reasons(`${minimalConfigText}${entry}${other}`)).toBeUndefined();
});

it.each([
  { name: 'an unknown layer', layers: '["react", "vue"]', named: '`vue`' },
  { name: 'a layer listed twice', layers: '["effect", "effect"]', named: '`effect`' },
])('parseConfig reports $name, naming the layer', ({ layers, named }) => {
  const found = reasons(`${minimalConfigText}layers = ${layers}\n`);

  expect(found).toHaveLength(1);
  expect(found?.[0]).toContain(named);
});

it.each([
  { name: 'an absolute path', row: 'path = "/src/a.ts"', named: '`/src/a.ts`' },
  { name: 'a path with a parent part', row: 'path = "../src/a.ts"', named: '`../src/a.ts`' },
  { name: 'the project root as its path', row: 'path = "."', named: 'project root' },
  { name: 'an empty path', row: 'path = ""', named: 'project root' },
  {
    name: 'a public file with a parent part',
    row: 'path = "src/a"\npublic = ["src/../b.ts"]',
    named: '`src/../b.ts`',
  },
  {
    name: 'an import of a module without a row',
    row: 'path = "src/a.ts"\nimports = ["errors"]',
    named: '`errors`',
  },
  {
    name: 'both open and public files',
    row: 'path = "src/a"\nopen = true\npublic = ["src/a/b.ts"]',
    named: '`open`',
  },
  {
    name: 'public files on a file row',
    row: 'path = "src/a.ts"\npublic = ["src/b.ts"]',
    named: '`public`',
  },
  { name: 'open on a file row', row: 'path = "src/a.ts"\nopen = true', named: '`open`' },
])('parseConfig reports a module with $name', ({ row, named }) => {
  const found = reasons(`${minimalConfigText}[modules.a]\n${row}\n`);

  expect(found).toHaveLength(1);
  expect(found?.[0]).toContain(named);
});

it.each([
  { name: 'an absolute path', path: '/docs/extra.md' },
  { name: 'a path with a parent part', path: 'docs/../extra.md' },
  { name: 'a path outside docs', path: 'notes/extra.md' },
  { name: 'the docs folder itself', path: 'docs' },
  { name: 'a path inside docs/stomme', path: 'docs/stomme/extra.md' },
  { name: 'a path that reaches docs/stomme through a dot', path: 'docs/./stomme/extra.md' },
])('parseConfig reports an extra document with $name', ({ path }) => {
  const found = reasons(`${minimalConfigText}[exceptions]\nextra_docs = ["${path}"]\n`);

  expect(found).toHaveLength(1);
  expect(found?.[0]).toContain(`\`${path}\``);
});

const largeFile = (path: string, lines = '900', reason = 'One state machine') =>
  `[[large_files]]\npath = "${path}"\nlines = ${lines}\nreason = "${reason}"\n`;

it('parseConfig reads a large file with its number of lines', () => {
  const text = `${minimalConfigText}${largeFile('src/view.ts')}`;
  const parsed = parseConfig(text);

  expect(parsed).toMatchObject({
    kind: 'valid',
    config: { largeFiles: [{ path: 'src/view.ts', lines: 900 }] },
  });
});

it.each([
  { name: 'an empty path', entries: largeFile('') },
  { name: 'an absolute path', entries: largeFile('/src/view.ts') },
  { name: 'a parent part', entries: largeFile('../view.ts') },
  { name: 'another spelling', entries: largeFile('./src/view.ts') },
  { name: 'one path twice', entries: `${largeFile('src/view.ts')}${largeFile('src/view.ts')}` },
  { name: 'no lines', entries: largeFile('src/view.ts', '0') },
  { name: 'a blank reason', entries: largeFile('src/view.ts', '900', ' ') },
])('parseConfig refuses a large file with $name', ({ entries }) => {
  const found = reasons(`${minimalConfigText}${entries}`);

  expect(found).toHaveLength(1);
  expect(found?.[0]).toContain('large_files');
});
