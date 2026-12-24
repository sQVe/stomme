import { expect, it } from 'vitest';

import { layerSetProblems } from './layer.ts';

it('layerSetProblems accepts known layers in any order', () => {
  expect(layerSetProblems(['react', 'effect'])).toEqual([]);
  expect(layerSetProblems(['effect', 'react'])).toEqual([]);
});

it('layerSetProblems accepts the effect layer', () => {
  expect(layerSetProblems(['effect'])).toEqual([]);
});

it('layerSetProblems accepts effect-ui with the effect layer it requires, in any order', () => {
  expect(layerSetProblems(['effect-ui', 'effect'])).toEqual([]);
  expect(layerSetProblems(['effect', 'effect-ui'])).toEqual([]);
});

it('layerSetProblems reports effect-ui without effect, naming both layers', () => {
  const problems = layerSetProblems(['effect-ui', 'react']);

  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain('`effect-ui`');
  expect(problems[0]).toContain('`effect`');
});

it('layerSetProblems accepts an empty set', () => {
  expect(layerSetProblems([])).toEqual([]);
});

it.each([
  { name: 'an unknown layer', listed: ['effect', 'missing'], named: '`missing`' },
  { name: 'a layer listed twice', listed: ['effect', 'effect'], named: '`effect`' },
])('layerSetProblems reports $name once, naming the layer', ({ listed, named }) => {
  const problems = layerSetProblems(listed);

  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain(named);
});

it('layerSetProblems reports every bad layer of one set', () => {
  expect(layerSetProblems(['missing', 'effect', 'other', 'effect'])).toHaveLength(3);
});

it.each(['herdr', 'pi'])('layerSetProblems reports the removed %s layer as unknown', (layer) => {
  expect(layerSetProblems([layer])).toEqual([`lists unknown layer \`${layer}\``]);
});
