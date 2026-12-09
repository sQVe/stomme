import type { OxlintConfig } from 'vite-plus/lint';
import { describe, expect, it } from 'vitest';

import { createLintConfig } from './lintConfig.ts';

const pluginNames = (plugins: OxlintConfig['jsPlugins']): string[] => {
  if (plugins === undefined || plugins === null) {
    return [];
  }

  const names: string[] = [];

  for (const plugin of plugins) {
    if (typeof plugin === 'string') {
      continue;
    }

    names.push(plugin.name);
  }

  return names;
};

describe('createLintConfig', () => {
  it('adds house rules only when the caller enables them', () => {
    const ordinaryConfig = createLintConfig(false);
    const houseConfig = createLintConfig(true);
    const ordinaryPluginNames = pluginNames(ordinaryConfig.jsPlugins);
    const housePluginNames = pluginNames(houseConfig.jsPlugins);

    expect(ordinaryPluginNames).not.toContain('stomme-style');
    expect(housePluginNames).toContain('stomme-style');
  });
});
