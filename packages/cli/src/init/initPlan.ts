import { configFile } from '../config/config.ts';
import { schemaVersion } from '../config/configSchema.ts';
import type { InitRefusalDetail } from './initRefusal.ts';
import type { InitRequest } from './initRequest.ts';
import { mergeFragments } from './mergeFragments.ts';
import type { Fragment } from './mergeFragments.ts';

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
  | { readonly kind: 'refused'; readonly refusal: InitRefusalDetail };

export interface PinnedRelease {
  readonly version: string;
  readonly commit: string;
}

type Placeholders = Readonly<Record<string, string>>;

const configOwner = 'init';
const fullCheck = ['pnpm', 'run', 'check'];

const refused = (refusal: InitRefusalDetail) => ({ kind: 'refused' as const, refusal });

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

// Every whole file with its one owner. Two owners of one path are refused even with equal text,
// so no source relies on the copy of another.
const ownWholeFiles = (
  request: InitRequest,
  sources: readonly StarterSource[],
  placeholders: Placeholders,
) => {
  const owners = new Map([[configFile, configOwner]]);
  const texts = new Map([[configFile, configText(request)]]);

  for (const { owner, files } of sources) {
    for (const [template, text] of Object.entries(files)) {
      const path = substitute(template, placeholders);
      const first = owners.get(path);

      if (first !== undefined) {
        return refused({ reason: 'owner-clash', path, first, second: owner });
      }

      owners.set(path, owner);
      texts.set(path, substitute(text, placeholders));
    }
  }

  return { kind: 'owned' as const, owners, texts };
};

const fragmentsByTarget = (sources: readonly StarterSource[], placeholders: Placeholders) => {
  const fragments = new Map<string, Fragment[]>();

  for (const { owner, merges } of sources) {
    for (const [template, text] of Object.entries(merges)) {
      const path = substitute(template, placeholders);
      const parts = fragments.get(path) ?? [];

      fragments.set(path, [...parts, { owner, text: substitute(text, placeholders) }]);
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
  const placeholders = { name: request.name, version: release.version, commit: release.commit };
  const owned = ownWholeFiles(request, sources, placeholders);

  if (owned.kind === 'refused') {
    return owned;
  }

  const { owners, texts } = owned;

  for (const [path, parts] of fragmentsByTarget(sources, placeholders)) {
    const first = owners.get(path);
    const [{ owner: second } = { owner: '' }] = parts;

    if (first !== undefined) {
      return refused({ reason: 'owner-clash', path, first, second });
    }

    const merged = mergeFragments(path, parts);

    if (merged.kind === 'refused') {
      return merged;
    }

    texts.set(path, merged.text);
  }

  const paths = [...texts.keys()].toSorted();

  return { kind: 'planned', files: paths.map((path) => ({ path, text: texts.get(path) ?? '' })) };
};
