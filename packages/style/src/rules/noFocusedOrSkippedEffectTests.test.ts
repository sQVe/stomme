import { ruleTester } from '../../tests/ruleTester.ts';
import { noFocusedOrSkippedEffectTestsRule } from './noFocusedOrSkippedEffectTests.ts';

ruleTester.run('no-focused-or-skipped-effect-tests', noFocusedOrSkippedEffectTestsRule, {
  valid: [
    "it.effect('runs', () => Effect.void);",
    "it.live('runs', () => Effect.void);",
    "it.effect.each([1, 2])('runs %s', () => Effect.void);",
    "it.effect.skipIf(isWindows)('runs', () => Effect.void);",
    "it.effect.fails('fails', () => Effect.fail('broken'));",
    'export const options = { only: true, skip: false };\nexport const value = options.only;',
    'export const filter = { effect: { only: 1 } };\nexport const value = filter.effect.only;',
  ],
  invalid: [
    {
      code: "it.effect.only('runs', () => Effect.void);",
      errors: [{ messageId: 'focused' }],
    },
    {
      code: "it.live.only('runs', () => Effect.void);",
      errors: [{ messageId: 'focused' }],
    },
    {
      code: "it.effect.skip('runs', () => Effect.void);",
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: "it.live.skip('runs', () => Effect.void);",
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: "test.effect.only('runs', () => Effect.void);",
      errors: [{ messageId: 'focused' }],
    },
    {
      code: "it['effect'].skip('runs', () => Effect.void);",
      errors: [{ messageId: 'skipped' }],
    },
  ],
});
