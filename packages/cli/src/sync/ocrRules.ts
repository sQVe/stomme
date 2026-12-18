import { posix } from 'node:path';

import { syncedFolder } from '../config/text.ts';
import type { Config } from '../config/text.ts';
import { normalizePath } from '../projectPath.ts';
import { roles } from '../role.ts';
import { layerGuidesOf } from './foundation.ts';
import type { Foundation } from './foundation.ts';
import { languageRuleName } from './projectRules.ts';
import type { ProjectRules } from './projectRules.ts';
import { markedBlocks, withoutMarkedBlocks } from './roleBlocks.ts';
import { rebaseMarkdownLinks } from './syncedLinks.ts';
import type { SyncedFile } from './syncedLinks.ts';

interface Entry {
  readonly name: string;
  readonly path: string;
  readonly text: string;
}

export const ocrRuleFile = 'ocr-rules.json';

// OCR resolves a rule that names a file from the folder of the rule file.
export const ruleTextFolder = 'ocr-rules';
export const ruleTextPath = `${syncedFolder}/${ruleTextFolder}`;

const generalGuide = 'shared/coding.md';

// The structure guide marks the role blocks. OCR reads the other topic guides on demand.
const roleGuide = 'shared/structure.md';

const topicGuides = [
  {
    key: roleGuide,
    label: 'Structure guide',
    topic: 'modules, folders, file names, roles, and layers',
  },
  {
    key: 'shared/documentation.md',
    label: 'Documentation guide',
    topic: 'documents, ADRs, and the ADR index',
  },
  {
    key: 'shared/testing.md',
    label: 'Testing guide',
    topic: 'test placement, fakes, and fixtures',
  },
  {
    key: 'shared/ratchet.md',
    label: 'Ratchet guide',
    topic: 'weakened tests and recorded violations',
  },
  { key: 'shared/compatibility.md', label: 'Compatibility guide', topic: 'saved formats' },
];

const topicIntro = 'Read these topic guides with file_read when the change touches their topic:';

const guideIntro =
  "Apply stomme's coding guides below. Each guide starts with its repository path. Resolve relative links from docs/stomme/ocr-rules/, and read linked files with file_read.";

const guideOutro =
  "Also apply the rules in the project's AGENTS.md and the decisions in docs/adr/ that cover the change. Read them with file_read.";

const sourceExtensions = '{ts,tsx,js,jsx,mjs,cjs,mts,cts}';
const sourceGlob = `**/*.${sourceExtensions}`;

// OCR's default path filter skips test files, and the guides apply to tests too.
const testPatterns = [
  `**/*.test.${sourceExtensions}`,
  `**/*.spec.${sourceExtensions}`,
  `**/__tests__/**/*.${sourceExtensions}`,
];

const sharedFile = (foundation: Foundation, key: string): SyncedFile => {
  const file = foundation.shared.find((candidate) => candidate.key === key);

  if (file === undefined) {
    throw new Error(`the foundation has no \`${key}\``);
  }

  return file;
};

const rebaseGuide = (file: SyncedFile): SyncedFile => {
  const sourceFolder = posix.dirname(`${syncedFolder}/${file.key}`);
  const content = rebaseMarkdownLinks(file.content, sourceFolder, ruleTextPath);

  return { ...file, content };
};

const uniqueByKey = (files: readonly SyncedFile[]): SyncedFile[] => [
  ...new Map(files.map((file) => [file.key, file])).values(),
];

const presentTopicGuides = (foundation: Foundation) =>
  topicGuides.filter(({ key }) => foundation.shared.some((file) => file.key === key));

// The links are relative to the folder of the rule texts, which OCR resolves them from.
const topicGuideLinks = (foundation: Foundation): string[] => {
  const present = presentTopicGuides(foundation);

  if (present.length === 0) {
    return [];
  }

  const lines = present.map(({ key, label, topic }) => {
    const target = posix.relative(ruleTextPath, `${syncedFolder}/${key}`);

    return `- [${label}](${target}): ${topic}.`;
  });

  return [`${topicIntro}\n\n${lines.join('\n')}`];
};

// One clause for each declared role, in the closed role order. The trailing slash keeps `src/ui/`
// from matching `src/uikit`. A role path that normalizes to nothing gets no clause.
const roleClauses = (
  foundation: Foundation,
  guides: readonly SyncedFile[],
  declared: Config['roles'],
): string[] => {
  const clauses: string[] = [];

  for (const role of roles) {
    const root = Object.hasOwn(declared, role) ? normalizePath(declared[role] ?? '') : '';

    if (root === '') {
      continue;
    }

    const structure = rebaseGuide(sharedFile(foundation, roleGuide));

    if (markedBlocks(structure.content, role).length === 0) {
      throw new Error(`\`${roleGuide}\` marks no block for the role \`${role}\``);
    }

    const topics = presentTopicGuides(foundation).map(({ key }) => sharedFile(foundation, key));
    const sources = uniqueByKey([structure, ...topics.map(rebaseGuide), ...guides]);
    const blocks = sources.flatMap((file) => markedBlocks(file.content, role));

    clauses.push(`If the file path starts with ${root}/, apply: ${blocks.join('\n\n')}`);
  }

  return clauses;
};

// A marked rule is read once, in the clause of its role, so it leaves the guide it comes from.
const guideText = (
  guides: readonly SyncedFile[],
  topicLinks: readonly string[],
  clauses: readonly string[],
): string => {
  const quoted = guides.map(({ key, content }) => {
    const body = withoutMarkedBlocks(content).trimEnd();

    return `File: ${syncedFolder}/${key}\n\n${body}`;
  });

  return [guideIntro, ...quoted, ...topicLinks, ...clauses, guideOutro].join('\n\n');
};

const ruleFileText = (entries: readonly Entry[], project: ProjectRules | undefined): string => {
  const rules = entries.map(({ name, path }) => ({
    path,
    rule: `${ruleTextFolder}/${name}.md`,
    merge_system_rule: true,
  }));

  const include = [...new Set([...(project?.include ?? []), ...testPatterns])];
  const exclude = project?.exclude ?? [];
  const document = { rules, include, ...(exclude.length === 0 ? {} : { exclude }) };

  return `${JSON.stringify(document, undefined, 2)}\n`;
};

// The rule file and one rule text for each entry, keyed below the synced folder. OCR applies the
// first entry that matches a file, so the project's entries come before the language entry.
export const renderOcrRules = (
  foundation: Foundation,
  config: Pick<Config, 'layers' | 'roles'>,
  project: ProjectRules | undefined,
): SyncedFile[] => {
  const guides = [
    sharedFile(foundation, generalGuide),
    foundation.typescriptGuide,
    ...layerGuidesOf(foundation, config.layers),
  ].map(rebaseGuide);

  const clauses = roleClauses(foundation, guides, config.roles);
  const text = guideText(guides, topicGuideLinks(foundation), clauses);

  const projectEntries = (project?.rules ?? []).map(({ name, path, rule }) => ({
    name,
    path,
    text: `${rule}\n\n${text}`,
  }));

  const entries = [...projectEntries, { name: languageRuleName, path: sourceGlob, text }];

  const texts = entries.map((entry) => ({
    key: `${ruleTextFolder}/${entry.name}.md`,
    content: `${entry.text}\n`,
  }));

  return [{ key: ocrRuleFile, content: ruleFileText(entries, project) }, ...texts];
};
