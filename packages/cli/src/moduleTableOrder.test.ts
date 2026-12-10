import { expect, it } from 'vitest';

import { checkModuleTableOrder } from './moduleTableOrder.ts';

it('reports an unsorted imports list at its module row', () => {
  const problems = checkModuleTableOrder([
    { kind: 'file', name: 'config', path: 'src/config.ts', imports: ['errors', 'core'] },
  ]);

  expect(problems).toMatchObject([
    { rule: 'module-table-order', path: 'stomme.toml', key: 'config:imports' },
  ]);
});

it('reports a repeated import at its module row', () => {
  const problems = checkModuleTableOrder([
    { kind: 'file', name: 'config', path: 'src/config.ts', imports: ['core', 'core'] },
  ]);

  expect(problems).toMatchObject([
    { rule: 'module-table-order', path: 'stomme.toml', key: 'config:imports' },
  ]);
});

it('reports an unsorted public list at its module row', () => {
  const problems = checkModuleTableOrder([
    {
      kind: 'closed',
      name: 'config',
      path: 'src/config',
      public: [
        { path: 'src/config/z.ts', written: 'src/config/z.ts' },
        { path: 'src/config/a.ts', written: 'src/config/a.ts' },
      ],
      imports: [],
    },
  ]);

  expect(problems).toMatchObject([
    { rule: 'module-table-order', path: 'stomme.toml', key: 'config:public' },
  ]);
});

it('reports a repeated public path at its module row', () => {
  const problems = checkModuleTableOrder([
    {
      kind: 'closed',
      name: 'config',
      path: 'src/config',
      public: [
        { path: 'src/config/a.ts', written: 'src/config/a.ts' },
        { path: 'src/config/a.ts', written: 'src/config/a.ts' },
      ],
      imports: [],
    },
  ]);

  expect(problems).toMatchObject([
    { rule: 'module-table-order', path: 'stomme.toml', key: 'config:public' },
  ]);
});

it('reports public paths that name the same file with different spellings', () => {
  const problems = checkModuleTableOrder([
    {
      kind: 'closed',
      name: 'config',
      path: 'src/config',
      public: [
        { path: 'src/config/models.ts', written: './src/config/models.ts' },
        { path: 'src/config/models.ts', written: 'src/config/models.ts' },
      ],
      imports: [],
    },
  ]);

  expect(problems).toMatchObject([
    { rule: 'module-table-order', path: 'stomme.toml', key: 'config:public' },
  ]);
});
