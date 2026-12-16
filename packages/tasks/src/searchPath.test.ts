import { expect, it } from '@effect/vitest';
import { ConfigProvider, Effect } from 'effect';

import { searchPath } from './searchPath.ts';

it.effect('searchPath reads the configured environment provider', () =>
  Effect.gen(function* () {
    const path = yield* searchPath;

    expect(path).toBe('/project/bin');
  }).pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({ PATH: '/project/bin' }),
    ),
  ),
);
