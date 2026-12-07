import { expect, it } from 'vitest';

import { classifyAdrName, hasKebabSlug } from './file.ts';

it('classifyAdrName reads the number of an ADR file', () => {
  expect(classifyAdrName('0001-documentation-scope.md')).toEqual({
    kind: 'adr',
    name: '0001-documentation-scope.md',
    number: '0001',
  });
});

it.each(['0001-.md', '0001.md', '001-short.md', '00001-long.md', '1.md', '001-draft\nnotes.md'])(
  'classifyAdrName marks a numbered Markdown file that is not NNNN-slug.md as misnamed: %s',
  (name) => {
    expect(classifyAdrName(name)).toEqual({ kind: 'misnamed', name });
  },
);

it.each(['README.md', 'TEMPLATE.md', 'abcd-title.md', '0001-scope.txt', '猫猫.md', 'x'])(
  'classifyAdrName ignores a file that is not a numbered Markdown file: %s',
  (name) => {
    expect(classifyAdrName(name)).toBeUndefined();
  },
);

it.each([
  '0024-New_Decision.md',
  '0024-New-decision.md',
  '0024-new decision.md',
  '0024-two--dashes.md',
  '0024-trailing-.md',
])('hasKebabSlug rejects a slug that is not kebab-case: %s', (name) => {
  expect(hasKebabSlug(name)).toBe(false);
});

it('hasKebabSlug accepts a kebab-case slug', () => {
  expect(hasKebabSlug('0024-new-decision-2.md')).toBe(true);
});
