import { expect, it } from 'vitest';

import { checkAdmission, checkPrecedence } from './assertions.ts';

const path = 'packages/demo/tests/add.test.ts';

it.each([
  { name: 'a missing path', files: [], state: 'reviewed' },
  { name: 'an excluded required path', files: [{ path, will_review: false }], state: 'reviewed' },
  {
    name: 'an excluded file with a reason named reviewed',
    files: [{ path, will_review: false, exclude_reason: 'reviewed' }],
    state: 'reviewed',
  },
  { name: 'a reviewed excluded path', files: [{ path, will_review: true }], state: 'user_exclude' },
  {
    name: 'the wrong exclusion reason',
    files: [{ path, will_review: false, exclude_reason: 'default_path' }],
    state: 'user_exclude',
  },
] as const)('reports an admission finding for $name', ({ files, state }) => {
  expect(checkAdmission(files, { path, state })).toMatchObject({ rule: 'admission', path });
});

it.each([
  { name: 'a built-in rule', source: 'System built-in', pattern: '**/*.ts', hasStommeText: false },
  { name: 'the wrong glob', source: 'Custom (--rule)', pattern: '**/*', hasStommeText: true },
  {
    name: 'a rule without the guide',
    source: 'Custom (--rule)',
    pattern: '**/*.ts',
    hasStommeText: false,
  },
])('reports a precedence finding for $name', ({ source, pattern, hasStommeText }) => {
  const checked = { source, pattern, hasStommeText };

  expect(checkPrecedence(path, checked, '**/*.ts')).toMatchObject({ rule: 'precedence', path });
});

it('accepts a matching custom rule with stomme guide text', () => {
  const checked = { source: 'Custom (--rule)', pattern: '**/*.ts', hasStommeText: true };

  expect(checkPrecedence(path, checked, '**/*.ts')).toBeUndefined();
});
