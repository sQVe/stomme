export interface Token {
  /** With its dashes, such as `--color-ink`. */
  readonly name: string;
  /** What the comment after it says it is for. */
  readonly use: string;
}

export interface TokenGroup {
  readonly name: string;
  readonly tokens: readonly Token[];
}

/** Stands where a comment was. No style sheet can hold this character. */
const commentMark = '\0';

/** Whether a comment holds a token that someone turned off, and not words about one. */
const isTurnedOff = (comment: string) =>
  comment.split(/[{;}\n]/u).some((part) => /^\s*--[\w-]+\s*:/u.test(part));

const useIn = (comment = '') => (isTurnedOff(comment) ? '' : comment.trim());

/** The sheet with a mark for each comment, and the comments in order. */
const withoutComments = (sheet: string) => {
  const comments: string[] = [];
  let code = '';
  let end = 0;
  let start = sheet.indexOf('/*');

  while (start !== -1) {
    const inside = start + '/*'.length;
    const close = sheet.indexOf('*/', inside);
    const stop = close === -1 ? sheet.length : close;

    code += sheet.slice(end, start) + commentMark;
    comments.push(sheet.slice(inside, stop));
    end = stop + '*/'.length;
    start = sheet.indexOf('/*', end);
  }

  return { code: code + sheet.slice(end), comments };
};

const tokensOf = (sheet: string): readonly Token[] => {
  const { code, comments } = withoutComments(sheet);
  const statements = code.split(/(?<=[{;}])/u);
  const tokens: Token[] = [];
  let seen = 0;

  for (const [index, statement] of statements.entries()) {
    const marks = statement.split(commentMark).length - 1;
    const text = statement.replaceAll(commentMark, ' ');
    const name = /^\s*(?<name>--[\w-]+)\s*:/u.exec(text)?.groups?.['name'];

    seen += marks;

    if (name !== undefined) {
      const isInside = /\0\s*[;}]?$/u.test(statement);
      const isAfter = statement.endsWith(';') && /^[ \t]*\0/u.test(statements[index + 1] ?? '');
      const beside = isAfter ? comments[seen] : undefined;
      const inside = isInside ? comments[seen - 1] : undefined;

      tokens.push({ name, use: useIn(beside ?? inside) });
    }
  }

  return tokens;
};

/** Read from the style sheets themselves, so the page cannot show an old name or an old use. */
export const tokensIn = (sheets: readonly string[]): readonly Token[] => {
  const found = new Map<string, Token>();

  for (const token of sheets.flatMap(tokensOf)) {
    // Another theme gives the same token another value further down.
    if (!found.has(token.name)) {
      found.set(token.name, token);
    }
  }

  return [...found.values()];
};

/** The first word of a token names its kind, and these kinds share a page. */
const pages: Readonly<Record<string, readonly string[]>> = {
  Colors: ['color'],
  Text: ['text', 'font'],
  Spacing: ['gap', 'inset', 'space'],
  Sizes: ['size'],
  Shapes: ['corner', 'radius', 'border', 'outline', 'focus', 'shadow'],
  Motion: ['duration', 'ease'],
};

export const kindOf = ({ name }: Token): string => name.split('-')[2] ?? '';

/** One page for each group that has tokens. A token of an unknown kind goes to "Other". */
export const tokenGroups = (tokens: readonly Token[]): readonly TokenGroup[] => {
  const kinds = Object.values(pages).flat();
  const known = new Set(kinds);

  const named = Object.entries(pages).map(([name, ofPage]) => ({
    name,
    tokens: tokens.filter((token) => ofPage.includes(kindOf(token))),
  }));

  const other = { name: 'Other', tokens: tokens.filter((token) => !known.has(kindOf(token))) };

  return [...named, other].filter((group) => group.tokens.length > 0);
};
