import { expect, it } from 'vitest';

import { pinPackages } from './packagePins.ts';

const pins = { '@sqve/stomme-ts-style': '1.0.0', '@sqve/mutation': '0.2.0' };

it('pinPackages sets each declared stomme package to its pin in both dependency fields', () => {
  const manifest = {
    name: 'project',
    dependencies: { '@sqve/mutation': '0.1.0', effect: '4.2.0' },
    devDependencies: { '@sqve/stomme-ts-style': '^0.9.0' },
  };

  const result = pinPackages(`${JSON.stringify(manifest, undefined, 2)}\n`, pins);

  expect(result.kind).toBe('changed');

  expect(result.kind === 'changed' && JSON.parse(result.text)).toEqual({
    name: 'project',
    dependencies: { '@sqve/mutation': '0.2.0', effect: '4.2.0' },
    devDependencies: { '@sqve/stomme-ts-style': '1.0.0' },
  });
});

it('pinPackages never adds a stomme package the project does not declare', () => {
  const text = `${JSON.stringify({ devDependencies: { vitest: '5.1.0' } })}\n`;

  expect(pinPackages(text, pins)).toEqual({ kind: 'unchanged' });
});

it('pinPackages leaves a manifest whose pins already match unchanged', () => {
  const text = '{"devDependencies":{"@sqve/stomme-ts-style":"1.0.0"}}';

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
