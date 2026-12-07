import type { ESTree } from '@oxlint/plugins';

export const constantString = (node: ESTree.Node): string | undefined => {
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }

  if (node.type !== 'TemplateLiteral' || node.expressions.length > 0) {
    return undefined;
  }

  return node.quasis[0]?.value.cooked ?? undefined;
};
