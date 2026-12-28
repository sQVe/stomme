import { describe, expect, it } from 'vitest';

import { checkResult, readRequest } from './command.ts';

describe('readRequest', () => {
  it.each([
    [['check'], { kind: 'check', checksTextStyles: false }],
    [['check', '--text-styles'], { kind: 'check', checksTextStyles: true }],
    [['check', '--text-style'], { kind: 'help' }],
    [['pictures', '../main', 'a.html'], { kind: 'pictures', before: '../main', report: 'a.html' }],
    [['pictures', '../main'], { kind: 'help' }],
    [['pictures', '../main', 'a.html', 'more'], { kind: 'help' }],
    [[], { kind: 'help' }],
    [['publish'], { kind: 'help' }],
  ])('reads %j', (words, request) => {
    expect(readRequest(words)).toStrictEqual(request);
  });
});

describe('checkResult', () => {
  it('fails with every fault', () => {
    const report = { components: 2, themes: ['light'] as const, faults: ['one', 'two'] };

    expect(checkResult(report)).toStrictEqual({
      exitCode: 1,
      output: [],
      problems: ['one', 'two'],
    });
  });
});
