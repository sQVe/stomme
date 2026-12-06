import { join } from 'node:path';

import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { checkAdrs, hasAdrIndex } from '../src/adr/adr.ts';
import { checkProject } from '../src/checkProject.ts';
import { layers } from '../src/layer.ts';
import { roles } from '../src/role.ts';
import { readFoundation, readRelease } from '../src/sync/foundation.ts';
import { renderOcrRules } from '../src/sync/ocrRules.ts';
import { readProjectRules } from '../src/sync/projectRulesFile.ts';
import { repositoryRoot } from './repositoryRoot.ts';
import { runOnDisk } from './runOnDisk.ts';

it('stomme passes its own check', async () => {
  const ownCheck = readRelease.pipe(
    Effect.flatMap((release) => checkProject(repositoryRoot, release)),
  );

  expect(await runOnDisk(ownCheck)).toEqual([]);
});

it('the shared ADRs keep the ADR rules', async () => {
  const foundation = join(repositoryRoot, 'foundation');

  expect(await runOnDisk(hasAdrIndex(foundation, 'shared/adr'))).toBe(true);
  expect(await runOnDisk(checkAdrs(foundation, 'shared/adr'))).toEqual([]);
});

it('stomme sync can read the OCR rules of stomme itself', async () => {
  const rules = await runOnDisk(readProjectRules(repositoryRoot));

  expect(rules?.rules.length ?? 0).toBeGreaterThan(0);
});

it('the foundation gives every role a clause and quotes the guides in the OCR rule text', async () => {
  const everyRole = Object.fromEntries(roles.map((role) => [role, `packages/${role}`]));

  const files = await runOnDisk(
    Effect.map(readFoundation(join(repositoryRoot, 'foundation')), (foundation) =>
      renderOcrRules(foundation, { layers, roles: everyRole }, undefined),
    ),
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
});
