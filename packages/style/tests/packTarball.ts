import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { TestProject } from 'vitest/node';

import { packPackage } from './consumer.ts';

type TarballKey = 'tarball' | 'importsTarball';

declare module 'vitest' {
  export interface ProvidedContext {
    tarball: string;
    importsTarball: string;
  }
}

export const createPackSetup =
  (prefix: string, packageDirectory: string, key: TarballKey) =>
  async (project: TestProject): Promise<() => Promise<void>> => {
    const directory = await mkdtemp(join(tmpdir(), prefix));

    const removeDirectory = () => rm(directory, { recursive: true, force: true });

    try {
      project.provide(key, await packPackage(directory, packageDirectory));
    } catch (error) {
      await removeDirectory();

      throw error;
    }

    return removeDirectory;
  };

const stylePackageDirectory = fileURLToPath(new URL('../', import.meta.url));
const importsPackageDirectory = fileURLToPath(new URL('../../imports/', import.meta.url));

const packStyle = createPackSetup('style-pack-', stylePackageDirectory, 'tarball');

const packImports = createPackSetup(
  'style-imports-pack-',
  importsPackageDirectory,
  'importsTarball',
);

// Packs once per run so every runtime's test file installs the same tarballs. The style package
// depends on the imports package, which the consumer installs from its own tarball.
const packStyleAndImports = async (project: TestProject): Promise<() => Promise<void>> => {
  const removeStyle = await packStyle(project);

  try {
    const removeImports = await packImports(project);

    return async () => {
      await removeImports();
      await removeStyle();
    };
  } catch (error) {
    await removeStyle();

    throw error;
  }
};

export default packStyleAndImports;
