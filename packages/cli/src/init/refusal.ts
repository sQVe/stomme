import { Effect, Schema } from 'effect';

export interface Refused {
  readonly kind: 'refused';
  readonly refusal: InitRefusalDetail;
}

type Clash = Extract<InitRefusalDetail, { readonly first: string }>;

const flagReasons = Schema.Literals([
  'missing-flag',
  'missing-value',
  'repeated-flag',
  'unknown-flag',
]);

const initRefusalDetailSchema = Schema.Union([
  Schema.Struct({ reason: flagReasons, flag: Schema.String }),
  Schema.Struct({ reason: Schema.Literals(['invalid-name', 'long-name']), name: Schema.String }),
  Schema.Struct({ reason: Schema.Literal('invalid-layers'), problem: Schema.String }),
  Schema.Struct({ reason: Schema.Literal('not-empty'), path: Schema.String }),
  Schema.Struct({
    reason: Schema.Literal('owner-clash'),
    path: Schema.String,
    first: Schema.String,
    second: Schema.String,
  }),
  Schema.Struct({
    reason: Schema.Literal('merge-clash'),
    path: Schema.String,
    key: Schema.String,
    first: Schema.String,
    second: Schema.String,
  }),
  Schema.Struct({ reason: Schema.Literal('merge-target'), path: Schema.String }),
  Schema.Struct({
    reason: Schema.Literal('invalid-fragment'),
    path: Schema.String,
    owner: Schema.String,
    problem: Schema.String,
  }),
  Schema.Struct({ reason: Schema.Literal('unknown-release-commit'), version: Schema.String }),
  Schema.Struct({ reason: Schema.Literal('invalid-release-commit'), value: Schema.String }),
]);

export type InitRefusalDetail = typeof initRefusalDetailSchema.Type;

export const refused = (refusal: InitRefusalDetail): Refused => ({ kind: 'refused', refusal });

// Init refuses before it writes, so a refusal leaves the folder as it was.
export class InitRefusal extends Schema.TaggedError<
  InitRefusal,
  { readonly brand: unique symbol }
>()('InitRefusal', {
  refusal: initRefusalDetailSchema,
}) {}

export const refuseInit = (refusal: InitRefusalDetail): Effect.Effect<never, InitRefusal> =>
  Effect.fail(new InitRefusal({ refusal }));

const flagMessages = {
  'missing-flag': (flag: string) => `init needs the flag \`${flag}\``,
  'missing-value': (flag: string) => `the flag \`${flag}\` has no value`,
  'repeated-flag': (flag: string) => `lists the flag \`${flag}\` twice`,
  'unknown-flag': (flag: string) => `init has no flag \`${flag}\``,
};

const fixedMessages = {
  'long-name': 'the name is longer than 214 characters',
  'merge-target': 'is not a JSON or TOML file, so its fragments cannot merge',
  'not-empty': 'already exists; init writes only into an empty folder',
};

const clashMessage = (clash: Clash) => {
  const owners = `\`${clash.first}\` and \`${clash.second}\``;

  if (clash.reason === 'owner-clash') {
    return `${owners} both own this file`;
  }

  const place = clash.key === '' ? 'the file' : `\`${clash.key}\``;

  return `${owners} set ${place} to different values`;
};

// The file or folder entry a refusal is about, when it is about one.
export const initRefusalPath = (refusal: InitRefusalDetail): string | undefined =>
  'path' in refusal ? refusal.path : undefined;

export const initRefusalMessage = (refusal: InitRefusalDetail): string => {
  if ('flag' in refusal) {
    return flagMessages[refusal.reason](refusal.flag);
  }

  if ('first' in refusal) {
    return clashMessage(refusal);
  }

  if (refusal.reason === 'invalid-name') {
    return `the name \`${refusal.name}\` is not a lower-case letter followed by lower-case letters, digits, or \`-\``;
  }

  if (refusal.reason === 'invalid-layers') {
    return `the layer selection ${refusal.problem}`;
  }

  if (refusal.reason === 'invalid-fragment') {
    return `\`${refusal.owner}\` gives a fragment that does not parse: ${refusal.problem}`;
  }

  if (refusal.reason === 'unknown-release-commit') {
    return `this stomme does not know the commit of release v${refusal.version}; install a released package, or set STOMME_RELEASE_COMMIT to that commit`;
  }

  if (refusal.reason === 'invalid-release-commit') {
    if (refusal.value === '') {
      return 'STOMME_RELEASE_COMMIT is empty';
    }

    return `STOMME_RELEASE_COMMIT \`${refusal.value}\` is not a commit of 40 lowercase hex characters`;
  }

  return fixedMessages[refusal.reason];
};
