import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import { parse as parseToml } from 'smol-toml';
import { expect, it } from 'vitest';

import { isLayerName, layerRequires, layers } from '../src/layer.ts';
import { pathKind } from '../src/pathKind.ts';
import type { PathKind } from '../src/pathKind.ts';
import { ruleFixtures, ruleIds, rules } from '../src/rule.ts';
import type { Enforcement } from '../src/rule.ts';
import { repositoryRoot } from './repositoryRoot.ts';
import { runOnDisk } from './runOnDisk.ts';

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
const pathsNotOfKind = (paths: readonly string[], kind: PathKind) =>
  Effect.gen(function* () {
    const kinds = yield* Effect.all(paths.map((path) => pathKind(join(repositoryRoot, path))));

    return paths.filter((_path, index) => kinds[index] !== kind);
  });

const readRepository = (path: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    return yield* fileSystem.readFileString(join(repositoryRoot, path));
  });

const listRepository = (path: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    return yield* fileSystem.readDirectory(join(repositoryRoot, path));
  });

it('every checker and plugin test path names a file in the repository', async () => {
  const paths = ruleIds.flatMap((id) => sourcePaths(rules[id].enforcement));

  expect(await runOnDisk(pathsNotOfKind(paths, 'file'))).toEqual([]);
});

it('every rule that stomme enforces has a pass and a fail fixture folder', async () => {
  const withPair = ruleIds.filter((id) => hasFixturePair(rules[id].enforcement));

  const folders = withPair.flatMap((id) => [
    `${ruleFixtures(id)}/pass`,
    `${ruleFixtures(id)}/fail`,
  ]);

  expect(await runOnDisk(pathsNotOfKind(folders, 'directory'))).toEqual([]);
});

it('every rule fixture folder belongs to a rule that stomme enforces', async () => {
  const withPair = ruleIds.filter((id) => hasFixturePair(rules[id].enforcement));
  const folders = await runOnDisk(listRepository('packages/cli/tests/fixtures/rules'));

  expect(folders.toSorted()).toEqual(withPair.toSorted());
});

it('each layer guide lists exactly the rules its layer owns', async () => {
  const names = await runOnDisk(listRepository('foundation/layers'));

  const layerNames = names.toSorted();
  const reads = layerNames.map((name) => readRepository(`foundation/layers/${name}/guide.md`));
  const guides = await runOnDisk(Effect.all(reads));

  const listed = guides.map((guide) => [...guide.matchAll(guideRuleId)].map((match) => match[1]));

  const owned = layerNames.map((name) =>
    ruleIds.filter((id) => {
      const { owner } = rules[id];

      return typeof owner !== 'string' && owner.layer === name;
    }),
  );

  expect(listed).toEqual(owned);
});

// The CLI checks no layer conflicts, so a manifest that adds one must fail here.
it('the layer catalog names every layer manifest with its requires, and no manifest conflicts', async () => {
  const names = await runOnDisk(listRepository('foundation/layers'));

  const reads = names.map((name) => readRepository(`foundation/layers/${name}/layer.toml`));
  const manifests = await runOnDisk(Effect.all(reads));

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
});
