import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';

import { failedAt, passed } from './outcome.ts';
import type { Gate } from './outcome.ts';
import type { PackedPackage } from './packedPackages.ts';
import type { ReleaseRequest } from './pin.ts';
import { runProcess } from './runProcess.ts';

export const uiLibraryPackage = '@sqve/stomme-ui-library';

const fixtureOf = (tarball: string) => ({
  'package.json': `${JSON.stringify({
    private: true,
    type: 'module',
    devDependencies: { [uiLibraryPackage]: `file:${tarball}` },
  })}\n`,
  // An install of its own, because the project's full check needs no UI library.
  'pnpm-workspace.yaml': 'packages: []\n',
  'vite.config.ts': [
    `import { uiLibrary } from '${uiLibraryPackage}/vite';`,
    '',
    "const examples = { Parts: '*.cases.ts' };",
    '',
    "export default { plugins: [uiLibrary({ title: 'Release', examples })] };",
    '',
  ].join('\n'),
  'note.cases.ts': [
    `import { builtExamplesOf } from '${uiLibraryPackage}';`,
    '',
    'const build = () => {',
    "  const element = document.createElement('p');",
    '',
    "  element.textContent = 'A note';",
    '',
    '  return { element };',
    '};',
    '',
    "export const examples = [builtExamplesOf('Note')('standard', 'One line.', build)];",
    '',
  ].join('\n'),
});

/** The packed UI library must install and pass its own check of one example in a browser. */
export const checkUiLibrary = (
  { folder, pnpm, tarballs }: ReleaseRequest,
  { file }: PackedPackage,
): Gate =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const cwd = yield* fileSystem.makeTempDirectoryScoped({ directory: folder });

    for (const [name, text] of Object.entries(fixtureOf(join(tarballs, file)))) {
      yield* fileSystem.writeFileString(join(cwd, name), text);
    }

    const installed = yield* runProcess(pnpm, ['install', '--no-frozen-lockfile'], { cwd });

    if (installed.exitCode !== 0) {
      return failedAt('UI library install', installed.output);
    }

    const checked = yield* runProcess(pnpm, ['exec', 'stomme-ui-library', 'check'], { cwd });

    return checked.exitCode === 0 ? passed : failedAt('UI library check', checked.output);
  });
