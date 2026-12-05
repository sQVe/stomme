import { expect, it } from 'vitest';

import { ruleIds } from './rule.ts';
import type { RuleMetadata } from './rule.ts';
import { renderRuleTable, ruleTableRow } from './ruleTable.ts';

const metadata = (changes: Partial<RuleMetadata>): RuleMetadata => ({
  summary: 'Summary.',
  owner: 'common',
  applies: 'always',
  fields: [],
  enforcement: { kind: 'guidanceOnly' },
  ...changes,
});

const cells = (row: string) => row.split(' | ');

it('ruleTableRow writes the ID, summary, owner, and applies cells', () => {
  const row = ruleTableRow('role-name', metadata({ summary: 'A role.', applies: 'sometimes' }));

  const firstCells = cells(row).slice(0, 4);

  expect(firstCells).toEqual(['| `role-name`', 'A role.', 'common', 'sometimes']);
});

it('ruleTableRow names a layer owner', () => {
  const row = ruleTableRow('role-name', metadata({ owner: { layer: 'react' } }));

  expect(cells(row)[2]).toBe('layer `react`');
});

it.each([
  { fields: [], cell: 'none' },
  { fields: ['roles', 'layers'], cell: '`roles`, `layers`' },
])('ruleTableRow writes the fields $fields as $cell', ({ fields, cell }) => {
  const row = ruleTableRow('role-name', metadata({ fields }));

  expect(cells(row)[4]).toBe(cell);
});

it.each<{ name: string; enforcement: RuleMetadata['enforcement']; expected: string[] }>([
  {
    name: 'an enforced rule',
    enforcement: { kind: 'enforced', checker: 'src/role.ts' },
    expected: ['src/role.ts', 'packages/cli/tests/fixtures/rules/role-name', 'enforced |'],
  },
  {
    name: 'a partly enforced rule',
    enforcement: { kind: 'enforced', checker: 'src/role.ts', unenforced: 'odd names' },
    expected: [
      'src/role.ts',
      'packages/cli/tests/fixtures/rules/role-name',
      'partial; not enforced: odd names |',
    ],
  },
  {
    name: 'a rule that is not ported',
    enforcement: { kind: 'notPorted' },
    expected: ['not ported', 'packages/cli/tests/fixtures/rules/role-name', 'enforced |'],
  },
  {
    name: 'a partly enforced rule that is not ported',
    enforcement: { kind: 'notPorted', unenforced: 'odd names' },
    expected: [
      'not ported',
      'packages/cli/tests/fixtures/rules/role-name',
      'partial; not enforced: odd names |',
    ],
  },
  {
    name: 'a rule the imports plugin owns',
    enforcement: { kind: 'pluginOwned', checker: 'plugin.ts', tests: 'plugin.test.ts' },
    expected: ['plugin.ts', 'plugin.test.ts', 'plugin-owned |'],
  },
  {
    name: 'a guidance rule',
    enforcement: { kind: 'guidanceOnly' },
    expected: ['none', 'none', 'guidance only |'],
  },
  {
    name: 'a project-local rule',
    enforcement: { kind: 'projectLocal' },
    expected: ['none', 'none', 'project-local |'],
  },
])(
  'ruleTableRow writes the checker, fixtures, and status of $name',
  ({ enforcement, expected }) => {
    const row = ruleTableRow('role-name', metadata({ enforcement }));

    const enforcementCells = cells(row).slice(5);

    expect(enforcementCells).toEqual(expected);
  },
);

it('renderRuleTable writes one row for each rule, in registry order, and ends with a line break', () => {
  const table = renderRuleTable();
  const rows = table.split('\n').filter((line) => line.startsWith('| `'));

  expect(rows.map((row) => cells(row)[0])).toEqual(ruleIds.map((id) => `| \`${id}\``));
  expect(table.endsWith('|\n')).toBe(true);
});
