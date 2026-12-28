import { describe, expect, it } from 'vitest';

import { comparePictures, pageOf, summaryOf } from './pictureReport.ts';

const before = new Map([
  ['Button/main', 'old'],
  ['Card/main', 'same'],
  ['Menu/main', 'gone'],
]);

const after = new Map([
  ['Button/main', 'new'],
  ['Card/main', 'same'],
  ['Field/main', 'fresh'],
]);

const changes = comparePictures(before, after);

describe('comparePictures', () => {
  it('tells changed, new and removed examples apart and leaves out the same ones', () => {
    expect(changes.map(({ name, kind }) => `${name}: ${kind}`)).toStrictEqual([
      'Button/main: changed',
      'Field/main: new',
      'Menu/main: removed',
    ]);
  });
});

describe('summaryOf', () => {
  it('says that nothing changed, after the notes', () => {
    expect(summaryOf([], ['A note.'])).toBe(
      '## Pictures of the UI library\n\nA note.\n\nNo example looks different.\n',
    );
  });
});

describe('pageOf', () => {
  it('holds both pictures of a change, and escapes its name', () => {
    const page = pageOf(comparePictures(new Map([['A/<b>', 'x']]), new Map([['A/<b>', 'y']])));

    expect(page).toContain('A/&lt;b>: changed');
    expect(page).toContain('base64,x');
    expect(page).toContain('base64,y');
  });
});
