export interface PreviewFile {
  readonly path: string;
  readonly will_review: boolean;
  readonly exclude_reason?: string | null | undefined;
}

export interface RuleCheck {
  readonly source: string;
  readonly pattern: string;
  readonly hasStommeText: boolean;
  readonly mergesSystemRule: boolean;
}

export interface SmokeFinding {
  readonly rule: 'admission' | 'precedence';
  readonly path: string;
  readonly reason: string;
}

export interface Admission {
  readonly path: string;
  readonly state: 'reviewed' | 'user_exclude' | 'default_path';
}

export const checkAdmission = (
  files: readonly PreviewFile[],
  expected: Admission,
): SmokeFinding | undefined => {
  const { path, state } = expected;
  const file = files.find((candidate) => candidate.path === path);

  if (file === undefined) {
    return { rule: 'admission', path, reason: 'missing from the preview' };
  }

  const matches =
    state === 'reviewed' ? file.will_review : !file.will_review && file.exclude_reason === state;

  if (matches) {
    return undefined;
  }

  const expectedState = state === 'reviewed' ? state : `excluded (${state})`;

  const actual = file.will_review
    ? 'reviewed'
    : `excluded (${file.exclude_reason ?? 'no reason given'})`;

  return { rule: 'admission', path, reason: `expected ${expectedState}, got ${actual}` };
};

export const checkPrecedence = (
  path: string,
  checked: RuleCheck,
  pattern: string,
): SmokeFinding | undefined => {
  const expectedSource = 'Custom (--rule)';

  if (checked.source !== expectedSource || checked.pattern !== pattern) {
    return {
      rule: 'precedence',
      path,
      reason: `expected ${expectedSource} pattern ${pattern}, got ${checked.source} pattern ${checked.pattern}`,
    };
  }

  if (!checked.hasStommeText) {
    return { rule: 'precedence', path, reason: 'the matched rule has no stomme text' };
  }

  if (checked.mergesSystemRule) {
    return {
      rule: 'precedence',
      path,
      reason: 'the matched rule merges OCR built-in system rules',
    };
  }

  return undefined;
};
