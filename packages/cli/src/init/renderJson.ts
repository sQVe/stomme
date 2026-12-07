// The layout the project's formatter gives JSON files: objects one key per line, and a list of plain
// values on one line when it fits the print width.
const printWidth = 100;
const indentUnit = '  ';

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

const isTable = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPlain = (value: unknown) => value === null || typeof value !== 'object';

const commaAfter = (index: number, length: number) => (index < length - 1 ? ',' : '');

const block = (lines: readonly string[], indent: string, open: string, close: string) =>
  `${open}\n${lines.join('\n')}\n${indent}${close}`;

const inlineList = (items: readonly unknown[], column: number, suffix: string) => {
  const inline = `[${items.map((item) => JSON.stringify(item)).join(', ')}]`;
  const fits = column + inline.length + suffix.length <= printWidth;

  return items.every(isPlain) && fits ? inline : undefined;
};

// The column is where the value starts, and the suffix is the text that follows it on its line.
const renderValue = (value: unknown, indent: string, column: number, suffix: string): string => {
  const inner = `${indent}${indentUnit}`;

  if (isList(value)) {
    if (value.length === 0) {
      return '[]';
    }

    const inline = inlineList(value, column, suffix);

    if (inline !== undefined) {
      return inline;
    }

    const lines = value.map((item, index) => {
      const comma = commaAfter(index, value.length);

      return `${inner}${renderValue(item, inner, inner.length, comma)}${comma}`;
    });

    return block(lines, indent, '[', ']');
  }

  if (isTable(value)) {
    const entries = Object.entries(value);

    if (entries.length === 0) {
      return '{}';
    }

    const lines = entries.map(([key, item], index) => {
      const comma = commaAfter(index, entries.length);
      const prefix = `${inner}${JSON.stringify(key)}: `;

      return `${prefix}${renderValue(item, inner, prefix.length, comma)}${comma}`;
    });

    return block(lines, indent, '{', '}');
  }

  return JSON.stringify(value);
};

export const renderJson = (document: unknown): string => `${renderValue(document, '', 0, '')}\n`;
