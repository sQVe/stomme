import { env } from 'node:process';

import { createLintConfig } from './lintConfig.ts';
import { createEffectUiPreset, react, vitest } from './presets.ts';
import { isHouseStyleEnabled } from './styleEnabled.ts';

// This package entry point snapshots the switch before building its exported configuration.
const houseStyleEnabled = isHouseStyleEnabled(env.STOMME_STYLE);

export { format } from './formatConfig.ts';
export const lint = createLintConfig(houseStyleEnabled);
export const effectUi = createEffectUiPreset(houseStyleEnabled);
export { react, vitest };
