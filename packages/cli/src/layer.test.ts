import { expect, it } from 'vitest';

import { layerSetProblems } from './layer.ts';

it('layerSetProblems accepts known layers in any order', () => {
  expect(layerSetProblems(['react', 'pi'])).toEqual([]);
  expect(layerSetProblems(['pi', 'react'])).toEqual([]);
});

it('layerSetProblems accepts the effect layer', () => {
  expect(layerSetProblems(['effect'])).toEqual([]);
});

it('layerSetProblems accepts an empty set', () => {
  expect(layerSetProblems([])).toEqual([]);
});

it.each([
  { name: 'an unknown layer', listed: ['pi', 'missing'], named: '`missing`' },
  { name: 'a layer listed twice', listed: ['pi', 'pi'], named: '`pi`' },
])('layerSetProblems reports $name once, naming the layer', ({ listed, named }) => {
  const problems = layerSetProblems(listed);

  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain(named);
});

it('layerSetProblems reports every bad layer of one set', () => {
  expect(layerSetProblems(['missing', 'pi', 'other', 'pi'])).toHaveLength(3);
});
