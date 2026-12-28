/** What a project says about its library, in its Vite config. Paths start at the Vite root. */
export interface UiLibraryOptions {
  /** The name of the project, for the title of the page. */
  readonly title: string;
  /** Each group in the menu, with the glob or globs of its example files. */
  readonly examples: Readonly<Record<string, string | readonly string[]>>;
  /** The style sheets that the components need. */
  readonly styles?: readonly string[];
  /** The style sheets that define the design tokens, for the pages that show them. */
  readonly tokens?: readonly string[];
  /** A module that runs before the examples are drawn, for what the app sets up once. */
  readonly setup?: string;
  /**
   * The attributes whose value names the component that drew an element, such as `data-kit`. The page
   * then says which components use which.
   */
  readonly marks?: readonly string[];
  /** The rules of axe that the project does not follow, such as `label-content-name-mismatch`. */
  readonly skippedAxeRules?: readonly string[];
}

export const packageName = '@sqve/stomme-ui-library';

const fromRoot = (path: string) => `/${path.replace(/^\.?\//u, '')}`;

const escapes: Readonly<Record<string, string>> = {
  '<': String.raw`\u003c`,
  '>': String.raw`\u003e`,
  '\u2028': String.raw`\u2028`,
  '\u2029': String.raw`\u2029`,
};

/** As source code, without a character that could end a script or a line around it. */
const textOf = (value: unknown) =>
  JSON.stringify(value).replaceAll(
    /[<>\u2028\u2029]/gu,
    (character) => escapes[character] ?? character,
  );

export const globsOf = ({ examples }: UiLibraryOptions): readonly string[] =>
  Object.values(examples).flat().map(fromRoot);

/** The module that stands in for `@sqve/stomme-ui-library/entries`. */
export const entriesModule = ({ examples }: UiLibraryOptions): string => {
  const groups = Object.entries(examples).map(([group, globs]) => {
    const files = [globs].flat().map(fromRoot);

    return `  ${textOf(group)}: import.meta.glob(${textOf(files)}, { eager: true }),`;
  });

  return [
    `import { entriesOf } from ${textOf(packageName)};`,
    '',
    'export const entries = entriesOf({',
    ...groups,
    '});',
    '',
  ].join('\n');
};

/** The module that the page starts with. */
export const pageModule = (
  { title, styles = [], tokens = [], setup, marks = [] }: UiLibraryOptions,
  root: string,
): string => {
  // The tokens first, so a sheet of the project can still change them.
  const paths = [...new Set([...tokens, ...styles])];
  const sheets = paths.map((path) => `import ${textOf(fromRoot(path))};`);

  const sources = tokens.map(
    (path, index) => `import tokens${index} from ${textOf(`${fromRoot(path)}?raw`)};`,
  );

  const names = tokens.map((_, index) => `tokens${index}`);
  const prepare = setup === undefined ? '' : `import(${textOf(fromRoot(setup))})`;

  return [
    // Before the project's own sheets, so they can change the box of an example.
    `import ${textOf(`${packageName}/page.css`)};`,
    ...sheets,
    `import { startLibrary } from ${textOf(`${packageName}/page`)};`,
    ...sources,
    '',
    'startLibrary({',
    `  title: ${textOf(title)},`,
    `  marks: ${textOf(marks)},`,
    `  root: ${textOf(root)},`,
    '  base: import.meta.env.BASE_URL,',
    `  tokenSheets: [${names.join(', ')}],`,
    `  setUp: async () => { ${prepare === '' ? '' : `await ${prepare};`} },`,
    `  load: async () => (await import(${textOf(`${packageName}/entries`)})).entries,`,
    '});',
    '',
  ].join('\n');
};

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

export const pageHtml = (
  { title }: UiLibraryOptions,
  pageAddress: string,
): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} UI library</title>
    <link rel="icon" href="data:," />
  </head>
  <body class="library-page">
    <nav id="library-menu" class="library-menu" aria-label="Components"></nav>
    <main id="library" class="library"></main>
    <script type="module" src="${pageAddress}"></script>
  </body>
</html>
`;
