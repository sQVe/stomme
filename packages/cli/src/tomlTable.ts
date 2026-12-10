import { Schema } from 'effect';

// Both TOML readers reserve a null prototype for tables.
export const tomlTable = Schema.Unknown.check(
  Schema.makeFilter(
    (value) => typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === null,
    { expected: 'a TOML table' },
  ),
);
