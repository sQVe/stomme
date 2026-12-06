import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { checkAdrs, hasAdrIndex } from '../src/adr/adr.ts';
import { checkProject } from '../src/checkProject.ts';
import { repositoryRoot } from './repositoryRoot.ts';

it.effect('stomme passes its own check', () =>
  Effect.gen(function* () {
    const problems = yield* checkProject(repositoryRoot);

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('the shared ADRs keep the ADR rules', () =>
  Effect.gen(function* () {
    const foundation = join(repositoryRoot, 'foundation');
    const indexed = yield* hasAdrIndex(foundation, 'shared/adr');

    expect(indexed).toBe(true);

    const problems = yield* checkAdrs(foundation, 'shared/adr');

    expect(problems).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);
