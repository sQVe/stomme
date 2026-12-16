import { readFile } from 'node:fs/promises';

import { parse } from 'smol-toml';
import { expect, it } from 'vitest';

interface Manifest {
  version?: string;
  peerDependencies?: Record<string, string>;
}

const readJson = async (path: string): Promise<Manifest> =>
  JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8')) as Manifest;

const readToml = async (path: string) =>
  parse(await readFile(new URL(path, import.meta.url), 'utf8'));

it('is pinned at its own version in the repository packages.toml', async () => {
  const own = await readJson('../package.json');
  const pins = await readToml('../../../packages.toml');

  expect(own.version).toBeDefined();
  expect(pins['@sqve/stomme-style']).toBe(own.version);
});

it('pins its vite-plus peer in the repository packages.toml', async () => {
  const own = await readJson('../package.json');
  const pins = await readToml('../../../packages.toml');
  const vitePlus = own.peerDependencies?.['vite-plus'];

  expect(vitePlus).toBeDefined();
  expect(pins['vite-plus']).toBe(vitePlus);
});
