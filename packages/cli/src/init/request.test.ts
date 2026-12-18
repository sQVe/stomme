import { expect, it } from 'vitest';

import { parseInitArguments } from './request.ts';

const requestOf = (commandArguments: readonly string[]) => {
  const parsed = parseInitArguments(commandArguments);

  return parsed.kind === 'request' ? parsed.request : undefined;
};

const refusalOf = (commandArguments: readonly string[]) => {
  const parsed = parseInitArguments(commandArguments);

  return parsed.kind === 'refused' ? parsed.refusal : undefined;
};

it('parseInitArguments reads the flags in any order and sorts the layers', () => {
  const request = requestOf(['--layers', 'react,effect', '--name', 'demo-2']);

  expect(request).toEqual({ name: 'demo-2', layers: ['effect', 'react'] });
});

it.each([
  { name: 'no layers flag', commandArguments: ['--name', 'demo'] },
  { name: 'an empty layers value', commandArguments: ['--name', 'demo', '--layers', ''] },
])('parseInitArguments selects no layer for $name', ({ commandArguments }) => {
  expect(requestOf(commandArguments)).toEqual({ name: 'demo', layers: [] });
});

it.each(['--roles', '--language', 'demo'])(
  'parseInitArguments refuses the unknown flag %s',
  (flag) => {
    const refusal = refusalOf(['--name', 'demo', flag, 'value']);

    expect(refusal).toEqual({ reason: 'unknown-flag', flag });
  },
);

it('parseInitArguments refuses a flag that is listed twice', () => {
  const refusal = refusalOf(['--name', 'demo', '--layers', 'effect', '--layers', 'react']);

  expect(refusal).toEqual({ reason: 'repeated-flag', flag: '--layers' });
});

it('parseInitArguments refuses a flag without a value', () => {
  const refusal = refusalOf(['--name', 'demo', '--layers']);

  expect(refusal).toEqual({ reason: 'missing-value', flag: '--layers' });
});

it('parseInitArguments refuses a request without a name', () => {
  const refusal = refusalOf(['--layers', 'effect']);

  expect(refusal).toEqual({ reason: 'missing-flag', flag: '--name' });
});

it.each(['', 'Demo', '2demo', '-demo', 'de_mo', 'demo.app', 'démo'])(
  'parseInitArguments refuses the name "%s"',
  (name) => {
    expect(refusalOf(['--name', name])).toEqual({ reason: 'invalid-name', name });
  },
);

it('parseInitArguments accepts a name of 214 characters and refuses a longer one', () => {
  const longest = 'a'.repeat(214);
  const tooLong = `${longest}a`;

  expect(requestOf(['--name', longest])).toEqual({ name: longest, layers: [] });
  expect(refusalOf(['--name', tooLong])).toEqual({ reason: 'long-name', name: tooLong });
});

it.each([
  { name: 'an unknown layer', layers: 'effect,vue' },
  { name: 'a layer that is listed twice', layers: 'effect,effect' },
  { name: 'an empty layer name', layers: 'effect,' },
])('parseInitArguments refuses $name', ({ layers }) => {
  const refusal = refusalOf(['--name', 'demo', '--layers', layers]);

  expect(refusal?.reason).toBe('invalid-layers');
});
