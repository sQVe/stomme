import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { TestProject } from 'vitest/node';

import { packPackage } from './consumer.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    tarball: string;
  }
}

const packageDirectory = fileURLToPath(new URL('../', import.meta.url));

// Packs once per run so every runtime's test file installs the same tarball.
const packStyle = async (project: TestProject): Promise<() => Promise<void>> => {
  const directory = await mkdtemp(join(tmpdir(), 'style-pack-'));

  const removeDirectory = () => rm(directory, { recursive: true, force: true });

  try {
    project.provide('tarball', await packPackage(directory, packageDirectory));
  } catch (error) {
    await removeDirectory();

    throw error;
  }

  return removeDirectory;
};

export default packStyle;
