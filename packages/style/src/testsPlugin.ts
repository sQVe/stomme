import type { Plugin } from '@oxlint/plugins';

import { noFocusedOrSkippedEffectTestsRule } from './rules/noFocusedOrSkippedEffectTests.ts';

const stommeTestsPlugin: Plugin = {
  meta: { name: 'stomme-tests' },
  rules: {
    'no-focused-or-skipped-effect-tests': noFocusedOrSkippedEffectTestsRule,
  },
};

export default stommeTestsPlugin;
