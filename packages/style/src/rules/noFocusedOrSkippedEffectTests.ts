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

// The name in `@effect/vitest` of what the node reaches, such as `effect` for `it.effect`. The
// parameter of a `layer` block's callback is that block's `it`.
const effectApiName = (sourceCode: SourceCode, node: ESTree.Node): string | undefined => {
  if (node.type === 'MemberExpression') {
    const owner = effectApiName(sourceCode, node.object);

    return owner === namespaceImport || owner === 'it' ? staticPropertyName(node) : undefined;
  }

  if (node.type !== 'Identifier') {
    return undefined;
  }

  const builder = blockBuilder(sourceCode, node);
  const isLayerTester = builder !== undefined && effectApiName(sourceCode, builder) === 'layer';

  return isLayerTester ? 'it' : effectImportName(sourceCode, node);
};

// Vitest's own rules report `it.only` and `it.skip` on an imported `it`, but not on the `it` of a
// `layer` block.
const isReportedTester = (sourceCode: SourceCode, node: ESTree.Node): boolean => {
  const name = effectApiName(sourceCode, node) ?? '';

  const isImported = node.type !== 'Identifier' || effectImportName(sourceCode, node) !== undefined;

  const isLayerTester = name === 'it' && !isImported;

  return isLayerTester || effectTesters.includes(name);
};

const isInlineBlock = (layerCall: ESTree.CallExpression): boolean => {
  const block = layerCall.parent;

  if (block.type !== 'CallExpression' || block.callee !== layerCall) {
    return false;
  }

  const callback = block.arguments.at(-1);

  if (callback?.type !== 'ArrowFunctionExpression' && callback?.type !== 'FunctionExpression') {
    return false;
  }

  const [tester] = callback.params;

  if (tester === undefined) {
    return true;
  }

  return tester.type === 'Identifier' && tester.name === 'it';
};

export const noFocusedOrSkippedEffectTestsRule: Rule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      focused: 'Remove `.only`, so the whole suite runs.',
      inlineLayer:
        'Call the `layer()` block at once, with an inline callback whose parameter is named `it`, so a focused or skipped test shows.',
      skipped: 'Remove `.skip`. Delete the test, or fix it so it passes.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const isLayerCall = effectApiName(context.sourceCode, node.callee) === 'layer';

        if (isLayerCall && !isInlineBlock(node)) {
          context.report({ node, messageId: 'inlineLayer' });
        }
      },
      MemberExpression(node) {
        const modifier = staticPropertyName(node) ?? '';
        const messageId = modifierMessages.get(modifier);

        if (messageId !== undefined && isReportedTester(context.sourceCode, node.object)) {
          context.report({ node, messageId });
        }
      },
    };
  },
};
