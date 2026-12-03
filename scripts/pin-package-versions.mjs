// Sets each packages.toml pin to the version of the local package with that name. Changesets bumps
// packages/*/package.json but not packages.toml.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const pinFile = 'packages.toml';
const packagesFolder = 'packages';

function readLocalVersions() {
  const versions = new Map();

  for (const folder of readdirSync(packagesFolder)) {
    const manifestPath = join(packagesFolder, folder, 'package.json');

    if (!existsSync(manifestPath)) {
      continue;
    }

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

    versions.set(manifest.name, manifest.version);
  }

  return versions;
}

function pinLine(line, versions) {
  const match = /^("([^"]+)" = )"[^"]*"$/.exec(line);
  const version = match === null ? undefined : versions.get(match[2]);

  if (version === undefined) {
    return line;
  }

  return `${match[1]}"${version}"`;
}

const versions = readLocalVersions();
const lines = readFileSync(pinFile, 'utf8').split('\n');
const pinned = lines.map((line) => pinLine(line, versions));

writeFileSync(pinFile, pinned.join('\n'));
