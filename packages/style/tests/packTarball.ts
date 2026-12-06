import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { TestProject } from 'vitest/node';

import { packPackage } from './consumer.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    tarball: string;
    importsTarball: string;
  }
}

export const createPackSetup =
  (prefix: string, packageDirectory: string) =>
  async (project: TestProject): Promise<() => Promise<void>> => {
    const directory = await mkdtemp(join(tmpdir(), prefix));

    const removeDirectory = () => rm(directory, { recursive: true, force: true });

    try {
      project.provide('tarball', await packPackage(directory, packageDirectory));
    } catch (error) {
      await removeDirectory();

      throw error;
    }

    return removeDirectory;
  };

const stylePackageDirectory = fileURLToPath(new URL('../', import.meta.url));
const importsPackageDirectory = fileURLToPath(new URL('../../imports/', import.meta.url));

// Packs once per run so every runtime's test file installs the same tarballs. The style package
// depends on the imports package, which the consumer installs from its own tarball.
const packStyleAndImports = async (project: TestProject): Promise<() => Promise<void>> => {
  const removeStyle = await createPackSetup('style-pack-', stylePackageDirectory)(project);
  const directory = await mkdtemp(join(tmpdir(), 'style-imports-pack-'));

  const removeDirectories = async () => {
    await rm(directory, { recursive: true, force: true });
    await removeStyle();
  };

  try {
    await mkdir(directory, { recursive: true });
    project.provide('importsTarball', await packPackage(directory, importsPackageDirectory));
  } catch (error) {
    await removeDirectories();

    throw error;
  }

  return removeDirectories;
};

export default packStyleAndImports;
