import { join } from 'node:path';

import { Effect } from 'effect';

import { configFile, readInstallation } from '../../../cli/src/config/config.ts';
import type { PackedPackage } from './packedPackages.ts';
import { failedAt, passed } from './releaseOutcome.ts';
import type { Gate } from './releaseOutcome.ts';
import { noCandidate, readCandidate } from './releasePin.ts';
import type { ReleaseRequest } from './releasePin.ts';
import { runProcess } from './runProcess.ts';

// An override for a version applies only where the project asks for that version, so a package
// that the project pins at an earlier version still comes from npm.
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

    return checked.exitCode === 0 ? passed : failedAt('check', checked.output);
  });
