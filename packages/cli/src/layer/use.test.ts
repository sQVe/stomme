import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { describe, expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { writeProject } from '../../tests/writeProject.ts';
import type { Problem } from '../rule/problem.ts';
import { checkLayerUse, layerUseProblems } from './use.ts';

const found = (problems: readonly Problem[]) =>
  problems.map(({ path, rule, key, message }) => [path, rule, key, message]);

const manifest = (fields: Record<string, unknown>) => JSON.stringify({ name: 'app', ...fields });

describe('layerUseProblems', () => {
  it.each(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'])(
    'reports react in %s when the project does not list the layer',
    (field) => {
      const problems = layerUseProblems([], manifest({ [field]: { react: '19.0.0' } }));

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
    const problems = layerUseProblems([], manifest({ dependencies: { effect: '4.2.0' } }));

    const keys = problems.map(({ key }) => key);

    expect(keys).toEqual(['effect']);
  });

  it('reports nothing for a layer the project lists', () => {
    const text = manifest({ dependencies: { react: '19.0.0', effect: '4.2.0' } });

    expect(layerUseProblems(['effect', 'react'], text)).toEqual([]);
  });

  it.each([
    { name: 'no package.json', text: undefined },
    { name: 'invalid JSON', text: '{' },
    { name: 'a manifest that is not an object', text: '[]' },
    {
      name: 'a dependency field that is not an object',
      text: manifest({ dependencies: 'react' }),
    },
    {
      name: 'a package that only names react',
      text: manifest({ dependencies: { 'react-dom': '19.0.0' } }),
    },
  ])('reports nothing for $name', ({ text }) => {
    expect(layerUseProblems([], text)).toEqual([]);
  });
});

const reactManifest = JSON.stringify({ dependencies: { react: '19.0.0' } });

it.effect('checkLayerUse reads no package.json that is a folder', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'package.json/inner.txt': '' });

    expect(yield* checkLayerUse(root, [])).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkLayerUse does not follow a linked package.json', () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const root = yield* writeProject({ 'other.json': reactManifest });

    yield* fileSystem.symlink(join(root, 'other.json'), join(root, 'package.json'));

    expect(yield* checkLayerUse(root, [])).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('checkLayerUse reads a package.json file', () =>
  Effect.gen(function* () {
    const root = yield* writeProject({ 'package.json': reactManifest });
    const problems = yield* checkLayerUse(root, []);

    expect(problems.map(({ key }) => key)).toEqual(['react']);
  }).pipe(Effect.provide(NodeServices.layer)),
);
