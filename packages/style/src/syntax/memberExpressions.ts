import type { ESTree } from '@oxlint/plugins';

import { constantString } from './constantString.ts';

// The property of `object.name` or a constant computed key; a dynamic key has no static name.
export const staticPropertyName = (member: ESTree.MemberExpression): string | undefined => {
  const { property } = member;

  if (!member.computed) {
    return property.type === 'Identifier' ? property.name : undefined;
  }

  return constantString(property);
};
