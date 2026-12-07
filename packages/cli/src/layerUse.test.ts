import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { describe, expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { writeProject } from '../tests/writeProject.ts';
import { checkLayerUse, layerUseProblems } from './layerUse.ts';
import type { Problem } from './problem.ts';

const found = (problems: readonly Problem[]) =>
  problems.map(({ path, rule, key, message }) => [path, rule, key, message]);

const manifest = (fields: Record<string, unknown>) => JSON.stringify({ name: 'app', ...fields });

describe('layerUseProblems', () => {
  it.each(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'])(
    'reports react in %s when the project does not list the layer',
    (field) => {
      const problems = layerUseProblems([], manifest({ [field]: { react: '19.0.0' } }), []);

      expect(found(problems)).toEqual([
        [
          'package.json',
          'layer-declared',
          'react',
          'depends on `react`, so the project uses react; add `react` to `layers` in stomme.toml',
        ],
      ]);
    },
  );

  it('reports effect for a dependency on effect', () => {
    const problems = layerUseProblems([], manifest({ dependencies: { effect: '4.2.0' } }), []);

    const keys = problems.map(({ key }) => key);

    expect(keys).toEqual(['effect']);
  });

  it('reports pi for a pi field', () => {
    const problems = layerUseProblems([], manifest({ pi: { extensions: [] } }), []);

    expect(found(problems)).toEqual([
      [
        'package.json',
        'layer-declared',
        'pi',
        'has a `pi` field, so the project uses pi; add `pi` to `layers` in stomme.toml',
      ],
    ]);
  });

  it('reports herdr at the first mod manifest that sits beside a main.ts', () => {
    const files = ['mods/b/main.ts', 'mods/b/mod.json', 'mods/a/main.ts', 'mods/a/mod.json'];

    expect(found(layerUseProblems([], undefined, files))).toEqual([
      [
        'mods/a/mod.json',
        'layer-declared',
        'herdr',
        'is a mod manifest beside `main.ts`, so the project uses herdr; add `herdr` to `layers` in stomme.toml',
      ],
    ]);
  });

  it('reports nothing for a layer the project lists', () => {
    const text = manifest({ dependencies: { react: '19.0.0', effect: '4.2.0' }, pi: {} });
    const files = ['mods/a/main.ts', 'mods/a/mod.json'];

    expect(layerUseProblems(['effect', 'herdr', 'pi', 'react'], text, files)).toEqual([]);
  });

  it.each([
    { name: 'no package.json', text: undefined, files: [] },
    { name: 'invalid JSON', text: '{', files: [] },
    { name: 'a manifest that is not an object', text: '[]', files: [] },
    {
      name: 'a dependency field that is not an object',
      text: manifest({ dependencies: 'react' }),
      files: [],
    },
    {
      name: 'a mod manifest without main.ts',
      text: undefined,
      files: ['mods/a/mod.json', 'mods/b/main.ts'],
    },
    {
      name: 'a package that only names react',
      text: manifest({ dependencies: { 'react-dom': '19.0.0' } }),
      files: [],
    },
  ])('reports nothing for $name', ({ text, files }) => {
    expect(layerUseProblems([], text, files)).toEqual([]);
  });
});

const reactManifest = JSON.stringify({ dependencies: { react: '19.0.0' } });

it.effect('checkLayerUse reads no package.json that is a folder', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'package.json/inner.txt': '' });

    expect(yield* checkLayerUse(root, [], [])).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkLayerUse does not follow a linked package.json', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'other.json': reactManifest });

    yield* fileSystem.symlink(join(root, 'other.json'), join(root, 'package.json'));

    expect(yield* checkLayerUse(root, [], [])).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkLayerUse reads a package.json file', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'package.json': reactManifest });
    const problems = yield* checkLayerUse(root, [], []);

    expect(problems.map(({ key }) => key)).toEqual(['react']);
  }).pipe(Effect.provide(NodeServices.layer)),
);
