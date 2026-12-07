export type WorkflowDifference =
  | {
      readonly kind: 'line';
      readonly line: number;
      readonly expected: string;
      readonly found: string;
    }
  | { readonly kind: 'found-ends-first' }
  | { readonly kind: 'expected-ends-first' };

export const renderWorkflow = (skeleton: string, version: string, commit: string): string =>
  skeleton.replaceAll('{{commit}}', () => commit).replaceAll('{{version}}', () => version);

// Each line keeps its line ending, so a missing final newline and a CRLF ending are differences.
const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/gu) ?? [];

// The first difference between the workflow a release must write and the one it wrote.
export const workflowDifference = (
  expected: string,
  found: string,
): WorkflowDifference | undefined => {
  const expectedLines = linesOf(expected);
  const foundLines = linesOf(found);

  for (const [index, expectedLine] of expectedLines.entries()) {
    const foundLine = foundLines[index];

    if (foundLine === undefined) {
      return { kind: 'found-ends-first' };
    }

    if (foundLine !== expectedLine) {
      return { kind: 'line', line: index + 1, expected: expectedLine, found: foundLine };
    }
  }

  return foundLines.length > expectedLines.length ? { kind: 'expected-ends-first' } : undefined;
};

const escapes: Readonly<Record<string, string>> = { '\\': '\\\\', '\r': '\\r', '\n': '\\n' };

const visibleLine = (line: string) =>
  line.replaceAll(/[\\\r\n]/gu, (character) => escapes[character] ?? character);

export const describeDifference = (difference: WorkflowDifference): string => {
  if (difference.kind === 'found-ends-first') {
    return 'The found file ends first.';
  }

  if (difference.kind === 'expected-ends-first') {
    return 'The expected file ends first.';
  }

  const expected = visibleLine(difference.expected);
  const found = visibleLine(difference.found);

  return `Line ${difference.line} differs.\nExpected:\n  ${expected}\nFound:\n  ${found}`;
};
