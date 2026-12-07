import { expect, it } from 'vitest';

import { markedBlocks, withoutMarkedBlocks } from './roleBlocks.ts';

const item = '- `app-lifetime`: Own the app lifetime.';
const block = '`app-lifetime`: Own the app lifetime.';
const nestedMarker = 'a marked block is a top-level list item, not a nested one';
const misplacedMarker = 'a marked block is a list item whose marker ends its last line';
const emptyBlock = 'a marked block must contain rule text';

it('markedBlocks returns the list item a role marker ends, without its list marker', () => {
  const text = `# Roles\n\n- \`core\`: Hold the domain. <!-- role:core -->\n${item} <!-- role:app -->\n- Unmarked.\n`;

  expect(markedBlocks(text, 'app')).toEqual([block]);
  expect(markedBlocks(text, 'core')).toEqual(['`core`: Hold the domain.']);
  expect(markedBlocks(text, 'cli')).toEqual([]);
});

it('withoutMarkedBlocks removes every marked item and keeps the other lines', () => {
  const text = `# Roles\n\n- \`core\`: Hold the domain. <!-- role:core -->\n- Unmarked.\n${item}\n  More. <!-- role:app -->\n\nAfter.\n`;

  expect(withoutMarkedBlocks(text)).toBe('# Roles\n\n- Unmarked.\n\nAfter.\n');
});

it('withoutMarkedBlocks returns a text without markers as it is', () => {
  const text = '# Guide\r\n\r\n- One.\r\n';

  expect(withoutMarkedBlocks(text)).toBe(text);
});

it('a marker that is not closed marks no block', () => {
  const text = `${item} <!-- role:app\n`;

  expect(markedBlocks(text, 'app')).toEqual([]);
  expect(withoutMarkedBlocks(text)).toBe(text);
});

it.each(['~~~', '```'])('a marker inside a %s fence marks no block', (fence) => {
  const fenced = `\n${fence}markdown\n<!-- role:app -->\n${fence}\n\nOutside the fence.\n`;
  const text = `${item} <!-- role:app -->\n${fenced}`;

  expect(markedBlocks(text, 'app')).toEqual([block]);
  expect(withoutMarkedBlocks(text)).toBe(fenced);
});

it('a marker after a closed fence marks a block', () => {
  const text = `\`\`\`markdown\n<!-- role:app -->\n\`\`\`\n\n${item} <!-- role:app -->\n`;

  expect(markedBlocks(text, 'app')).toEqual([block]);
});

it('a marker with prose after it on its line marks no block', () => {
  const text = '- Use <!-- role:app --> in prose.\n';

  expect(markedBlocks(text, 'app')).toEqual([]);
  expect(withoutMarkedBlocks(text)).toBe(text);
});

it.each([
  { name: 'a star', listMarker: '* ' },
  { name: 'a plus', listMarker: '+ ' },
  { name: 'a number', listMarker: '1. ' },
  { name: 'an indented hyphen', listMarker: '  - ' },
])('a marker on a list item that starts with $name marks a block', ({ listMarker }) => {
  const text = `${listMarker}${block} <!-- role:app -->\n`;

  expect(markedBlocks(text, 'app')).toEqual([block]);
  expect(withoutMarkedBlocks(text)).toBe('');
});

it('a marker with spaces after it marks a block', () => {
  expect(markedBlocks(`${item} <!-- role:app -->  \n`, 'app')).toEqual([block]);
});

it.each([
  { name: 'a thematic break of hyphens', next: '---' },
  { name: 'a thematic break of stars', next: '* * *' },
  { name: 'a heading', next: '# Heading' },
  { name: 'a block quote', next: '> quote' },
  { name: 'a fence short of the content column', next: ' ```' },
  { name: 'a blank line and a new item', next: '\n- Next.' },
])('a marker before $name marks a block', ({ next }) => {
  expect(markedBlocks(`${item} <!-- role:app -->\n${next}\n`, 'app')).toEqual([block]);
});

it('a marker on an indented item after a heading marks a block', () => {
  expect(markedBlocks(`# Group\n\n  ${item} <!-- role:app -->\n`, 'app')).toEqual([block]);
});

it('a block of several paragraphs keeps its indentation relative to the item', () => {
  const text = '  - `x`: First.\n\n    Second.\n\n      Third. <!-- role:app -->\n';

  expect(markedBlocks(text, 'app')).toEqual(['`x`: First.\n\nSecond.\n\n  Third.']);
});

it('a block writes a tab-indented line with spaces', () => {
  const text = '- `x`: First.\n\tSecond. <!-- role:app -->\n';

  expect(markedBlocks(text, 'app')).toEqual(['`x`: First.\n  Second.']);
});

it('a block of a numbered item removes the indentation of its content column', () => {
  const text = '10. `x`: First.\n    Second. <!-- role:app -->\n';

  expect(markedBlocks(text, 'app')).toEqual(['`x`: First.\nSecond.']);
});

it.each([
  {
    name: 'a nested list item',
    message: nestedMarker,
    text: '- parent\n  - child <!-- role:core -->\n',
  },
  {
    name: 'a list item nested by four spaces',
    message: nestedMarker,
    text: '- parent\n    - child <!-- role:core -->\n',
  },
  {
    name: 'a continuation line of a nested list item',
    message: nestedMarker,
    text: '- parent\n  - child\n    more <!-- role:core -->\n',
  },
  {
    name: 'a line before a fenced block of the item',
    message: misplacedMarker,
    text: '- `core`: Text. <!-- role:core -->\n  ```markdown\n  code\n  ```\n',
  },
  {
    name: 'a line before a tab-indented line of the item',
    message: misplacedMarker,
    text: '- `core`: Text. <!-- role:core -->\n\tMore.\n',
  },
  {
    name: 'a line before a lazy paragraph line',
    message: misplacedMarker,
    text: '- `core`: Text. <!-- role:core -->\n More.\n',
  },
  {
    name: 'a line before a continuation line',
    message: misplacedMarker,
    text: '- `core`: Text. <!-- role:core -->\n  More.\n',
  },
  {
    name: 'a line before a blank line and a paragraph of the item',
    message: misplacedMarker,
    text: '- `core`: Text. <!-- role:core -->\n\n  More.\n',
  },
  {
    name: 'a line of its own outside a list',
    message: misplacedMarker,
    text: 'Text.\n\n<!-- role:core -->\n',
  },
  {
    name: 'a paragraph outside a list',
    message: misplacedMarker,
    text: 'Text. <!-- role:core -->\n',
  },
])('markedBlocks and withoutMarkedBlocks throw for a marker on $name', ({ text, message }) => {
  expect(() => markedBlocks(text, 'core')).toThrow(message);
  expect(() => withoutMarkedBlocks(text)).toThrow(message);
});

it.each(['clii', 'server', ' app', ''])(
  'markedBlocks and withoutMarkedBlocks throw for a marker of the unknown role "%s"',
  (role) => {
    const text = `- \`x\`: Text. <!-- role:${role} -->\n`;

    expect(() => markedBlocks(text, 'core')).toThrow(
      `a block is marked for the unknown role \`${role}\``,
    );

    expect(() => withoutMarkedBlocks(text)).toThrow(
      `a block is marked for the unknown role \`${role}\``,
    );
  },
);

it('markedBlocks refuses a marker inside a block quote', () => {
  const text = '> - quoted rule <!-- role:core -->\n';

  expect(() => markedBlocks(text, 'core')).toThrow(nestedMarker);
});

it('markedBlocks refuses a marked item without rule text', () => {
  const text = '- <!-- role:core -->\n';

  expect(() => markedBlocks(text, 'core')).toThrow(emptyBlock);
});

it('markedBlocks refuses a standalone quoted marker as nested', () => {
  const text = '> <!-- role:core -->\n';

  expect(() => markedBlocks(text, 'core')).toThrow(nestedMarker);
});
