import { expect, it } from 'vitest';

import { readStommeToml } from './stommeToml.ts';

it('preserves numeric module names and their dotted keys in an inline table', () => {
  const document = readStommeToml(
    'modules = { 12.path = "src/first.ts", 3.path = "src/second.ts" }',
  );

  expect(document).toMatchObject({
    kind: 'table',
    moduleNames: ['12', '3'],
    table: { modules: { '12': { path: 'src/first.ts' }, '3': { path: 'src/second.ts' } } },
  });
});

it('materializes an array of tables in declaration order', () => {
  const document = readStommeToml(`
[[jobs]]
position = 2

[[jobs]]
position = 1
`);

  expect(document).toMatchObject({
    kind: 'table',
    table: { jobs: [{ position: 2n }, { position: 1n }] },
  });
});

it('retains a TOML date as a date value', () => {
  const document = readStommeToml('published = 2026-12-10T13:02:00Z');

  expect(document).toMatchObject({
    kind: 'table',
    table: { published: new Date('2026-12-10T13:02:00Z') },
  });
});

it('reads an empty document as an empty table', () => {
  expect(readStommeToml('')).toEqual({ kind: 'table', table: {}, moduleNames: [] });
});

it('reports the line of a TOML syntax error', () => {
  const document = readStommeToml('schema = 1\nschema = 2\n');

  expect(document).toMatchObject({ kind: 'broken', line: 2 });
});
