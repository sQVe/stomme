import { readFile, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { it } from 'vitest';

import { vitePlusSeenByPackage, writeFiles } from './consumer.ts';
import type { PackageTests } from './packageHarness.ts';
import { linesWith } from './packageHarness.ts';

const lines = (...text: string[]) => `${text.join('\n')}\n`;

// On GitHub Actions the linter also prints a run summary when it finds nothing.
const summaryPattern = /^(?:Found \d+ warnings? and \d+ errors?\.|Finished in .*)$/;

const diagnosticOutput = (output: string) =>
  output
    .split('\n')
    .filter((line) => line.trim() !== '' && !summaryPattern.test(line))
    .join('\n');

// These tests load the package's config, plugin, and presets, so they run under every runtime.
export const loadingTests: PackageTests = (context) => {
  it('runs the consumer copy of Vite Plus', async ({ expect }) => {
    const consumerVitePlus = await realpath(
      join(context.consumer.directory, 'node_modules/vite-plus'),
    );

    expect(await vitePlusSeenByPackage(context.consumer.directory)).toBe(consumerVitePlus);
  });

  it('enforces house rules only through the stomme-style command', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      {
        'style.ts': lines(
          '// See ADR 0012.',
          'export const MAX_RETRIES = 3;',
          'export interface requestOptions { request_id: string }',
          'export const cb = (): number => 1;',
          'export const caller = (): number => helper();',
          'const helper = (): number => 1;',
          'export const normalize = (name: string): string => {',
          '  const trimmed = name.trim(); // Keep with the declaration.',
          '  return trimmed;',
          '};',
          'export const width = 80, height = 24;',
          'export const read = (value: string): string => {',
          '  let result: string;',
          '  if ((result = value)) { return result; }',
          "  return '';",
          '};',
          '// eslint-disable-next-line no-console',
          "console.info('started');",
          'export type Payload = unknown;',
          "export const label = 'a' as string;",
        ),
        'fake.test.ts': lines("export const fakeLabel = 'a' as string;"),
        'view.tsx': lines(
          'export const MAIN_VIEW = (): unknown => <box />;',
          'export const NotView = (): number => 1;',
        ),
      },
      onTestFinished,
    );

    const ordinary = await context.consumer.ordinaryLint([folder]);
    const style = await context.consumer.styleLint([folder]);

    expect(ordinary.error).toBeUndefined();
    expect(diagnosticOutput(ordinary.stdout)).toBe('');
    expect(ordinary.status).toBe(0);
    expect(style.error).toBeUndefined();
    expect(style.status).toBe(1);

    for (const rule of [
      'stomme-style(naming-convention)',
      'stomme-style(no-abbreviations)',
      'stomme-style(helper-before-use)',
      'stomme-style(no-reference-comments)',
      'stomme-style(require-disable-reason)',
      'stomme-style(no-unknown-type-aliases)',
      'stomme-style(require-safety-comment-for-type-assertion)',
      'padding-line-between-statements',
      'one-var',
      'no-cond-assign',
    ]) {
      expect(ordinary.stdout).not.toContain(rule);
      expect(style.stdout).toContain(rule);
    }

    const namingDiagnostics = linesWith(style.stdout, 'view.tsx:')
      .filter((line) => line.includes('stomme-style(naming-convention)'))
      .map((line) => /"(\w+)"/.exec(line)?.[1]);

    expect(namingDiagnostics).toEqual(expect.arrayContaining(['MAIN_VIEW', 'NotView']));

    expect(linesWith(style.stdout, 'fake.test.ts:')).toEqual([]);
  });

  it('runs a local plugin of the consumer beside the house rules', async ({
    expect,
    onTestFinished,
  }) => {
    const project = join(context.consumer.directory, 'local');

    await writeFiles(project, {
      'package.json': JSON.stringify({ name: 'local', private: true, type: 'module' }),
      'tsconfig.json': JSON.stringify({ extends: '../tsconfig.json' }),
      'vite.config.ts': lines(
        "import { lint } from '@sqve/stomme-style';",
        "import { defineConfig } from 'vite-plus';",
        '',
        'export default defineConfig({',
        '  lint: {',
        '    extends: [lint],',
        "    jsPlugins: ['./localPlugin.js'],",
        "    rules: { 'local/no-forbidden-name': 'error' },",
        '  },',
        '});',
      ),
      'localPlugin.js': lines(
        'export default {',
        "  meta: { name: 'local' },",
        '  rules: {',
        "    'no-forbidden-name': {",
        "      meta: { type: 'problem', schema: [], messages: { forbidden: 'Rename this value.' } },",
        '      create(context) {',
        '        return {',
        '          Identifier(node) {',
        "            if (node.name === 'forbidden') {",
        "              context.report({ node, messageId: 'forbidden' });",
        '            }',
        '          },',
        '        };',
        '      },',
        '    },',
        '  },',
        '};',
      ),
      'cases/names.ts': lines('export const forbidden = 1;', 'export const MAX_RETRIES = 1;'),
    });

    onTestFinished(() => rm(project, { recursive: true, force: true }));

    const ordinary = await context.consumer.ordinaryLint(['cases'], project);
    const style = await context.consumer.styleLint(['cases'], project);

    expect(ordinary.error).toBeUndefined();
    expect(ordinary.status).toBe(1);
    expect(ordinary.stdout).toContain('local(no-forbidden-name)');
    expect(ordinary.stdout).not.toContain('stomme-style(');
    expect(style.error).toBeUndefined();
    expect(style.status).toBe(1);
    expect(style.stdout).toContain('local(no-forbidden-name)');
    expect(style.stdout).toContain('stomme-style(naming-convention)');
  });

  it('loads the house rules from the public plugin entry without the config', async ({
    expect,
    onTestFinished,
  }) => {
    const project = join(context.consumer.directory, 'pluginOnly');

    await writeFiles(project, {
      'package.json': JSON.stringify({ name: 'plugin-only', private: true, type: 'module' }),
      'tsconfig.json': JSON.stringify({ extends: '../tsconfig.json' }),
      'vite.config.ts': lines(
        "import { createRequire } from 'node:module';",
        '',
        "import { defineConfig } from 'vite-plus';",
        '',
        "const plugin = createRequire(import.meta.url).resolve('@sqve/stomme-style/plugin');",
        '',
        'export default defineConfig({',
        '  lint: {',
        "    jsPlugins: [{ name: 'stomme-style', specifier: plugin }],",
        "    rules: { 'stomme-style/naming-convention': 'error' },",
        '  },',
        '});',
      ),
      'cases/names.ts': lines('export const MAX_RETRIES = 1;'),
    });

    onTestFinished(() => rm(project, { recursive: true, force: true }));

    const result = await context.consumer.ordinaryLint(['cases'], project);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('stomme-style(naming-convention)');
  });

  it('checks imports against the module table and the roles with and without house rules', async ({
    expect,
    onTestFinished,
  }) => {
    const project = join(context.consumer.directory, 'modules');

    await writeFiles(project, {
      'package.json': JSON.stringify({ name: 'modules', private: true, type: 'module' }),
      'tsconfig.json': JSON.stringify({ extends: '../tsconfig.json' }),
      'vite.config.ts': lines(
        "import { lint } from '@sqve/stomme-style';",
        "import { defineConfig } from 'vite-plus';",
        '',
        'export default defineConfig({ lint });',
      ),
      'stomme.toml': lines(
        'schema = 1',
        '',
        '[modules.alpha]',
        'path = "src/alpha.ts"',
        '',
        '[modules.beta]',
        'path = "src/beta.ts"',
        '',
        '[modules.cli]',
        'path = "src/cli"',
        'open = true',
        '',
        '[modules.core]',
        'path = "src/core"',
        'open = true',
        'imports = ["cli"]',
        '',
        '[roles]',
        'cli = "src/cli"',
        'core = "src/core"',
      ),
      'src/alpha.ts': lines("import { beta } from './beta.ts';", '', 'export const alpha = beta;'),
      'src/beta.ts': lines('export const beta = 1;'),
      'src/cli/main.ts': lines('export const main = 1;'),
      'src/core/run.ts': lines(
        "import { main } from '../cli/main.ts';",
        '',
        'export const run = main;',
      ),
    });

    onTestFinished(() => rm(project, { recursive: true, force: true }));

    const ordinary = await context.consumer.ordinaryLint(['src'], project);
    const style = await context.consumer.styleLint(['src'], project);

    for (const result of [ordinary, style]) {
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(linesWith(result.stdout, 'stomme-imports(module-boundaries)')).toHaveLength(1);
      expect(linesWith(result.stdout, 'stomme-imports(role-imports)')).toHaveLength(1);
    }
  });

  it('loads the React and Vitest presets through extends', async ({ expect, onTestFinished }) => {
    const files = {
      'hooks.tsx': lines(
        "import { useState } from 'react';",
        '',
        'export const Counter = (shown: boolean): unknown => {',
        '  if (shown) {',
        '    useState(0);',
        '  }',
        '',
        '  return null;',
        '};',
      ),
      'focused.test.ts': lines(
        "import { expect, it } from 'vitest';",
        '',
        "it.only('runs', () => {",
        '  expect(1).toBe(1);',
        '});',
      ),
      'skipped.test.ts': lines(
        "import { expect, it } from 'vitest';",
        '',
        "it.skip('skips', () => {",
        '  expect(1).toBe(1);',
        '});',
      ),
      'mocked.test.ts': lines("import { vi } from 'vitest';", '', "vi.mock('./hooks.tsx');"),
    };

    const { folder } = await context.caseFolder(files, onTestFinished, 'presets');
    const presets = join(context.consumer.directory, 'presets');
    const withPresets = await context.consumer.styleLint([folder], presets);
    const base = await context.caseFolder(files, onTestFinished);
    const withoutPresets = await context.consumer.styleLint([base.folder]);

    expect(withPresets.stdout).toContain('(rules-of-hooks)');
    expect(withPresets.stdout).toContain('(no-focused-tests)');
    expect(withPresets.stdout).toContain('(no-disabled-tests)');
    expect(withPresets.stdout).toContain('(prefer-import-in-mock)');

    // A pin set to 'warn' still prints its rule, so each ban must report as an error.
    for (const rule of ['vitest(no-focused-tests)', 'vitest(no-disabled-tests)']) {
      expect(linesWith(withPresets.stdout, rule)).toEqual([
        expect.stringContaining(`: error ${rule}`),
      ]);
    }

    expect(withoutPresets.stdout).not.toContain('rules-of-hooks');
    expect(withoutPresets.stdout).not.toContain('no-focused-tests');
    expect(withoutPresets.stdout).not.toContain('no-disabled-tests');
    expect(withoutPresets.stdout).not.toContain('prefer-import-in-mock');
  });

  it('treats Effect tests as test blocks and bans their focused and skipped forms', async ({
    expect,
    onTestFinished,
  }) => {
    // The consumer does not install `@effect/vitest`, so a declaration types its `it`.
    const files = {
      'effectVitest.d.ts': lines(
        "declare module '@effect/vitest' {",
        '  type Body = (...values: unknown[]) => unknown;',
        '  type Test = (name: string, body: Body) => void;',
        '  type Tester = Test & {',
        '    only: Test;',
        '    skip: Test;',
        '    fails: Test;',
        '    runIf: (condition: boolean) => Test;',
        '    skipIf: (condition: boolean) => Test;',
        '    prop: (name: string, values: unknown[], body: Body) => void;',
        '    each: (cases: unknown[]) => Test;',
        '  };',
        '  export const it: { effect: Tester; live: Tester };',
        '  export const expect: (value: unknown) => { toBe: (expected: unknown) => void };',
        '}',
      ),
      'effect.test.ts': lines(
        "import { expect, it } from '@effect/vitest';",
        '',
        "it.effect('runs', () => {",
        '  expect(1).toBe(1);',
        '});',
        '',
        "it.live('runs live', () => {",
        '  expect(2).toBe(2);',
        '});',
        '',
        "it.effect.fails('fails', () => {",
        '  expect(1).toBe(2);',
        '});',
        '',
        "it.effect.runIf(true)('runs when asked', () => {",
        '  expect(3).toBe(3);',
        '});',
        '',
        "it.live.skipIf(false)('runs unless skipped', () => {",
        '  expect(4).toBe(4);',
        '});',
        '',
        "it.effect.prop('holds', [], () => {",
        '  expect(5).toBe(5);',
        '});',
        '',
        "it.live.each([6])('runs %s', (value) => {",
        '  expect(value).toBe(6);',
        '});',
      ),
      'focused.test.ts': lines(
        "import { expect, it } from '@effect/vitest';",
        '',
        "it.effect.only('runs', () => {",
        '  expect(1).toBe(1);',
        '});',
        '',
        "it.live.skip('skips', () => {",
        '  expect(1).toBe(1);',
        '});',
      ),
      'standalone.test.ts': lines(
        "import { expect } from '@effect/vitest';",
        '',
        'expect(1).toBe(1);',
      ),
    };

    const { folder } = await context.caseFolder(files, onTestFinished, 'presets');
    const presets = join(context.consumer.directory, 'presets');
    // Editors run only the ordinary rules, so the ban must hold without the house rules.
    const run = (file: string) => context.consumer.ordinaryLint([join(folder, file)], presets);
    const effect = await run('effect.test.ts');
    const focused = await run('focused.test.ts');
    const standalone = await run('standalone.test.ts');

    expect(diagnosticOutput(effect.stdout)).toBe('');
    expect(effect.status).toBe(0);

    expect(linesWith(focused.stdout, 'no-focused-or-skipped-effect-tests')).toEqual([
      expect.stringContaining(':3:1: error stomme-tests(no-focused-or-skipped-effect-tests)'),
      expect.stringContaining(':7:1: error stomme-tests(no-focused-or-skipped-effect-tests)'),
    ]);

    expect(standalone.stdout).toContain('error vitest(no-standalone-expect)');
  });

  it('lints JSX without a React import under the React preset', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      { 'label.tsx': lines('export const Label = (): unknown => <span>label</span>;') },
      onTestFinished,
      'react',
    );

    const project = join(context.consumer.directory, 'react');
    const result = await context.consumer.styleLint([folder], project);

    expect(result.error).toBeUndefined();
    expect(diagnosticOutput(result.stdout)).toBe('');
    expect(result.status).toBe(0);
  });

  it('allows Effect UI names and view chains under the Effect UI preset only', async ({
    expect,
    onTestFinished,
  }) => {
    // Type-aware rules need typed `effect` and `effect/ui/html` imports, and the consumer installs
    // neither. Every file is linted but `effect.d.ts`.
    const files = {
      'effect.d.ts': lines(
        "declare module 'effect' {",
        '  export const Schema: { Struct: (fields: object) => object; Number: object };',
        '}',
        '',
        "declare module 'effect/ui/html' {",
        '  export interface ComponentValue { pipe: (step: object) => object }',
        '  export interface Definition { make: (parts: object) => ComponentValue }',
        '  export const Html: { component: (definition: object) => ComponentValue & Definition };',
        '  export const Component: { provide: (layers: object) => object };',
        '  export interface Element {',
        '    class: (name: string) => Element;',
        '    onMount: (mount: string) => Element;',
        '  }',
        '  export interface Builder {',
        '    main: (...children: Element[]) => Element;',
        '    h1: (text: string) => Element;',
        '    div: Element;',
        '  }',
        '}',
      ),
      'view.ts': lines(
        "import type { Builder, Element } from 'effect/ui/html';",
        '',
        'export const render = (h: Builder): Element =>',
        "  h.main(h.h1('Bench'), h.div.class('board').onMount('measure'));",
      ),
      'model.ts': lines(
        "import { Component, Html } from 'effect/ui/html';",
        "import { Schema } from 'effect';",
        '',
        'export const Model = Schema.Struct({ count: Schema.Number });',
        '',
        'export const CounterNoDeps = Html.component({ model: Model });',
        '',
        'export const Counter = CounterNoDeps.pipe(Component.provide({}));',
      ),
      'definition.ts': lines(
        "import { Html } from 'effect/ui/html';",
        '',
        "export const TimerDefinition = Html.component({ name: 'Timer' });",
      ),
      'made.ts': lines(
        "import { TimerDefinition } from './definition.ts';",
        '',
        'export const TimerNoDeps = TimerDefinition.make({});',
      ),
      'constant.ts': lines('export const MaxItems = 3;'),
      'chain.ts': lines(
        'export const joined = (names: string[]): string =>',
        "  String(names.filter((name) => name !== '').map((name) => name.trim()));",
      ),
    };

    const { folder } = await context.caseFolder(files, onTestFinished, 'effect-ui');
    const project = join(context.consumer.directory, 'effect-ui');

    const withPreset = await context.consumer.styleLint(
      ['model.ts', 'view.ts', 'definition.ts', 'made.ts'].map((file) => join(folder, file)),
      project,
    );

    const constant = await context.consumer.styleLint([join(folder, 'constant.ts')], project);
    const chain = await context.consumer.styleLint([join(folder, 'chain.ts')], project);

    const { folder: baseFolder } = await context.caseFolder(files, onTestFinished);

    const withoutPreset = await context.consumer.styleLint([
      join(baseFolder, 'model.ts'),
      join(baseFolder, 'view.ts'),
    ]);

    expect(withPreset.error).toBeUndefined();
    expect(diagnosticOutput(withPreset.stdout)).toBe('');
    expect(withPreset.status).toBe(0);
    expect(constant.stdout).toContain('naming-convention');
    expect(chain.stdout).toContain('no-unnamed-arguments');
    expect(withoutPreset.stdout).toContain('naming-convention');
    expect(withoutPreset.stdout).toContain('no-unnamed-arguments');
  });
};

// These tests check lint and fix results, which do not depend on the runtime that loads the package.
export const behaviorTests: PackageTests = (context) => {
  it('rejects lint warnings', async ({ expect, onTestFinished }) => {
    const { folder } = await context.caseFolder(
      { 'warning.ts': "console.log('warning fixture');\n" },
      onTestFinished,
    );

    const result = await context.consumer.styleLint([folder]);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('eslint(no-console)');
  });

  it('lints only the paths it is given', async ({ expect, onTestFinished }) => {
    const { folder } = await context.caseFolder(
      {
        'clean.ts': 'export const retries = 3;\n',
        'dirty.ts': 'export const MAX_RETRIES = 3;\n',
      },
      onTestFinished,
    );

    const clean = await context.consumer.styleLint([`${folder}/clean.ts`]);
    const whole = await context.consumer.styleLint([folder]);

    expect(clean.status).toBe(0);
    expect(whole.status).toBe(1);

    expect(linesWith(whole.stdout, 'naming-convention')).toEqual([
      expect.stringContaining('dirty.ts:'),
    ]);
  });

  it('fixes house spacing, repeats the fix unchanged, and formats after a failed fix', async ({
    expect,
    onTestFinished,
  }) => {
    const { directory, folder } = await context.caseFolder(
      {
        'spacing.ts': lines(
          'export const normalize = (name: string): string => {',
          '  const trimmed = name.trim(); // Keep with the declaration.',
          '  // Keep with the guard.',
          '  if (!trimmed) {',
          "    return 'unknown';",
          '  }',
          '  return trimmed;',
          '};',
          'export const width = 80, height = 24;',
        ),
        'manual.ts':
          'export const MAX_RETRIES=3;\nexport const caller=():number=>helper();\nconst helper=():number=>1;\n',
      },
      onTestFinished,
    );

    const spacing = join(directory, 'spacing.ts');
    const fix = await context.consumer.styleLint(['--fix', `${folder}/spacing.ts`]);

    expect(fix.error).toBeUndefined();
    expect(fix.stdout + fix.stderr).not.toMatch(/\berror\b/);
    expect(fix.status).toBe(0);

    expect(await readFile(spacing, 'utf8')).toBe(
      lines(
        'export const normalize = (name: string): string => {',
        '  const trimmed = name.trim(); // Keep with the declaration.',
        '',
        '  // Keep with the guard.',
        '  if (!trimmed) {',
        "    return 'unknown';",
        '  }',
        '',
        '  return trimmed;',
        '};',
        '',
        'export const width = 80;',
        'export const height = 24;',
      ),
    );

    const fixed = await readFile(spacing, 'utf8');
    const repeated = await context.consumer.styleLint(['--fix', `${folder}/spacing.ts`]);

    expect(repeated.status).toBe(0);
    expect(await readFile(spacing, 'utf8')).toBe(fixed);

    const manual = await context.consumer.styleLint(['--fix', `${folder}/manual.ts`]);

    expect(manual.error).toBeUndefined();
    expect(manual.status).toBe(1);

    expect(await readFile(join(directory, 'manual.ts'), 'utf8')).toBe(
      lines(
        'export const MAX_RETRIES = 3;',
        'export const caller = (): number => helper();',
        'const helper = (): number => 1;',
      ),
    );
  });

  it('treats --fix after a path as a path and leaves the file unchanged', async ({
    expect,
    onTestFinished,
  }) => {
    const { directory, folder } = await context.caseFolder(
      { 'sample.ts': lines('let value = 1;', 'export { value };') },
      onTestFinished,
    );

    const result = await context.consumer.styleLint([`${folder}/sample.ts`, '--fix']);

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);

    expect(await readFile(join(directory, 'sample.ts'), 'utf8')).toBe(
      lines('let value = 1;', 'export { value };'),
    );
  });

  it('pads loop exits and multiline statements in a form the formatter keeps', async ({
    expect,
    onTestFinished,
  }) => {
    const { directory, folder } = await context.caseFolder(
      {
        'multiline.ts': lines(
          'export const limit = 9;',
          'export const options = {',
          '  limit,',
          '};',
          '',
          'export const collect = (values: number[]): number[] => {',
          '  const collected: number[] = [];',
          '',
          '  for (const value of values) {',
          '    if (value < 0) {',
          '      collected.push(0);',
          '      continue;',
          '    }',
          '',
          '    if (value > limit) {',
          '      collected.push(limit);',
          '      break;',
          '    }',
          '',
          '    collected.push(value);',
          '  }',
          '',
          '  collected.sort((left, right) => left - right);',
          '  Object.assign(collected, {',
          '    total: collected.length,',
          '  });',
          '  collected.reverse();',
          '',
          '  return collected;',
          '};',
        ),
      },
      onTestFinished,
    );

    const check = await context.consumer.styleLint([folder]);

    expect(check.status).toBe(1);
    expect(linesWith(check.stdout, 'padding-line-between-statements')).toHaveLength(5);

    const fix = await context.consumer.styleLint(['--fix', folder]);

    expect(fix.status).toBe(0);

    expect(await readFile(join(directory, 'multiline.ts'), 'utf8')).toBe(
      lines(
        'export const limit = 9;',
        '',
        'export const options = {',
        '  limit,',
        '};',
        '',
        'export const collect = (values: number[]): number[] => {',
        '  const collected: number[] = [];',
        '',
        '  for (const value of values) {',
        '    if (value < 0) {',
        '      collected.push(0);',
        '',
        '      continue;',
        '    }',
        '',
        '    if (value > limit) {',
        '      collected.push(limit);',
        '',
        '      break;',
        '    }',
        '',
        '    collected.push(value);',
        '  }',
        '',
        '  collected.sort((left, right) => left - right);',
        '',
        '  Object.assign(collected, {',
        '    total: collected.length,',
        '  });',
        '',
        '  collected.reverse();',
        '',
        '  return collected;',
        '};',
      ),
    );

    expect((await context.consumer.styleLint([folder])).status).toBe(0);
  });

  it('passes a long function, a long file, and five parameters', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      {
        'large.ts': lines(
          'export const sum = (first: number, second: number, third: number, fourth: number, fifth: number): number => first + second + third + fourth + fifth;',
          '',
          'export const longFunction = (values: number[]): void => {',
          ...Array.from({ length: 61 }, () => '  values.push(values.length);'),
          '};',
          '',
          ...Array.from({ length: 501 }, (_, index) => `export const value${index} = ${index};`),
        ),
      },
      onTestFinished,
    );

    const result = await context.consumer.styleLint([folder]);

    expect(diagnosticOutput(result.stdout)).toBe('');
    expect(result.status).toBe(0);
  });

  it('accepts an error class built by a curried factory such as Schema.TaggedError', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      {
        'missingFile.ts': lines(
          'type ErrorClass = new (fields: { readonly path: string }) => Error;',
          '',
          'const schema = {',
          '  TaggedError: () => (tag: string): ErrorClass =>',
          '    class extends Error {',
          '      constructor(fields: { readonly path: string }) {',
          "        super([tag, fields.path].join(': '));",
          '      }',
          '    },',
          '};',
          '',
          "export class MissingFile extends schema.TaggedError()('MissingFile') {}",
        ),
      },
      onTestFinished,
    );

    const result = await context.consumer.styleLint([folder]);

    expect(diagnosticOutput(result.stdout)).toBe('');
    expect(result.status).toBe(0);
  });

  it('accepts a type assertion that a reasoned disable comment covers', async ({
    expect,
    onTestFinished,
  }) => {
    const { folder } = await context.caseFolder(
      {
        'paneId.ts': lines(
          "export type PaneId = string & { readonly brand: 'PaneId' };",
          '',
          '// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The brand exists only in the type.',
          `export const paneId = (number: number): PaneId => \`pane-\${number}\` as PaneId;`,
        ),
      },
      onTestFinished,
    );

    const result = await context.consumer.styleLint([folder]);

    expect(diagnosticOutput(result.stdout)).toBe('');
    expect(result.status).toBe(0);
  });

  it('does not load another case folder into its type-aware run', async ({
    expect,
    onTestFinished,
  }) => {
    const declaration = 'declare const gate: string;\n';
    const use = 'export const check = (): boolean => gate !== null;\n';

    const together = await context.caseFolder(
      { 'globals.d.ts': declaration, 'use.ts': use },
      onTestFinished,
    );

    const alone = await context.caseFolder({ 'use.ts': use }, onTestFinished);

    const withSibling = await context.consumer.styleLint([alone.folder]);
    const withOwn = await context.consumer.styleLint([together.folder]);

    expect(diagnosticOutput(withSibling.stdout)).toBe('');
    expect(withSibling.status).toBe(0);
    // The same declaration in the run's own folder still resolves, so the run was type-aware.
    expect(withOwn.stdout).toContain('typescript(no-unnecessary-condition)');
    expect(withOwn.status).toBe(1);
  });

  it('type-checks consumer code against the declarations without skipping libraries', async ({
    expect,
    onTestFinished,
  }) => {
    const compilerOptions = {
      strict: true,
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      target: 'ES2024',
      lib: ['ES2024'],
      noEmit: true,
      skipLibCheck: false,
      types: [],
    };

    const { folder } = await context.caseFolder(
      {
        'usage.ts': lines(
          "import { format, lint, react, vitest } from '@sqve/stomme-style';",
          "import plugin from '@sqve/stomme-style/plugin';",
          "import type { OxlintConfig } from 'vite-plus/lint';",
          '',
          'export const configs: OxlintConfig[] = [lint, react, vitest];',
          'export const printWidth: number | undefined = format.printWidth;',
          'export const ruleNames: string[] = Object.keys(plugin.rules);',
        ),
        'misuse.ts': lines(
          "import { lint } from '@sqve/stomme-style';",
          '',
          'export const wrong: number = lint;',
        ),
        'tsconfig.usage.json': JSON.stringify({ compilerOptions, files: ['usage.ts'] }),
        'tsconfig.misuse.json': JSON.stringify({ compilerOptions, files: ['misuse.ts'] }),
      },
      onTestFinished,
    );

    const usage = await context.consumer.typecheck(join(folder, 'tsconfig.usage.json'));
    const misuse = await context.consumer.typecheck(join(folder, 'tsconfig.misuse.json'));

    expect(usage.error).toBeUndefined();
    expect(usage.stdout).toBe('');
    expect(usage.status).toBe(0);
    // A failing misuse proves the declarations resolved to real types, not `any`.
    expect(misuse.status).not.toBe(0);
    expect(misuse.stdout).toContain("Type 'OxlintConfig' is not assignable to type 'number'");
  });

  it('reports each always-on rule added by this package', async ({ expect, onTestFinished }) => {
    const fixtures: Record<string, [rule: string, source: string]> = {
      'arrayCallbackReturn.ts': [
        'eslint(array-callback-return)',
        "export const lengths = ['a'].map((value) => { if (value) { return value.length; } });",
      ],
      'uselessAssignment.ts': [
        'eslint(no-useless-assignment)',
        'export const pick = (): number => { let value = 1; value = 2; return value; };',
      ],
      'var.ts': ['eslint(no-var)', 'export var count = 1;'],
      'returnAssign.ts': [
        'eslint(no-return-assign)',
        'let total = 0;\nexport const add = (value: number): number => { return total += value; };',
      ],
      'multiAssign.ts': [
        'eslint(no-multi-assign)',
        'let first = 0;\nlet second = 0;\nfirst = second = 1;\nexport { first, second };',
      ],
      'sequences.ts': [
        'eslint(no-sequences)',
        'let first = 0;\nlet second = 0;\nfirst++, second++;\nexport { first, second };',
      ],
      'loopFunction.ts': [
        'eslint(no-loop-func)',
        'export const callbacks: (() => number)[] = [];\nlet index = 0;\nwhile (index < callbacks.length) { callbacks.push(() => index); index++; }',
      ],
      'executorReturn.ts': [
        'eslint(no-promise-executor-return)',
        'export const wait = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));',
      ],
      'fallthrough.ts': [
        'eslint(no-fallthrough)',
        "export const label = (value: number): string => { let text = ''; switch (value) { case 0: text = 'zero'; case 1: text = 'one'; break; default: text = 'other'; } return text; };",
      ],
      'unboundMethod.ts': [
        'typescript(unbound-method)',
        'class Counter { count = 0; increment(): void { this.count++; } }\nexport const increment = new Counter().increment;',
      ],
      'enumComparison.ts': [
        'typescript(no-unsafe-enum-comparison)',
        "enum Color { Red = 'red' }\nexport const isRed = (value: string): boolean => value === Color.Red;",
      ],
      'alwaysReturn.ts': [
        'promise(always-return)',
        'export const loaded = Promise.resolve(1).then((value) => { console.info(value); }).then(() => 1);',
      ],
      'catchOrReturn.ts': [
        'promise(catch-or-return)',
        'Promise.resolve(1).then((value) => value);',
      ],
      'returnWrap.ts': [
        'promise(no-return-wrap)',
        'export const wrapped = Promise.resolve(1).then((value) => Promise.resolve(value));',
      ],
      'unusedDirective.ts': [
        'Unused eslint-disable directive',
        '// eslint-disable-next-line no-console -- Prints nothing.\nexport const quiet = 1;',
      ],
      'magicNumber.ts': [
        'eslint(no-magic-numbers)',
        'export const delay = (seconds: number): number => seconds * 1000;',
      ],
      'boundaryTypes.ts': [
        'typescript(explicit-module-boundary-types)',
        'export const twice = (value: number) => value + value;',
      ],
      'voidPromise.ts': [
        'typescript(no-floating-promises)',
        "export const start = (): void => { void Promise.reject(new Error('stopped')); };",
      ],
      'methodSignature.ts': [
        'typescript(method-signature-style)',
        'export interface Store { read(): string }',
      ],
      'extraneousClass.ts': [
        'typescript(no-extraneous-class)',
        'export class Paths { static readonly root = "/"; }',
      ],
      'lengthCheck.ts': [
        'unicorn(explicit-length-check)',
        'export const isEmpty = (items: string[]): boolean => !items.length;',
      ],
    };

    const fixtureEntries: [string, string][] = Object.entries(fixtures).map(
      ([name, [, source]]) => [name, `${source}\n`],
    );

    const files = Object.fromEntries(fixtureEntries);

    const { folder } = await context.caseFolder(files, onTestFinished);
    const result = await context.consumer.styleLint([folder]);

    expect(result.status).toBe(1);

    for (const [name, [rule]] of Object.entries(fixtures)) {
      const diagnostics = linesWith(result.stdout, `${name}:`);

      expect(diagnostics, name).toEqual(expect.arrayContaining([expect.stringContaining(rule)]));
    }
  });
};
