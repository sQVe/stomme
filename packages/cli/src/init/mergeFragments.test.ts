import { parse as parseToml } from 'smol-toml';
import { expect, it } from 'vitest';

import { mergeFragments } from './mergeFragments.ts';

const json = (value: unknown) => JSON.stringify(value);

const mergeTexts = (target: string, [first, ...rest]: readonly [string, ...string[]]) => {
  const fragments = rest.map((text, index) => ({ owner: `owner-${index + 1}`, text }));

  return mergeFragments(target, [{ owner: 'owner-0', text: first }, ...fragments]);
};

const textOf = (target: string, texts: readonly [string, ...string[]]) => {
  const merged = mergeTexts(target, texts);

  return merged.kind === 'merged' ? merged.text : undefined;
};

const refusalOf = (target: string, texts: readonly [string, ...string[]]) => {
  const merged = mergeTexts(target, texts);

  return merged.kind === 'refused' ? merged.refusal : undefined;
};

it('mergeFragments merges JSON objects key by key and writes the keys sorted', () => {
  const text = textOf('package.json', [
    json({ scripts: { test: 'vp test' }, name: 'demo' }),
    json({ scripts: { build: 'bun build' }, devDependencies: { react: '19.3.1' } }),
  ]);

  expect(text).toBe(
    `${JSON.stringify(
      {
        devDependencies: { react: '19.3.1' },
        name: 'demo',
        scripts: { build: 'bun build', test: 'vp test' },
      },
      undefined,
      2,
    )}\n`,
  );
});

it('mergeFragments writes a list of plain values on one line when it fits the formatter width', () => {
  const text = textOf('tsconfig.json', [
    json({ compilerOptions: { lib: ['ES2024'], strict: true } }),
    json({ include: ['src/**/*.ts', 'vite.config.ts'] }),
  ]);

  expect(text).toBe(
    [
      '{',
      '  "compilerOptions": {',
      '    "lib": ["ES2024"],',
      '    "strict": true',
      '  },',
      '  "include": ["src/**/*.ts", "vite.config.ts"]',
      '}',
      '',
    ].join('\n'),
  );
});

it('mergeFragments writes one list item per line when the list passes the formatter width', () => {
  const longName = 'a'.repeat(44);
  const text = textOf('tsconfig.json', [json({ include: [`${longName}1`, `${longName}2`] })]);

  expect(text).toBe(
    ['{', '  "include": [', `    "${longName}1",`, `    "${longName}2"`, '  ]', '}', ''].join('\n'),
  );
});

it('mergeFragments writes a list that holds an object with one item per line', () => {
  const text = textOf('tsconfig.json', [json({ plugins: [{ name: 'one' }] })]);

  expect(text).toBe(
    ['{', '  "plugins": [', '    {', '      "name": "one"', '    }', '  ]', '}', ''].join('\n'),
  );
});

it('mergeFragments keeps every distinct array item in first-seen order', () => {
  const text = textOf('package.json', [
    json({ files: ['b', { deep: [1] }, 'b', { deep: [1] }] }),
    json({ files: ['a', 'b', { deep: [1] }, 'a'] }),
  ]);

  expect(JSON.parse(text ?? '')).toEqual({ files: ['b', { deep: [1] }, 'a'] });
});

it('mergeFragments merges two equal values at one key', () => {
  const text = textOf('package.json', [json({ type: 'module' }), json({ type: 'module' })]);

  expect(JSON.parse(text ?? '')).toEqual({ type: 'module' });
});

it('mergeFragments merges TOML tables and writes the keys sorted', () => {
  const text = textOf('mise.toml', [
    '[tools]\nnode = "24"\n',
    '[tools]\nbun = "1.4.2"\n\n[tools.example]\nos = ["linux"]\nsize = 3\n',
  ]);

  expect(parseToml(text ?? '')).toEqual({
    tools: { bun: '1.4.2', example: { os: ['linux'], size: 3 }, node: '24' },
  });

  expect(text?.indexOf('bun =')).toBeLessThan(text?.indexOf('node =') ?? 0);
});

it('mergeFragments refuses two different values at one key and names both owners', () => {
  const refusal = refusalOf('package.json', [
    json({ name: 'demo' }),
    json({ scripts: { check: 'one' } }),
    json({ scripts: { check: 'two' } }),
  ]);

  expect(refusal).toEqual({
    reason: 'merge-clash',
    path: 'package.json',
    key: 'scripts.check',
    first: 'owner-1',
    second: 'owner-2',
  });
});

it('mergeFragments lets a layer replace the typecheck script of the TypeScript base', () => {
  const merged = mergeFragments('package.json', [
    { owner: 'common', text: json({ scripts: { check: 'pnpm run typecheck' } }) },
    { owner: 'typescript', text: json({ scripts: { typecheck: 'tsc --noEmit' } }) },
    { owner: 'effect', text: json({ scripts: { typecheck: 'effect-tsgo tsc --noEmit' } }) },
  ]);

  const text = merged.kind === 'merged' ? merged.text : '';

  expect(JSON.parse(text)).toEqual({
    scripts: { check: 'pnpm run typecheck', typecheck: 'effect-tsgo tsc --noEmit' },
  });
});

it('mergeFragments refuses two layers that both replace the typecheck script', () => {
  const merged = mergeFragments('package.json', [
    { owner: 'typescript', text: json({ scripts: { typecheck: 'tsc --noEmit' } }) },
    { owner: 'effect', text: json({ scripts: { typecheck: 'effect-tsgo tsc --noEmit' } }) },
    { owner: 'react', text: json({ scripts: { typecheck: 'tsc -b' } }) },
  ]);

  const refusal = merged.kind === 'refused' ? merged.refusal : undefined;

  expect(refusal).toEqual({
    reason: 'merge-clash',
    path: 'package.json',
    key: 'scripts.typecheck',
    first: 'effect',
    second: 'react',
  });
});

it('mergeFragments refuses a layer that changes another script of the TypeScript base', () => {
  const refusal = mergeFragments('package.json', [
    { owner: 'typescript', text: json({ scripts: { test: 'vp test' } }) },
    { owner: 'effect', text: json({ scripts: { test: 'vitest' } }) },
  ]);

  expect(refusal).toMatchObject({ kind: 'refused', refusal: { key: 'scripts.test' } });
});

it('mergeFragments refuses a TOML value that differs from an earlier one', () => {
  const refusal = refusalOf('mise.toml', ['[tools]\nnode = "24"\n', '[tools]\nnode = "22"\n']);

  expect(refusal).toMatchObject({ reason: 'merge-clash', path: 'mise.toml', key: 'tools.node' });
});

it('mergeFragments refuses an array where an earlier fragment has an object', () => {
  const refusal = refusalOf('package.json', [json({ name: 'demo' }), json(['demo'])]);

  expect(refusal).toEqual({
    reason: 'merge-clash',
    path: 'package.json',
    key: '',
    first: 'owner-0',
    second: 'owner-1',
  });
});

it('mergeFragments refuses a target that is not JSON or TOML', () => {
  const refusal = refusalOf('pnpm-workspace.yaml', ['a: 1\n', 'b: 2\n']);

  expect(refusal).toEqual({ reason: 'merge-target', path: 'pnpm-workspace.yaml' });
});

it.each([
  { target: 'package.json', broken: '{ "name": ' },
  { target: 'mise.toml', broken: '[tools\n' },
])('mergeFragments refuses a $target fragment that does not parse', ({ target, broken }) => {
  const valid = target.endsWith('.json') ? '{}' : '';
  const refusal = refusalOf(target, [valid, broken]);

  expect(refusal).toMatchObject({ reason: 'invalid-fragment', path: target, owner: 'owner-1' });
});
