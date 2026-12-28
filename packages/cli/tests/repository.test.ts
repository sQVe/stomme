import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, Layer } from 'effect';

import manifest from '../package.json' with { type: 'json' };
import { checkAdrs, hasAdrIndex } from '../src/adr/adr.ts';
import { runCommand } from '../src/command.ts';
import { directoryEntriesLayer } from '../src/init/directoryEntries.ts';
import { layers } from '../src/layer/layer.ts';
import { roles } from '../src/role.ts';
import { readFoundation } from '../src/sync/foundation.ts';
import { renderOcrRules } from '../src/sync/ocrRules.ts';
import { readProjectRules } from '../src/sync/projectRulesFile.ts';
import { repositoryRoot } from './repositoryRoot.ts';

const services = Layer.merge(NodeServices.layer, directoryEntriesLayer);

// Runs the command itself, so a labeled or stacked pull request gets the same result in this test
// as in `check:stomme`. Local pull-request-only notices pass, as they do there.
it.effect('stomme passes its own check', () =>
  Effect.gen(function* () {
    const result = yield* runCommand(['check'], repositoryRoot);

    const problems = result.lines.filter((line) => !line.startsWith('stomme: notice: '));

    expect({ exitCode: result.exitCode, problems }).toEqual({ exitCode: 0, problems: [] });
  }).pipe(Effect.provide(services)),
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

const defaultMechanismsHeading = '## Default mechanisms for packages that do not import `effect`';

// Fixed text, so a rule dropped from the guide fails here.
const expectedDefaults = [
  '## Default mechanisms for packages that do not import `effect`',
  '',
  'These defaults apply when a package imports neither `effect` nor an `effect/*` module. When it',
  "imports either, the `effect` layer's guide replaces them.",
  '',
  '- Return a discriminated union of the outcomes a caller branches on.',
  '- Throw for invalid input and failed operations no caller tells apart. Add an `Error` subclass only',
  '  when production code catches that exact condition.',
  '- Throw where a bug happens.',
  '- Pass side effects to a module as a narrow record of functions. Each module declares its own record',
  '  as an object type beside its code.',
  '- An action that needs a lock, a file write, and the clock declares a record with those three',
  '  functions and nothing else.',
  '- The entry point builds the production functions. Tests pass fakes.',
  '- Do not use service containers or interfaces with one implementation.',
].join('\n');

const defaultMechanisms = (guide: string) => {
  const start = guide.indexOf(defaultMechanismsHeading);
  const end = guide.indexOf('\n## ', start + 1);

  const sectionEnd = end === -1 ? undefined : end;

  return guide.slice(start, sectionEnd).trim();
};

it.effect(
  'the foundation gives every role a clause and quotes the guides in the OCR rule text',
  () =>
    Effect.gen(function* () {
      const everyRole = Object.fromEntries(roles.map((role) => [role, `packages/${role}`]));

      const foundation = yield* readFoundation(join(repositoryRoot, 'foundation'));
      const files = renderOcrRules(foundation, { layers, roles: everyRole }, undefined);
      const defaults = defaultMechanisms(foundation.typescriptGuide.content);

      const text = files.find((file) => file.key === 'ocr-rules/typescript.md')?.content ?? '';

      const clauses = text
        .split('\n')
        .filter((line) => line.startsWith('If the file path starts with '));

      const once = [
        '`core` holds the domain',
        '`ui` holds the project',
        '`kit` holds reusable UI',
        '`app` is the graphical entry point.',
        '`cli` is the command line entry point.',
        defaults,
        ...[
          'structure',
          'documentation',
          'testing',
          'stylesheet',
          'ratchet',
          'compatibility',
          'verification',
        ].map((topic) => `- Read [the ${topic} guide](../shared/${topic}.md) `),
      ];

      const skipped = [
        'A unit test sits beside its owner as',
        '[[large_files]]',
        'effect-diagnostics',
        'effect-test-run',
        'react-test-placement',
        'effect-ui-example',
        'effect-ui-test',
        '<!-- ocr:skip',
      ];

      const counts = once.map((line) => text.split(line).length - 1);

      expect(defaults).toBe(expectedDefaults);

      expect(clauses).toHaveLength(roles.length);
      expect(text).toContain('Parse untrusted values once at the boundary');
      expect(text).toContain('Model variants as a discriminated union');
      expect(counts).toEqual(once.map(() => 1));

      for (const fragment of skipped) {
        expect(text).not.toContain(fragment);
      }

      for (const layer of layers) {
        expect(text).toContain(`File: docs/stomme/layers/${layer}/guide.md`);
      }
    }).pipe(Effect.provide(NodeServices.layer)),
);

// pnpm packs no ignore file unless `files` holds its exact path, and `stomme init` copies them.
it('the package names every ignore file of the foundation', async () => {
  const foundation = await readdir(join(repositoryRoot, 'foundation'), { recursive: true });
  const ignoreFiles = foundation.filter((path) => /^\.\w+ignore$/u.test(basename(path)));

  expect(ignoreFiles).not.toEqual([]);

  expect(manifest.files).toEqual(
    expect.arrayContaining(ignoreFiles.map((path) => `dist/foundation/${path}`)),
  );
});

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
