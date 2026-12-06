import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { configFile, installationProblems, readInstallation } from '../config/config.ts';
import { syncedFolder } from '../config/configText.ts';
import type { Config } from '../config/configText.ts';
import { agentsFile, findBlock, renderBlock, replaceBlock } from './agentsBlock.ts';
import { readFoundation, syncedSet } from './foundation.ts';
import type { Release } from './foundation.ts';
import {
  entryKind,
  isStagingName,
  planOwned,
  readExisting,
  readRecordAt,
  removeFile,
  staleStagingIn,
  writeFile,
} from './ownedFiles.ts';
import { pinPackages } from './packagePins.ts';
import { brokenLink, linkTargets, relativeLink, resolveLink } from './syncedLinks.ts';
import type { SyncedFile } from './syncedLinks.ts';
import { contentHash, recordFile, renderRecord } from './syncRecord.ts';
import type { SyncRecord } from './syncRecord.ts';
import { refuse } from './syncRefusal.ts';
import type { SyncRefusal } from './syncRefusal.ts';

type Files<Value> = Effect.Effect<
  Value,
  SyncRefusal | PlatformError.PlatformError,
  FileSystem.FileSystem
>;

interface BlockPlan {
  readonly text: string | undefined;
  readonly digest: string | undefined;
}

const recordPath = `${syncedFolder}/${recordFile}`;
const manifestFile = 'package.json';

const readConfig = (root: string): Files<Config> =>
  Effect.gen(function* () {
    const installation = yield* readInstallation(root);

    if (installation.kind === 'valid') {
      return installation.config;
    }

    const reason = installation.kind === 'missing' ? 'no-stomme' : 'broken-installation';
    const problems = installationProblems(installation);

    return yield* refuse({ reason, path: configFile, problems });
  });

// Every file under the synced folder. A staging file left by a crashed run is stale; any other
// file sync does not own is the project's mistake.
const unownedFiles = (root: string, owned: ReadonlySet<string>): Files<string[]> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const stale: string[] = [];
    const folders = [syncedFolder];

    if ((yield* entryKind(join(root, syncedFolder))) === 'missing') {
      return stale;
    }

    for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
      const names = yield* fileSystem.readDirectory(join(root, folder));

      for (const name of names) {
        const path = `${folder}/${name}`;
        const kind = yield* entryKind(join(root, path));
        const key = path.slice(syncedFolder.length + 1);

        if (kind === 'directory') {
          folders.push(path);

          continue;
        }

        if (kind === 'link') {
          return yield* refuse({ reason: 'symbolic-link', path });
        }

        if (kind !== 'file') {
          return yield* refuse({ reason: 'not-a-file', path });
        }

        if (owned.has(key) || key === recordFile) {
          continue;
        }

        if (!isStagingName(name)) {
          return yield* refuse({ reason: 'extra-file', path });
        }

        stale.push(path);
      }
    }

    return stale;
  });

const blockLinkProblem = (root: string, block: string, files: readonly SyncedFile[]) =>
  Effect.gen(function* () {
    const synced = new Set(files.map(({ key }) => `${syncedFolder}/${key}`));

    for (const target of linkTargets(block)) {
      const link = relativeLink(target);
      const resolved = link === undefined ? undefined : resolveLink('', link.path);
      const isSynced = resolved !== undefined && synced.has(resolved);

      if (link === undefined || isSynced) {
        continue;
      }

      const exists = resolved !== undefined && (yield* entryKind(join(root, resolved))) === 'file';

      if (!exists) {
        return target;
      }
    }

    return undefined;
  });

const readExistingText = (root: string, path: string) =>
  Effect.gen(function* () {
    const bytes = yield* readExisting(root, path);

    if (bytes === undefined) {
      return undefined;
    }

    let text: string;

    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch (error) {
      if (!(error instanceof TypeError)) {
        throw error;
      }

      return yield* refuse({ reason: 'not-text', path });
    }

    const prefix = text.startsWith('\uFEFF') ? '\uFEFF' : '';

    return { prefix, text: text.slice(prefix.length) };
  });

// The markers claim the block for stomme. With no record, as on a project's first sync, the
// block is replaced; with a record, only a block that still matches its hash is.
const planBlock = (
  root: string,
  config: Config,
  files: readonly SyncedFile[],
  record: SyncRecord | undefined,
): Files<BlockPlan> =>
  Effect.gen(function* () {
    const file = yield* readExistingText(root, agentsFile);

    if (file === undefined) {
      return { text: undefined, digest: undefined };
    }

    const { prefix, text: existing } = file;
    const search = findBlock(existing);

    if (search.kind === 'broken') {
      const { problem, marker } = search;

      return yield* refuse({ reason: 'block-markers', path: agentsFile, problem, marker });
    }

    const block = renderBlock({ layers: config.layers, fullCheck: config.fullCheck });
    const missingTarget = yield* blockLinkProblem(root, block, files);

    if (missingTarget !== undefined) {
      return yield* refuse({ reason: 'block-link', path: agentsFile, target: missingTarget });
    }

    const digest = contentHash(block);
    const current = search.kind === 'found' ? existing.slice(search.start, search.end) : undefined;

    if (current === block) {
      return { text: undefined, digest };
    }

    const isEdited =
      current !== undefined && record !== undefined && record.agents !== contentHash(current);

    if (isEdited) {
      return yield* refuse({ reason: 'edited', path: agentsFile });
    }

    const updated = replaceBlock(existing, search, block);

    return { text: prefix + updated, digest };
  });

const planManifest = (
  root: string,
  packagePins: Readonly<Record<string, string>>,
): Files<string | undefined> =>
  Effect.gen(function* () {
    const file = yield* readExistingText(root, manifestFile);

    if (file === undefined) {
      return undefined;
    }

    const pinned = pinPackages(file.text, packagePins);

    if (pinned.kind === 'broken') {
      return yield* refuse({
        reason: 'package-manifest',
        path: manifestFile,
        problem: pinned.reason,
      });
    }

    return pinned.kind === 'changed' ? file.prefix + pinned.text : undefined;
  });

// Checks everything before the first write, so a refusal leaves the project as it was. The
// record is written last, so a run that stops early is repeated in full.
export const syncProject = (
  root: string,
  { foundation: foundationFolder, version, packagePins }: Release,
): Effect.Effect<void, SyncRefusal | PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const config = yield* readConfig(root);
    const foundation = yield* readFoundation(foundationFolder);
    const files = syncedSet(foundation, config.layers);
    const broken = brokenLink(files);

    if (broken !== undefined) {
      const path = `${syncedFolder}/${broken.path}`;

      yield* refuse({ reason: 'broken-link', path, target: broken.target });
    }

    const record = yield* readRecordAt(root, recordPath);
    const plan = yield* planOwned(root, syncedFolder, files, record);
    const owned = new Set([...Object.keys(plan.hashes), ...Object.keys(record?.files ?? {})]);
    const staleInFolder = yield* unownedFiles(root, owned);
    const block = yield* planBlock(root, config, files, record);
    const manifest = yield* planManifest(root, packagePins);
    const staleBesideAgents = yield* staleStagingIn(root, '.');

    for (const path of [...staleInFolder, ...staleBesideAgents]) {
      yield* removeFile(root, path);
    }

    for (const file of plan.writes) {
      yield* writeFile(root, `${syncedFolder}/${file.key}`, file.content);
    }

    if (block.text !== undefined) {
      yield* writeFile(root, agentsFile, block.text);
    }

    if (manifest !== undefined) {
      yield* writeFile(root, manifestFile, manifest);
    }

    for (const key of plan.deletes) {
      yield* removeFile(root, `${syncedFolder}/${key}`);
    }

    const nextRecord = { version, agents: block.digest, files: plan.hashes };

    yield* writeFile(root, recordPath, renderRecord(nextRecord));
  });
