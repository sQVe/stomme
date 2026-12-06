import { Result, Schema } from 'effect';

import { schemaMessage } from './schemaMessage.ts';

export interface Unreviewed {
  readonly path: string;
  readonly classification: string;
  readonly reason: string;
}

export interface Excluded {
  readonly path: string;
  readonly reason: string;
}

export interface Coverage {
  readonly selected: number;
  readonly reviewed: number;
  readonly unreviewed: readonly Unreviewed[];
  readonly excluded: readonly Excluded[];
  readonly outcome: 'failed' | 'partial' | 'reviewed';
}

export type UnusableReason =
  | 'inconsistent-partial'
  | 'invalid-json'
  | 'status-mismatch'
  | 'unknown-status'
  | 'unsupported-schema';

export type ParsedCoverage =
  | { readonly kind: 'coverage'; readonly coverage: Coverage }
  | { readonly kind: 'unusable'; readonly reason: UnusableReason; readonly message: string };

const manifestSchemaVersion = 'ocr.run-manifest/v1';
const unknownClassification = 'unknown';
const missingReason = 'no coverage record';
const statuses = new Set(['complete', 'partial', 'failed', 'skipped']);
const hexadecimal = 16;

const itemSchema = Schema.Struct({
  item_id: Schema.String,
  path: Schema.String,
  classification: Schema.optionalKey(Schema.NullOr(Schema.String)),
  reason: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const recordSchema = Schema.Struct({
  selected: Schema.Array(itemSchema),
  completed: Schema.Array(itemSchema),
  reused: Schema.Array(itemSchema),
  failed: Schema.Array(itemSchema),
  waived: Schema.Array(itemSchema),
  excluded: Schema.Array(Schema.Struct({ path: Schema.String, exclude_reason: Schema.String })),
});

const resultSchema = Schema.Struct({
  status: Schema.String,
  manifest: Schema.Struct({
    schema_version: Schema.String,
    terminal_state: Schema.String,
    coverage: recordSchema,
  }),
});

type CoverageRecord = typeof recordSchema.Type;
type CoverageItem = typeof itemSchema.Type;

const decode = Schema.decodeUnknownResult(resultSchema);

const escapes: Readonly<Record<string, string>> = {
  '\\': String.raw`\\`,
  '\n': String.raw`\n`,
  '\r': String.raw`\r`,
  '\t': String.raw`\t`,
};

// A control, separator, or bidi character can break or reorder the line that shows it.
const breaksOrReordersLine = /[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/u;

const escapedCharacter = (character: string): string => {
  const escape = escapes[character];

  if (escape !== undefined) {
    return escape;
  }

  if (!breaksOrReordersLine.test(character)) {
    return character;
  }

  const codePoint = character.codePointAt(0) ?? 0;

  return `\\u{${codePoint.toString(hexadecimal)}}`;
};

// The text on one line, so a value from a result file cannot forge or reorder a line of output.
export const escapedText = (text: string): string =>
  Array.from(text, (character) => escapedCharacter(character)).join('');

const longestBacktickRun = (text: string): number => {
  const runs = text.match(/`+/gu) ?? [];

  return Math.max(0, ...runs.map((run) => run.length));
};

// Markdown strips one space from each side of a code span that has both, unless it holds only
// spaces.
const needsPadding = (text: string): boolean => {
  const touchesBacktick = text.startsWith('`') || text.endsWith('`');
  const touchesSpace = text.startsWith(' ') || text.endsWith(' ');
  const isOnlySpaces = /^ *$/u.test(text);
  const losesSpaces = touchesSpace && !isOnlySpaces;

  return touchesBacktick || losesSpaces;
};

const codeSpan = (text: string): string => {
  const fence = '`'.repeat(longestBacktickRun(text) + 1);
  const padding = needsPadding(text) ? ' ' : '';

  return `${fence}${padding}${text}${padding}${fence}`;
};

// An empty code span is two backticks, which can pair with the fence of the next field.
const fragmentField = (text: string): string =>
  text === '' ? '(empty)' : codeSpan(escapedText(text));

const byPath = (left: { readonly path: string }, right: { readonly path: string }) => {
  if (left.path === right.path) {
    return 0;
  }

  return left.path < right.path ? -1 : 1;
};

const unreviewedItem = (record: CoverageRecord, { item_id: id, path }: CoverageItem) => {
  const failed = record.failed.find((item) => item.item_id === id);
  const waived = record.waived.find((item) => item.item_id === id);

  if (failed !== undefined) {
    return {
      path,
      classification: failed.classification ?? unknownClassification,
      reason: failed.reason ?? missingReason,
    };
  }

  if (waived !== undefined) {
    return { path, classification: 'waived', reason: waived.reason ?? missingReason };
  }

  return { path, classification: unknownClassification, reason: missingReason };
};

const coverageOf = (status: string, record: CoverageRecord): Coverage => {
  const reviewedIds = new Set([...record.completed, ...record.reused].map(({ item_id: id }) => id));

  const unreviewed = record.selected
    .filter(({ item_id: id }) => !reviewedIds.has(id))
    .map((item) => unreviewedItem(record, item))
    .toSorted(byPath);

  const excluded = record.excluded
    .map(({ path, exclude_reason: reason }) => ({ path, reason }))
    .toSorted(byPath);

  const outcomeOfRun = unreviewed.length === 0 ? 'reviewed' : 'partial';

  return {
    selected: record.selected.length,
    reviewed: record.selected.length - unreviewed.length,
    unreviewed,
    excluded,
    outcome: status === 'failed' ? 'failed' : outcomeOfRun,
  };
};

const readJson = (bytes: Uint8Array): Result.Result<unknown, string> => {
  try {
    return Result.succeed(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Result.fail(error.message);
    }

    if (error instanceof TypeError) {
      return Result.fail('the file is not valid UTF-8');
    }

    throw error;
  }
};

// The label names the result file in the message of an unusable result.
export const parseCoverage = (bytes: Uint8Array, label: string): ParsedCoverage => {
  const file = escapedText(label);

  const unusable = (reason: UnusableReason, problem: string): ParsedCoverage => ({
    kind: 'unusable',
    reason,
    message: `${file} ${problem}`,
  });

  const json = readJson(bytes);

  if (Result.isFailure(json)) {
    return unusable('invalid-json', `is not a usable OCR result: ${escapedText(json.failure)}`);
  }

  const decoded = decode(json.success);

  if (Result.isFailure(decoded)) {
    const problem = escapedText(schemaMessage(decoded.failure));

    return unusable('invalid-json', `is not a usable OCR result: ${problem}`);
  }

  const { status, manifest } = decoded.success;

  if (manifest.schema_version !== manifestSchemaVersion) {
    const found = escapedText(manifest.schema_version);

    return unusable(
      'unsupported-schema',
      `has unsupported schema ${found}, expected ${manifestSchemaVersion}`,
    );
  }

  if (!statuses.has(status)) {
    return unusable('unknown-status', `has unknown status ${escapedText(status)}`);
  }

  if (status !== manifest.terminal_state) {
    const terminalState = escapedText(manifest.terminal_state);

    return unusable(
      'status-mismatch',
      `status ${status} differs from manifest terminal state ${terminalState}`,
    );
  }

  const coverage = coverageOf(status, manifest.coverage);

  if (status === 'partial' && coverage.unreviewed.length === 0) {
    return unusable('inconsistent-partial', 'is partial but every selected item is reviewed');
  }

  return { kind: 'coverage', coverage };
};

const exitCodes = { reviewed: 0, failed: 1, partial: 2 };

export const coverageExitCode = ({ outcome }: Coverage): number => exitCodes[outcome];

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? '' : 's'}`;

const reviewedCounts = ({ reviewed, selected }: Coverage) =>
  `reviewed ${reviewed} of ${selected} selected ${selected === 1 ? 'file' : 'files'}`;

const summarySentence = (coverage: Coverage): string => {
  const reviewed = `OCR ${reviewedCounts(coverage)}.`;

  if (coverage.outcome === 'failed') {
    return `The OCR review failed. ${reviewed}`;
  }

  if (coverage.selected === 0) {
    return 'OCR selected no files to review.';
  }

  if (coverage.unreviewed.length === 0) {
    return reviewed;
  }

  return `${reviewed} The check fails until every selected file is reviewed.`;
};

const unreviewedBlock = (unreviewed: readonly Unreviewed[]): string[] => {
  if (unreviewed.length === 0) {
    return [];
  }

  const bullets = unreviewed.map(({ path, classification, reason }) => {
    const fields = `${fragmentField(classification)}, ${fragmentField(reason)}`;

    return `- ${fragmentField(path)}: ${fields}`;
  });

  return ['', 'Not reviewed:', '', ...bullets];
};

const excludedBlock = (excluded: readonly Excluded[]): string[] => {
  if (excluded.length === 0) {
    return [];
  }

  const bullets = excluded.map(
    ({ path, reason }) => `- ${fragmentField(path)}: ${fragmentField(reason)}`,
  );

  return [
    '',
    '<details>',
    `<summary>${count(excluded.length, 'file')} excluded by the review rules</summary>`,
    '',
    ...bullets,
    '</details>',
  ];
};

// The lines of the Markdown section that the review workflow posts.
export const coverageFragment = (coverage: Coverage): string[] => [
  '### Review coverage',
  '',
  summarySentence(coverage),
  ...unreviewedBlock(coverage.unreviewed),
  ...excludedBlock(coverage.excluded),
];

const statusLine = (coverage: Coverage): string => {
  if (coverage.outcome === 'failed') {
    return `OCR review failed: ${reviewedCounts(coverage)}`;
  }

  if (coverage.outcome === 'partial') {
    return `OCR review partial: ${reviewedCounts(coverage)}`;
  }

  if (coverage.selected === 0) {
    return 'OCR review skipped: no files selected';
  }

  return `OCR review complete: ${reviewedCounts(coverage)}`;
};

// The review workflow reads each `: not reviewed (` line as one unreviewed file.
export const coverageStatusLines = (coverage: Coverage): string[] => {
  const unreviewed = coverage.unreviewed.map(({ path, classification, reason }) => {
    const cause = `${escapedText(classification)}: ${escapedText(reason)}`;

    return `${escapedText(path)}: not reviewed (${cause})`;
  });

  return [statusLine(coverage), ...unreviewed];
};
