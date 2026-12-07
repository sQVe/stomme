import { posix } from 'node:path';

import { isSkippedFolder } from '../fileName/fileName.ts';

export interface ChangedPath {
  readonly base: string;
  readonly current: string;
}

export interface AddedLine {
  readonly line: number;
  readonly text: string;
}

const checkedName = /\.tsx?$/u;

// The check reads `.ts` and `.tsx` sources outside the folders the source walk skips.
const isChecked = (path: string): boolean => {
  const folders = posix.dirname(path).split('/');
  const inSkippedFolder = folders.some((folder) => folder !== '.' && isSkippedFolder(folder));

  return checkedName.test(path) && !path.endsWith('.d.ts') && !inSkippedFolder;
};

// Reads `git diff --name-status -z` output. A rename keeps its base path, so its deleted cases
// compare with the target's file. A checked file renamed to an unchecked name is compared as
// deleted, and an unchecked file renamed to a checked name as added, so every line it brings in
// counts as added.
export const changedPaths = (output: string): ChangedPath[] => {
  const parts = output.split('\0');
  const paths: ChangedPath[] = [];

  for (let index = 0; index + 1 < parts.length; index += 2) {
    const status = parts[index] ?? '';
    const path = parts[index + 1] ?? '';
    const isRename = status.startsWith('R') || status.startsWith('C');
    const current = isRename ? (parts[index + 2] ?? '') : path;

    if (isRename) {
      index += 1;
    }

    if (isChecked(current)) {
      const base = isChecked(path) ? path : current;

      paths.push({ base, current });
    } else if (isRename && isChecked(path)) {
      paths.push({ base: path, current: path });
    }
  }

  return paths;
};

const hunkStart = /^@@ -\S+ \+(\d+)(?:,\d+)? @@/u;

// Reads a `--unified=0` diff of one file and numbers each added line in the current file.
export const addedLines = (diff: string): AddedLine[] => {
  const lines: AddedLine[] = [];
  let next: number | undefined;

  for (const raw of diff.split('\n')) {
    const start = hunkStart.exec(raw)?.[1];

    if (start !== undefined) {
      next = Number(start);

      continue;
    }

    if (next === undefined) {
      continue;
    }

    if (raw.startsWith('+')) {
      lines.push({ line: next, text: raw.slice(1) });
      next += 1;
    } else if (raw.startsWith(' ')) {
      next += 1;
    }
  }

  return lines;
};
