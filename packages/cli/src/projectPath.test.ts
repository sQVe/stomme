import { expect, it } from 'vitest';

import { hasParentPart, isInsideFolder, normalizePath } from './projectPath.ts';

it.each([
  ['src/a.ts', 'src/a.ts'],
  ['./src//a.ts', 'src/a.ts'],
  ['src/./a.ts/', 'src/a.ts'],
  ['.', ''],
  ['', ''],
])('normalizePath reads %j as %j, and reads its own result unchanged', (path, normalized) => {
  expect(normalizePath(path)).toBe(normalized);
  expect(normalizePath(normalized)).toBe(normalized);
});

it.each([
  ['../src', true],
  ['src/../a.ts', true],
  ['src/..a.ts', false],
  ['src/a.ts', false],
])('hasParentPart reads %j as %j', (path, expected) => {
  expect(hasParentPart(path)).toBe(expected);
});

it.each([
  ['docs/stomme', true],
  ['docs/stomme/guide.md', true],
  ['docs/stomme-notes.md', false],
  ['docs', false],
])('isInsideFolder reads %j in docs/stomme as %j', (path, expected) => {
  expect(isInsideFolder(path, 'docs/stomme')).toBe(expected);
});
