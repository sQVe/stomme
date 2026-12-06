import { Effect } from 'effect';
import { expect, it } from 'vitest';

import { linkTo, readText } from '../../../cli/tests/fileTree.ts';
import { runOnDisk } from '../../../cli/tests/runOnDisk.ts';
import { writeProject } from '../../../cli/tests/writeProject.ts';
import { moveProjectWorkflowCalls, moveWorkflowCalls } from './workflowCalls.ts';

const commit = '0123456789abcdef0123456789abcdef01234567';
const version = '9.9.9';
const ocr = 'sQVe/stomme/.github/workflows/ocr-review.yml';
const sync = 'sQVe/stomme/.github/workflows/sync-update.yml';
const oldCommit = '961e6c74507ea648afb067fbf357ab43eb3f4891';
const move = (text: string) => moveWorkflowCalls(text, version, commit);

it.each([
  {
    name: 'a commit pin with another comment',
    text: `    uses: ${ocr}@${oldCommit} # main at 961e6c7\n`,
    expected: `    uses: ${ocr}@${commit} # v${version}\n`,
  },
  {
    name: 'a tag call in a list item',
    text: `  - uses: ${sync}@v0.2.0\n`,
    expected: `  - uses: ${sync}@${commit} # v${version}\n`,
  },
  {
    name: 'a quoted call with a comment',
    text: `    uses: "${ocr}@v0.2.0" # v0.2.4\n`,
    expected: `    uses: ${ocr}@${commit} # v${version}\n`,
  },
  {
    name: 'a call after a dash with more than one space',
    text: `  -   uses: ${sync}@v0.2.0\n`,
    expected: `  - uses: ${sync}@${commit} # v${version}\n`,
  },
  {
    name: 'a call with a comment and no reference',
    text: `    uses: ${ocr} # note\n`,
    expected: `    uses: ${ocr}@${commit} # v${version}\n`,
  },
  {
    name: 'a quoted call with a comment and no reference',
    text: `    uses: '${ocr}' # note\n`,
    expected: `    uses: ${ocr}@${commit} # v${version}\n`,
  },
  {
    name: 'a call through the owner in another case',
    text: `    uses: sqve/Stomme/.github/workflows/ocr-review.yml@v0.2.0\n`,
    expected: `    uses: ${ocr}@${commit} # v${version}\n`,
  },
  {
    name: 'a call in a file with CRLF line endings',
    text: `jobs:\r\n  ocr:\r\n    uses: ${ocr}@v0.2.0\r\n`,
    expected: `jobs:\r\n  ocr:\r\n    uses: ${ocr}@${commit} # v${version}\r\n`,
  },
  {
    name: 'a call on a last line without a line ending',
    text: `jobs:\n  ocr:\n    uses: ${ocr}@v0.2.0`,
    expected: `jobs:\n  ocr:\n    uses: ${ocr}@${commit} # v${version}`,
  },
])('moveWorkflowCalls moves $name to the release commit', ({ text, expected }) => {
  expect(move(text)).toBe(expected);
});

it.each([
  { name: 'a local workflow call', text: '      - uses: ./.github/workflows/ocr-review.yml\n' },
  {
    name: 'a call of another repository',
    text: '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n',
  },
  { name: 'a call quoted inside a run step', text: `      - run: echo "uses: ${ocr}@v0.2.0"\n` },
  { name: 'a key whose dash has no space after it', text: `      -uses: ${ocr}@v0.2.0\n` },
  { name: 'a call inside a block scalar', text: `      - run: |\n          uses: ${ocr}@v0.2.0\n` },
])('moveWorkflowCalls leaves $name alone', ({ text }) => {
  expect(move(text)).toBe(text);
});

const call = `  - uses: ${sync}@v0.2.0\n`;
const moved = `  - uses: ${sync}@${commit} # v${version}\n`;

// Moves the calls of a project with the files and reads the paths back.
const moveIn = (files: Readonly<Record<string, string>>, paths: readonly string[]) =>
  runOnDisk(
    Effect.gen(function* () {
      const folder = yield* writeProject(files);

      yield* moveProjectWorkflowCalls(folder, version, commit);

      return yield* Effect.all(paths.map((path) => readText(folder, path)));
    }),
  );

it('moveProjectWorkflowCalls moves the calls in each workflow file and in no other file', async () => {
  const texts = await moveIn(
    {
      '.github/workflows/sync.yml': call,
      '.github/workflows/ocr.yaml': call,
      '.github/workflows/notes.txt': call,
      '.github/sync.yml': call,
    },
    [
      '.github/workflows/sync.yml',
      '.github/workflows/ocr.yaml',
      '.github/workflows/notes.txt',
      '.github/sync.yml',
    ],
  );

  expect(texts).toEqual([moved, moved, call, call]);
});

it('moveProjectWorkflowCalls does nothing in a project without a workflows folder', async () => {
  expect(await moveIn({ 'stomme.toml': 'schema = 1\n' }, ['stomme.toml'])).toEqual([
    'schema = 1\n',
  ]);
});

it('moveProjectWorkflowCalls leaves the workflows behind a linked `.github` folder alone', async () => {
  const text = await runOnDisk(
    Effect.gen(function* () {
      const folder = yield* writeProject({ 'target/workflows/sync.yml': call });

      yield* linkTo(folder, 'target', '.github');
      yield* moveProjectWorkflowCalls(folder, version, commit);

      return yield* readText(folder, 'target/workflows/sync.yml');
    }),
  );

  expect(text).toBe(call);
});
