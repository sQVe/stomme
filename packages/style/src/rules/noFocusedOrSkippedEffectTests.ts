import type { ESTree, Rule, SourceCode, Variable } from '@oxlint/plugins';

import { effectTesters } from '../effectTesters.ts';
import { constantString } from '../syntax/constantString.ts';
import { staticPropertyName } from '../syntax/memberExpressions.ts';
import { resolveVariable } from '../syntax/variables.ts';

type Identifier = Extract<ESTree.Node, { type: 'Identifier' }>;

const namespaceImport = '*';

const modifierMessages = new Map<string, 'focused' | 'skipped'>([
  ['only', 'focused'],
  ['skip', 'skipped'],
]);

// The calls on a tester that return a tester, which has its own `only` and `skip`.
const testerFactories = new Set(['extend', 'override', 'runIf', 'scoped', 'skipIf']);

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

const returnsTester = ({ callee }: ESTree.CallExpression): boolean =>
  callee.type === 'MemberExpression' && testerFactories.has(staticPropertyName(callee) ?? '');

// Vitest's own rules report `it.only` and `it.skip` on an imported `it`, but not on the `it` of a
// `layer` block.
const startsAtLayerTester = (sourceCode: SourceCode, node: ESTree.Node): boolean => {
  if (node.type === 'MemberExpression') {
    return startsAtLayerTester(sourceCode, node.object);
  }

  if (node.type === 'CallExpression') {
    return returnsTester(node) && startsAtLayerTester(sourceCode, node.callee);
  }

  const isTester = effectApiName(sourceCode, node) === 'it';

  return isTester && node.type === 'Identifier' && effectImportName(sourceCode, node) === undefined;
};

const isReportedTester = (sourceCode: SourceCode, node: ESTree.Node): boolean =>
  effectTesters.includes(effectApiName(sourceCode, node) ?? '') ||
  startsAtLayerTester(sourceCode, node);

const isDropped = ({ parent }: ESTree.CallExpression): boolean => {
  const isVoid = parent.type === 'UnaryExpression' && parent.operator === 'void';

  return isVoid || parent.type === 'ExpressionStatement';
};

// Whether the code calls the node, or a member of it such as `it.effect.each`, where it stands. A
// call that returns a tester counts only when the code drops that tester or calls it there too.
const isCalled = (node: ESTree.Node): boolean => {
  const { parent } = node;

  if (parent?.type === 'MemberExpression' && parent.object === node) {
    return isCalled(parent);
  }

  if (parent?.type === 'TaggedTemplateExpression') {
    return parent.tag === node;
  }

  if (parent?.type !== 'CallExpression' || parent.callee !== node) {
    return false;
  }

  return !returnsTester(parent) || isDropped(parent) || isCalled(parent);
};

// Stricter than `isCalled`, because `layer.call` and `layer.bind` hide the block from this rule.
const isDirectlyCalled = (node: ESTree.Node): boolean =>
  node.parent?.type === 'CallExpression' && node.parent.callee === node;

// Whether the name stands in a type such as `typeof it.effect`.
const isInTypeQuery = (node: ESTree.Node): boolean => {
  const { parent } = node;

  if (parent?.type === 'TSQualifiedName') {
    return isInTypeQuery(parent);
  }

  return parent?.type === 'TSTypeQuery';
};

const valueUses = (variable: Variable | undefined): readonly ESTree.Node[] => {
  const uses = variable?.references.map((reference) => reference.identifier) ?? [];

  return uses.filter((use) => !isInTypeQuery(use));
};

const destructuresLayer = (pattern: ESTree.Node): boolean => {
  if (pattern.type !== 'ObjectPattern') {
    return false;
  }

  return pattern.properties.some((property) => {
    if (property.type !== 'Property') {
      return false;
    }

    const { key } = property;
    const name = key.type === 'Identifier' && !property.computed ? key.name : constantString(key);

    return name === 'layer';
  });
};

// The `it` parameter of `layer(services)('name', (it) => ...)`, or undefined when the block has
// another form.
const inlineTester = (layerCall: ESTree.CallExpression): Identifier | undefined => {
  const block = layerCall.parent;

  if (block.type !== 'CallExpression' || block.callee !== layerCall) {
    return undefined;
  }

  const callback = block.arguments.at(-1);

  if (callback?.type !== 'ArrowFunctionExpression' && callback?.type !== 'FunctionExpression') {
    return undefined;
  }

  const [tester] = callback.params;

  return tester?.type === 'Identifier' && tester.name === 'it' ? tester : undefined;
};

export const noFocusedOrSkippedEffectTestsRule: Rule = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      computedTester:
        'Name the member of the `it` of a `layer()` block in place, so a focused or skipped test shows.',
      focused: 'Remove `.only`, so the whole suite runs.',
      indirectTester:
        'Call the tests of a `layer()` block on its `it`, not through a copy or a helper, so a focused or skipped test shows.',
      inlineLayer:
        'Call the `layer()` block at once, with an inline callback whose parameter is named `it`, so a focused or skipped test shows.',
      skipped: 'Remove `.skip`. Delete the test, or fix it so it passes.',
    },
  },
  create(context) {
    const { sourceCode } = context;

    const reportUses = (uses: readonly ESTree.Node[], messageId: string) => {
      for (const node of uses) {
        context.report({ node, messageId });
      }
    };

    return {
      ImportSpecifier(node) {
        if (effectImportName(sourceCode, node.local) === 'layer') {
          const uses = valueUses(resolveVariable(sourceCode, node.local));

          reportUses(
            uses.filter((use) => !isDirectlyCalled(use)),
            'inlineLayer',
          );
        }
      },
      CallExpression(node) {
        if (effectApiName(sourceCode, node.callee) !== 'layer') {
          return;
        }

        const tester = inlineTester(node);

        if (tester === undefined) {
          context.report({ node, messageId: 'inlineLayer' });

          return;
        }

        const uses = valueUses(resolveVariable(sourceCode, tester));

        reportUses(
          uses.filter((use) => !isCalled(use)),
          'indirectTester',
        );
      },
      VariableDeclarator(node) {
        if (node.init === null || !destructuresLayer(node.id)) {
          return;
        }

        const isLayerTester = startsAtLayerTester(sourceCode, node.init);
        const owner = effectApiName(sourceCode, node.init);
        const ownsLayer = owner === namespaceImport || owner === 'it';

        if (ownsLayer && !isLayerTester) {
          context.report({ node: node.id, messageId: 'inlineLayer' });
        }
      },
      MemberExpression(node) {
        const name = staticPropertyName(node);

        if (name === undefined) {
          if (startsAtLayerTester(sourceCode, node.object)) {
            context.report({ node, messageId: 'computedTester' });
          }

          return;
        }

        const messageId = modifierMessages.get(name);

        if (messageId !== undefined && isReportedTester(sourceCode, node.object)) {
          context.report({ node, messageId });
        }

        const isLayerMember = name === 'layer' && effectApiName(sourceCode, node) === 'layer';

        if (isLayerMember && !isDirectlyCalled(node)) {
          context.report({ node, messageId: 'inlineLayer' });
        }
      },
    };
  },
};
