import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Config, Effect, Option } from 'effect';

import { checkAdrs, hasAdrIndex } from '../src/adr/adr.ts';
import { checkProject } from '../src/checkProject.ts';
import { layers } from '../src/layer.ts';
import { roles } from '../src/role.ts';
import { readFoundation, readRelease } from '../src/sync/foundation.ts';
import { renderOcrRules } from '../src/sync/ocrRules.ts';
import { readProjectRules } from '../src/sync/projectRulesFile.ts';
import { targetBranch } from '../src/targetBranch.ts';
import { readDeletionApproval } from '../src/weakenedTest/approval.ts';
import { repositoryRoot } from './repositoryRoot.ts';

// Reads the target branch and the approval from the environment that `stomme check` reads, so a
// labeled or stacked pull request gets the same result in this test as in `check:stomme`.
it.effect('stomme passes its own check', () =>
  Effect.gen(function* () {
    const release = yield* readRelease;
    const baseRef = yield* Config.option(Config.String('GITHUB_BASE_REF'));
    const eventPath = yield* Config.option(Config.String('GITHUB_EVENT_PATH'));
    const target = targetBranch(undefined, Option.getOrUndefined(baseRef));
    const approved = yield* readDeletionApproval(Option.getOrUndefined(eventPath));
    const problems = yield* checkProject(repositoryRoot, release, target, approved);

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

const permissionLine = /^\s+([a-z-]+): (read|write|none)$/u;

const readPermissions = (text: string) => {
  const granted = new Map<string, string>();
  let blockIndent: number | undefined;

  for (const line of text.split('\n')) {
    const indent = line.length - line.trimStart().length;
    const match = permissionLine.exec(line);

    if (line.trim() === 'permissions:') {
      blockIndent = indent;
    } else if (blockIndent !== undefined && indent > blockIndent && match) {
      const [, scope = '', level = ''] = match;
      const higher = granted.get(scope) === 'write' ? 'write' : level;

      granted.set(scope, higher);
    } else {
      blockIndent = undefined;
    }
  }

  return granted;
};

it('each starter workflow grants every permission its reusable stomme workflow asks for', async () => {
  const callers = join(repositoryRoot, 'foundation/common/skeleton/files/.github/workflows');
  const reusablePattern = /uses: sQVe\/stomme\/\.github\/workflows\/([\w.-]+)@/u;

  for (const name of await readdir(callers)) {
    const caller = await readFile(join(callers, name), 'utf8');
    const reusableName = reusablePattern.exec(caller)?.[1];

    expect(reusableName, name).toBeDefined();

    const reusable = await readFile(
      join(repositoryRoot, '.github/workflows', reusableName ?? ''),
      'utf8',
    );

    const granted = readPermissions(caller);

    for (const [scope, level] of readPermissions(reusable)) {
      const callerLevel = granted.get(scope);
      const covers = callerLevel === 'write' || callerLevel === level || level === 'none';

      expect(covers, `${name} grants ${scope}: ${callerLevel ?? 'none'}, needs ${level}`).toBe(
        true,
      );
    }
  }
});
