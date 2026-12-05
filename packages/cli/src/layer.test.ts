import { expect, it } from 'vitest';

import { layerSetProblems } from './layer.ts';
import type { LayerCatalog } from './layer.ts';

const catalog: LayerCatalog = {
  base: { requires: [], conflicts: [] },
  widgets: { requires: ['base'], conflicts: [] },
  canvas: { requires: [], conflicts: ['widgets'] },
  plain: { requires: [], conflicts: [] },
};

it('layerSetProblems accepts layers in either order', () => {
  expect(layerSetProblems(catalog, ['widgets', 'base'])).toEqual([]);
  expect(layerSetProblems(catalog, ['base', 'widgets'])).toEqual([]);
});

it('layerSetProblems accepts an empty set', () => {
  expect(layerSetProblems(catalog, [])).toEqual([]);
});

it.each([
  { name: 'an unknown layer', listed: ['plain', 'missing'], named: ['`missing`'] },
  { name: 'a layer listed twice', listed: ['plain', 'plain'], named: ['`plain`'] },
  { name: 'a missing required layer', listed: ['widgets'], named: ['`widgets`', '`base`'] },
  {
    name: 'a conflict its first layer declares',
    listed: ['canvas', 'base', 'widgets'],
    named: ['`canvas`', '`widgets`'],
  },
  {
    name: 'a conflict its second layer declares',
    listed: ['base', 'widgets', 'canvas'],
    named: ['`canvas`', '`widgets`'],
  },
])('layerSetProblems reports $name once, naming the layers', ({ listed, named }) => {
  const problems = layerSetProblems(catalog, listed);

  expect(problems).toHaveLength(1);

  for (const layer of named) {
    expect(problems[0]).toContain(layer);
  }
});

it('layerSetProblems reports every bad layer of one set', () => {
  expect(layerSetProblems(catalog, ['missing', 'widgets', 'other'])).toHaveLength(3);
});
