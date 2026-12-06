import { join } from 'node:path';

import type { Release } from '../src/sync/foundation.ts';
import { repositoryRoot } from './repositoryRoot.ts';

// A small release that differs from the package's own in every part, so a check that reads the
// wrong release fails. The synced rule fixtures hold what `stomme sync` writes for it.
export const fixtureRelease: Release = {
  foundation: join(repositoryRoot, 'packages/cli/tests/fixtures/foundation'),
  version: '1.2.3',
  packagePins: { '@sqve/stomme-ts-style': '1.2.3', '@sqve/mutation': '4.5.6' },
};
