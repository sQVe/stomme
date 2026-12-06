import type { ESTree, Rule, SourceCode } from '@oxlint/plugins';

import { effectTesters } from '../effectTesters.ts';
import { staticPropertyName } from '../syntax/memberExpressions.ts';
import { resolveVariable } from '../syntax/variables.ts';

type Identifier = Extract<ESTree.Node, { type: 'Identifier' }>;

const namespaceImport = '*';

const modifierMessages = new Map<string, 'focused' | 'skipped'>([
  ['only', 'focused'],
  ['skip', 'skipped'],
]);

const specifierName = (specifier: ESTree.Node): string | undefined => {
  if (specifier.type === 'ImportNamespaceSpecifier') {
    return namespaceImport;
  }

  if (specifier.type !== 'ImportSpecifier') {
    return undefined;
  }

  return specifier.imported.type === 'Identifier'
    ? specifier.imported.name
    : specifier.imported.value;
};

// The name a binding imports from `@effect/vitest`, `*` for the namespace, or undefined for any
// other binding, so a parameter that shadows an import is not a tester.
const effectImportName = (sourceCode: SourceCode, identifier: Identifier): string | undefined => {
  const definition = resolveVariable(sourceCode, identifier)?.defs[0];

  if (definition?.type !== 'ImportBinding') {
    return undefined;
  }

  const declaration = definition.parent;

  if (declaration?.type !== 'ImportDeclaration' || declaration.source.value !== '@effect/vitest') {
    return undefined;
  }

  return specifierName(definition.node);
};

const importsAs = (sourceCode: SourceCode, node: ESTree.Node, name: string): node is Identifier =>
  node.type === 'Identifier' && effectImportName(sourceCode, node) === name;

// `it`, or `Vitest.it` on the namespace.
const isTestRoot = (sourceCode: SourceCode, node: ESTree.Node): boolean => {
  if (importsAs(sourceCode, node, 'it')) {
    return true;
  }

  return (
    node.type === 'MemberExpression' &&
    staticPropertyName(node) === 'it' &&
    importsAs(sourceCode, node.object, namespaceImport)
  );
};

// `it.effect` and `it.live`, the directly imported `effect` and `live`, or either on the namespace.
const isEffectTester = (sourceCode: SourceCode, node: ESTree.Node): boolean => {
  if (node.type === 'Identifier') {
    return effectTesters.includes(effectImportName(sourceCode, node) ?? '');
  }

  if (node.type !== 'MemberExpression') {
    return false;
  }

  const tester = staticPropertyName(node) ?? '';
  const onTestRoot = isTestRoot(sourceCode, node.object);
  const onNamespace = importsAs(sourceCode, node.object, namespaceImport);
  const onEffectImport = onTestRoot || onNamespace;

  return effectTesters.includes(tester) && onEffectImport;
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
        const messageId = modifierMessages.get(modifier);

        if (messageId !== undefined && isEffectTester(context.sourceCode, node.object)) {
          context.report({ node, messageId });
        }
      },
    };
  },
};
