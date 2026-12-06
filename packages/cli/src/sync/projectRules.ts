import { Result, Schema } from 'effect';

import { schemaMessage } from '../schemaMessage.ts';

export interface ProjectRule {
  readonly name: string;
  readonly path: string;
  readonly rule: string;
}

export interface ProjectRules {
  readonly rules: readonly ProjectRule[];
  readonly include: readonly string[];
  readonly exclude: readonly string[];
}

export type ParsedProjectRules =
  | { readonly kind: 'valid'; readonly rules: ProjectRules }
  | { readonly kind: 'broken'; readonly reason: string };

export const projectRuleFile = '.opencodereview/rule.json';

// The rule text of the language entry takes this name.
export const languageRuleName = 'typescript';

const ruleSchema = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  path: Schema.String,
  rule: Schema.String,
});

const fileSchema = Schema.Struct({
  rules: Schema.optionalKey(Schema.Array(ruleSchema)),
  include: Schema.optionalKey(Schema.Array(Schema.String)),
  exclude: Schema.optionalKey(Schema.Array(Schema.String)),
});

const decode = Schema.decodeUnknownResult(fileSchema, { onExcessProperty: 'error' });

const ruleFileExtension = /\.(?:md|markdown|txt)$/iu;
const ruleName = /^[a-z\d]+(?:-[a-z\d]+)*$/u;

// OCR reads a rule as a file path when it has no space or line break and ends in one of these
// extensions, in any case. Anything else is the rule's own text.
export const namesRuleTextFile = (rule: string): boolean =>
  ruleFileExtension.test(rule) && !/[ \n]/u.test(rule);

const readJson = (text: string): Result.Result<unknown, string> => {
  try {
    return Result.succeed(JSON.parse(text));
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }

    return Result.fail(`is not valid JSON: ${error.message}`);
  }
};

const nameProblem = (name: string | undefined) => {
  if (name === undefined || name === '') {
    return 'has no name; add a lowercase name such as `packages`, which names its rule text file';
  }

  if (!ruleName.test(name)) {
    return `has the name \`${name}\`; use lowercase letters and digits, with single hyphens between words`;
  }

  if (name === languageRuleName) {
    return `has the name \`${name}\`, which the language rule text uses; choose another name`;
  }

  return undefined;
};

const ruleProblem = ({ name, path, rule }: typeof ruleSchema.Type) => {
  const problem = nameProblem(name);

  if (problem !== undefined) {
    return problem;
  }

  if (path.trim() === '') {
    return 'has an empty path';
  }

  if (rule.trim() === '') {
    return 'has an empty rule';
  }

  return undefined;
};

export const parseProjectRules = (text: string): ParsedProjectRules => {
  const json = readJson(text);

  if (Result.isFailure(json)) {
    return { kind: 'broken', reason: json.failure };
  }

  const decoded = decode(json.success);

  if (Result.isFailure(decoded)) {
    const reason = `is not a rule file stomme accepts: ${schemaMessage(decoded.failure)}`;

    return { kind: 'broken', reason };
  }

  const { rules: listed = [], include = [], exclude = [] } = decoded.success;
  const rules: ProjectRule[] = [];

  for (const [index, entry] of listed.entries()) {
    const { name = '', path, rule } = entry;
    const isRepeated = rules.some((earlier) => earlier.name === name);
    const repeatProblem = `repeats the name \`${name}\`; give each rule its own name`;
    const problem = ruleProblem(entry) ?? (isRepeated ? repeatProblem : undefined);

    if (problem !== undefined) {
      return { kind: 'broken', reason: `rule ${index + 1} ${problem}` };
    }

    rules.push({ name, path, rule });
  }

  return { kind: 'valid', rules: { rules, include: [...include], exclude: [...exclude] } };
};
