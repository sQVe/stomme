import type { Plugin } from '@oxlint/plugins';

import { moduleBoundariesRule } from './rules/moduleBoundaries.ts';
import { roleImportsRule } from './rules/roleImports.ts';

const stommeImportsPlugin: Plugin = {
  meta: { name: 'stomme-imports' },
  rules: {
    'module-boundaries': moduleBoundariesRule,
    'role-imports': roleImportsRule,
  },
};

export default stommeImportsPlugin;
