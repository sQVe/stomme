import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { OxlintConfig } from 'vite-plus/lint';

import { effectTesters } from './effectTesters.ts';
import { testFiles } from './testFiles.ts';

export const react: OxlintConfig = {
  plugins: ['react'],
  rules: {
    'react/react-in-jsx-scope': 'off',
    'react/rules-of-hooks': 'error',
    'react/exhaustive-deps': 'error',
  },
};

// The plugin sits beside this module: `.ts` in this repository and `.js` in the published package.
const stommeTestsPlugin = fileURLToPath(
  new URL(`./testsPlugin${extname(import.meta.url)}`, import.meta.url),
);

// `@effect/vitest` runs a test body as an Effect through `it.effect` and `it.live`. The Vitest
// rules see neither as a test block, so `stomme-tests` bans their focused and skipped forms.
const effectTestBlocks = effectTesters.flatMap((tester) =>
  ['', '.each', '.fails', '.prop', '.runIf', '.skipIf'].map(
    (modifier) => `it.${tester}${modifier}`,
  ),
);

export const vitest: OxlintConfig = {
  plugins: ['vitest'],
  jsPlugins: [{ name: 'stomme-tests', specifier: stommeTestsPlugin }],
  rules: {
    'vitest/no-disabled-tests': 'error',
    'vitest/no-focused-tests': 'error',
    'vitest/prefer-import-in-mock': 'error',
    'vitest/no-standalone-expect': ['error', { additionalTestBlockFunctions: effectTestBlocks }],
    'stomme-tests/no-focused-or-skipped-effect-tests': 'error',
  },
  overrides: [
    {
      files: testFiles,
      rules: {
        // Vitest prints a second argument with the failure, such as the fix for a failed check.
        'vitest/valid-expect': ['error', { maxArgs: 2 }],
      },
    },
  ],
};

// Effect UI names components, mounts, and schemas in PascalCase, and builds each from a call. A
// view nests the chains of its builder `h`, and the kit chains that wrap an `h` element, as the tree
// it renders.
export const createEffectUiPreset = (houseStyleEnabled: boolean): OxlintConfig => ({
  rules: houseStyleEnabled
    ? {
        'stomme-style/naming-convention': [
          'error',
          { pascalCaseCallModules: ['effect'], pascalCaseMethods: ['pipe', 'make'] },
        ],
        'stomme-style/no-unnamed-arguments': ['error', { chainRoots: ['h'] }],
      }
    : {},
});
