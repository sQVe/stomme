import { expect, it } from 'vitest';

import { pathsAndRules as found } from '../../tests/pathsAndRules.ts';
import type { Problem } from '../rule/problem.ts';
import type { AdrFile, MisnamedAdr } from './file.ts';
import { findAdrProblems } from './problems.ts';

const folder = 'docs/adr';
const indexPath = 'docs/adr/README.md';
const scopePath = 'docs/adr/0001-documentation-scope.md';
const scopeEntry = '- [0001: Documentation scope](./0001-documentation-scope.md)';

const retiredTable = `| ADR  | Title      | Replaced by | Last commit |
| ---- | ---------- | ----------- | ----------- |
| 0002 | Old choice | 0001        | abc1234     |`;

const indexOf = (entries: string, retired = retiredTable) => `# Architecture decision records

Follow [the template](./TEMPLATE.md) for every new ADR.

## Index

${entries}

## Retired

${retired}
`;

const adr = (name: string, text: string): AdrFile => ({
  kind: 'adr',
  name,
  number: name.slice(0, 4),
  text,
});

const scope = adr('0001-documentation-scope.md', '# ADR 0001: Documentation scope\n\nText.\n');

const rulesAndLines = (problems: readonly Problem[]) =>
  problems.map(({ rule, line }) => [rule, line]);

it('findAdrProblems passes a consistent ADR folder', () => {
  expect(findAdrProblems(folder, [scope], indexOf(scopeEntry))).toEqual([]);
});

it.each([
  ['another number', '# ADR 0002: Documentation scope'],
  ['no ADR prefix', '# Documentation scope'],
  ['no title', '# ADR 0001:'],
  ['second level', '## ADR 0001: Documentation scope'],
  ['no heading', 'Documentation scope'],
  ['not the first heading', '# Draft\n\n# ADR 0001: Documentation scope'],
  ['inside a block quote', '> # ADR 0001: Documentation scope'],
  ['inside a list item', '- # ADR 0001: Documentation scope'],
  ['inside an indented code block', '    # ADR 0001: Documentation scope'],
  ['inside a fenced code block', '```md\n# ADR 0001: Documentation scope\n```'],
])('findAdrProblems reports a first heading that does not name the ADR: %s', (_case, text) => {
  const file = adr(scope.name, `${text}\n\nText.\n`);

  expect(found(findAdrProblems(folder, [file], indexOf(scopeEntry)))).toEqual([
    [scopePath, 'adr-heading'],
  ]);
});

it.each([
  ['indented by three spaces', '   # ADR 0001: Documentation scope'],
  ['after text', 'Draft notes\n\n# ADR 0001: Documentation scope'],
  [
    'after a heading in an HTML comment',
    '<!--\n# ADR 0001: Other\n-->\n\n# ADR 0001: Documentation scope',
  ],
  [
    'after a heading in a code block',
    '```md\n# ADR 0001: Other\n```\n\n# ADR 0001: Documentation scope',
  ],
  ['with a closing sequence', '# ADR 0001: Documentation scope #'],
  ['underlined', 'ADR 0001: Documentation scope\n==='],
])('findAdrProblems accepts a first-level heading that names the ADR: %s', (_case, text) => {
  const file = adr(scope.name, `${text}\n`);

  expect(findAdrProblems(folder, [file], indexOf(scopeEntry))).toEqual([]);
});

it('findAdrProblems reports each file that shares a number', () => {
  const other = adr('0001-other.md', '# ADR 0001: Other\n');
  const index = indexOf(`${scopeEntry}\n- [0001: Other](./0001-other.md)`);

  expect(found(findAdrProblems(folder, [scope, other], index))).toEqual([
    [scopePath, 'adr-duplicate-number'],
    ['docs/adr/0001-other.md', 'adr-duplicate-number'],
  ]);
});

it.each(['ADR 0002', '[0002](./0002-old-choice.md)', '**0002**'])(
  'findAdrProblems reads the retired number from a cell written as %s',
  (cell) => {
    const reused = adr('0002-reused.md', '# ADR 0002: Reused\n');

    const index = indexOf(
      `${scopeEntry}\n- [0002: Reused](./0002-reused.md)`,
      retiredTable.replace('| 0002 |', `| ${cell} |`),
    );

    expect(found(findAdrProblems(folder, [scope, reused], index))).toEqual([
      ['docs/adr/0002-reused.md', 'adr-retired-number'],
    ]);
  },
);

it('findAdrProblems reports a file that uses a retired number', () => {
  const reused = adr('0002-reused.md', '# ADR 0002: Reused\n');
  const index = indexOf(`${scopeEntry}\n- [0002: Reused](./0002-reused.md)`);

  expect(found(findAdrProblems(folder, [scope, reused], index))).toEqual([
    ['docs/adr/0002-reused.md', 'adr-retired-number'],
  ]);
});

it.each([
  ['a formatted section heading', (index: string) => index.replace('## Retired', '## **Retired**')],
  [
    'a formatted number',
    (index: string) => index.replace('| 0002 | Old choice', '| **0002** | Old choice'),
  ],
  [
    'an HTML number',
    (index: string) => index.replace('| 0002 | Old choice', '| <code>0002</code> | Old choice'),
  ],
  [
    'a comment in the number',
    (index: string) => index.replace('| 0002 | Old choice', '| 00<!-- old -->02 | Old choice'),
  ],
])('findAdrProblems reads retired numbers through formatting: %s', (_case, format) => {
  const reused = adr('0002-reused.md', '# ADR 0002: Reused\n');
  const index = format(indexOf(`${scopeEntry}\n- [0002: Reused](./0002-reused.md)`));

  expect(found(findAdrProblems(folder, [scope, reused], index))).toEqual([
    ['docs/adr/0002-reused.md', 'adr-retired-number'],
  ]);
});

it.each(['## *Index*', '## <em>Index</em>'])(
  'findAdrProblems reads entries under a formatted Index heading: %s',
  (heading) => {
    const index = indexOf(scopeEntry).replace('## Index', heading);

    expect(findAdrProblems(folder, [scope], index)).toEqual([]);
  },
);

it.each([
  ['a comment on the same line', `${scopeEntry} <!-- reviewed -->`],
  ['an empty comment on the same line', `${scopeEntry} <!-->`],
])('findAdrProblems accepts an entry with %s', (_case, entry) => {
  expect(findAdrProblems(folder, [scope], indexOf(entry))).toEqual([]);
});

it('findAdrProblems accepts an entry with a comment and nested entries under it', () => {
  const other = adr('0003-other.md', '# ADR 0003: Other\n');
  const entries = `${scopeEntry}\n  <!-- reviewed -->\n  - [0003: Other](./0003-other.md)`;

  expect(findAdrProblems(folder, [scope, other], indexOf(entries))).toEqual([]);
});

it.each([
  ['in a code block', '```\n| 0001 | Documentation scope | 0002 | abc1234 |\n```'],
  ['in prose', 'ADR 0001 replaced an older choice.'],
  ['in another column', `${retiredTable}\n| 0003 | Older choice | 0001 | abc1234 |`],
])('findAdrProblems reads retired numbers from the first table column: %s', (_case, retired) => {
  expect(findAdrProblems(folder, [scope], indexOf(scopeEntry, retired))).toEqual([]);
});

it.each([
  ['no entry', '', [[indexPath, 'adr-index-count']]],
  ['two entries', `${scopeEntry}\n${scopeEntry}`, [[indexPath, 'adr-index-count']]],
  ['an entry in an HTML comment', `<!--\n${scopeEntry}\n-->`, [[indexPath, 'adr-index-count']]],
  ['an entry in a code block', `\`\`\`\n${scopeEntry}\n\`\`\``, [[indexPath, 'adr-index-count']]],
])(
  'findAdrProblems reports an ADR the index does not list once: %s',
  (_case, entries, expected) => {
    expect(found(findAdrProblems(folder, [scope], indexOf(entries)))).toEqual(expected);
  },
);

it.each([
  ['plain text', `${scopeEntry}\n- 0024: New decision`],
  ['plain text under a topic', `- Topic\n  ${scopeEntry}\n  - 0024: New decision`],
])('findAdrProblems reports an index list item without a link: %s', (_case, entries) => {
  expect(rulesAndLines(findAdrProblems(folder, [scope], indexOf(entries)))).toEqual([
    ['adr-index-entry', entries.split('\n').length + 6],
  ]);
});

it('findAdrProblems reports the ADR when the index has no Index section', () => {
  const index = indexOf(scopeEntry).replace('## Index', '## Listed');

  expect(found(findAdrProblems(folder, [scope], index))).toEqual([[indexPath, 'adr-index-count']]);
});

it.each([
  ['a dash', scopeEntry],
  ['a star', scopeEntry.replace('-', '*')],
  ['a plus', scopeEntry.replace('-', '+')],
  ['an ordered list', scopeEntry.replace('-', '1.')],
  ['a nested list', `- Topic\n  ${scopeEntry}`],
  ['a nested list after a paragraph', `- Topic\n\n  Details\n\n  ${scopeEntry}`],
  ['a group heading', `### Documentation\n\n${scopeEntry}`],
  ['a target without the leading dot', scopeEntry.replace('./', '')],
  ['a label on two lines', '- [0001: Documentation\n  scope](./0001-documentation-scope.md)'],
])('findAdrProblems accepts an index entry in a list: %s', (_case, entries) => {
  expect(findAdrProblems(folder, [scope], indexOf(entries))).toEqual([]);
});

it.each([
  ['a shorter title', '0001: Documentation'],
  ['no number', 'Documentation scope'],
  ['another number', '0002: Documentation scope'],
  ['other markup', '0001: Documentation `scope`'],
  ['two spaces where the title has one', '0001: Documentation  scope'],
  ['a no-break space where the title has a space', '0001: Documentation\u00A0scope'],
])('findAdrProblems reports a label that is not the number and title: %s', (_case, label) => {
  const index = indexOf(scopeEntry.replace('0001: Documentation scope', label));

  expect(found(findAdrProblems(folder, [scope], index))).toEqual([[indexPath, 'adr-index-label']]);
});

it('findAdrProblems compares a label with the title as written', () => {
  const file = adr('0003-build.md', '# ADR 0003: Build with `tsc`\n');
  const index = indexOf(`${scopeEntry}\n- [0003: Build with \`tsc\`](./0003-build.md)`);

  expect(findAdrProblems(folder, [scope, file], index)).toEqual([]);
});

it('findAdrProblems reports a listed file that does not exist once', () => {
  const gone = '- [0009: Gone](./0009-gone.md)';
  const index = indexOf(`${scopeEntry}\n${gone}\n${gone}`);

  expect(found(findAdrProblems(folder, [scope], index))).toEqual([
    [indexPath, 'adr-index-missing-file'],
  ]);
});

it.each([
  ['a character reference after the link', `${scopeEntry}&nbsp;`],
  [
    'a character reference before the link',
    '- &#32;[0001: Documentation scope](./0001-documentation-scope.md)',
  ],
  ['text after the link', `${scopeEntry} (see also 0002)`],
  ['text before the link', '- See [0001: Documentation scope](./0001-documentation-scope.md)'],
  ['no list item', '[0001: Documentation scope](./0001-documentation-scope.md)'],
  [
    'a target in another folder',
    '- [0001: Documentation scope](../adr/0001-documentation-scope.md)',
  ],
  [
    'a target with a fragment',
    '- [0001: Documentation scope](./0001-documentation-scope.md#context)',
  ],
  [
    'a fragment that ends like an ADR file',
    '- [0001: Documentation scope](./0001-documentation-scope.md#appendix.md)',
  ],
  [
    'a query that ends like an ADR file',
    '- [0001: Documentation scope](./0001-documentation-scope.md?view=0002-two.md)',
  ],
  ['a target that is not an ADR file', '- [Template](./TEMPLATE.md)'],
  ['a link definition', '[scope]: ./0001-documentation-scope.md'],
  ['an HTML link in a list item', '- <a href="./0009-gone.md">0009: Gone</a>'],
  ['an HTML link block', '<p><a href="./0009-gone.md">0009: Gone</a></p>'],
  ['an uppercase HTML link tag', '<A HREF="./0009-gone.md">Gone</A>'],
  ['an HTML link after a stray equals and quote', '<div ="><a href=/gone>Gone</a><!-- " -->'],
  [
    'an HTML link after a stray equals and quote following a value',
    '<div x="y"="><a href=./0009-gone.md>Gone</a><!-- " -->',
  ],
  ['an HTML link after a stray quote', '<div x"><a href=./0009-gone.md>Gone</a><!-- " -->'],
  [
    'an HTML link after a stray quote and a closing tag',
    '<textarea><x "</textarea><a href=./0009-gone.md>Gone</a><!-- " -->',
  ],
  ['a reference without a definition', '- [0009: Gone][missing]'],
  ['a collapsed reference without a definition', '- [0009: Gone][]'],
  ['an image', '- ![0009](./0009-gone.md)'],
  ['an HTML link without a value', '- <a href>0009: Gone</a>'],
  ['an HTML image with a source set', '<img srcset="./0009-gone.png 1x">'],
  ['an HTML link after a comment', '<!-- note --> <a href="./0009-gone.md">Gone</a>'],
  ['an HTML link between comments', '<!-- a --> <a href="./0009-gone.md">Gone</a> <!-- b -->'],
  [
    'an HTML link after a comment that a quoted attribute hides',
    '<div title="<!--"><a href="./0009-gone.md">Gone</a></div><!-- note -->',
  ],
  ['an HTML link after an empty comment', '<!--> <a href="./0009-gone.md">x</a> -->'],
  ['an HTML link after a dash empty comment', '<!---> <a href="./0009-gone.md">x</a> -->'],
  ['an entry with a second paragraph', '- [0009: Gone](./0009-gone.md)\n\n  More details.'],
  ['a block quote', `> ${scopeEntry}`],
])('findAdrProblems reports a link in the index that is not a plain entry: %s', (_case, line) => {
  const index = indexOf(`${scopeEntry}\n\n${line}`);

  expect(found(findAdrProblems(folder, [scope], index))).toEqual([[indexPath, 'adr-index-entry']]);
});

it.each([
  ['an HTML comment that holds a link', '<!-- <a href="./0009-gone.md">Gone</a> -->'],
  ['escaped brackets', 'The literal form is \\[label\\]\\(target\\).'],
  ['a data attribute', '<span data-href="./0009-gone.md">Gone</span>'],
  ['an attribute word in a value', '<span title="Run with href available">Gone</span>'],
  ['an attribute word in HTML text', '<div>Files live in the src folder.</div>'],
  ['a comment inside an HTML block', '<div>\n<!-- <a href="./0009-gone.md">Gone</a> -->\n</div>'],
  ['an indented comment', '  <!-- <a href="./0009-gone.md">Gone</a> -->'],
  ['a custom element named like a link tag', '<img-preview></img-preview>'],
  ['a backslash before a letter', 'items[0]\\d[1]'],
  ['an escaped backslash before a letter', 'items[0]\\\\d[1]'],
  ['escaped punctuation between brackets', 'items[0]\\.[1]'],
  ['an escaped closing bracket', 'See \\[label\\](target).'],
  ['an HTML link tag that never closes', '<div>\n<a href="./0009-gone.md"'],
])('findAdrProblems ignores text in the index that is not a link: %s', (_case, line) => {
  expect(found(findAdrProblems(folder, [scope], indexOf(`${scopeEntry}\n\n${line}`)))).toEqual([]);
});

it.each([
  ['repeated tag openings', '<a'.repeat(2_000)],
  ['repeated attributes with no value', `<a ${'x='.repeat(2_000)}`],
  ['repeated attributes with no closing bracket', `<a ${'x '.repeat(2_000)}`],
])('findAdrProblems scans an unterminated HTML tag within two seconds: %s', (_case, tag) => {
  const index = indexOf(`${scopeEntry}\n\n<div>\n${tag}`);
  const start = performance.now();

  const problems = findAdrProblems(folder, [scope], index);
  const elapsed = performance.now() - start;

  expect(found(problems)).toEqual([]);
  expect(elapsed).toBeLessThan(2_000);
});

it('findAdrProblems reports a reference link and its definition in the index', () => {
  const reference =
    '- [0001: Documentation scope][scope]\n\n[scope]: ./0001-documentation-scope.md';

  const index = indexOf(`${scopeEntry}\n${reference}`);

  expect(found(findAdrProblems(folder, [scope], index))).toEqual([
    [indexPath, 'adr-index-entry'],
    [indexPath, 'adr-index-entry'],
  ]);
});

it('findAdrProblems reads entries only from the Index section', () => {
  const index = `${indexOf(scopeEntry)}\nSee [ADR 0009](./0009-gone.md) and ${scopeEntry}\n`;

  expect(findAdrProblems(folder, [scope], index)).toEqual([]);
});

it('findAdrProblems reports every problem in one run', () => {
  const file = adr(scope.name, '# Documentation scope\n');
  const index = indexOf(`${scopeEntry}\n- [0009: Gone](./0009-gone.md)`);

  expect(found(findAdrProblems(folder, [file], index))).toEqual([
    [scopePath, 'adr-heading'],
    [indexPath, 'adr-index-missing-file'],
  ]);
});

it('findAdrProblems keeps checking the number of an ADR whose slug is not kebab-case', () => {
  const oldName = adr('0002-Old_Name.md', '# ADR 0002: Old name\n');
  const index = indexOf(`${scopeEntry}\n- [0002: Old name](./0002-Old_Name.md)`);

  expect(found(findAdrProblems(folder, [scope, oldName], index))).toEqual([
    ['docs/adr/0002-Old_Name.md', 'adr-file-name'],
    ['docs/adr/0002-Old_Name.md', 'adr-retired-number'],
  ]);
});

it.each(['10002', '00020', 'ADR0002'])(
  'findAdrProblems reads only a four-digit run as a retired number: %s',
  (cell) => {
    const reused = adr('0002-reused.md', '# ADR 0002: Reused\n');

    const index = indexOf(
      `${scopeEntry}\n- [0002: Reused](./0002-reused.md)`,
      retiredTable.replace('| 0002 |', `| ${cell} |`),
    );

    const expected = cell === 'ADR0002' ? [['docs/adr/0002-reused.md', 'adr-retired-number']] : [];

    expect(found(findAdrProblems(folder, [scope, reused], index))).toEqual(expected);
  },
);

it('findAdrProblems reports a misnamed ADR file at its path', () => {
  const misnamed = { kind: 'misnamed', name: '0002-.md' } satisfies MisnamedAdr;

  expect(found(findAdrProblems(folder, [scope, misnamed], indexOf(scopeEntry)))).toEqual([
    ['docs/adr/0002-.md', 'adr-file-name'],
  ]);
});

it('findAdrProblems names the index line of a second listing, a wrong label, a missing file, and a stray link', () => {
  const entries = [
    scopeEntry,
    '- [0001: Wrong](./0001-documentation-scope.md)',
    '- [0003: Gone](./0003-gone.md)',
    '',
    'See [the guide](./guide.md).',
  ];

  const problems = findAdrProblems(folder, [scope], indexOf(entries.join('\n')));

  expect(rulesAndLines(problems)).toEqual([
    ['adr-index-count', 8],
    ['adr-index-label', 8],
    ['adr-index-missing-file', 9],
    ['adr-index-entry', 11],
  ]);
});

it('findAdrProblems names no line for an ADR that the index does not list', () => {
  const problems = findAdrProblems(folder, [scope], indexOf(''));

  expect(rulesAndLines(problems)).toEqual([['adr-index-count', undefined]]);
});
