import { posix } from 'node:path';

import { Effect, FileSystem, Predicate, Result } from 'effect';
import type { PlatformError } from 'effect';

import { layerDetections, layers } from './layer.ts';
import type { LayerDetection, LayerName } from './layer.ts';
import { entryKind } from './pathKind.ts';
import type { Problem } from './problem.ts';
import { readJson } from './readJson.ts';

type Manifest = Readonly<Record<string, unknown>>;

interface Evidence {
  readonly path: string;
  readonly description: string;
}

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

const filesTogether = (
  files: readonly string[],
  manifest: string,
  entry: string,
): string | undefined => {
  const paths = new Set(files);

  const manifests = files
    .filter((path) => posix.basename(path) === entry)
    .map((path) => posix.join(posix.dirname(path), manifest))
    .filter((path) => paths.has(path));

  return manifests.toSorted()[0];
};

const evidenceOf = (
  detection: LayerDetection,
  manifest: Manifest | undefined,
  files: readonly string[],
): Evidence | undefined => {
  if (detection.kind === 'filesTogether') {
    const path = filesTogether(files, detection.manifest, detection.entry);
    const description = `is a mod manifest beside \`${detection.entry}\``;

    return path === undefined ? undefined : { path, description };
  }

  if (manifest === undefined) {
    return undefined;
  }

  if (detection.kind === 'field') {
    const description = `has a \`${detection.name}\` field`;

    return Object.hasOwn(manifest, detection.name)
      ? { path: manifestFile, description }
      : undefined;
  }

  const description = `depends on \`${detection.name}\``;

  return dependsOn(manifest, detection.name) ? { path: manifestFile, description } : undefined;
};

const layerUseProblem = (layer: LayerName, { path, description }: Evidence): Problem => ({
  rule: 'layer-declared',
  path,
  message: `${description}, so the project uses ${layer}; add \`${layer}\` to \`layers\` in stomme.toml`,
  key: layer,
});

// Reports each layer whose framework the project uses but `layers` does not list, so removing a
// layer cannot switch its rules off.
export const layerUseProblems = (
  selected: readonly string[],
  manifestText: string | undefined,
  files: readonly string[],
): Problem[] => {
  const manifest = parseManifest(manifestText);
  const problems: Problem[] = [];

  for (const layer of layers) {
    const detection = layerDetections[layer];

    if (detection === undefined || selected.includes(layer)) {
      continue;
    }

    const evidence = evidenceOf(detection, manifest, files);

    if (evidence !== undefined) {
      problems.push(layerUseProblem(layer, evidence));
    }
  }

  return problems;
};

export const checkLayerUse = Effect.fn('checkLayerUse')(function* (
  root: string,
  files: readonly string[],
  selected: readonly string[],
): Effect.fn.Return<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> {
  const fileSystem = yield* FileSystem.FileSystem;
  const manifestPath = posix.join(root, manifestFile);
  const isFile = (yield* entryKind(manifestPath)) === 'file';
  const manifestText = isFile ? yield* fileSystem.readFileString(manifestPath) : undefined;

  return layerUseProblems(selected, manifestText, files);
});
