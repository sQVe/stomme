import { expect, it } from 'vitest';

import { withoutOcrSkipped } from './ocrSkip.ts';

const nestedMessage = 'a skipped list item must be a top-level list item, not a nested one';
const misplacedMessage = 'an `ocr:skip` marker must end the last line of a list item';
const emptyMessage = 'a skipped list item must contain rule text';

it('withoutOcrSkipped returns text without markers unchanged', () => {
  const text = '# Guide\r\n\r\n- Keep.\r\n';

  expect(withoutOcrSkipped(text)).toBe(text);
  expect(withoutOcrSkipped('')).toBe('');
});

it('withoutOcrSkipped removes list items marked with ocr:skip', () => {
  const text = [
    '# Guide',
    '',
    '- Keep first.',
    '- Skip single. <!-- ocr:skip -->',
    '- Skip multi-line',
    '  continuation. <!-- ocr:skip -->',
    '- Keep last.',
    '',
  ].join('\n');

  expect(withoutOcrSkipped(text)).toBe('# Guide\n\n- Keep first.\n- Keep last.\n');
});

it('withoutOcrSkipped removes a list item that contains a fenced block before its closing line', () => {
  const text = [
    '- Keep.',
    '- Configure:',
    '',
    '  ```toml',
    '  [[large_files]]',
    '  ```',
    '',
    '  End of item. <!-- ocr:skip -->',
    '- After.',
    '',
  ].join('\n');

  expect(withoutOcrSkipped(text)).toBe('- Keep.\n- After.\n');
});

it('withoutOcrSkipped removes paired skip ranges and collapses extra blank lines', () => {
  const text = [
    '# Guide',
    '',
    '## Keep',
    '',
    '- Rule.',
    '',
    '<!-- ocr:skip:start -->',
    '## Skip section',
    '',
    '- Ignored.',
    '<!-- ocr:skip:end -->',
    '',
    '## After',
    '',
    '- Final.',
    '',
  ].join('\n');

  expect(withoutOcrSkipped(text)).toBe('# Guide\n\n## Keep\n\n- Rule.\n\n## After\n\n- Final.\n');
});

it('withoutOcrSkipped collapses blank lines around leading, consecutive, and trailing skip ranges', () => {
  const text = [
    '<!-- ocr:skip:start -->',
    'Setup.',
    '<!-- ocr:skip:end -->',
    '',
    '# Guide',
    '',
    '- Keep.',
    '',
    '<!-- ocr:skip:start -->',
    '## Skip one',
    '<!-- ocr:skip:end -->',
    '',
    '<!-- ocr:skip:start -->',
    '## Skip two',
    '<!-- ocr:skip:end -->',
    '',
  ].join('\n');

  expect(withoutOcrSkipped(text)).toBe('# Guide\n\n- Keep.\n');
});

it('withoutOcrSkipped preserves blank lines inside kept fenced code blocks', () => {
  const text = [
    '```ts',
    'const first = 1;',
    '',
    '',
    'const second = 2;',
    '```',
    '',
    '<!-- ocr:skip:start -->',
    'Skipped.',
    '<!-- ocr:skip:end -->',
    '',
  ].join('\n');

  expect(withoutOcrSkipped(text)).toBe('```ts\nconst first = 1;\n\n\nconst second = 2;\n```\n');
});

it.each(['~~~', '```'])('withoutOcrSkipped ignores markers inside a %s fence', (fence) => {
  const text = [
    `${fence}markdown`,
    '- Example. <!-- ocr:skip -->',
    '<!-- ocr:skip:start -->',
    fence,
    '',
    '- Keep.',
    '',
  ].join('\n');

  expect(withoutOcrSkipped(text)).toBe(text);
});

it('withoutOcrSkipped ignores inline code and markers followed by prose', () => {
  const text = [
    '- Mention `<!-- ocr:skip -->` and `<!-- ocr:skip:start -->`.',
    '- Use <!-- ocr:skip --> in prose.',
    '',
  ].join('\n');

  expect(withoutOcrSkipped(text)).toBe(text);
});

it('withoutOcrSkipped handles trailing and leading spaces on block skip markers', () => {
  const text = [
    '# Guide',
    '',
    '  <!-- ocr:skip:start -->  ',
    'Skipped.',
    '<!-- ocr:skip:end -->  ',
    '',
    '- Keep.',
    '',
  ].join('\n');

  expect(withoutOcrSkipped(text)).toBe('# Guide\n\n- Keep.\n');
});

it('withoutOcrSkipped ignores an inline skip marker already inside a skip range', () => {
  const text = [
    '# Guide',
    '',
    '<!-- ocr:skip:start -->',
    '- Item. <!-- ocr:skip -->',
    '<!-- ocr:skip:end -->',
    '',
  ].join('\n');

  expect(withoutOcrSkipped(text)).toBe('# Guide\n');
});

it.each([
  {
    name: 'a nested list item',
    message: nestedMessage,
    text: '- parent\n  - child <!-- ocr:skip -->\n',
  },
  {
    name: 'a blockquote item',
    message: nestedMessage,
    text: '> - quoted <!-- ocr:skip -->\n',
  },
  {
    name: 'a line before a continuation line',
    message: misplacedMessage,
    text: '- first <!-- ocr:skip -->\n  second\n',
  },
  {
    name: 'a paragraph outside a list',
    message: misplacedMessage,
    text: 'Text. <!-- ocr:skip -->\n',
  },
  {
    name: 'an empty list item',
    message: emptyMessage,
    text: '- <!-- ocr:skip -->\n',
  },
  {
    name: 'an unpaired start marker',
    message: 'an `ocr:skip:start` marker has no matching `ocr:skip:end`',
    text: '<!-- ocr:skip:start -->\nText.\n',
  },
  {
    name: 'an unpaired end marker',
    message: 'an `ocr:skip:end` marker has no matching `ocr:skip:start`',
    text: 'Text.\n<!-- ocr:skip:end -->\n',
  },
  {
    name: 'a nested start marker',
    message: 'a skip block cannot be nested inside another skip block',
    text: '<!-- ocr:skip:start -->\n<!-- ocr:skip:start -->\n<!-- ocr:skip:end -->\n',
  },
  {
    name: 'a start marker with leading text',
    message: 'an `ocr:skip:start` marker must be on its own top-level line',
    text: 'Text <!-- ocr:skip:start -->\n<!-- ocr:skip:end -->\n',
  },
  {
    name: 'a start marker inside a list item',
    message: 'an `ocr:skip:start` marker must be on its own top-level line',
    text: '- Item\n  <!-- ocr:skip:start -->\n<!-- ocr:skip:end -->\n',
  },
  {
    name: 'an unknown OCR marker',
    message: 'unknown OCR marker `ocr:drop`',
    text: '- Item. <!-- ocr:drop -->\n',
  },
])('withoutOcrSkipped throws for $name', ({ text, message }) => {
  expect(() => withoutOcrSkipped(text)).toThrow(message);
});
