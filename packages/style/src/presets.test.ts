import { describe, expect, it } from 'vitest';

import { createEffectUiPreset } from './presets.ts';

describe('createEffectUiPreset', () => {
  it('adds house rules only when the caller enables them', () => {
    const ordinaryPreset = createEffectUiPreset(false);
    const housePreset = createEffectUiPreset(true);

    expect(ordinaryPreset.rules).toEqual({});
    expect(housePreset.rules).toHaveProperty('stomme-style/naming-convention');
  });
});
