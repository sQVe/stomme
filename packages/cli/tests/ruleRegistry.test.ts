import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { parse as parseToml } from 'smol-toml';

import { isLayerName, layerRequires, layers } from '../src/layer.ts';
import { pathKind } from '../src/pathKind.ts';
import type { PathKind } from '../src/pathKind.ts';
import { ruleFixtures, ruleIds, rules } from '../src/rule.ts';
import type { Enforcement } from '../src/rule.ts';
import { repositoryRoot } from './repositoryRoot.ts';

const guideRuleId = /^- `(?<id>[^`]+)`:/gmu;

const hasFixturePair = (enforcement: Enforcement) =>
  enforcement.kind === 'enforced' || enforcement.kind === 'notPorted';

const sourcePaths = (enforcement: Enforcement) => {
  if (enforcement.kind === 'enforced') {
    return [enforcement.checker];
  }

  return enforcement.kind === 'pluginOwned' ? [enforcement.checker, enforcement.tests] : [];
};

// The repository paths, of those given, that are not of the kind.
const pathsNotOfKind = Effect.fn('pathsNotOfKind')(function* (
  paths: readonly string[],
  kind: PathKind,
) {
  const kinds = yield* Effect.all(paths.map((path) => pathKind(join(repositoryRoot, path))));

  return paths.filter((_path, index) => kinds[index] !== kind);
});

const readRepository = Effect.fn('readRepository')(function* (path: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  return yield* fileSystem.readFileString(join(repositoryRoot, path));
});

const listRepository = Effect.fn('listRepository')(function* (path: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  return yield* fileSystem.readDirectory(join(repositoryRoot, path));
});

it.effect('every checker and plugin test path names a file in the repository', () =>
  Effect.gen(function* () {
    const paths = ruleIds.flatMap((id) => sourcePaths(rules[id].enforcement));
    const missingCheckers = yield* pathsNotOfKind(paths, 'file');

    expect(missingCheckers).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('every rule that stomme enforces has a pass and a fail fixture folder', () =>
  Effect.gen(function* () {
    const withPair = ruleIds.filter((id) => hasFixturePair(rules[id].enforcement));

    const folders = withPair.flatMap((id) => [
      `${ruleFixtures(id)}/pass`,
      `${ruleFixtures(id)}/fail`,
    ]);

    const missingFixtures = yield* pathsNotOfKind(folders, 'directory');

    expect(missingFixtures).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('every rule fixture folder belongs to a rule that stomme enforces', () =>
  Effect.gen(function* () {
    const withPair = ruleIds.filter((id) => hasFixturePair(rules[id].enforcement));
    const folders = yield* listRepository('packages/cli/tests/fixtures/rules');

    expect(folders.toSorted()).toEqual(withPair.toSorted());
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('each layer guide lists exactly the rules its layer owns', () =>
  Effect.gen(function* () {
    const names = yield* listRepository('foundation/layers');

    const layerNames = names.toSorted();
    const reads = layerNames.map((name) => readRepository(`foundation/layers/${name}/guide.md`));
    const guides = yield* Effect.all(reads);

    const listed = guides.map((guide) => [...guide.matchAll(guideRuleId)].map((match) => match[1]));

    const owned = layerNames.map((name) =>
      ruleIds.filter((id) => {
        const { owner } = rules[id];

        return typeof owner !== 'string' && owner.layer === name;
      }),
    );

    expect(listed).toEqual(owned);
  }).pipe(Effect.provide(NodeServices.layer)),
);

// The CLI checks no layer conflicts, so a manifest that adds one must fail here.
it.effect(
  'the layer catalog names every layer manifest with its requires, and no manifest conflicts',
  () =>
    Effect.gen(function* () {
      const names = yield* listRepository('foundation/layers');

      const reads = names.map((name) => readRepository(`foundation/layers/${name}/layer.toml`));
      const manifests = yield* Effect.all(reads);

      const dependencies = manifests.map((manifest) => {
        const { requires, conflicts } = parseToml(manifest);

        return { requires, conflicts };
      });

      const expected = names.map((name) => ({
        requires: isLayerName(name) ? layerRequires[name] : 'not in the catalog',
        conflicts: [],
      }));

      expect(names.toSorted()).toEqual([...layers]);
      expect(dependencies).toEqual(expected);
    }).pipe(Effect.provide(NodeServices.layer)),
);
