import { Result, Schema, SchemaIssue } from 'effect';

export type DecodedConfigFile =
  | { readonly kind: 'decoded'; readonly file: ConfigFile }
  | { readonly kind: 'mismatch'; readonly reasons: readonly string[] };

export const schemaVersion = 1n;

const moduleRowSchema = Schema.Struct({
  entry: Schema.String,
  public: Schema.optionalKey(Schema.Array(Schema.String)),
  imports: Schema.optionalKey(Schema.Array(Schema.String)),
});

const violationSchema = Schema.Struct({
  path: Schema.String,
  rule: Schema.String,
  key: Schema.String,
});

const exceptionsSchema = Schema.Struct({
  extra_docs: Schema.optionalKey(Schema.Array(Schema.String)),
});

const configSchema = Schema.Struct({
  schema: Schema.Literal(schemaVersion),
  layers: Schema.optionalKey(Schema.Array(Schema.String)),
  roles: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  violations: Schema.optionalKey(Schema.Array(violationSchema)),
  exceptions: Schema.optionalKey(exceptionsSchema),
  modules: Schema.optionalKey(Schema.Record(Schema.String, moduleRowSchema)),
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
