import type { OxlintConfig } from 'vite-plus/lint';

import { styleEnabled } from './shared/styleEnabled.ts';
import { testFiles } from './shared/testFiles.ts';

export const react: OxlintConfig = {
  plugins: ['react'],
  rules: {
    'react/react-in-jsx-scope': 'off',
    'react/rules-of-hooks': 'error',
    'react/exhaustive-deps': 'error',
  },
};

export const vitest: OxlintConfig = {
  plugins: ['vitest'],
  rules: {
    'vitest/no-disabled-tests': 'error',
    'vitest/no-focused-tests': 'error',
    'vitest/prefer-import-in-mock': 'error',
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
