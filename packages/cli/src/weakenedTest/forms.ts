// Bounded text forms, not a parser for each test framework. A marker must start the trimmed line.

export interface Marker {
  readonly kind: 'skip' | 'suppression';
  readonly marker: string;
}

export interface CaseDeclaration {
  readonly kind: 'example' | 'property';
  readonly name: string;
  readonly line: number;
}

// The runners of `@effect/vitest`, which the Effect guide requires for Effect tests.
const effectRunners = ['effect', 'live', 'scoped', 'scopedLive'];

const propertyOwners = ['it', 'test', ...effectRunners.map((runner) => `it.${runner}`)];

const propertySkips = [
  'prop.skip(',
  ...propertyOwners.flatMap((owner) => [`${owner}.prop.skip(`, `${owner}.skip.prop(`]),
];

const propertyCalls = (owner: string) => [
  `${owner}.prop(`,
  `${owner}.prop.skip(`,
  `${owner}.prop.only(`,
  `${owner}.skip.prop(`,
  `${owner}.only.prop(`,
];

// Ordinary code uses these names too, so they start a case only where `holdsTests` is true.
const barePropertyCaseStarts = [
  'prop(',
  'prop.skip(',
  'prop.only(',
  ...effectRunners.flatMap((runner) => propertyCalls(runner)),
];

const skippedTables = ['it', 'test', 'describe', 'suite'].flatMap((runner) => [
  `${runner}.skip.each(`,
  `${runner}.skip.each\``,
]);

// Vitest accepts modifiers on both sides of `todo`, such as `it.concurrent.todo(`.
const todoCall = /^(?:it|test|describe|suite)(?:\.\w+)*\.todo(?:\.\w+)*[(`]/u;

const skips = [
  'it.skip(',
  'test.skip(',
  'describe.skip(',
  'suite.skip(',
  'xit(',
  'xtest(',
  'xdescribe(',
  ...skippedTables,
  ...effectRunners.map((runner) => `it.${runner}.skip(`),
  ...propertySkips,
];

const suppressions = [
  '// eslint-disable',
  '/* eslint-disable',
  '// oxlint-disable',
  '/* oxlint-disable',
  '// @ts-ignore',
  '// @ts-expect-error',
  '// @ts-nocheck',
];

// Stryker reads a directive with at most one whitespace character after the comment opener. That can
// be a newline, so a directive also starts an unindented line.
const strykerDisable = /^(?:\s*\/[/*]\s?)?Stryker disable(?=\s|$)/u;

const exampleCaseStarts = [
  'it(',
  'test(',
  'it.skip(',
  'test.skip(',
  'it.only(',
  'test.only(',
  'xit(',
  'xtest(',
  ...effectRunners.flatMap((runner) => [
    `it.${runner}(`,
    `it.${runner}.skip(`,
    `it.${runner}.only(`,
  ]),
];

const propertyCaseStarts = propertyOwners.flatMap((owner) => propertyCalls(owner));

export const addedMarker = (line: string): Marker | undefined => {
  const trimmed = line.trim();

  const skip = skips.find((marker) => trimmed.startsWith(marker)) ?? todoCall.exec(trimmed)?.[0];

  if (skip !== undefined) {
    return { kind: 'skip', marker: skip };
  }

  const suppression =
    suppressions.find((marker) => trimmed.startsWith(marker)) ??
    strykerDisable.exec(line)?.[0].trimStart();

  return suppression === undefined ? undefined : { kind: 'suppression', marker: suppression };
};

const quotes = new Set(["'", '"']);

const argumentEnds = new Set(['', ',', ')']);

// Skips trailing whitespace and inline comments on the same line after a quoted argument.
const nextToken = (rest: string): string => {
  let remaining = rest.trimStart();

  while (remaining.startsWith('/*')) {
    const close = remaining.indexOf('*/', 2);

    if (close === -1) {
      return '';
    }

    remaining = remaining.slice(close + 2).trimStart();
  }

  return remaining.startsWith('//') ? '' : (remaining[0] ?? '');
};

// A quoted string literal at the start of an argument. A backslash escapes the next character. A
// computed argument names no case, so the quote must end the argument or the line.
const quotedArgument = (argument: string): string | undefined => {
  const quote = argument[0] ?? '';

  if (!quotes.has(quote)) {
    return undefined;
  }

  let name = '';

  for (let index = 1; index < argument.length; index += 1) {
    const character = argument[index] ?? '';

    if (character === quote) {
      const after = nextToken(argument.slice(index + 1));

      return argumentEnds.has(after) ? name : undefined;
    }

    if (character === '\\') {
      index += 1;
      name += argument[index] ?? '';
    } else {
      name += character;
    }
  }

  return undefined;
};

// The quoted first argument after the first `(`, or on the next line when the call line ends at
// the opening parenthesis.
const caseName = (trimmed: string, nextLine: string | undefined): string | undefined => {
  const rest = trimmed.slice(trimmed.indexOf('(') + 1).trimStart();
  const argument = rest === '' ? (nextLine?.trim() ?? '') : rest;

  return quotedArgument(argument);
};

const testFile = /\.(?:test|spec)\.[cm]?tsx?$/u;

const holdsTests = (text: string, path: string): boolean =>
  testFile.test(path) || text.includes('@effect/vitest');

const caseKind = (
  trimmed: string,
  propertyStarts: readonly string[],
): CaseDeclaration['kind'] | undefined => {
  if (propertyStarts.some((start) => trimmed.startsWith(start))) {
    return 'property';
  }

  return exampleCaseStarts.some((start) => trimmed.startsWith(start)) ? 'example' : undefined;
};

export const caseDeclarations = (text: string, path: string): CaseDeclaration[] => {
  const declarations: CaseDeclaration[] = [];
  const lines = text.split('\n');

  const propertyStarts = holdsTests(text, path)
    ? [...propertyCaseStarts, ...barePropertyCaseStarts]
    : propertyCaseStarts;

  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();

    const kind = caseKind(trimmed, propertyStarts);
    const name = kind === undefined ? undefined : caseName(trimmed, lines[index + 1]);

    if (kind !== undefined && name !== undefined) {
      declarations.push({ kind, name, line: index + 1 });
    }
  }

  return declarations;
};
