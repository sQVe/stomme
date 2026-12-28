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

const customProperty =
  /(?<=(?:^|[{;}]|\*\/)\s*)(?<name>--[\w-]+)\s*:(?:\/\*(?:(?!\*\/).)*\*\/(?=\s*[^\s;}])|(?!\/\*)[^;}])+;?(?:[ \t]*\/\*\s*(?<use>[^*]*?)\s*\*\/)?/gmsu;

const comment = /\/\*.*?\*\//gsu;
/** A comment may also name a token in its words, and then it stays. */
const heldToken = /^\/\*(?:.*[{;}\n])?\s*--[\w-]+\s*:/su;

/** Read from the style sheets themselves, so the page cannot show an old name or an old use. */
export const tokensIn = (sheets: readonly string[]): readonly Token[] => {
  const found = new Map<string, Token>();

  for (const sheet of sheets) {
    const live = sheet.replaceAll(comment, (text) => (heldToken.test(text) ? '' : text));

    for (const { groups } of live.matchAll(customProperty)) {
      const { name = '', use = '' } = groups ?? {};

      // Another theme gives the same token another value further down.
      if (!found.has(name)) {
        found.set(name, { name, use });
      }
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
