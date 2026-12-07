import { Schema } from 'effect';

// smol-toml gives tables a null prototype and represents dates as class instances.
export const tomlTable = Schema.Unknown.check(
  Schema.makeFilter(
    (value) => typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === null,
    { expected: 'a TOML table' },
  ),
);
