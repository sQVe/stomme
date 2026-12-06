import type { OxlintConfig } from 'vite-plus/lint';

import { effectTesters } from './effectTesters.ts';
import { styleEnabled } from './styleEnabled.ts';
import { testFiles } from './testFiles.ts';

export const react: OxlintConfig = {
  plugins: ['react'],
  rules: {
    'react/react-in-jsx-scope': 'off',
    'react/rules-of-hooks': 'error',
    'react/exhaustive-deps': 'error',
  },
};

// `@effect/vitest` runs a test body as an Effect through `it.effect` and `it.live`. The Vitest
// rules see neither as a test block, so the house rule bans their focused and skipped forms.
const effectTestBlocks = effectTesters.flatMap((tester) =>
  ['', '.each', '.fails', '.prop', '.runIf', '.skipIf'].map(
    (modifier) => `it.${tester}${modifier}`,
  ),
);

export const vitest: OxlintConfig = {
  plugins: ['vitest'],
  rules: {
    'vitest/no-disabled-tests': 'error',
    'vitest/no-focused-tests': 'error',
    'vitest/prefer-import-in-mock': 'error',
    'vitest/no-standalone-expect': ['error', { additionalTestBlockFunctions: effectTestBlocks }],
    ...(styleEnabled ? { 'stomme-style/no-focused-or-skipped-effect-tests': 'error' } : {}),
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
export const effectUi: OxlintConfig = {
  rules: styleEnabled
    ? {
        'stomme-style/naming-convention': [
          'error',
          { pascalCaseCallModules: ['effect'], pascalCaseMethods: ['pipe'] },
        ],
        'stomme-style/no-unnamed-arguments': ['error', { chainRoots: ['h'] }],
      }
    : {},
};
