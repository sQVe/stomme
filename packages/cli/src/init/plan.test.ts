import { expect, it } from 'vitest';

import { parseConfig } from '../config/text.ts';
import { planInit } from './plan.ts';
import type { StarterSource } from './plan.ts';

const commit = '0123456789abcdef0123456789abcdef01234567';
const release = { version: '1.2.3', commit };

const source = (
  owner: string,
  files: Readonly<Record<string, string>>,
  merges: Readonly<Record<string, string>> = {},
): StarterSource => ({ owner, files, merges });

const filesOf = (layers: readonly string[], sources: readonly StarterSource[]) => {
  const plan = planInit({ name: 'demo', layers }, sources, release);
  const files = plan.kind === 'planned' ? plan.files : [];

  return Object.fromEntries(files.map(({ path, text }) => [path, text]));
};

const refusalOf = (sources: readonly StarterSource[]) => {
  const plan = planInit({ name: 'demo', layers: [] }, sources, release);

  return plan.kind === 'refused' ? plan.refusal : undefined;
};

it('planInit writes a stomme.toml with the full check and the selected layers', () => {
  const config = parseConfig(filesOf(['effect', 'react'], [])['stomme.toml'] ?? '');

  expect(config).toMatchObject({
    kind: 'valid',
    config: { fullCheck: ['pnpm', 'run', 'check'], layers: ['effect', 'react'], roles: {} },
  });
});

it('planInit leaves the layers key out of stomme.toml when no layer is selected', () => {
  const text = filesOf([], [])['stomme.toml'] ?? '';

  expect(text).not.toContain('layers');
  expect(parseConfig(text)).toMatchObject({ kind: 'valid', config: { layers: [] } });
});

it('planInit replaces the name, the version and the commit in every path and text', () => {
  const files = filesOf(
    [],
    [
      source(
        'common',
        {
          'mods/{{name}}/pin.yml':
            'uses: workflow@{{commit}} # v{{version}} for {{name}}, {{name}}',
        },
        { '{{name}}.json': '{ "{{name}}": "{{version}}" }' },
      ),
    ],
  );

  expect(files['mods/demo/pin.yml']).toBe(`uses: workflow@${commit} # v1.2.3 for demo, demo`);
  expect(JSON.parse(files['demo.json'] ?? 'null')).toEqual({ demo: '1.2.3' });
});

it('planInit includes the effectUi preset placeholders only when effect-ui is selected', () => {
  const config = [source('typescript', { 'vite.config.ts': '{{styleImports}} | {{lintPresets}}' })];

  expect(filesOf([], config)['vite.config.ts']).toBe(
    'format, lint, react, vitest | lint, react, vitest',
  );

  expect(filesOf(['effect'], config)['vite.config.ts']).toBe(
    'format, lint, react, vitest | lint, react, vitest',
  );

  expect(filesOf(['effect', 'effect-ui'], config)['vite.config.ts']).toBe(
    'effectUi, format, lint, react, vitest | lint, react, vitest, effectUi',
  );
});

it('planInit merges the fragments that several sources give one target', () => {
  const files = filesOf(
    [],
    [
      source('typescript', {}, { 'package.json': '{ "name": "{{name}}" }' }),
      source('react', {}, { 'package.json': '{ "private": true }' }),
    ],
  );

  expect(JSON.parse(files['package.json'] ?? 'null')).toEqual({ name: 'demo', private: true });
});

it('planInit refuses two sources that own one file, even with equal text', () => {
  const refusal = refusalOf([
    source('typescript', { 'src/main.ts': 'same' }),
    source('effect', { 'src/main.ts': 'same' }),
  ]);

  expect(refusal).toEqual({
    reason: 'owner-clash',
    path: 'src/main.ts',
    first: 'typescript',
    second: 'effect',
  });
});

it('planInit refuses a source that owns stomme.toml', () => {
  const refusal = refusalOf([source('common', { 'stomme.toml': 'schema = 1\n' })]);

  expect(refusal).toMatchObject({ reason: 'owner-clash', path: 'stomme.toml', second: 'common' });
});

it('planInit refuses a merge target that another source owns as a whole file', () => {
  const refusal = refusalOf([
    source('common', { 'package.json': '{}' }),
    source('react', {}, { 'package.json': '{}' }),
  ]);

  expect(refusal).toEqual({
    reason: 'owner-clash',
    path: 'package.json',
    first: 'common',
    second: 'react',
  });
});

it('planInit refuses fragments that set one key to different values', () => {
  const refusal = refusalOf([
    source('typescript', {}, { 'package.json': '{ "scripts": { "check": "one" } }' }),
    source('react', {}, { 'package.json': '{ "scripts": { "check": "two" } }' }),
  ]);

  expect(refusal).toEqual({
    reason: 'merge-clash',
    path: 'package.json',
    key: 'scripts.check',
    first: 'typescript',
    second: 'react',
  });
});
