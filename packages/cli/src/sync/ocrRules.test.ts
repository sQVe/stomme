import { expect, it } from 'vitest';

import type { Foundation } from './foundation.ts';
import { renderOcrRules } from './ocrRules.ts';
import type { ProjectRules } from './projectRules.ts';
import { linkTargets } from './syncedLinks.ts';
import type { SyncedFile } from './syncedLinks.ts';

const intro =
  "Apply stomme's coding guides below. Each guide starts with its repository path. Resolve relative links from docs/stomme/ocr-rules/, and read linked files with file_read.";

const outro =
  "Also apply the rules in the project's AGENTS.md and the decisions in docs/adr/ that cover the change. Read them with file_read.";

const sourceGlob = '**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}';

const structureGuide = [
  '# Roles',
  '',
  '- `core` holds the domain. <!-- role:core -->',
  '- `ui` holds the views. <!-- role:ui -->',
  '- `kit` holds building blocks. <!-- role:kit -->',
  '- `app` is the graphical entry point. <!-- role:app -->',
  '- `cli` is the command line entry point. <!-- role:cli -->',
  '',
].join('\n');

const foundation: Foundation = {
  shared: [
    { key: 'shared/structure.md', content: structureGuide },
    { key: 'shared/coding.md', content: 'Shared rules.\n' },
    { key: 'shared/documentation.md', content: 'Documentation guide text.\n' },
    { key: 'shared/testing.md', content: 'Testing guide text.\n' },
    { key: 'shared/stylesheet.md', content: 'Stylesheet guide text.\n' },
    { key: 'shared/ratchet.md', content: 'Ratchet guide text.\n' },
    { key: 'shared/compatibility.md', content: 'Compatibility guide text.\n' },
    { key: 'shared/verification.md', content: 'Verification guide text.\n' },
  ],
  typescriptGuide: { key: 'languages/typescript/guide.md', content: 'TypeScript rules.\n' },
  layerGuides: {
    effect: {
      key: 'layers/effect/guide.md',
      content:
        'Effect rules.\n\n- `effect-session`: Own the session. <!-- role:app -->\n- Keep names.\n',
    },
    react: {
      key: 'layers/react/guide.md',
      content: 'React rules.\n\n- `react-kit`: Wrap components. <!-- role:kit -->\n',
    },
  },
};

const topicIntro =
  'Read each topic guide below with file_read when the change under review matches its condition:';

const topicLinks = [
  '- Read [the structure guide](../shared/structure.md) when you add, move, or name code, add an import between modules, or edit the module table.',
  '- Read [the documentation guide](../shared/documentation.md) when you add or change a document or an ADR.',
  '- Read [the testing guide](../shared/testing.md) when you add, move, rename, or edit a test, fake, or fixture.',
  '- Read [the stylesheet guide](../shared/stylesheet.md) when you add or edit CSS.',
  '- Read [the ratchet guide](../shared/ratchet.md) for weakened tests and recorded violations.',
  '- Read [the compatibility guide](../shared/compatibility.md) when a program saves a file and reads it back.',
  '- Read [the verification guide](../shared/verification.md) when you add or change a journey or a law, or choose how to check a change.',
].join('\n');

const guideText =
  `${intro}\n\nFile: docs/stomme/shared/coding.md\n\nShared rules.\n\n` +
  `File: docs/stomme/languages/typescript/guide.md\n\nTypeScript rules.\n\n` +
  `${topicIntro}\n\n${topicLinks}\n\n${outro}`;

const noSelection = { layers: [], roles: {} };

const projectRules = (rules: Partial<ProjectRules>): ProjectRules => ({
  rules: [],
  include: [],
  exclude: [],
  ...rules,
});

const contentOf = (files: readonly SyncedFile[], key: string) =>
  files.find((file) => file.key === key)?.content ?? '';

const ruleFileOf = (files: readonly SyncedFile[]): unknown =>
  JSON.parse(contentOf(files, 'ocr-rules.json') || 'null');

const languageText = (layers: readonly string[], roles: Readonly<Record<string, string>>) =>
  contentOf(renderOcrRules(foundation, { layers, roles }, undefined), 'ocr-rules/typescript.md');

const clauseStart = 'If the file path starts with ';

const clauseRoots = (text: string) =>
  text
    .split('\n')
    .filter((line) => line.startsWith(clauseStart))
    .map((line) => line.slice(clauseStart.length, line.indexOf(', apply: ')));

const clauseOf = (text: string, root: string) => {
  const paragraphs = text.split(`\n\n${clauseStart}`).slice(1);
  const clause = paragraphs.find((paragraph) => paragraph.startsWith(`${root}, apply: `)) ?? '';

  return clause.split('\n\nAlso apply the rules').at(0) ?? '';
};

it('renderOcrRules makes copied guide links relative to each rule file', () => {
  const typescriptGuide = {
    ...foundation.typescriptGuide,
    content: [
      '[Coding](../../shared/coding.md#tests "Guide title")',
      '[Site](https://example.com/guide) and [Section](#section)',
      '[Details][details]',
      '',
      '[details]: <../../shared/file with spaces.md#section>',
      '',
      '`[Example](../../example.md)`',
    ].join('\n'),
  };

  const effect = {
    key: 'layers/effect/guide.md',
    content: '- Read the [rules](../../shared/rules.md). <!-- role:app -->\n',
  };

  const structure = {
    key: 'shared/structure.md',
    content: structureGuide.replace(
      'point. <!-- role:app -->',
      'point, see [coding](./coding.md). <!-- role:app -->',
    ),
  };

  const shared = [structure, ...foundation.shared.filter(({ key }) => key !== structure.key)];
  const sources = { ...foundation, shared, typescriptGuide, layerGuides: { effect } };
  const selection = { layers: ['effect'], roles: { app: 'src/app' } };

  const project = projectRules({
    rules: [{ name: 'packages', path: 'packages/**', rule: 'Rule.' }],
  });

  const files = renderOcrRules(sources, selection, project);

  const expected = [
    '../shared/coding.md#tests',
    'https://example.com/guide',
    '#section',
    '../shared/file with spaces.md#section',
    '../shared/structure.md',
    '../shared/documentation.md',
    '../shared/testing.md',
    '../shared/stylesheet.md',
    '../shared/ratchet.md',
    '../shared/compatibility.md',
    '../shared/verification.md',
    '../shared/coding.md',
    '../shared/rules.md',
  ];

  const texts = ['ocr-rules/typescript.md', 'ocr-rules/packages.md'];
  const targets = texts.map((path) => linkTargets(contentOf(files, path)));

  expect(targets).toEqual([expected, expected]);
});

it('renderOcrRules writes one TypeScript entry with the guides for a project without rules', () => {
  const files = renderOcrRules(foundation, noSelection, undefined);

  const ruleFile = `{
  "rules": [
    {
      "path": "**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
      "rule": "ocr-rules/typescript.md"
    }
  ]
}
`;

  expect(files).toEqual([
    { key: 'ocr-rules.json', content: ruleFile },
    { key: 'ocr-rules/typescript.md', content: `${guideText}\n` },
  ]);
});

it('renderOcrRules puts the project rules first, each with its own text before the guides', () => {
  const project = projectRules({
    rules: [
      { name: 'source', path: 'src/**', rule: 'Keep modules small.' },
      { name: 'tests', path: 'tests/**', rule: 'Name the behavior.' },
    ],
    exclude: ['fixtures/**'],
  });

  const files = renderOcrRules(foundation, noSelection, project);

  expect(ruleFileOf(files)).toEqual({
    rules: [
      { path: 'src/**', rule: 'ocr-rules/source.md' },
      { path: 'tests/**', rule: 'ocr-rules/tests.md' },
      { path: sourceGlob, rule: 'ocr-rules/typescript.md' },
    ],
    exclude: ['fixtures/**'],
  });

  expect(files.slice(1)).toEqual([
    { key: 'ocr-rules/source.md', content: `Keep modules small.\n\n${guideText}\n` },
    { key: 'ocr-rules/tests.md', content: `Name the behavior.\n\n${guideText}\n` },
    { key: 'ocr-rules/typescript.md', content: `${guideText}\n` },
  ]);
});

it('renderOcrRules lists each project include pattern once', () => {
  const project = projectRules({ include: ['src/**', '**/*.test.ts', 'src/**'] });
  const files = renderOcrRules(foundation, noSelection, project);

  expect(ruleFileOf(files)).toMatchObject({
    include: ['src/**', '**/*.test.ts'],
  });
});

it('renderOcrRules adds the selected layer guides, in order, to every entry', () => {
  const project = projectRules({ rules: [{ name: 'web', path: 'src/**', rule: 'Own text.' }] });
  const files = renderOcrRules(foundation, { layers: ['effect', 'react'], roles: {} }, project);

  for (const key of ['ocr-rules/web.md', 'ocr-rules/typescript.md']) {
    const text = contentOf(files, key);
    const typescript = text.indexOf('File: docs/stomme/languages/typescript/guide.md');
    const effect = text.indexOf('File: docs/stomme/layers/effect/guide.md\n\nEffect rules.');
    const react = text.indexOf('File: docs/stomme/layers/react/guide.md\n\nReact rules.');

    expect([typescript, effect, react]).toEqual(
      [typescript, effect, react].toSorted((a, b) => a - b),
    );

    expect(typescript).toBeGreaterThan(-1);
  }
});

it('renderOcrRules leaves out the guide of a layer the project does not select', () => {
  const text = languageText(['effect'], {});

  expect(text).toContain('File: docs/stomme/layers/effect/guide.md');
  expect(text).not.toContain('layers/react');
  expect(text).not.toContain('React rules.');
});

it('renderOcrRules adds one clause for each declared role, in the closed role order', () => {
  const text = languageText([], { ui: 'src/ui', app: 'packages/app', core: 'packages/core' });

  expect(clauseRoots(text)).toEqual(['packages/core/', 'src/ui/', 'packages/app/']);
  expect(clauseOf(text, 'src/ui/')).toBe('src/ui/, apply: `ui` holds the views.');
});

it('renderOcrRules writes a role root without empty or dot parts and with one trailing slash', () => {
  const text = languageText([], { ui: 'src//ui', app: './packages/app/' });

  expect(clauseRoots(text)).toEqual(['src/ui/', 'packages/app/']);
});

it('renderOcrRules adds no clause for a role whose path is the project root', () => {
  const text = languageText([], { cli: '.', ui: 'src/ui' });

  expect(clauseRoots(text)).toEqual(['src/ui/']);
});

it('renderOcrRules adds no clause for a role name outside the closed list', () => {
  const text = languageText([], { server: 'src/server' });

  expect(text).toContain(outro);
  expect(clauseRoots(text)).toEqual([]);
});

it('renderOcrRules moves a marked layer rule from the guide text into the clause of its role', () => {
  const text = languageText(['effect', 'react'], { app: 'src/app', kit: 'src/kit' });

  expect(clauseOf(text, 'src/app/')).toBe(
    'src/app/, apply: `app` is the graphical entry point.\n\n`effect-session`: Own the session.',
  );

  expect(clauseOf(text, 'src/kit/')).toBe(
    'src/kit/, apply: `kit` holds building blocks.\n\n`react-kit`: Wrap components.',
  );

  expect(text.split('`effect-session`')).toHaveLength(2);

  expect(text).toContain(
    'Effect rules.\n\n- Keep names.\n\nFile: docs/stomme/layers/react/guide.md',
  );
});

it('renderOcrRules leaves a marked layer rule out when its role is not declared', () => {
  const text = languageText(['effect', 'react'], { kit: 'src/kit' });

  expect(text).toContain('`react-kit`');
  expect(text).not.toContain('`effect-session`');
});

it('renderOcrRules takes role text only from the layers the project selects', () => {
  const text = languageText(['react'], { app: 'src/app' });

  expect(clauseOf(text, 'src/app/')).toBe('src/app/, apply: `app` is the graphical entry point.');
});

it('renderOcrRules puts the clauses of a project entry after the guides and before the outro', () => {
  const project = projectRules({ rules: [{ name: 'web', path: 'src/**', rule: 'Own text.' }] });
  const files = renderOcrRules(foundation, { layers: [], roles: { cli: 'src/cli' } }, project);
  const text = contentOf(files, 'ocr-rules/web.md');

  const positions = [
    text.indexOf('Own text.'),
    text.indexOf('File: docs/stomme/shared/coding.md'),
    text.indexOf('If the file path starts with src/cli/, apply:'),
    text.indexOf(outro),
  ];

  expect(positions[0]).toBe(0);
  expect(positions).toEqual(positions.toSorted((a, b) => a - b));
});

it('renderOcrRules throws when the role ADR marks no block for a declared role', () => {
  const structure = { key: 'shared/structure.md', content: '# Roles\n' };
  const unmarked = { ...foundation, shared: [...foundation.shared.slice(1), structure] };

  const render = () =>
    renderOcrRules(unmarked, { layers: [], roles: { cli: 'src/cli' } }, undefined);

  expect(render).toThrow('marks no block');
});

const topicGuideNames = [
  'structure',
  'documentation',
  'testing',
  'stylesheet',
  'ratchet',
  'compatibility',
  'verification',
];

it('renderOcrRules throws when the foundation lacks a topic guide', () => {
  const shared = foundation.shared.filter(({ key }) => key !== 'shared/testing.md');

  const render = () => renderOcrRules({ ...foundation, shared }, noSelection, undefined);

  expect(render).toThrow('shared/testing.md');
});

it('renderOcrRules links each topic guide from the rule file folder and quotes none of them', () => {
  const text = contentOf(
    renderOcrRules(foundation, noSelection, undefined),
    'ocr-rules/typescript.md',
  );

  for (const name of topicGuideNames) {
    expect(text.split(`[the ${name} guide](../shared/${name}.md)`)).toHaveLength(2);
  }

  expect(text).not.toContain('File: docs/stomme/shared/structure.md');
  expect(text).not.toContain('Testing guide text.');
});

it('renderOcrRules puts the topic guide links after the quoted guides and before the outro', () => {
  const text = contentOf(
    renderOcrRules(foundation, { layers: [], roles: { cli: 'src/cli' } }, undefined),
    'ocr-rules/typescript.md',
  );

  const positions = [
    text.indexOf('File: docs/stomme/languages/typescript/guide.md'),
    text.indexOf('[the structure guide](../shared/structure.md)'),
    text.indexOf('If the file path starts with src/cli/, apply:'),
    text.indexOf(outro),
  ];

  expect(positions[0]).toBeGreaterThan(-1);
  expect(positions).toEqual(positions.toSorted((a, b) => a - b));
});

it('renderOcrRules renders a role block once when its guide is also a topic guide', () => {
  const text = contentOf(
    renderOcrRules(foundation, { layers: [], roles: { cli: 'src/cli' } }, undefined),
    'ocr-rules/typescript.md',
  );

  expect(text.split('`cli` is the command line entry point.')).toHaveLength(2);
});

it('renderOcrRules strips ocr:skip items and blocks from rendered guides', () => {
  const coding = {
    key: 'shared/coding.md',
    content: [
      '# Coding',
      '',
      '- Keep this rule.',
      '- Skip this rule. <!-- ocr:skip -->',
      '',
      '<!-- ocr:skip:start -->',
      '## Tests',
      '',
      '- Test only.',
      '<!-- ocr:skip:end -->',
      '',
    ].join('\n'),
  };

  const shared = [coding, ...foundation.shared.filter(({ key }) => key !== coding.key)];
  const files = renderOcrRules({ ...foundation, shared }, noSelection, undefined);
  const text = contentOf(files, 'ocr-rules/typescript.md');

  expect(text).toContain(
    'File: docs/stomme/shared/coding.md\n\n# Coding\n\n- Keep this rule.\n\nFile:',
  );

  expect(text).not.toContain('Skip this rule.');
  expect(text).not.toContain('## Tests');
  expect(text).not.toContain('Test only.');
  expect(text).not.toContain('ocr:skip');
});
