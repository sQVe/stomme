import { Result, Schema, SchemaIssue } from 'effect';

import { tomlTable } from '../tomlTable.ts';

export type DecodedConfigFile =
  | { readonly kind: 'decoded'; readonly file: ConfigFile }
  | { readonly kind: 'mismatch'; readonly reasons: readonly string[] };

export const schemaVersion = 1n;

const fileSystemPath = Schema.String.check(
  Schema.makeFilter((path) => !path.includes('\0'), { expected: 'a path without NUL bytes' }),
);

const rolesSchema = tomlTable.pipe(Schema.decodeTo(Schema.Record(Schema.String, fileSystemPath)));

export const violationSchema = Schema.Struct({
  path: Schema.String,
  rule: Schema.String,
  key: Schema.String,
});

const exceptionsSchema = tomlTable.pipe(
  Schema.decodeTo(Schema.Struct({ extra_docs: Schema.optionalKey(Schema.Array(fileSystemPath)) })),
);

const largeFileSchema = Schema.Struct({
  path: fileSystemPath,
  lines: Schema.BigInt.check(
    Schema.makeFilter((lines) => lines > 0n, { expected: 'a line count' }),
  ),
  reason: Schema.String.check(
    Schema.makeFilter((reason) => reason.trim() !== '', { expected: 'a reason' }),
  ),
});

const commandArgument = Schema.String.check(
  Schema.makeFilter((argument) => !/[\n\v\f\r\u0085\u2028\u2029]/u.test(argument), {
    expected: 'an argument without line breaks',
  }),
  Schema.makeFilter((argument) => !argument.includes('\0'), {
    expected: 'an argument without NUL bytes',
  }),
);

const fullCheckSchema = Schema.TupleWithRest(
  Schema.Tuple([commandArgument.check(Schema.isNonEmpty({ expected: 'a non-empty executable' }))]),
  [commandArgument],
);

const configSchema = Schema.Struct({
  schema: Schema.Literal(schemaVersion),
  full_check: fullCheckSchema,
  layers: Schema.optionalKey(Schema.Array(Schema.String)),
  roles: Schema.optionalKey(rolesSchema),
  violations: Schema.optionalKey(Schema.Array(violationSchema)),
  large_files: Schema.optionalKey(Schema.Array(largeFileSchema)),
  exceptions: Schema.optionalKey(exceptionsSchema),
  modules: Schema.optionalKey(Schema.Unknown),
});

export type ConfigFile = typeof configSchema.Type;

const decode = Schema.decodeUnknownResult(configSchema, {
  errors: 'all',
  onExcessProperty: 'error',
});

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();

const fieldName = (path: readonly PropertyKey[]) =>
  path.reduce<string>((name, part) => {
    if (typeof part === 'number') {
      return `${name}[${part}]`;
    }

    return name === '' ? String(part) : `${name}.${String(part)}`;
  }, '');

export const decodeConfigFile = (table: unknown): DecodedConfigFile => {
  const result = decode(table);

  if (Result.isSuccess(result)) {
    return { kind: 'decoded', file: result.success };
  }

  const { issues } = formatIssue(result.failure.issue);

  const reasons = issues.map((issue) => {
    const path = issue.path ?? [];
    const keys = path.map((part) => (typeof part === 'object' ? part.key : part));

    return `does not match schema ${schemaVersion} at \`${fieldName(keys)}\`: ${issue.message}`;
  });

  return { kind: 'mismatch', reasons };
};
