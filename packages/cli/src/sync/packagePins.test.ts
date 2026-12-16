import { expect, it } from 'vitest';

import { inspectPackageManifest, pinPackages } from './packagePins.ts';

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

const cliVersion = '0.9.0';

const problemCount = (manifest: unknown) =>
  inspectPackageManifest(JSON.stringify(manifest), pins, cliVersion).problems.length;

it.each([
  { name: 'another version', manifest: { dependencies: { '@sqve/mutation': '0.1.1' } } },
  {
    name: 'a range that holds the pin',
    manifest: { devDependencies: { '@sqve/stomme-style': '^1.0.0' } },
  },
  { name: 'a version that is not a string', manifest: { dependencies: { '@sqve/mutation': 2 } } },
])('inspectPackageManifest reports a stomme package with $name', ({ manifest }) => {
  expect(problemCount(manifest)).toBe(1);
});

it('inspectPackageManifest reports each unpinned package in each dependency field', () => {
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
])('inspectPackageManifest reports $name', ({ text }) => {
  expect(inspectPackageManifest(text, pins, cliVersion).problems).toHaveLength(1);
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
])('inspectPackageManifest accepts a manifest that $name', ({ manifest }) => {
  expect(problemCount(manifest)).toBe(0);
});

it('inspectPackageManifest reports a non-string pin as a broken manifest', () => {
  const text = '{"dependencies":{"@sqve/stomme-style":1,"@sqve/mutation":"0.1.0"}}';

  expect(inspectPackageManifest(text, pins, cliVersion).problems).toMatchObject([
    { kind: 'broken' },
  ]);
});

it.each([
  {
    name: 'a caret range matching the running version',
    manifest: { devDependencies: { '@sqve/stomme': `^${cliVersion}` } },
    declared: `^${cliVersion}`,
  },
  {
    name: 'another exact version in devDependencies',
    manifest: { devDependencies: { '@sqve/stomme': '0.8.0' } },
    declared: '0.8.0',
  },
])(
  'inspectPackageManifest reports @sqve/stomme with $name and names the exact version fix',
  ({ manifest, declared }) => {
    const { problems } = inspectPackageManifest(JSON.stringify(manifest), pins, cliVersion);

    expect(problems).toEqual([
      {
        kind: 'mismatch',
        message: `uses \`@sqve/stomme\` ${declared}; pin it to the exact version ${cliVersion}`,
      },
    ]);
  },
);

it.each([
  { name: 'the exact running version', version: cliVersion },
  { name: 'a range', version: `^${cliVersion}` },
])(
  'inspectPackageManifest reports @sqve/stomme declared under dependencies with $name',
  ({ version }) => {
    const manifest = { dependencies: { '@sqve/stomme': version } };
    const { problems } = inspectPackageManifest(JSON.stringify(manifest), pins, cliVersion);

    expect(problems).toEqual([
      {
        kind: 'mismatch',
        message: `declares \`@sqve/stomme\` under \`dependencies\`; move it to \`devDependencies\` at exact version ${cliVersion}`,
      },
    ]);
  },
);

it('inspectPackageManifest reports a non-string @sqve/stomme version as a broken manifest', () => {
  const text = '{"devDependencies":{"@sqve/stomme":1}}';

  expect(inspectPackageManifest(text, pins, cliVersion).problems).toMatchObject([
    { kind: 'broken' },
  ]);
});

it('inspectPackageManifest accepts @sqve/stomme pinned to the exact running version', () => {
  const manifest = { devDependencies: { '@sqve/stomme': cliVersion } };

  expect(problemCount(manifest)).toBe(0);
});

it('pinPackages leaves a non-exact @sqve/stomme version unchanged', () => {
  const text = `{"devDependencies":{"@sqve/stomme":"^${cliVersion}"}}\n`;

  expect(pinPackages(text, pins)).toEqual({ kind: 'unchanged' });
});
