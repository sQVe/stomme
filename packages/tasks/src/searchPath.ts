import { Config, Effect } from 'effect';

export const searchPath = Config.String('PATH').pipe(
  Config.withDefault('/usr/bin:/bin'),
  Effect.orDie,
);
