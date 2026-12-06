import type { ESTree, Rule } from '@oxlint/plugins';

import { effectTesters } from '../effectTesters.ts';
import { staticPropertyName } from '../syntax/memberExpressions.ts';

interface EffectImports {
  testRoots: Set<string>;
  testers: Set<string>;
}

const modifierMessages = new Map<string, 'focused' | 'skipped'>([
  ['only', 'focused'],
  ['skip', 'skipped'],
]);

const importedName = (specifier: ESTree.ImportSpecifier): string =>
  specifier.imported.type === 'Identifier' ? specifier.imported.name : specifier.imported.value;

// Local names bound to `it`, `effect`, and `live` from `@effect/vitest`.
const collectEffectImports = (program: ESTree.Program): EffectImports => {
  const imports: EffectImports = { testRoots: new Set(), testers: new Set() };

  for (const statement of program.body) {
    if (statement.type !== 'ImportDeclaration' || statement.source.value !== '@effect/vitest') {
      continue;
    }

    for (const specifier of statement.specifiers) {
      if (specifier.type !== 'ImportSpecifier') {
        continue;
      }

      const name = importedName(specifier);

      if (name === 'it') {
        imports.testRoots.add(specifier.local.name);
      }

      if (effectTesters.includes(name)) {
        imports.testers.add(specifier.local.name);
      }
    }
  }

  return imports;
};

// `it.effect`, `it.live`, or a directly imported `effect` or `live`.
const isEffectTester = (node: ESTree.Expression, imports: EffectImports): boolean => {
  if (node.type === 'Identifier') {
    return imports.testers.has(node.name);
  }

  if (node.type !== 'MemberExpression' || node.object.type !== 'Identifier') {
    return false;
  }

  const tester = staticPropertyName(node) ?? '';

  return imports.testRoots.has(node.object.name) && effectTesters.includes(tester);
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
    let imports: EffectImports = { testRoots: new Set(), testers: new Set() };

    return {
      Program(node) {
        imports = collectEffectImports(node);
      },
      MemberExpression(node) {
        const modifier = staticPropertyName(node) ?? '';
        const messageId = modifierMessages.get(modifier);

        if (messageId !== undefined && isEffectTester(node.object, imports)) {
          context.report({ node, messageId });
        }
      },
    };
  },
};
