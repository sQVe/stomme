import { describe, expect, it } from 'vitest';

import { isHouseStyleEnabled } from './styleEnabled.ts';

describe('isHouseStyleEnabled', () => {
  it.each([
    ['1', true],
    ['0', false],
    [undefined, false],
  ])('returns %s for the environment value', (environmentValue, expected) => {
    expect(isHouseStyleEnabled(environmentValue)).toBe(expected);
  });
});
