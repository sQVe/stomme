import type { ESTree } from '@oxlint/plugins';

import { unwrapExpressionAndChain } from './wrappedExpression.ts';

type Identifier = Extract<ESTree.Node, { type: 'Identifier' }>;

// The identifier a call chain starts from, such as `Html` in `Html.component({}).make({})`.
export const callRootOf = (node: ESTree.Node): Identifier | undefined => {
  const value = unwrapExpressionAndChain(node);

  if (value.type === 'Identifier') {
    return value;
  }

  if (value.type === 'CallExpression') {
    return callRootOf(value.callee);
  }

  return value.type === 'MemberExpression' ? callRootOf(value.object) : undefined;
};
