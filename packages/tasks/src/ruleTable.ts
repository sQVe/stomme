import { ruleFixtures, ruleIds, rules } from '../../cli/src/rule.ts';
import type { Enforcement, Rule, RuleMetadata, RuleOwner } from '../../cli/src/rule.ts';

const header = `# Rules

stomme generates this file from its rule registry. Paths are relative to the stomme repository
root. \`not ported\` marks a rule whose checker has no TypeScript implementation yet, so it is not
enforced. The Status column names what a partly enforced rule does not detect.

| ID | Rule | Owner | Applies | \`stomme.toml\` fields | Checker | Fixtures | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
`;

const ownerCell = (owner: RuleOwner) =>
  typeof owner === 'string' ? owner : `layer \`${owner.layer}\``;

const fieldsCell = (fields: readonly string[]) =>
  fields.length === 0 ? 'none' : fields.map((field) => `\`${field}\``).join(', ');

const statusOf = (unenforced: string | undefined) =>
  unenforced === undefined ? 'enforced' : `partial; not enforced: ${unenforced}`;

const enforcementCells = (id: Rule, enforcement: Enforcement): readonly string[] => {
  if (enforcement.kind === 'enforced') {
    return [enforcement.checker, ruleFixtures(id), statusOf(enforcement.unenforced)];
  }

  if (enforcement.kind === 'notPorted') {
    return ['not ported', ruleFixtures(id), 'not enforced'];
  }

  if (enforcement.kind === 'pluginOwned') {
    return [enforcement.checker, enforcement.tests, 'plugin-owned'];
  }

  const status = enforcement.kind === 'guidanceOnly' ? 'guidance only' : 'project-local';

  return ['none', 'none', status];
};

export const ruleTableRow = (id: Rule, metadata: RuleMetadata): string => {
  const cells = [
    `\`${id}\``,
    metadata.summary,
    ownerCell(metadata.owner),
    metadata.applies,
    fieldsCell(metadata.fields),
    ...enforcementCells(id, metadata.enforcement),
  ];

  return `| ${cells.join(' | ')} |`;
};

export const renderRuleTable = (): string => {
  const rows = ruleIds.map((id) => `${ruleTableRow(id, rules[id])}\n`);

  return `${header}${rows.join('')}`;
};
