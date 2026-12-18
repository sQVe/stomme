import { expect, it } from 'vitest';

import { innerSource, parseMarkdown, sectionContent } from './markdown.ts';

const firstHeadingSource = (source: string) => {
  const document = parseMarkdown(source);
  const heading = document.tree.children.find((node) => node.type === 'heading');

  return heading === undefined ? undefined : innerSource(document, heading);
};

it.each([
  ['plain text', '# ADR 0001: One', 'ADR 0001: One'],
  ['inline code keeps its backticks', '# Use `tsc` to build', 'Use `tsc` to build'],
  ['a closing sequence is not part of the text', '# One #', 'One'],
  ['a line break reads as one space', 'One\ntwo\n===', 'One two'],
  ['a line break and its indentation read as one space', 'One  \n   two\n===', 'One two'],
  ['spaces inside a line are kept', '# Use `a  b`', 'Use `a  b`'],
  ['a no-break space is kept', '# One\u00A0two', 'One\u00A0two'],
  ['a carriage return reads as one space', 'One\r  two\r===', 'One two'],
  ['an empty heading', '#', ''],
])('innerSource reads the source text inside a node: %s', (_case, source, expected) => {
  expect(firstHeadingSource(source)).toBe(expected);
});

const sectionTypes = (source: string, title: string) =>
  sectionContent(parseMarkdown(source), title).map((node) => node.type);

it.each([
  [
    'ends at the next second-level heading',
    '## Index\n\ntext\n\n## Retired\n\n- item',
    ['paragraph'],
  ],
  ['ends at a first-level heading', '## Index\n\ntext\n\n# Other\n\n- item', ['paragraph']],
  ['keeps deeper headings', '## Index\n\n### Group\n\n- item\n\n## Retired', ['heading', 'list']],
  ['runs to the end of the document', 'intro\n\n## Index\n\n- item\n\ntext', ['list', 'paragraph']],
  ['is empty without the heading', '## Listed\n\n- item', []],
  ['ignores a heading inside a code block', '```\n## Index\n```\n\n- item', []],
  ['ignores a deeper heading with the title', '### Index\n\n- item', []],
  ['ignores a first-level heading with the title', '# Index\n\n- item', []],
  ['finds a heading with markup', '## **Index**\n\n- item', ['list']],
])(
  'sectionContent returns the nodes under a second-level heading: %s',
  (_case, source, expected) => {
    expect(sectionTypes(source, 'Index')).toEqual(expected);
  },
);

it('parseMarkdown reads a table as rows of cells', () => {
  const document = parseMarkdown('| ADR | Title |\n| --- | --- |\n| 0002 | Old |\n');
  const [table] = document.tree.children;

  expect(table?.type).toBe('table');
});

it('parseMarkdown parses a source once and returns the same document for it again', () => {
  const source = '# Guide\n\n- [Link](./other.md)\n';

  expect(parseMarkdown(source)).toBe(parseMarkdown(source));
});
