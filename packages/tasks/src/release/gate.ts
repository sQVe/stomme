import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';

import { configFile, readInstallation } from '../../../cli/src/config/config.ts';
import { failedAt, passed } from './outcome.ts';
import type { Gate } from './outcome.ts';
import type { PackedPackage } from './packedPackages.ts';
import { noCandidate, readCandidate } from './pin.ts';
import type { ReleaseRequest } from './pin.ts';
import { runProcess } from './runProcess.ts';
import { checkUiLibrary, uiLibraryPackage } from './uiLibraryGate.ts';

const tarballOverrides = (tarballs: string, packages: readonly PackedPackage[]) =>
  Object.fromEntries(
    packages.map(({ name, version, file }) => [
      `${name}@${version}`,
      `file:${join(tarballs, file)}`,
    ]),
  );

const install = Effect.fn('install')(function* (
  request: ReleaseRequest,
  packages: readonly PackedPackage[],
) {
  const options = { cwd: request.folder };
  const overrides = JSON.stringify(tarballOverrides(request.tarballs, packages));
  const setArguments = ['config', 'set', '--location', 'project', '--json', 'overrides'];
  const overridden = yield* runProcess(request.pnpm, [...setArguments, overrides], options);

  if (overridden.exitCode !== 0) {
    return overridden;
  }

  // A changed override changes the lockfile, which pnpm refuses by default in CI.
  return yield* runProcess(request.pnpm, ['install', '--no-frozen-lockfile'], options);
});

const importsRule = 'stomme-imports/module-boundaries';
const forbiddenImport = 'Module "example" must not import module "value"';

// A package of its own inside the project, so Vite Plus reads this config and Node resolves the
// style package that the project installed.
const importsFixture = {
  'package.json': '{ "private": true, "type": "module" }\n',
  'tsconfig.json': `${JSON.stringify({
    compilerOptions: { strict: true, module: 'NodeNext', target: 'ES2024', noEmit: true },
    include: ['src/**/*.ts'],
  })}\n`,
  'vite.config.ts': [
    "import { lint } from '@sqve/stomme-style';",
    "import { defineConfig } from 'vite-plus';",
    '',
    'export default defineConfig({ lint });',
    '',
  ].join('\n'),
  [configFile]: [
    'schema = 1',
    '',
    '[modules.example]',
    'path = "src/example.ts"',
    '',
    '[modules.value]',
    'path = "src/value.ts"',
    '',
  ].join('\n'),
  'src/example.ts': "import { value } from './value.js';\n\nexport const example = value;\n",
  'src/value.ts': 'export const value = 1;\n',
};

// The style package always loads the imports plugin, so its `lint` config must refuse the
// fixture's import between modules that the table does not allow.
const checkImports = (request: ReleaseRequest): Gate =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const folder = yield* fileSystem.makeTempDirectoryScoped({ directory: request.folder });

    yield* fileSystem.makeDirectory(join(folder, 'src'));

    for (const [name, text] of Object.entries(importsFixture)) {
      yield* fileSystem.writeFileString(join(folder, name), text);
    }

    const vitePlus = join(request.folder, 'node_modules/.bin/vp');
    const checked = yield* runProcess(vitePlus, ['lint', 'src'], { cwd: folder });
    const reported = checked.output.includes(forbiddenImport);

    if (checked.exitCode !== 0 && reported) {
      return passed;
    }

    const output = `Expected ${importsRule} to reject the fixture import.\n${checked.output}`;

    return failedAt('imports lint', output);
  });

export const gateProject = (request: ReleaseRequest): Gate =>
  Effect.gen(function* () {
    const { folder, pnpm, tarballs } = request;
    const candidate = yield* readCandidate(tarballs);

    if (candidate === undefined) {
      return noCandidate(tarballs);
    }

    const installation = yield* readInstallation(folder);

    if (installation.kind === 'missing') {
      return failedAt('project', `${folder} has no ${configFile}.`);
    }

    if (installation.kind === 'broken') {
      const reasons = installation.reasons.map((reason) => `${configFile} ${reason}`);

      return failedAt('project', reasons.join('\n'));
    }

    const installed = yield* install(request, candidate.packages);

    if (installed.exitCode !== 0) {
      return failedAt('install', installed.output);
    }

    const synced = yield* runProcess(pnpm, ['exec', 'stomme', 'sync'], { cwd: folder });

    if (synced.exitCode !== 0) {
      return failedAt('sync', synced.output);
    }

    const [executable, ...checkArguments] = installation.config.fullCheck;
    const checked = yield* runProcess(executable, checkArguments, { cwd: folder });

    if (checked.exitCode !== 0) {
      return failedAt('check', checked.output);
    }

    const imports = yield* checkImports(request);
    const library = candidate.packages.find(({ name }) => name === uiLibraryPackage);

    return imports.kind === 'failed' || library === undefined
      ? imports
      : yield* checkUiLibrary(request, library);
  });
