import { describe, expect, it } from 'vitest';

import { tokenGroups, tokensIn } from './tokens.ts';

const sheet = `
:root {
  --color-ink: #111; /* Words */
  --space-3: 12px;
  --zebra: 1;
  color: var(--color-ink);
}
@media (prefers-color-scheme: dark) {
  :root { }
  --color-ink: #eee; /* Another theme */
}
`;

describe('tokensIn', () => {
  it('reads each token once, with the comment that says its use', () => {
    expect(tokensIn([sheet, sheet])).toStrictEqual([
      { name: '--color-ink', use: 'Words' },
      { name: '--space-3', use: '' },
      { name: '--zebra', use: '' },
    ]);
  });
});

describe('tokensIn, for a sheet on one line', () => {
  it('reads every token, also the last without a semicolon', () => {
    const names = tokensIn([':root{--space-3:12px;--gap-icon: calc(var(--space-3) / 2)}']);

    expect(names.map(({ name }) => name)).toStrictEqual(['--space-3', '--gap-icon']);
  });

  it('skips a token in a comment and keeps the use of the last one', () => {
    const tokens = tokensIn(['/* :root{--color-old:#abb} */ :root{--color-ink:#111 /* Words */}']);

    expect(tokens).toStrictEqual([{ name: '--color-ink', use: 'Words' }]);
  });

  it('hides a token that a comment turned off, however the comment is written', () => {
    const tokens = tokensIn([
      ':root{--color-ink:#111; /* Old colors\n --color-old:#222; */ /*/ off; --color-gone:#333; */}',
    ]);

    expect(tokens).toStrictEqual([{ name: '--color-ink', use: '' }]);
  });

  it('reads a value with a comment in it, and a use that names another token', () => {
    const tokens = tokensIn([
      ':root{--text-body:/* base */16px; /* Main */ --color-link:red; /* Same as --color-ink: links */}',
    ]);

    expect(tokens).toStrictEqual([
      { name: '--text-body', use: 'Main' },
      { name: '--color-link', use: 'Same as --color-ink: links' },
    ]);
  });
});

describe('tokensIn, for a sheet that no one closed', () => {
  it('reads a long run of open comments at once', () => {
    const start = performance.now();

    expect(tokensIn(['/*a'.repeat(200_000), `/*${'\n'.repeat(200_000)}`])).toStrictEqual([]);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('tokenGroups', () => {
  it('gives each kind a page, leaves out empty ones, and puts unknown kinds last', () => {
    const groups = tokenGroups(tokensIn([sheet])).map(({ name, tokens }) => [name, tokens.length]);

    expect(groups).toStrictEqual([
      ['Colors', 1],
      ['Spacing', 1],
      ['Other', 1],
    ]);
  });
});
