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

// What `build` is in `build(services)('name', (it) => ...)`, for the `it` of that callback.
const blockBuilder = (
  sourceCode: SourceCode,
  identifier: Identifier,
): ESTree.Expression | undefined => {
  const definition = resolveVariable(sourceCode, identifier)?.defs[0];
  const callback = definition?.type === 'Parameter' ? definition.node : undefined;

  if (callback?.type !== 'ArrowFunctionExpression' && callback?.type !== 'FunctionExpression') {
    return undefined;
  }

  const isFirstParameter = callback.params[0] === definition?.name;
  const call = callback.parent;

  if (!isFirstParameter || call.type !== 'CallExpression') {
    return undefined;
  }

  return call.callee.type === 'CallExpression' ? call.callee.callee : undefined;
};

// `it`, `Vitest.it` on the namespace, or the `it` that a `layer` block passes to its callback. The
// block comes from `layer`, `Vitest.layer`, or the `layer` of another test root.
const isTestRoot = (sourceCode: SourceCode, node: ESTree.Node): boolean => {
  if (node.type === 'MemberExpression') {
    return staticPropertyName(node) === 'it' && importsAs(sourceCode, node.object, namespaceImport);
  }

  if (node.type !== 'Identifier') {
    return false;
  }

  if (importsAs(sourceCode, node, 'it')) {
    return true;
  }

  const builder = blockBuilder(sourceCode, node);

  if (builder?.type !== 'MemberExpression') {
    return builder !== undefined && importsAs(sourceCode, builder, 'layer');
  }

  const { object } = builder;

  const onEffectImport =
    importsAs(sourceCode, object, namespaceImport) || isTestRoot(sourceCode, object);

  return staticPropertyName(builder) === 'layer' && onEffectImport;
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
