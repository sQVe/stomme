import { join } from 'node:path';

import { Effect, FileSystem, Schema } from 'effect';
import type { PlatformError } from 'effect';

import { pathKind } from '../../../cli/src/pathKind.ts';
import { InvalidPackagePins, readPackagePins } from '../../../cli/src/sync/foundation.ts';

export interface PackageManifest {
  readonly name: string;
  readonly version: string;
  readonly isPrivate: boolean;
  // The path of the manifest from the repository root.
  readonly path: string;
}

export interface PinDisagreement {
  readonly name: string;
  readonly pinned: string;
  readonly version: string;
  readonly path: string;
}

export type PinTableUpdate =
  | { readonly kind: 'updated'; readonly text: string }
  | {
      readonly kind: 'duplicate-package';
      readonly name: string;
      readonly paths: readonly [string, string];
    }
  | { readonly kind: 'unsupported-pin'; readonly name: string };

export class InvalidManifest extends Schema.TaggedError<
  InvalidManifest,
  { readonly brand: unique symbol }
>()('InvalidManifest', {
  path: Schema.String,
  message: Schema.String,
}) {}

const pinFile = 'packages.toml';
const packagesFolder = 'packages';
const manifestFile = 'package.json';
const plainVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;

const pinAssignment =
  /^([ \t]*)((?:"(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_-]+))([ \t]*=[ \t]*)("(?:[^"\\]|\\.)*"|'[^']*')([ \t]*(?:#.*)?)$/u;

const multilineOpener =
  /^[ \t]*(?:"(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_-]+)[ \t]*=[ \t]*("""|''')(.*)$/u;

const manifestSchema = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    version: Schema.String,
    private: Schema.optional(Schema.Boolean),
  }),
);

const versionParts = (version: string) =>
  plainVersion.test(version) ? version.split('.').map(BigInt) : undefined;

const isAtMost = (pinned: readonly bigint[], local: readonly bigint[]) => {
  for (const [index, part] of pinned.entries()) {
    const localPart = local[index] ?? 0n;

    if (part !== localPart) {
      return part < localPart;
    }
  }

  return true;
};

// A pin names a version that npm already has, so it may trail the local version until a release
// moves it. Only plain `major.minor.patch` versions are ordered. Any other form must match.
const pinIsValid = (pinned: string, local: string) => {
  const pinnedParts = versionParts(pinned);
  const localParts = versionParts(local);

  if (pinnedParts === undefined || localParts === undefined) {
    return pinned === local;
  }

  return isAtMost(pinnedParts, localParts);
};

// A pin with no local package, such as one for a package of another repository, is not checked.
export const pinDisagreements = (
  pins: Readonly<Record<string, string>>,
  manifests: readonly PackageManifest[],
): PinDisagreement[] => {
  const disagreements: PinDisagreement[] = [];

  for (const { name, version, path } of manifests) {
    const pinned = Object.hasOwn(pins, name) ? pins[name] : undefined;

    if (pinned !== undefined && !pinIsValid(pinned, version)) {
      disagreements.push({ name, pinned, version, path });
    }
  }

  return disagreements;
};

const readManifest = Effect.fn('readManifest')(function* (root: string, path: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const text = yield* fileSystem.readFileString(join(root, path));

  const manifest = yield* Schema.decodeEffect(manifestSchema)(text).pipe(
    Effect.mapError(({ message }) => new InvalidManifest({ path, message })),
  );

  return {
    name: manifest.name,
    version: manifest.version,
    isPrivate: manifest.private === true,
    path,
  };
});

// The manifest of every package in the repository, in the order of the folder names.
export const readManifests = Effect.fn('readManifests')(function* (
  root: string,
): Effect.fn.Return<
  PackageManifest[],
  InvalidManifest | PlatformError.PlatformError,
  FileSystem.FileSystem
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const names = yield* fileSystem.readDirectory(join(root, packagesFolder));
  const paths = names.toSorted().map((name) => `${packagesFolder}/${name}/${manifestFile}`);
  const kinds = yield* Effect.forEach(paths, (path) => pathKind(join(root, path)));
  const manifestPaths = paths.filter((_path, index) => kinds[index] === 'file');

  return yield* Effect.forEach(manifestPaths, (path) => readManifest(root, path));
});

export const checkPackageVersions = Effect.fn('checkPackageVersions')(function* (
  root: string,
): Effect.fn.Return<
  PinDisagreement[],
  InvalidManifest | InvalidPackagePins | PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> {
  const pins = yield* readPackagePins(join(root, pinFile));
  const manifests = yield* readManifests(root);

  return pinDisagreements(pins, manifests);
});

const decodeBasicTomlString = (token: string) => {
  const normalized = token
    .replaceAll('\t', '\\t')
    .replace(
      /\\(\\|e|x([0-9a-fA-F]{2})|U([0-9a-fA-F]{8}))/gu,
      (match: string, escape: string, byteHex?: string, unicodeHex?: string) => {
        if (escape === '\\') {
          return match;
        }

        if (escape === 'e') {
          return '\\u001b';
        }

        if (byteHex !== undefined) {
          return `\\u00${byteHex}`;
        }

        const character = String.fromCodePoint(Number.parseInt(unicodeHex ?? '0', 16));

        return JSON.stringify(character).slice(1, -1);
      },
    );

  return String(JSON.parse(normalized));
};

const decodeTomlKey = (token: string) => {
  if (token.startsWith("'")) {
    return token.slice(1, -1);
  }

  if (token.startsWith('"')) {
    return decodeBasicTomlString(token);
  }

  return token;
};

const hasClosingBasicMultiline = (text: string) => {
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    if (escaped) {
      escaped = false;

      continue;
    }

    if (text[index] === '\\') {
      escaped = true;

      continue;
    }

    if (text.startsWith('"""', index)) {
      return true;
    }
  }

  return false;
};

const closesMultiline = (text: string, delimiter: '"""' | "'''") =>
  delimiter === "'''" ? text.includes("'''") : hasClosingBasicMultiline(text);

const collectPinUpdates = (
  pins: Readonly<Record<string, string>>,
  manifests: readonly PackageManifest[],
):
  | { readonly kind: 'ready'; readonly updates: ReadonlyMap<string, string> }
  | {
      readonly kind: 'duplicate-package';
      readonly name: string;
      readonly paths: readonly [string, string];
    } => {
  const seen = new Map<string, string>();
  const updates = new Map<string, string>();

  for (const { name, version, isPrivate, path } of manifests) {
    if (isPrivate || !Object.hasOwn(pins, name)) {
      continue;
    }

    const previousPath = seen.get(name);

    if (previousPath !== undefined) {
      return { kind: 'duplicate-package', name, paths: [previousPath, path] };
    }

    seen.set(name, path);

    if (pins[name] !== version) {
      updates.set(name, version);
    }
  }

  return { kind: 'ready', updates };
};

const splitLine = (rawLine: string) => {
  const endingMatch = /\r?\n$/u.exec(rawLine);
  const ending = endingMatch?.[0] ?? '';
  const body = ending === '' ? rawLine : rawLine.slice(0, -ending.length);

  return { body, ending };
};

const openedMultiline = (body: string) => {
  const opener = multilineOpener.exec(body);

  if (opener === null) {
    return undefined;
  }

  const delimiter: '"""' | "'''" = opener[1] === "'''" ? "'''" : '"""';
  const rest = opener[2] ?? '';

  return closesMultiline(rest, delimiter) ? undefined : delimiter;
};

const replacePinLine = (body: string, ending: string, updates: ReadonlyMap<string, string>) => {
  const assignment = pinAssignment.exec(body);

  if (assignment === null) {
    return undefined;
  }

  const [, indent = '', rawKey = '', separator = '', _value = '', trailing = ''] = assignment;
  const key = decodeTomlKey(rawKey);
  const nextVersion = updates.get(key);

  if (nextVersion === undefined) {
    return undefined;
  }

  const quotedVersion = JSON.stringify(nextVersion);

  return { key, line: `${indent}${rawKey}${separator}${quotedVersion}${trailing}${ending}` };
};

// Replaces only the version strings of pinned local packages in a validated `packages.toml`,
// leaving foreign pins, comments, blank lines, and formatting untouched.
export const updatePinTable = (
  text: string,
  pins: Readonly<Record<string, string>>,
  manifests: readonly PackageManifest[],
): PinTableUpdate => {
  const plan = collectPinUpdates(pins, manifests);

  if (plan.kind === 'duplicate-package') {
    return plan;
  }

  if (plan.updates.size === 0) {
    return { kind: 'updated', text };
  }

  const rawLines = text.match(/[^\r\n]*(?:\r?\n|$)/gu) ?? [];
  const replaced = new Set<string>();
  const updatedLines: string[] = [];
  let openDelimiter: '"""' | "'''" | undefined;

  for (const rawLine of rawLines) {
    const { body, ending } = splitLine(rawLine);

    if (openDelimiter !== undefined) {
      if (closesMultiline(body, openDelimiter)) {
        openDelimiter = undefined;
      }

      updatedLines.push(rawLine);

      continue;
    }

    const replacement = replacePinLine(body, ending, plan.updates);

    if (replacement !== undefined) {
      replaced.add(replacement.key);
      updatedLines.push(replacement.line);

      continue;
    }

    openDelimiter = openedMultiline(body);
    updatedLines.push(rawLine);
  }

  for (const name of plan.updates.keys()) {
    if (!replaced.has(name)) {
      return { kind: 'unsupported-pin', name };
    }
  }

  return { kind: 'updated', text: updatedLines.join('') };
};

export const updatePackagePins = Effect.fn('updatePackagePins')(function* (
  root: string,
): Effect.fn.Return<
  void,
  InvalidManifest | InvalidPackagePins | PlatformError.PlatformError | Schema.SchemaError,
  FileSystem.FileSystem
> {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = join(root, pinFile);
  const pins = yield* readPackagePins(path);
  const text = yield* fileSystem.readFileString(path);
  const manifests = yield* readManifests(root);
  const updated = updatePinTable(text, pins, manifests);

  if (updated.kind === 'duplicate-package') {
    return yield* new InvalidManifest({
      path: updated.paths[1],
      message: `duplicate package ${updated.name} (also in ${updated.paths[0]})`,
    });
  }

  if (updated.kind === 'unsupported-pin') {
    return yield* new InvalidPackagePins({
      message: `${path}: cannot update ${updated.name}; use a single-line string pin`,
    });
  }

  if (updated.text !== text) {
    yield* fileSystem.writeFileString(path, updated.text);
  }

  return yield* Effect.void;
});
