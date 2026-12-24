import { Effect, Schema } from 'effect';

import { rules } from '../rule/rule.ts';
import type { Rule } from '../rule/rule.ts';

const isRule = (input: unknown): input is Rule =>
  typeof input === 'string' && Object.hasOwn(rules, input);

const problemSchema = Schema.Struct({
  rule: Schema.declare(isRule),
  path: Schema.String,
  message: Schema.String,
  line: Schema.optional(Schema.Int),
  key: Schema.optionalKey(Schema.String),
});

const refusalSchema = Schema.Union([
  Schema.Struct({
    reason: Schema.Literals(['block-link', 'broken-link']),
    path: Schema.String,
    target: Schema.String,
  }),
  Schema.Struct({
    reason: Schema.Literal('block-markers'),
    path: Schema.String,
    problem: Schema.Literals(['duplicate', 'reversed', 'unpaired']),
    marker: Schema.Literals(['end', 'start']),
  }),
  Schema.Struct({
    reason: Schema.Literals(['malformed-record', 'ocr-rules', 'package-manifest']),
    path: Schema.String,
    problem: Schema.String,
  }),
  Schema.Struct({
    reason: Schema.Literals([
      'edited',
      'edited-block',
      'extra-file',
      'not-a-directory',
      'not-a-file',
      'not-a-folder',
      'not-text',
      'project-synced-folder',
      'symbolic-link',
    ]),
    path: Schema.String,
  }),
]);

export type Refusal = typeof refusalSchema.Type;

// Sync and guides refuse before they write, so a refusal leaves every file as it was.
export class SyncRefusal extends Schema.TaggedError<
  SyncRefusal,
  { readonly brand: unique symbol }
>()('SyncRefusal', {
  refusal: refusalSchema,
}) {}

export class InstallationRefusal extends Schema.TaggedError<
  InstallationRefusal,
  { readonly brand: unique symbol }
>()('InstallationRefusal', { problems: Schema.Array(problemSchema) }) {}

export const refuse = (refusal: Refusal): Effect.Effect<never, SyncRefusal> =>
  Effect.fail(new SyncRefusal({ refusal }));

const fixedRefusalMessages = {
  edited: 'differs from the synced text; undo the edit or remove the file',
  'edited-block':
    'has a managed block that differs from the synced text; undo the edit or remove only the marked block, then run `stomme sync` again',
  'extra-file': 'is not owned by stomme; remove it',
  'not-a-directory': 'is not a directory',
  'not-a-file': 'is not a regular file',
  'not-a-folder': 'is not a folder',
  'not-text': 'is not valid UTF-8 text',
  'project-synced-folder':
    "is owned by a project's `stomme sync`; run `stomme sync` instead, or choose another folder",
  'symbolic-link': 'is a symbolic link; use a regular file or folder',
};

export const refusalMessage = (refusal: Refusal): string => {
  if (refusal.reason === 'block-link') {
    return `the managed block links to \`${refusal.target}\`, which does not exist`;
  }

  if (refusal.reason === 'block-markers') {
    return `has a ${refusal.problem} ${refusal.marker} marker; keep one start and one end marker`;
  }

  if (refusal.reason === 'broken-link') {
    return `links to \`${refusal.target}\`, which is not in the synced set`;
  }

  if (refusal.reason === 'malformed-record') {
    return `is not a valid sync record: ${refusal.problem}`;
  }

  if (refusal.reason === 'package-manifest' || refusal.reason === 'ocr-rules') {
    return refusal.problem;
  }

  return fixedRefusalMessages[refusal.reason];
};
