import { readFile } from 'node:fs/promises';

import { parse } from 'smol-toml';
import { expect, it } from 'vitest';

interface Manifest {
  version?: string;
}

const readJson = async (path: string): Promise<Manifest> =>
  JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8')) as Manifest;

const readToml = async (path: string) =>
  parse(await readFile(new URL(path, import.meta.url), 'utf8'));

it('is pinned at its own version in the repository packages.toml', async () => {
  const own = await readJson('../package.json');
  const pins = await readToml('../../../packages.toml');

  expect(own.version).toBeDefined();
  expect(pins['@sqve/stomme-ts-imports']).toBe(own.version);
});
