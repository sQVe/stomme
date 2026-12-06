import { layerSetProblems } from '../layer.ts';
import type { InitRefusalDetail } from './initRefusal.ts';

export interface InitRequest {
  readonly name: string;
  readonly layers: readonly string[];
}

export type ParsedRequest =
  | { readonly kind: 'request'; readonly request: InitRequest }
  | { readonly kind: 'refused'; readonly refusal: InitRefusalDetail };

type FlagValues =
  | { readonly kind: 'read'; readonly values: ReadonlyMap<string, string> }
  | { readonly kind: 'refused'; readonly refusal: InitRefusalDetail };

const nameFlag = '--name';
const layersFlag = '--layers';
const flags = new Set([nameFlag, layersFlag]);

const projectName = /^[a-z][\da-z-]*$/u;

// The longest name npm accepts for a package.
const nameLengthLimit = 214;

const refused = (refusal: InitRefusalDetail) => ({ kind: 'refused' as const, refusal });

const readFlags = (commandArguments: readonly string[]): FlagValues => {
  const values = new Map<string, string>();

  for (let index = 0; index < commandArguments.length; index += 2) {
    const flag = commandArguments[index] ?? '';
    const value = commandArguments[index + 1];

    if (!flags.has(flag)) {
      return refused({ reason: 'unknown-flag', flag });
    }

    if (value === undefined) {
      return refused({ reason: 'missing-value', flag });
    }

    if (values.has(flag)) {
      return refused({ reason: 'repeated-flag', flag });
    }

    values.set(flag, value);
  }

  return { kind: 'read', values };
};

const nameRefusal = (name: string): InitRefusalDetail | undefined => {
  if (!projectName.test(name)) {
    return { reason: 'invalid-name', name };
  }

  if (name.length > nameLengthLimit) {
    return { reason: 'long-name', name };
  }

  return undefined;
};

export const parseInitArguments = (commandArguments: readonly string[]): ParsedRequest => {
  const read = readFlags(commandArguments);

  if (read.kind === 'refused') {
    return read;
  }

  const name = read.values.get(nameFlag);

  if (name === undefined) {
    return refused({ reason: 'missing-flag', flag: nameFlag });
  }

  const invalidName = nameRefusal(name);

  if (invalidName !== undefined) {
    return refused(invalidName);
  }

  const listed = read.values.get(layersFlag) ?? '';
  const layers = listed === '' ? [] : listed.split(',');
  const [problem] = layerSetProblems(layers);

  if (problem !== undefined) {
    return refused({ reason: 'invalid-layers', problem });
  }

  return { kind: 'request', request: { name, layers: layers.toSorted() } };
};
