import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';

import { checkAdrs, hasAdrIndex } from '../src/adr/adr.ts';
import { checkProject } from '../src/checkProject.ts';
import { layers } from '../src/layer.ts';
import { roles } from '../src/role.ts';
import { readFoundation, readRelease } from '../src/sync/foundation.ts';
import { renderOcrRules } from '../src/sync/ocrRules.ts';
import { readProjectRules } from '../src/sync/projectRulesFile.ts';
import { repositoryRoot } from './repositoryRoot.ts';

it.effect('stomme passes its own check', () =>
  Effect.gen(function* () {
    const ownCheck = readRelease.pipe(
      Effect.flatMap((release) => checkProject(repositoryRoot, release)),
    );

    const problems = yield* ownCheck;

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

it.effect('stomme sync can read the OCR rules of stomme itself', () =>
  Effect.gen(function* () {
    const rules = yield* readProjectRules(repositoryRoot);

    expect(rules?.rules.length ?? 0).toBeGreaterThan(0);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'the foundation gives every role a clause and quotes the guides in the OCR rule text',
  () =>
    Effect.gen(function* () {
      const everyRole = Object.fromEntries(roles.map((role) => [role, `packages/${role}`]));

      const files = yield* Effect.map(
        readFoundation(join(repositoryRoot, 'foundation')),
        (foundation) => renderOcrRules(foundation, { layers, roles: everyRole }, undefined),
      );

      const text = files.find((file) => file.key === 'ocr-rules/typescript.md')?.content ?? '';

      const clauses = text
        .split('\n')
        .filter((line) => line.startsWith('If the file path starts with '));

      expect(clauses).toHaveLength(roles.length);
      expect(text).toContain('A unit test sits beside its owner as');

      for (const layer of layers) {
        expect(text).toContain(`File: docs/stomme/layers/${layer}/guide.md`);
      }
    }).pipe(Effect.provide(NodeServices.layer)),
);
