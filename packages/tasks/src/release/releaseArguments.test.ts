import { expect, it } from 'vitest';

import { isLossyPath, parseFlagged } from './releaseArguments.ts';

const commit = '0123456789abcdef0123456789abcdef01234567';
const flags = ['--stomme', '--version', '--commit'];

it('parseFlagged reads the value of each flag in order and the operand', () => {
  const taskArguments = [
    '--stomme',
    '/bin/stomme',
    '--version',
    '1.2.3',
    '--commit',
    commit,
    'project',
  ];

  expect(parseFlagged(taskArguments, flags)).toEqual({
    values: ['/bin/stomme', '1.2.3', commit],
    operand: 'project',
  });
});

it.each([
  {
    name: 'a missing flag',
    taskArguments: ['--stomme', '/bin/stomme', '--version', '1.2.3', 'project'],
  },
  {
    name: 'a missing operand',
    taskArguments: ['--stomme', '/bin/stomme', '--version', '1.2.3', '--commit', commit],
  },
  {
    name: 'a second operand',
    taskArguments: [
      '--stomme',
      '/bin/stomme',
      '--version',
      '1.2.3',
      '--commit',
      commit,
      'project',
      'other',
    ],
  },
  {
    name: 'an empty operand',
    taskArguments: ['--stomme', '/bin/stomme', '--version', '1.2.3', '--commit', commit, ''],
  },
  {
    name: 'a misspelled first flag',
    taskArguments: [
      '--stomme-x',
      '/bin/stomme',
      '--version',
      '1.2.3',
      '--commit',
      commit,
      'project',
    ],
  },
  {
    name: 'a misspelled middle flag',
    taskArguments: [
      '--stomme',
      '/bin/stomme',
      '--version-x',
      '1.2.3',
      '--commit',
      commit,
      'project',
    ],
  },
  {
    name: 'a misspelled last flag',
    taskArguments: [
      '--stomme',
      '/bin/stomme',
      '--version',
      '1.2.3',
      '--commit-x',
      commit,
      'project',
    ],
  },
  {
    name: 'flags in another order',
    taskArguments: ['--version', '1.2.3', '--stomme', '/bin/stomme', '--commit', commit, 'project'],
  },
])('parseFlagged rejects $name', ({ taskArguments }) => {
  expect(parseFlagged(taskArguments, flags)).toBeUndefined();
});

it('isLossyPath is true for a path whose bytes were not valid UTF-8 and false for any other', () => {
  const paths = ['project', 'pröjekt/日本', 'bad\uFFFDname'];

  expect(paths.map((path) => isLossyPath(path))).toEqual([false, false, true]);
});
