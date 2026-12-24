import { posix } from 'node:path';

import { Effect, FileSystem, Predicate, Result } from 'effect';
import type { PlatformError } from 'effect';

import { entryKind } from '../pathKind.ts';
import { readJson } from '../readJson.ts';
import type { Problem } from '../rule/problem.ts';
import { layerDependencies, layers } from './layer.ts';
import type { LayerName } from './layer.ts';

type Manifest = Readonly<Record<string, unknown>>;

const manifestFile = 'package.json';

const dependencyFields = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
];

const isRecord = (value: unknown): value is Manifest =>
  Predicate.isObject(value) && !Array.isArray(value);

// A manifest that is not a JSON object, or not a regular file, shows no layer. The `package-pin`
// rule reports it.
const parseManifest = (text: string | undefined): Manifest | undefined => {
  if (text === undefined) {
    return undefined;
  }

  const parsed = readJson(text);

  return Result.isSuccess(parsed) && isRecord(parsed.success) ? parsed.success : undefined;
};

const dependsOn = (manifest: Manifest, name: string): boolean =>
  dependencyFields.some((field) => {
    const dependencies = manifest[field];

    return isRecord(dependencies) && Object.hasOwn(dependencies, name);
  });

const layerUseProblem = (layer: LayerName, dependency: string): Problem => ({
  rule: 'layer-declared',
  path: manifestFile,
  message: `depends on \`${dependency}\`, so the project uses ${layer}; add \`${layer}\` to \`layers\` in stomme.toml`,
  key: layer,
});

// Reports each layer whose framework the project uses but `layers` does not list, so removing a
// layer cannot switch its rules off.
export const layerUseProblems = (
  selected: readonly string[],
  manifestText: string | undefined,
): Problem[] => {
  const manifest = parseManifest(manifestText);

  if (manifest === undefined) {
    return [];
  }

  const problems: Problem[] = [];

  for (const layer of layers) {
    const dependency = layerDependencies[layer];

    if (dependency === undefined || selected.includes(layer)) {
      continue;
    }

    if (dependsOn(manifest, dependency)) {
      problems.push(layerUseProblem(layer, dependency));
    }
  }

  return problems;
};

export const checkLayerUse = Effect.fn('checkLayerUse')(function* (
  root: string,
  selected: readonly string[],
): Effect.fn.Return<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const manifestPath = posix.join(root, manifestFile);
  const isFile = (yield* entryKind(manifestPath)) === 'file';
  const manifestText = isFile ? yield* fileSystem.readFileString(manifestPath) : undefined;

  return layerUseProblems(selected, manifestText);
});
