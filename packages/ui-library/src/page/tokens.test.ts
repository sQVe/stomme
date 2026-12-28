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
