import { fileURLToPath } from 'node:url';

import type { Config } from 'stylelint';

const config: Config = {
  // Resolved from this package, so a strict package tree finds it from any project.
  extends: [fileURLToPath(import.meta.resolve('stylelint-config-standard'))],
  reportNeedlessDisables: true,
  reportDescriptionlessDisables: true,
  rules: {
    'import-notation': 'string',
    'max-nesting-depth': 1,
    // Projects choose class names, hex length, and how to group tokens.
    'color-hex-length': null,
    'custom-property-empty-line-before': null,
    'selector-class-pattern': null,
  },
};

export default config;
