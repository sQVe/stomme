import { expect, it } from 'vitest';

import { findBlock, renderBlock, replaceBlock } from './agentsBlock.ts';

const block = '<!-- stomme:start -->\n## Shared rules\n<!-- stomme:end -->\n';

it('renderBlock links the guide of every selected layer', () => {
  const text = renderBlock({
    layers: ['effect-ui', 'effect', 'react'],
    fullCheck: ['pnpm', 'run', 'check'],
  });

  expect(text).toContain('## Shared rules\n');
  expect(text).toContain('[the Effect UI guide](docs/stomme/layers/effect-ui/guide.md)');
  expect(text).toContain('[the Effect guide](docs/stomme/layers/effect/guide.md)');
  expect(text).toContain('[the React guide](docs/stomme/layers/react/guide.md)');
  expect(text).toContain('(docs/stomme/languages/typescript/guide.md)');
  expect(text.match(/docs\/adr\/README\.md/gu)).toHaveLength(1);
  expect(text.startsWith('<!-- stomme:start -->\n')).toBe(true);
  expect(text.endsWith('<!-- stomme:end -->\n')).toBe(true);
});

it('renderBlock links each topic guide once', () => {
  const text = renderBlock({ layers: [], fullCheck: ['pnpm', 'run', 'check'] });

  for (const topic of [
    'structure',
    'documentation',
    'testing',
    'stylesheet',
    'ratchet',
    'compatibility',
    'verification',
  ]) {
    expect(text.split(`(docs/stomme/shared/${topic}.md)`)).toHaveLength(2);
  }
});

it('renderBlock states the law test rule once', () => {
  const text = renderBlock({ layers: [], fullCheck: ['pnpm', 'run', 'check'] });

  const rule =
    "- Never add, change or remove a law in `verification/laws/` or `tests/laws/` without the owner's approval.\n";

  expect(text.split(rule)).toHaveLength(2);
});

it.each([
  { name: 'a plain argument list', fullCheck: ['pnpm', 'run', 'check'], shown: '`pnpm run check`' },
  { name: 'an empty argument', fullCheck: ['node', '', 'check'], shown: "`node '' check`" },
  { name: 'a wildcard', fullCheck: ['vp', 'test', 'src/*.ts'], shown: "`vp test 'src/*.ts'`" },
  { name: 'a space', fullCheck: ['run', 'a b'], shown: "`run 'a b'`" },
  { name: 'a single quote', fullCheck: ["it's"], shown: "`'it'\\''s'`" },
  { name: 'a backtick', fullCheck: ['echo', 'a`b'], shown: "``echo 'a`b'``" },
  {
    name: 'an assignment as the executable',
    fullCheck: ['MODE=dev', 'check'],
    shown: "`'MODE=dev' check`",
  },
  { name: 'a reserved word as the executable', fullCheck: ['if'], shown: "`'if'`" },
  {
    name: 'an equals sign in a later argument',
    fullCheck: ['run', 'key=value'],
    shown: '`run key=value`',
  },
])(
  'renderBlock shows the full check with $name as a shell would read it',
  ({ fullCheck, shown }) => {
    const text = renderBlock({ layers: [], fullCheck });

    expect(text).toContain(`- Run the full check before finishing changes: ${shown}.\n`);
  },
);

it('findBlock finds the block between its markers, with CRLF line endings too', () => {
  const text = 'intro\r\n<!-- stomme:start -->\r\nrules\r\n<!-- stomme:end -->\r\noutro\r\n';

  const found = findBlock(text);

  expect(found).toEqual({
    kind: 'found',
    start: 7,
    end: text.indexOf('outro'),
  });
});

it('findBlock reports text without markers as having no block', () => {
  expect(findBlock('# Project\n')).toEqual({ kind: 'none' });
});

it.each([
  { name: 'a second start marker', text: `${block}<!-- stomme:start -->\n`, problem: 'duplicate' },
  { name: 'a second end marker', text: `${block}<!-- stomme:end -->\n`, problem: 'duplicate' },
  { name: 'an end marker alone', text: 'a\n<!-- stomme:end -->\n', problem: 'unpaired' },
  { name: 'a start marker alone', text: '<!-- stomme:start -->\na\n', problem: 'unpaired' },
  {
    name: 'an end marker before the start marker',
    text: '<!-- stomme:end -->\n<!-- stomme:start -->\n',
    problem: 'reversed',
  },
])('findBlock rejects $name', ({ text, problem }) => {
  expect(findBlock(text)).toMatchObject({ kind: 'broken', problem });
});

it('replaceBlock keeps the text outside the block byte for byte', () => {
  const text = 'before\r\n\n<!-- stomme:start -->\nold\n<!-- stomme:end -->\nafter  \n';

  expect(replaceBlock(text, { kind: 'found', start: 9, end: 55 }, block)).toBe(
    `before\r\n\n${block}after  \n`,
  );
});

it('replaceBlock appends a block on a new line after text without a final newline', () => {
  expect(replaceBlock('# Project', { kind: 'none' }, block)).toBe(`# Project\n${block}`);
});

it('renderBlock handles many separate backtick runs', () => {
  const argument = '`a'.repeat(150_000) + '``';

  expect(() => renderBlock({ layers: [], fullCheck: ['echo', argument] })).not.toThrow();
});
