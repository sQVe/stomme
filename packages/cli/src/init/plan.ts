import { configFile } from '../config/config.ts';
import { schemaVersion } from '../config/schema.ts';
import { layerLintPresets } from '../layer.ts';
import { mergeFragments } from './mergeFragments.ts';
import type { Fragment } from './mergeFragments.ts';
import { refused } from './refusal.ts';
import type { Refused } from './refusal.ts';
import type { InitRequest } from './request.ts';

// The starter files of one owner, keyed by path: whole files and fragments of shared targets.
export interface StarterSource {
  readonly owner: string;
  readonly files: Readonly<Record<string, string>>;
  readonly merges: Readonly<Record<string, string>>;
}

export interface PlannedFile {
  readonly path: string;
  readonly text: string;
}

export type InitPlan =
  | { readonly kind: 'planned'; readonly files: readonly PlannedFile[] }
  | Refused;

export interface PinnedRelease {
  readonly version: string;
  readonly commit: string;
}

type Placeholders = Readonly<Record<string, string>>;

const configOwner = 'init';
const fullCheck = ['pnpm', 'run', 'check'];
const baseStyleImports = ['format', 'lint', 'react', 'vitest'];
const baseLintPresets = ['lint', 'react', 'vitest'];

const initPlaceholders = (request: InitRequest, release: PinnedRelease): Placeholders => {
  const added = layerLintPresets(request.layers);
  const styleImports = [...new Set([...baseStyleImports, ...added])].toSorted();
  const lintPresets = [...new Set([...baseLintPresets, ...added])];

  return {
    name: request.name,
    version: release.version,
    commit: release.commit,
    styleImports: styleImports.join(', '),
    lintPresets: lintPresets.join(', '),
  };
};

const tomlList = (items: readonly string[]) =>
  `[${items.map((item) => JSON.stringify(item)).join(', ')}]`;

const configText = ({ layers }: InitRequest) => {
  const lines = [`schema = ${schemaVersion}`, `full_check = ${tomlList(fullCheck)}`];

  if (layers.length > 0) {
    lines.push(`layers = ${tomlList(layers)}`);
  }

  return `${lines.join('\n')}\n`;
};

const substitute = (text: string, placeholders: Placeholders) =>
  Object.entries(placeholders).reduce(
    (result, [name, value]) => result.replaceAll(`{{${name}}}`, () => value),
    text,
  );

const substituteEntries = (entries: Readonly<Record<string, string>>, placeholders: Placeholders) =>
  Object.entries(entries).map(
    ([path, text]) => [substitute(path, placeholders), substitute(text, placeholders)] as const,
  );

const substituteSource = ({ owner, files, merges }: StarterSource, placeholders: Placeholders) => ({
  owner,
  files: substituteEntries(files, placeholders),
  merges: substituteEntries(merges, placeholders),
});

type ResolvedSource = ReturnType<typeof substituteSource>;

// Every whole file with its one owner. Two owners of one path are refused even with equal text,
// so no source relies on the copy of another.
const ownWholeFiles = (request: InitRequest, sources: readonly ResolvedSource[]) => {
  const owners = new Map([[configFile, configOwner]]);
  const texts = new Map([[configFile, configText(request)]]);

  for (const { owner, files } of sources) {
    for (const [path, text] of files) {
      const first = owners.get(path);

      if (first !== undefined) {
        return refused({ reason: 'owner-clash', path, first, second: owner });
      }

      owners.set(path, owner);
      texts.set(path, text);
    }
  }

  return { kind: 'owned' as const, owners, texts };
};

const fragmentsByTarget = (sources: readonly ResolvedSource[]) => {
  const fragments = new Map<string, [Fragment, ...Fragment[]]>();

  for (const { owner, merges } of sources) {
    for (const [path, text] of merges) {
      const parts = fragments.get(path);
      const fragment = { owner, text };

      if (parts === undefined) {
        fragments.set(path, [fragment]);
      } else {
        parts.push(fragment);
      }
    }
  }

  return fragments;
};

// Plans every file before the first write, so a clash between two sources writes nothing.
export const planInit = (
  request: InitRequest,
  sources: readonly StarterSource[],
  release: PinnedRelease,
): InitPlan => {
  const placeholders = initPlaceholders(request, release);
  const resolved = sources.map((source) => substituteSource(source, placeholders));
  const owned = ownWholeFiles(request, resolved);

  if (owned.kind === 'refused') {
    return owned;
  }

  const { owners, texts } = owned;

  for (const [path, parts] of fragmentsByTarget(resolved)) {
    const first = owners.get(path);
    const [{ owner: second }] = parts;

    if (first !== undefined) {
      return refused({ reason: 'owner-clash', path, first, second });
    }

    const merged = mergeFragments(path, parts);

    if (merged.kind === 'refused') {
      return merged;
    }

    texts.set(path, merged.text);
  }

  const entries = [...texts].toSorted(([left], [right]) => (left < right ? -1 : 1));
  const files = entries.map(([path, text]) => ({ path, text }));

  return { kind: 'planned', files };
};
