import type { ESTree } from '@oxlint/plugins';

import { unwrapExpression } from './wrappedExpression.ts';

type Identifier = Extract<ESTree.Node, { type: 'Identifier' }>;

// The identifier a call chain starts from, such as `Html` in `Html.component({}).make({})`.
export const callRootOf = (node: ESTree.Node): Identifier | undefined => {
  const value = unwrapExpression(node);

  if (value.type === 'Identifier') {
    return value;
  }

  if (value.type === 'CallExpression') {
    return callRootOf(value.callee);
  }

  return value.type === 'MemberExpression' ? callRootOf(value.object) : undefined;
};
