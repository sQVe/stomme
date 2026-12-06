import type { ESTree, Rule } from '@oxlint/plugins';

import { effectTesters } from '../effectTesters.ts';
import { staticPropertyName } from '../syntax/memberExpressions.ts';

const modifierMessages: Readonly<Record<string, 'focused' | 'skipped'>> = {
  only: 'focused',
  skip: 'skipped',
};

// `it.effect` or `it.live` from `@effect/vitest`, which the Vitest bans do not see.
const isEffectTester = (node: ESTree.Expression): boolean => {
  if (node.type !== 'MemberExpression' || node.object.type !== 'Identifier') {
    return false;
  }

  const tester = staticPropertyName(node) ?? '';

  return node.object.name === 'it' && effectTesters.includes(tester);
};

export const noFocusedOrSkippedEffectTestsRule: Rule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      focused: 'Remove `.only`, so the whole suite runs.',
      skipped: 'Remove `.skip`. Delete the test, or fix it so it passes.',
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        const modifier = staticPropertyName(node) ?? '';
        const messageId = modifierMessages[modifier];

        if (messageId !== undefined && isEffectTester(node.object)) {
          context.report({ node, messageId });
        }
      },
    };
  },
};
