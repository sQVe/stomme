import { expect, it } from 'vitest';

import { findPackagePinProblems, pinPackages } from './packagePins.ts';

const pins = { '@sqve/stomme-style': '1.0.0', '@sqve/mutation': '0.2.0' };

it('pinPackages sets each declared stomme package to its pin in both dependency fields', () => {
  const manifest = {
    name: 'project',
    dependencies: { '@sqve/mutation': '0.1.0', effect: '4.2.0' },
    devDependencies: { '@sqve/stomme-style': '^0.9.0' },
  };

  const result = pinPackages(`${JSON.stringify(manifest, undefined, 2)}\n`, pins);

  expect(result.kind).toBe('changed');

  expect(result.kind === 'changed' && JSON.parse(result.text)).toEqual({
    name: 'project',
    dependencies: { '@sqve/mutation': '0.2.0', effect: '4.2.0' },
    devDependencies: { '@sqve/stomme-style': '1.0.0' },
  });
});

it('pinPackages never adds a stomme package the project does not declare', () => {
  const text = `${JSON.stringify({ devDependencies: { vitest: '5.1.0' } })}\n`;

  expect(pinPackages(text, pins)).toEqual({ kind: 'unchanged' });
});

it('pinPackages leaves a manifest whose pins already match unchanged', () => {
  const text = '{"devDependencies":{"@sqve/stomme-style":"1.0.0"}}';

  expect(pinPackages(text, pins)).toEqual({ kind: 'unchanged' });
});

it.each([
  { name: 'text that is not JSON', text: '{' },
  { name: 'a root that is not an object', text: '[]' },
  { name: 'dependencies that are not an object', text: '{"dependencies":[]}' },
  { name: 'devDependencies that are not an object', text: '{"devDependencies":"x"}' },
  {
    name: 'a stomme package version that is not a string',
    text: '{"dependencies":{"@sqve/mutation":2}}',
  },
])('pinPackages rejects $name', ({ text }) => {
  expect(pinPackages(text, pins).kind).toBe('broken');
});

const problemCount = (manifest: unknown) =>
  findPackagePinProblems(JSON.stringify(manifest), pins).length;

it.each([
  { name: 'another version', manifest: { dependencies: { '@sqve/mutation': '0.1.1' } } },
  {
    name: 'a range that holds the pin',
    manifest: { devDependencies: { '@sqve/stomme-style': '^1.0.0' } },
  },
  { name: 'a version that is not a string', manifest: { dependencies: { '@sqve/mutation': 2 } } },
])('findPackagePinProblems reports a stomme package with $name', ({ manifest }) => {
  expect(problemCount(manifest)).toBe(1);
});

it('findPackagePinProblems reports each unpinned package in each dependency field', () => {
  const manifest = {
    dependencies: { '@sqve/mutation': '0.1.0', '@sqve/stomme-style': '0.9.0' },
    devDependencies: { '@sqve/mutation': '0.1.0', '@sqve/stomme-style': '1.0.0' },
  };

  expect(problemCount(manifest)).toBe(3);
});

it.each([
  { name: 'text that is not JSON', text: '{ not json' },
  { name: 'a JSON array', text: '[]' },
  { name: 'dependencies that are not an object', text: '{"dependencies":"x"}' },
  { name: 'devDependencies that are an array', text: '{"devDependencies":[]}' },
])('findPackagePinProblems reports $name', ({ text }) => {
  expect(findPackagePinProblems(text, pins)).toHaveLength(1);
});

it.each([
  {
    name: 'pins every stomme package it declares, in either field',
    manifest: {
      dependencies: { '@sqve/mutation': '0.2.0', effect: '^4.0.0' },
      devDependencies: { '@sqve/stomme-style': '1.0.0' },
    },
  },
  { name: 'declares no stomme package', manifest: { dependencies: { 'left-pad': '^1.3.0' } } },
  { name: 'has no dependency field', manifest: { name: 'project' } },
  {
    name: 'names a stomme package outside the dependency fields',
    manifest: { peerDependencies: { '@sqve/mutation': '0.1.0' }, '@sqve/mutation': '0.1.0' },
  },
])('findPackagePinProblems accepts a manifest that $name', ({ manifest }) => {
  expect(problemCount(manifest)).toBe(0);
});

it.each([
  { field: 'dependencies', name: '@sqve/stomme-ts-style' },
  { field: 'devDependencies', name: '@sqve/stomme-ts-imports' },
])('findPackagePinProblems reports the retired $name in $field', ({ field, name }) => {
  const text = JSON.stringify({ [field]: { [name]: '3.0.0' } });

  const problems = findPackagePinProblems(text, pins);

  expect(problems.map(({ kind }) => kind)).toEqual(['retired']);
  expect(problems[0]?.message).toContain('`@sqve/stomme-style`');
});

it('findPackagePinProblems accepts a retired name outside the dependency fields', () => {
  const manifest = { peerDependencies: { '@sqve/stomme-ts-style': '3.0.0' } };

  expect(problemCount(manifest)).toBe(0);
});

it('findPackagePinProblems reports a non-string pin as a broken manifest', () => {
  const text = '{"dependencies":{"@sqve/stomme-style":1,"@sqve/mutation":"0.1.0"}}';

  expect(findPackagePinProblems(text, pins)).toMatchObject([{ kind: 'broken' }]);
});
