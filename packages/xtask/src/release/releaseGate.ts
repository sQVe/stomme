import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';

import { configFile, readInstallation } from '../../../cli/src/config/config.ts';
import type { PackedPackage } from './packedPackages.ts';
import { failedAt, passed } from './releaseOutcome.ts';
import type { Gate } from './releaseOutcome.ts';
import { noCandidate, readCandidate } from './releasePin.ts';
import type { ReleaseRequest } from './releasePin.ts';
import { runProcess } from './runProcess.ts';

const tarballOverrides = (tarballs: string, packages: readonly PackedPackage[]) =>
  Object.fromEntries(
    packages.map(({ name, version, file }) => [
      `${name}@${version}`,
      `file:${join(tarballs, file)}`,
    ]),
  );

const install = (request: ReleaseRequest, packages: readonly PackedPackage[]) =>
  Effect.gen(function* () {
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

const importsPackage = '@sqve/stomme-ts-imports';

const importsLintConfig = {
  jsPlugins: [importsPackage],
  rules: { 'stomme-imports/module-boundaries': 'error' },
};

const checkImports = (request: ReleaseRequest, imports: PackedPackage): Gate =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const folder = yield* fileSystem.makeTempDirectoryScoped();
    const tarball = join(request.tarballs, imports.file);

    yield* fileSystem.writeFileString(join(folder, 'package.json'), '{ "private": true }\n');

    const installed = yield* runProcess(request.pnpm, ['add', tarball], { cwd: folder });

    if (installed.exitCode !== 0) {
      return failedAt('imports install', installed.output);
    }

    yield* fileSystem.writeFileString(
      join(folder, '.oxlintrc.json'),
      JSON.stringify(importsLintConfig),
    );

    const config = 'schema = 1\n\n[modules.example]\nentry = "src/example.ts"\n';

    yield* fileSystem.writeFileString(join(folder, 'stomme.toml'), config);
    yield* fileSystem.makeDirectory(join(folder, 'src'));
    yield* fileSystem.writeFileString(join(folder, 'src/example.ts'), 'export const value = 1;\n');

    const vitePlus = join(request.folder, 'node_modules/.bin/vp');

    const checked = yield* runProcess(vitePlus, ['lint', '--config', '.oxlintrc.json', 'src'], {
      cwd: folder,
    });

    return checked.exitCode === 0 ? passed : failedAt('imports lint', checked.output);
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

    const imports = candidate.packages.find(({ name }) => name === importsPackage);

    return imports === undefined ? passed : yield* checkImports(request, imports);
  });
