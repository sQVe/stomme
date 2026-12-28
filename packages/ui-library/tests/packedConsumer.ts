import { execFile } from 'node:child_process';
import { cp, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import type { TestProject } from 'vitest/node';

import manifest from '../package.json' with { type: 'json' };

declare module 'vitest' {
  export interface ProvidedContext {
    /** Holds the projects of `tests/project`, which use the packed package. */
    consumer: string;
  }
}

const packageDirectory = fileURLToPath(new URL('../', import.meta.url));
const run = promisify(execFile);

const writePackage = (directory: string, name: string, devDependencies = {}) => {
  const text = JSON.stringify({ name, private: true, type: 'module', devDependencies });

  return writeFile(join(directory, 'package.json'), text);
};

const install = async (directory: string) => {
  await run('pnpm', ['pack', '--pack-destination', directory], { cwd: packageDirectory });

  const tarball = (await readdir(directory)).find((name) => name.endsWith('.tgz'));

  if (tarball === undefined) {
    throw new Error(`pnpm pack wrote no tarball to ${directory}`);
  }

  await cp(join(packageDirectory, 'tests/project'), directory, { recursive: true });
  await writePackage(join(directory, 'good'), 'good');
  await writePackage(join(directory, 'faulty'), 'faulty');
  await writePackage(join(directory, 'rooted'), 'rooted');
  await writePackage(join(directory, 'dark'), 'dark');
  await writePackage(join(directory, 'without'), 'without');

  // Vite serves the installed packages only inside the workspace that this file marks.
  await writeFile(join(directory, 'pnpm-workspace.yaml'), 'packages: []\n');

  await writePackage(directory, 'consumer', {
    [manifest.name]: `file:${join(directory, tarball)}`,
    ...manifest.peerDependencies,
    typescript: manifest.devDependencies.typescript,
  });

  await run('pnpm', ['install'], { cwd: directory });
};

// Packs and installs once per run, so every test uses the package as a project gets it.
const packedConsumer = async (project: TestProject): Promise<() => Promise<void>> => {
  const directory = await mkdtemp(join(tmpdir(), 'ui-library-'));
  const removeDirectory = () => rm(directory, { recursive: true, force: true });

  try {
    await install(directory);
    project.provide('consumer', directory);
  } catch (error) {
    await removeDirectory();

    throw error;
  }

  return removeDirectory;
};

export default packedConsumer;
