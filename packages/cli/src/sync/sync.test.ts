import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Result } from 'effect';

import {
  fileExists,
  linkTo,
  readText,
  refusalOf,
  snapshot,
  writeText,
} from '../../tests/fileTree.ts';
import { writeProject } from '../../tests/writeProject.ts';
import { renderBlock } from './agentsBlock.ts';
import { refusalMessage, SyncRefusal } from './refusal.ts';
import { syncProject } from './sync.ts';

interface Setup {
  readonly root: string;
  readonly foundation: string;
}

type Step<Value> = (setup: Setup) => Effect.Effect<Value, unknown, FileSystem.FileSystem>;

const foundationFiles = {
  'shared/coding.md': '# Coding\n\nSee [the rules](rules.md).\n',
  'shared/rules.md': '# Rules\n',
  'shared/adr/README.md': '# ADRs\n',
  'shared/adr/0013-document-decisions.md': '# Scope\n',
  'shared/compatibility.md': '# Compatibility\n',
  'shared/documentation.md': '# Documentation\n',
  'shared/ratchet.md': '# Ratchet\n',
  'shared/structure.md': '# Structure\n',
  'shared/stylesheet.md': '# Stylesheet\n',
  'shared/testing.md': '# Testing\n',
  'shared/verification.md': '# Verification\n',
  'languages/typescript/guide.md': '# TypeScript\n',
  'layers/effect/guide.md': '# Effect\n',
  'layers/react/guide.md': '# React\n',
};

const minimalConfig = 'schema = 1\nfull_check = ["pnpm", "run", "check"]\n';

const projectFiles = {
  'stomme.toml': `${minimalConfig}layers = ["effect"]\n`,
  'AGENTS.md': '# Project\n\nOwn text.\n',
  'docs/adr/README.md': '# Project ADRs\n',
};

const packagePins = { '@sqve/stomme-style': '1.0.0' };

const sync = ({ root, foundation }: Setup) =>
  Effect.result(syncProject(root, { foundation, version: '0.3.0', packagePins }));

const inProject = Effect.fn('inProject')(function* <Value>(
  files: Readonly<Record<string, string>>,
  step: Step<Value>,
) {
  const root = yield* writeProject(files);
  const foundation = yield* writeProject(foundationFiles);

  return yield* step({ root, foundation });
});

// Runs sync once after the preparation, and returns its refusal and the project before and after.
const refusedRun = (files: Readonly<Record<string, string>>, prepare: Step<unknown>) =>
  inProject(files, (setup) =>
    Effect.gen(function* () {
      yield* prepare(setup);

      const before = yield* snapshot(setup.root);
      const found = refusalOf(yield* sync(setup));
      const after = yield* snapshot(setup.root);

      return { found, before, after };
    }),
  );

const syncedOnce: Step<unknown> = (setup) => sync(setup);

it.effect('syncProject writes the synced set, the record and the managed block', () =>
  Effect.gen(function* () {
    const result = yield* inProject(projectFiles, (setup) =>
      Effect.gen(function* () {
        const outcome = yield* sync(setup);
        const files = yield* snapshot(join(setup.root, 'docs/stomme'));
        const agents = yield* readText(setup.root, 'AGENTS.md');
        const record = yield* readText(setup.root, 'docs/stomme/.sync-record.toml');

        return { succeeded: Result.isSuccess(outcome), files: Object.keys(files), agents, record };
      }),
    );

    expect(result.succeeded).toBe(true);

    expect(result.files).toEqual([
      '.sync-record.toml',
      'languages/typescript/guide.md',
      'layers/effect/guide.md',
      'ocr-rules.json',
      'ocr-rules/typescript.md',
      'shared/adr/0013-document-decisions.md',
      'shared/adr/README.md',
      'shared/coding.md',
      'shared/compatibility.md',
      'shared/documentation.md',
      'shared/ratchet.md',
      'shared/rules.md',
      'shared/structure.md',
      'shared/stylesheet.md',
      'shared/testing.md',
      'shared/verification.md',
    ]);

    expect(result.agents).toMatch(/^# Project\n\nOwn text\.\n<!-- stomme:start -->\n/u);
    expect(result.agents).toContain('(docs/stomme/layers/effect/guide.md)');
    expect(result.record).toContain('version = "0.3.0"');
    expect(result.record).toContain('agents = "');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject names the full check from stomme.toml in the managed block', () =>
  Effect.gen(function* () {
    const config = 'schema = 1\nfull_check = ["vp", "test", "src/*.ts"]\n';

    const agents = yield* inProject({ ...projectFiles, 'stomme.toml': config }, (setup) =>
      Effect.andThen(sync(setup), () => readText(setup.root, 'AGENTS.md')),
    );

    expect(agents).toContain(
      "- Run the full check before finishing changes: `vp test 'src/*.ts'`.\n",
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject does not create AGENTS.md', () =>
  Effect.gen(function* () {
    const { 'AGENTS.md': _agents, ...files } = projectFiles;

    const exists = yield* inProject(files, (setup) =>
      Effect.andThen(sync(setup), () => fileExists(setup.root, 'AGENTS.md')),
    );

    expect(exists).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live('syncProject run twice writes no file the second time', () =>
  Effect.gen(function* () {
    const result = yield* inProject(projectFiles, (setup) =>
      Effect.gen(function* () {
        const firstRun = yield* sync(setup);

        const before = yield* snapshot(setup.root);

        yield* Effect.sleep('20 millis');

        const secondRun = yield* sync(setup);
        const after = yield* snapshot(setup.root);

        return { firstRun, secondRun, before, after };
      }),
    );

    expect(Result.isSuccess(result.firstRun)).toBe(true);
    expect(Result.isSuccess(result.secondRun)).toBe(true);
    expect(result.after).toEqual(result.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject updates a synced file that the foundation changed', () =>
  Effect.gen(function* () {
    const text = yield* inProject(projectFiles, (setup) =>
      Effect.gen(function* () {
        yield* sync(setup);
        yield* writeText(setup.foundation, 'shared/rules.md', '# Rules\n\nNew.\n');
        yield* sync(setup);

        return yield* readText(setup.root, 'docs/stomme/shared/rules.md');
      }),
    );

    expect(text).toBe('# Rules\n\nNew.\n');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses an edited synced file and changes nothing', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun(projectFiles, (setup) =>
      Effect.gen(function* () {
        yield* syncedOnce(setup);
        yield* writeText(setup.root, 'docs/stomme/shared/rules.md', 'edited');
        yield* writeText(setup.foundation, 'shared/coding.md', '# Coding\n\nChanged.\n');
      }),
    );

    expect(run.found).toEqual({ reason: 'edited', path: 'docs/stomme/shared/rules.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses an edited managed block and changes nothing', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun(projectFiles, (setup) =>
      Effect.gen(function* () {
        yield* syncedOnce(setup);

        const agents = yield* readText(setup.root, 'AGENTS.md');

        yield* writeText(setup.root, 'AGENTS.md', agents.replace('## Shared rules', '## Rules'));
        yield* writeText(setup.foundation, 'shared/rules.md', '# Rules\n\nNew.\n');
        yield* writeText(setup.root, 'docs/stomme/shared/.stomme-staging.41.0.rules.md', 'half');
      }),
    );

    expect(run.found).toEqual({ reason: 'edited-block', path: 'AGENTS.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'syncProject advises removing only the edited managed block and preserves surrounding text after recovery',
  () =>
    Effect.gen(function* () {
      const initialAgents =
        '# Project\n\nBefore block.\n<!-- stomme:start -->\nold\n<!-- stomme:end -->\nAfter block.\n';

      const result = yield* inProject({ ...projectFiles, 'AGENTS.md': initialAgents }, (setup) =>
        Effect.gen(function* () {
          yield* sync(setup);

          const syncedAgents = yield* readText(setup.root, 'AGENTS.md');
          const editedAgents = syncedAgents.replace('## Shared rules', '## Rules');

          yield* writeText(setup.root, 'AGENTS.md', editedAgents);

          const refused = yield* sync(setup);

          const withoutBlock = editedAgents.replace(
            /<!-- stomme:start -->[\s\S]*?<!-- stomme:end -->\n?/u,
            '',
          );

          yield* writeText(setup.root, 'AGENTS.md', withoutBlock);

          const recovered = yield* sync(setup);
          const finalAgents = yield* readText(setup.root, 'AGENTS.md');

          return { refused, recovered, finalAgents };
        }),
      );

      expect(Result.isFailure(result.refused)).toBe(true);

      const message =
        Result.isFailure(result.refused) && result.refused.failure instanceof SyncRefusal
          ? refusalMessage(result.refused.failure.refusal)
          : '';

      expect(message).toContain('undo the edit or remove only the marked block');
      expect(message).toContain('run `stomme sync` again');
      expect(message).not.toContain('remove the file');
      expect(Result.isSuccess(result.recovered)).toBe(true);
      expect(result.finalAgents).toContain('# Project\n\nBefore block.\n');
      expect(result.finalAgents).toContain('After block.\n');
      expect(result.finalAgents).toContain('<!-- stomme:start -->\n## Shared rules\n');
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses a file on the first sync that differs from the synced text', () =>
  Effect.gen(function* () {
    const files = { ...projectFiles, 'docs/stomme/shared/rules.md': 'mine' };
    const run = yield* refusedRun(files, () => Effect.void);

    expect(run.found).toEqual({ reason: 'edited', path: 'docs/stomme/shared/rules.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject replaces a managed block that has no record, as on the first sync', () =>
  Effect.gen(function* () {
    const agentsText = 'a\n<!-- stomme:start -->\nold\n<!-- stomme:end -->\nb\n';

    const agents = yield* inProject({ ...projectFiles, 'AGENTS.md': agentsText }, (setup) =>
      Effect.andThen(sync(setup), () => readText(setup.root, 'AGENTS.md')),
    );

    expect(agents).toMatch(/^a\n<!-- stomme:start -->\n## Shared rules\n/u);
    expect(agents).toMatch(/<!-- stomme:end -->\nb\n$/u);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject keeps the UTF-8 BOM and text outside the managed block byte for byte', () =>
  Effect.gen(function* () {
    const block = renderBlock({ layers: ['effect'], fullCheck: ['pnpm', 'run', 'check'] });
    const suffix = 'Own text.\r\n';
    const agents = `\uFEFF<!-- stomme:start -->\nold\n<!-- stomme:end -->\n${suffix}`;

    const bytes = yield* inProject({ ...projectFiles, 'AGENTS.md': agents }, (setup) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;

        yield* sync(setup);

        return yield* fileSystem.readFile(join(setup.root, 'AGENTS.md'));
      }),
    );

    expect(bytes).toEqual(Buffer.from(`\uFEFF${block}${suffix}`));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses a file under docs/stomme that it does not own', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun(projectFiles, (setup) =>
      Effect.andThen(syncedOnce(setup), () => writeText(setup.root, 'docs/stomme/notes.md', 'x')),
    );

    expect(run.found).toEqual({ reason: 'extra-file', path: 'docs/stomme/notes.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject removes stale staging files in the synced folder and beside AGENTS.md', () =>
  Effect.gen(function* () {
    const staging = [
      'docs/stomme/shared/.stomme-staging.41.0.rules.md',
      '.stomme-staging.9.1.AGENTS.md',
    ];

    const found = yield* inProject(projectFiles, (setup) =>
      Effect.gen(function* () {
        yield* sync(setup);
        yield* Effect.forEach(staging, (path) => writeText(setup.root, path, 'half'));
        yield* sync(setup);

        return yield* Effect.forEach(staging, (path) => fileExists(setup.root, path));
      }),
    );

    expect(found).toEqual([false, false]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject keeps an owned guide whose name matches a staging file', () =>
  Effect.gen(function* () {
    const key = 'shared/.stomme-staging.1.1.x.md';

    const result = yield* inProject(projectFiles, (setup) =>
      Effect.gen(function* () {
        yield* writeText(setup.foundation, key, '# Guide\n');

        const first = yield* sync(setup);
        const second = yield* sync(setup);
        const exists = yield* fileExists(setup.root, 'docs/stomme/' + key);

        return { first, second, exists };
      }),
    );

    expect(Result.isSuccess(result.first)).toBe(true);
    expect(Result.isSuccess(result.second)).toBe(true);
    expect(result.exists).toBe(true);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject removes the guide of a layer the project dropped', () =>
  Effect.gen(function* () {
    const exists = yield* inProject(projectFiles, (setup) =>
      Effect.gen(function* () {
        yield* sync(setup);
        yield* writeText(setup.root, 'stomme.toml', minimalConfig);
        yield* sync(setup);

        return yield* fileExists(setup.root, 'docs/stomme/layers/effect/guide.md');
      }),
    );

    expect(exists).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses to remove an edited guide of a dropped layer', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun(projectFiles, (setup) =>
      Effect.gen(function* () {
        yield* syncedOnce(setup);
        yield* writeText(setup.root, 'stomme.toml', minimalConfig);
        yield* writeText(setup.root, 'docs/stomme/layers/effect/guide.md', 'edited');
      }),
    );

    expect(run.found).toEqual({ reason: 'edited', path: 'docs/stomme/layers/effect/guide.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  {
    name: 'a missing stomme.toml',
    files: { 'docs/adr/README.md': '' },
    reason: 'no-stomme',
    path: 'stomme.toml',
  },
  {
    name: 'a broken stomme.toml',
    files: { ...projectFiles, 'stomme.toml': 'schema = 9\n' },
    reason: 'broken-installation',
    path: 'stomme.toml',
  },
  {
    name: 'a schema 1 record',
    files: { ...projectFiles, 'docs/stomme/.sync-record.toml': 'schema = 1\nversion = "0.2.14"\n' },
    reason: 'malformed-record',
    path: 'docs/stomme/.sync-record.toml',
  },
  {
    name: 'a record with a TOML date for files',
    files: {
      ...projectFiles,
      'docs/stomme/.sync-record.toml': 'schema = 2\nversion = "0.3.0"\nfiles = 1979-05-27\n',
    },
    reason: 'malformed-record',
    path: 'docs/stomme/.sync-record.toml',
  },
  {
    name: 'a malformed record',
    files: { ...projectFiles, 'docs/stomme/.sync-record.toml': 'schema = 9\n' },
    reason: 'malformed-record',
    path: 'docs/stomme/.sync-record.toml',
  },
  {
    name: 'an unpaired block marker',
    files: { ...projectFiles, 'AGENTS.md': '<!-- stomme:start -->\n' },
    reason: 'block-markers',
    path: 'AGENTS.md',
  },
  {
    name: 'a block link to a project file that does not exist',
    files: { 'stomme.toml': minimalConfig, 'AGENTS.md': '' },
    reason: 'block-link',
    path: 'AGENTS.md',
  },
  {
    name: 'a file where a synced folder belongs',
    files: { ...projectFiles, 'docs/stomme/shared': '' },
    reason: 'not-a-folder',
    path: 'docs/stomme/shared',
  },
  {
    name: 'a folder where a synced file belongs',
    files: { ...projectFiles, 'docs/stomme/shared/rules.md/keep': '' },
    reason: 'not-a-file',
    path: 'docs/stomme/shared/rules.md',
  },
])('syncProject refuses $name and changes nothing', ({ files, reason, path }) =>
  Effect.gen(function* () {
    const run = yield* refusedRun(files, () => Effect.void);

    expect(run.found).toEqual({ reason, path });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses invalid UTF-8 in the record and changes nothing', () =>
  Effect.gen(function* () {
    const path = 'docs/stomme/.sync-record.toml';
    const files = { ...projectFiles, [path]: 'schema = 2\nversion = "0.3.0"\n' };

    const bytes = Buffer.concat([
      Buffer.from('schema = 2\nversion = "0.3.0'),
      Uint8Array.of(0xff),
      Buffer.from('"\n'),
    ]);

    const run = yield* refusedRun(files, ({ root }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;

        yield* fileSystem.writeFile(join(root, path), bytes);
      }),
    );

    expect(run.found).toEqual({ reason: 'malformed-record', path });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses a broken link in the synced set before it writes', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun(projectFiles, (setup) =>
      writeText(setup.foundation, 'shared/rules.md', '[gone](gone.md)\n'),
    );

    expect(run.found).toEqual({ reason: 'broken-link', path: 'docs/stomme/shared/rules.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'the docs/stomme folder', link: 'docs/stomme' },
  { name: 'the docs folder', link: 'docs' },
])('syncProject refuses a symbolic link as $name', ({ link }) =>
  Effect.gen(function* () {
    const files = { 'stomme.toml': minimalConfig, 'AGENTS.md': '', 'elsewhere/adr/README.md': '' };
    const withDocs = link === 'docs' ? files : { ...files, 'docs/adr/README.md': '' };
    const run = yield* refusedRun(withDocs, (setup) => linkTo(setup.root, 'elsewhere', link));

    expect(run.found).toEqual({ reason: 'symbolic-link', path: link });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses a symbolic link where a synced file belongs', () =>
  Effect.gen(function* () {
    const files = { ...projectFiles, 'outside.md': '# Rules\n', 'docs/stomme/shared/keep': '' };

    const run = yield* refusedRun(files, (setup) =>
      linkTo(setup.root, 'outside.md', 'docs/stomme/shared/rules.md'),
    );

    expect(run.found).toEqual({ reason: 'symbolic-link', path: 'docs/stomme/shared/rules.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject keeps the permissions of a synced file it replaces', () =>
  Effect.gen(function* () {
    const kept = 0o664;
    const permissionBits = 0o777;

    const mode = yield* inProject(projectFiles, (setup) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const target = join(setup.root, 'docs/stomme/shared/rules.md');

        yield* sync(setup);
        yield* fileSystem.chmod(target, kept);
        yield* writeText(setup.foundation, 'shared/rules.md', '# Rules\n\nNew.\n');
        yield* sync(setup);

        const info = yield* fileSystem.stat(target);

        return info.mode & permissionBits;
      }),
    );

    expect(mode).toBe(kept);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live(
  'syncProject pins a declared stomme package and a second run leaves package.json alone',
  () =>
    Effect.gen(function* () {
      const manifest = '{"devDependencies":{"@sqve/stomme-style":"0.9.0","vitest":"5.1.0"}}';

      const [first, second] = yield* inProject(
        { ...projectFiles, 'package.json': manifest },
        (setup) =>
          Effect.gen(function* () {
            yield* sync(setup);

            const pinned = yield* snapshot(setup.root);

            yield* Effect.sleep('20 millis');
            yield* sync(setup);

            const again = yield* snapshot(setup.root);

            return [pinned['package.json'], again['package.json']] as const;
          }),
      );

      expect(first).toContain('"@sqve/stomme-style": "1.0.0"');
      expect(first).toContain('"vitest": "5.1.0"');
      expect(second).toBe(first);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject keeps the UTF-8 BOM when pinning a package in package.json', () =>
  Effect.gen(function* () {
    const manifest = '\uFEFF{"devDependencies":{"@sqve/stomme-style":"0.9.0"}}';

    const bytes = yield* inProject({ ...projectFiles, 'package.json': manifest }, (setup) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;

        yield* sync(setup);

        return yield* fileSystem.readFile(join(setup.root, 'package.json'));
      }),
    );

    const pinned = '\uFEFF{\n  "devDependencies": {\n    "@sqve/stomme-style": "1.0.0"\n  }\n}\n';

    expect(bytes).toEqual(Buffer.from(pinned));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { path: 'AGENTS.md', prefix: '# Project\n\n', suffix: '\n' },
  { path: 'package.json', prefix: '{"name":"', suffix: '"}' },
])('syncProject refuses invalid UTF-8 in $path and changes nothing', ({ path, prefix, suffix }) =>
  Effect.gen(function* () {
    const bytes = Buffer.concat([Buffer.from(prefix), Uint8Array.of(0xff), Buffer.from(suffix)]);

    const run = yield* refusedRun(projectFiles, ({ root }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;

        yield* fileSystem.writeFile(join(root, path), bytes);
      }),
    );

    expect(run.found).toEqual({ reason: 'not-text', path });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses a package.json that is not valid JSON and changes nothing', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun({ ...projectFiles, 'package.json': '{' }, () => Effect.void);

    expect(run.found).toEqual({ reason: 'package-manifest', path: 'package.json' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const ruleFile = '.opencodereview/rule.json';

const oneProjectRule = JSON.stringify({
  rules: [{ name: 'web', path: 'src/**', rule: 'Keep modules small.' }],
  exclude: ['fixtures/**'],
});

it.effect('syncProject writes the OCR rule file and the rule text of the selected guides', () =>
  Effect.gen(function* () {
    const [rules, text] = yield* inProject(projectFiles, (setup) =>
      Effect.gen(function* () {
        yield* sync(setup);

        return [
          yield* readText(setup.root, 'docs/stomme/ocr-rules.json'),
          yield* readText(setup.root, 'docs/stomme/ocr-rules/typescript.md'),
        ] as const;
      }),
    );

    expect(JSON.parse(rules)).toEqual({
      rules: [
        {
          path: '**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
          rule: 'ocr-rules/typescript.md',
        },
      ],
    });

    expect(text).toContain('File: docs/stomme/shared/coding.md\n\n# Coding\n');
    expect(text).toContain('File: docs/stomme/languages/typescript/guide.md\n\n# TypeScript\n');
    expect(text).toContain('File: docs/stomme/layers/effect/guide.md\n\n# Effect\n');
    expect(text).not.toContain('# React');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("syncProject merges the project's own OCR rules into the rule file", () =>
  Effect.gen(function* () {
    const files = { ...projectFiles, [ruleFile]: oneProjectRule };

    const [rules, text, record] = yield* inProject(files, (setup) =>
      Effect.gen(function* () {
        yield* sync(setup);

        return [
          yield* readText(setup.root, 'docs/stomme/ocr-rules.json'),
          yield* readText(setup.root, 'docs/stomme/ocr-rules/web.md'),
          yield* readText(setup.root, 'docs/stomme/.sync-record.toml'),
        ] as const;
      }),
    );

    expect(JSON.parse(rules)).toMatchObject({
      rules: [{ path: 'src/**', rule: 'ocr-rules/web.md' }, { rule: 'ocr-rules/typescript.md' }],
      exclude: ['fixtures/**'],
    });

    expect(text.startsWith('Keep modules small.\n\nApply ')).toBe(true);
    expect(record).toContain('"ocr-rules.json" = "');
    expect(record).toContain('"ocr-rules/web.md" = "');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject scopes the role text of the shared role ADR to the declared role path', () =>
  Effect.gen(function* () {
    const files = {
      ...projectFiles,
      'stomme.toml': `${minimalConfig}\n[roles]\ncli = "src/cli"\n`,
    };

    const adr = '# Roles\n\n- `cli` is the command line entry point. <!-- role:cli -->\n';

    const text = yield* inProject(files, (setup) =>
      Effect.gen(function* () {
        yield* writeText(setup.foundation, 'shared/structure.md', adr);
        yield* sync(setup);

        return yield* readText(setup.root, 'docs/stomme/ocr-rules/typescript.md');
      }),
    );

    expect(text).toContain(
      'If the file path starts with src/cli/, apply: `cli` is the command line entry point.\n',
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject removes the rule text of a project rule that is gone', () =>
  Effect.gen(function* () {
    const files = { ...projectFiles, [ruleFile]: oneProjectRule };

    const [exists, rules] = yield* inProject(files, (setup) =>
      Effect.gen(function* () {
        yield* sync(setup);
        yield* writeText(setup.root, ruleFile, '{"rules":[]}');
        yield* sync(setup);

        return [
          yield* fileExists(setup.root, 'docs/stomme/ocr-rules/web.md'),
          yield* readText(setup.root, 'docs/stomme/ocr-rules.json'),
        ] as const;
      }),
    );

    expect(exists).toBe(false);
    expect(rules).not.toContain('web.md');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('syncProject refuses an edited rule text and changes nothing', () =>
  Effect.gen(function* () {
    const run = yield* refusedRun(projectFiles, (setup) =>
      Effect.gen(function* () {
        yield* syncedOnce(setup);
        yield* writeText(setup.root, 'docs/stomme/ocr-rules/typescript.md', 'edited');
      }),
    );

    expect(run.found).toEqual({ reason: 'edited', path: 'docs/stomme/ocr-rules/typescript.md' });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'syncProject refuses a project rule text file with a staging name and changes nothing',
  () =>
    Effect.gen(function* () {
      const file = '.stomme-staging.9.1.AGENTS.md';

      const rules = JSON.stringify({
        rules: [{ name: 'web', path: 'src/**', rule: `../${file}` }],
      });

      const files = { ...projectFiles, [ruleFile]: rules, [file]: 'Keep modules small.\n' };
      const run = yield* refusedRun(files, () => Effect.void);

      expect(run.after[file]).toBeDefined();
      expect(run.found).toEqual({ reason: 'ocr-rules', path: ruleFile });
      expect(run.after).toEqual(run.before);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: 'a project rule file that is not JSON', files: { [ruleFile]: '{' }, path: ruleFile },
  {
    name: 'a project rule that names a missing rule text file',
    files: { [ruleFile]: '{"rules":[{"name":"web","path":"src/**","rule":"review.md"}]}' },
    path: '.opencodereview/review.md',
  },
])('syncProject refuses $name and changes nothing', ({ files, path }) =>
  Effect.gen(function* () {
    const run = yield* refusedRun({ ...projectFiles, ...files }, () => Effect.void);

    expect(run.found).toEqual({ reason: 'ocr-rules', path });
    expect(run.after).toEqual(run.before);
  }).pipe(Effect.provide(NodeServices.layer)),
);
