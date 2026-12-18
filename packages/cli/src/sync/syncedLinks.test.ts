import { expect, it } from 'vitest';

import { brokenLink, linkTargets, rebaseMarkdownLinks, resolveLink } from './syncedLinks.ts';

const files = (entries: Readonly<Record<string, string>>) =>
  Object.entries(entries).map(([key, content]) => ({ key, content }));

it.each([
  { name: 'a backslash, which Windows reads as a separator', path: 'docs/stomme/..\\..\\x.md' },
  { name: 'a climb above its base', path: '../x.md' },
])('resolveLink rejects a path with $name', ({ path }) => {
  expect(resolveLink('', path)).toBeUndefined();
});

it('resolveLink keeps a trailing `/.`, so the path still names a folder', () => {
  expect(resolveLink('docs', 'stomme/coding.md/.')).toBe('docs/stomme/coding.md/');
});

it('brokenLink accepts relative links between files in the set', () => {
  const set = files({
    'shared/coding.md': '[rules](rules.md) and [ADR](adr/0001-scope.md#decision)',
    'shared/rules.md': '[back](./coding.md)',
    'shared/adr/0001-scope.md': '# Scope\n\n## Decision\n\n[up](../coding.md)',
  });

  expect(brokenLink(set)).toBeUndefined();
});

it('brokenLink reports a link to a file outside the set', () => {
  const set = files({ 'shared/coding.md': 'See [gone](gone.md).' });

  expect(brokenLink(set)).toMatchObject({ path: 'shared/coding.md', target: 'gone.md' });
});

it('brokenLink reports a link that climbs out of the synced folder', () => {
  const set = files({ 'shared/coding.md': 'See [out](../../README.md).' });

  expect(brokenLink(set)).toMatchObject({ path: 'shared/coding.md', target: '../../README.md' });
});

it('brokenLink checks a reference-style link through its definition', () => {
  const set = files({ 'shared/coding.md': 'See [the rules][rules].\n\n[rules]: missing.md\n' });

  expect(brokenLink(set)).toMatchObject({ target: 'missing.md' });
});

it('brokenLink reports an anchor that names no heading in the target', () => {
  const set = files({
    'shared/coding.md': '[rules](rules.md#gone)',
    'shared/rules.md': '# Rules\n',
  });

  expect(brokenLink(set)).toMatchObject({ path: 'shared/coding.md', target: 'rules.md#gone' });
});

it('brokenLink decides anchors as GitHub writes them, with a suffix for a repeated heading', () => {
  const set = files({
    'a.md': [
      '[1](b.md#use-the-api)',
      '[2](b.md#notes-1)',
      '[3](b.md#%C3%A5r-och-dag)',
      '[4](b.md#code-name)',
    ].join('\n'),
    'b.md': '# Use the API!\n\n## Notes\n\n## Notes\n\n## År och dag\n\n## `code` name\n',
  });

  expect(brokenLink(set)).toBeUndefined();
});

it('brokenLink ignores external links, anchors in the same file, and links in code', () => {
  const set = files({
    'a.md': [
      '[web](https://example.com/x.md)',
      '[mail](mailto:a@b.c)',
      '[here](#top)',
      '[root](/absolute.md)',
      '`[code](gone.md)`',
      '```markdown\n[fenced](gone.md)\n```',
      '<!-- [comment](gone.md) -->',
    ].join('\n\n'),
  });

  expect(brokenLink(set)).toBeUndefined();
});

it('brokenLink skips files that are not Markdown', () => {
  const set = files({ 'data.json': '{"link": "[x](gone.md)"}' });

  expect(brokenLink(set)).toBeUndefined();
});

it('linkTargets returns the targets of inline links, images and definitions', () => {
  const text = '[a](a.md "title") ![b](b.png)\n\n[c]: c.md\n';

  expect(linkTargets(text)).toEqual(['a.md', 'b.png', 'c.md']);
});

it('rebased Markdown links resolve to the original URLs', () => {
  const originalFolder = 'docs/stomme/layers/react';
  const ruleFolder = 'docs/stomme/ocr-rules';
  const originalBase = `https://example.com/${originalFolder}/`;
  const ruleBase = `https://example.com/${ruleFolder}/`;
  const steps = ['', './', '../', '../../', '../../../'];

  const targets = steps.flatMap((step) => [
    `${step}guide.md`,
    `${step}shared/coding.md?view=source#test-placement`,
    `${step}shared/icon.svg`,
  ]);

  const markdown = targets.map((target) => `![Label](${target})`).join('\n');

  const text = rebaseMarkdownLinks(markdown, originalFolder, ruleFolder);
  const actual = linkTargets(text).map((target) => new URL(target, ruleBase).href);
  const expected = targets.map((target) => new URL(target, originalBase).href);

  expect(actual).toEqual(expected);
});

it('rebased Markdown links keep a byte order mark in front of the text', () => {
  const byteOrderMark = String.fromCodePoint(0xfe_ff);

  const text = rebaseMarkdownLinks(
    `${byteOrderMark}[Policy](./policy.md#naming)\n`,
    'rules',
    'docs/rules',
  );

  expect(text).toBe(`${byteOrderMark}[Policy](../../rules/policy.md#naming)\n`);
});

it('rebased Markdown links encode URL punctuation in the source folder', () => {
  const text = rebaseMarkdownLinks('[Policy](policy.md)', '.reviews/rules#v1(x)', 'docs/rules');

  expect(linkTargets(text)).toEqual(['../../.reviews/rules%23v1%28x%29/policy.md']);
});

it('rebased Markdown links keep every leading byte order mark', () => {
  const byteOrderMark = String.fromCodePoint(0xfe_ff);
  const marks = byteOrderMark.repeat(3);

  const text = rebaseMarkdownLinks(`${marks}[Policy](./policy.md)\n`, 'rules', 'docs/rules');

  expect(text).toBe(`${marks}[Policy](../../rules/policy.md)\n`);
});

it('rebased Markdown links encode a lone surrogate in the source folder as its replacement', () => {
  const loneSurrogate = String.fromCharCode(0xd8_00);

  const text = rebaseMarkdownLinks('[Policy](policy.md)', `rules-${loneSurrogate}`, 'docs/rules');

  expect(linkTargets(text)).toEqual(['../../rules-%EF%BF%BD/policy.md']);
});
