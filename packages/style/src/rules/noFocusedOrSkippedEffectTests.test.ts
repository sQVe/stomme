import { ruleTester } from '../../tests/ruleTester.ts';
import { noFocusedOrSkippedEffectTestsRule } from './noFocusedOrSkippedEffectTests.ts';

const layerImport = "import { it, layer } from '@effect/vitest';\n";
const effectImport = "import { effect, it, live } from '@effect/vitest';\n";

ruleTester.run('no-focused-or-skipped-effect-tests', noFocusedOrSkippedEffectTestsRule, {
  valid: [
    `${effectImport}it.effect('runs', () => Effect.void);`,
    `${effectImport}it.live('runs', () => Effect.void);`,
    `${effectImport}it.effect.each([1, 2])('runs %s', () => Effect.void);`,
    `${effectImport}it.effect.skipIf(isWindows)('runs', () => Effect.void);`,
    `${effectImport}it.effect.fails('fails', () => Effect.fail('broken'));`,
    `${effectImport}export const name = String(it.effect.toString());`,
    `${effectImport}export const owner = live.constructor;`,
    'export const read = (it: { effect: { only: boolean } }) => it.effect.only;',
    `${effectImport}export const read = (it: { effect: { only: boolean } }) => it.effect.only;`,
    `${effectImport}export const read = (effect: { only: boolean }) => effect.only;`,
    "import { it } from 'vitest';\nit.effect.only('runs', () => Effect.void);",
    `${layerImport}layer(services, { buildPerTest: true })('store', (it) => { it.effect('runs', () => Effect.void); });`,
    `${layerImport}layer(services)('store', (it) => { it.effect.each([1, 2])('runs %s', () => Effect.void); });`,
    `${layerImport}layer(services)('store', (it) => { it.each\`a\`('runs', () => undefined); });`,
    `${layerImport}layer(services)('store', (it) => { it.runIf(isLinux)('runs', () => undefined); });`,
    `${layerImport}layer(services)('store', (it) => { it.effect.skipIf(isWindows)('runs', () => Effect.void); });`,
    `${layerImport}layer(services)('store', (it) => { it.override({ port: 1 }); });`,
    `${layerImport}layer(services)('store', (it) => { names.forEach((name) => it.effect(name, () => Effect.void)); });`,
    `${layerImport}layer(services)('store', (it) => { type Register = typeof it.effect; });`,
    `${layerImport}layer(services)('store', (it) => { void it.override({ port: 1 }); });`,
    `${layerImport}layer(services)('store', (it) => { const skipped = it.describe('nested', register).options?.skip; });`,
    "import * as Vitest from '@effect/vitest';\nconst { expect } = Vitest;",
    `${layerImport}export type Build = typeof layer;`,
    `${layerImport}export const options = { layer: 1 };\nexport const value = options.layer;`,
    `${layerImport}it.only('runs', () => undefined);`,
    `${layerImport}describe('store', (it) => { it.effect.only('runs', () => Effect.void); });`,
    `${layerImport}layer(services)('store', (it) => { read((it) => it.effect.only); });`,
    "import { layer } from './layer.ts';\nlayer(services)('store', (it) => { it.effect.only('runs', () => Effect.void); });",
    'export const options = { only: true, skip: false };\nexport const value = options.only;',
  ],
  invalid: [
    {
      code: `${effectImport}it.effect.only('runs', () => Effect.void);`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${effectImport}it.live.only('runs', () => Effect.void);`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${effectImport}it.effect.skip('runs', () => Effect.void);`,
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: `${effectImport}it.live.skip('runs', () => Effect.void);`,
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: `${effectImport}it['effect'].skip('runs', () => Effect.void);`,
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: "import { it as test } from '@effect/vitest';\ntest.effect.only('runs', () => Effect.void);",
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${effectImport}effect.only('runs', () => Effect.void);`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: "import { live as liveTest } from '@effect/vitest';\nliveTest.skip('runs', () => Effect.void);",
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: "import * as Vitest from '@effect/vitest';\nVitest.it.effect.only('runs', () => Effect.void);",
      errors: [{ messageId: 'focused' }],
    },
    {
      code: "import * as Vitest from '@effect/vitest';\nVitest.live.skip('runs', () => Effect.void);",
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: `${layerImport}layer(services, { buildPerTest: true })('store', (it) => { it.effect.only('runs', () => Effect.void); });`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${layerImport}layer(services)((it) => { it.effect.skip('runs', () => Effect.void); });`,
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.only('runs', () => undefined); });`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.skip('runs', () => undefined); });`,
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: `${layerImport}layer(services)('store', registerTests);`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}const withStore = layer(services);\nwithStore('store', (it) => { it.effect('runs', () => Effect.void); });`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}layer(services)('store', ({ effect }) => { effect('runs', () => Effect.void); });`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}layer(services)('store', (test) => { test.effect('runs', () => Effect.void); });`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.layer(other)('nested', registerTests); });`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}layer(services)('store', function (it) { it.effect.skip('runs', () => Effect.void); });`,
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: `${layerImport}it.layer(services)('store', (it) => { it.effect.only('runs', () => Effect.void); });`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.layer(other)('nested', (it) => { it.effect.only('runs', () => Effect.void); }); });`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: "import * as Vitest from '@effect/vitest';\nVitest.layer(services)('store', (it) => { it.effect.only('runs', () => Effect.void); });",
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${layerImport}const withLayer = layer;`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}const withLayer = it.layer;`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}export { layer };`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const { effect } = it; });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const alias = it; });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const run = it.effect; });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { registerTests(it); });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.concurrent.only('runs', () => undefined); });`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.concurrent.skip('runs', () => undefined); });`,
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: `${layerImport}layer(services)('store', function () { registerTests(arguments); });`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.runIf(isLinux).only('runs', () => undefined); });`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.skipIf(isWindows).skip('runs', () => undefined); });`,
      errors: [{ messageId: 'skipped' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.extend({ port: 1 }).concurrent.only('runs', () => undefined); });`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { it.extend({ port: 1 }).runIf(isLinux).only('runs', () => undefined); });`,
      errors: [{ messageId: 'focused' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const supported = it.runIf(isLinux); });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const supported = it.skipIf(isWindows).concurrent; });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const withPort = it.extend({ port: 1 }); });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const withPort = it.override({ port: 1 }); });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const withPort = it.scoped({ port: 1 }); });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { registerTests(it.effect.runIf(isLinux)); });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const supported = () => it.runIf(isLinux); });`,
      errors: [{ messageId: 'indirectTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const mode = 'skip'; it.effect[mode]('runs', () => Effect.void); });`,
      errors: [{ messageId: 'computedTester' }],
    },
    {
      code: `${layerImport}layer(services)('store', (it) => { const supported = it[method](isLinux); });`,
      errors: [{ messageId: 'computedTester' }],
    },
    {
      code: "import * as Vitest from '@effect/vitest';\nconst { layer } = Vitest;",
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: "import * as Vitest from '@effect/vitest';\nconst { 'layer': withLayer } = Vitest;",
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}const { layer: withLayer } = it;`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}layer.call(undefined, services)('store', registerTests);`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: `${layerImport}it.layer.call(undefined, services)('store', registerTests);`,
      errors: [{ messageId: 'inlineLayer' }],
    },
    {
      code: "import * as Vitest from '@effect/vitest';\nVitest.layer.bind(undefined);",
      errors: [{ messageId: 'inlineLayer' }],
    },
  ],
});
