import { posix } from 'node:path';

import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import { syncedFolder } from '../config/configText.ts';
import { isInsideFolder } from '../projectPath.ts';
import { agentsFile } from './agentsBlock.ts';
import { ruleTextPath } from './ocrRules.ts';
import { checkParents, isStagingName, readExistingText } from './ownedFiles.ts';
import { namesRuleTextFile, parseProjectRules, projectRuleFile } from './projectRules.ts';
import type { ProjectRule, ProjectRules } from './projectRules.ts';
import { rebaseMarkdownLinks, resolveLink } from './syncedLinks.ts';
import { refuse } from './syncRefusal.ts';
import type { SyncRefusal } from './syncRefusal.ts';

type Files<Value> = Effect.Effect<
  Value,
  SyncRefusal | PlatformError.PlatformError,
  FileSystem.FileSystem
>;

const readText = (root: string, path: string): Files<string | undefined> =>
  Effect.gen(function* () {
    yield* checkParents(root, path);

    const file = yield* readExistingText(root, path);

    return file?.text;
  });

// OCR resolves a rule that names a file from the folder of the rule file.
const withRuleText = (root: string, rule: ProjectRule, index: number): Files<ProjectRule> =>
  Effect.gen(function* () {
    if (!namesRuleTextFile(rule.rule)) {
      return rule;
    }

    const position = `rule ${index + 1}`;

    if (rule.rule.includes('\\')) {
      const problem = `${position} names \`${rule.rule}\`; use forward slashes in rule text paths`;

      return yield* refuse({ reason: 'ocr-rules', path: projectRuleFile, problem });
    }

    const folder = posix.dirname(projectRuleFile);
    const isAbsolute = posix.isAbsolute(rule.rule);
    const path = isAbsolute ? undefined : resolveLink(folder, rule.rule);

    if (path === undefined) {
      const problem = `${position} names \`${rule.rule}\`, which is not a relative path inside the project`;

      return yield* refuse({ reason: 'ocr-rules', path: projectRuleFile, problem });
    }

    const foldedPath = path.toLowerCase();

    if (foldedPath === agentsFile.toLowerCase()) {
      const problem = `${position} names \`${rule.rule}\`, which is written by sync`;

      return yield* refuse({ reason: 'ocr-rules', path: projectRuleFile, problem });
    }

    if (isInsideFolder(foldedPath, syncedFolder)) {
      const problem = `${position} names \`${rule.rule}\` inside the synced folder \`${syncedFolder}/\``;

      return yield* refuse({ reason: 'ocr-rules', path: projectRuleFile, problem });
    }

    if (isStagingName(posix.basename(foldedPath))) {
      const problem = `${position} names \`${rule.rule}\`, which uses a name reserved for sync staging files`;

      return yield* refuse({ reason: 'ocr-rules', path: projectRuleFile, problem });
    }

    const text = yield* readText(root, path);

    if (text === undefined) {
      const note = `; ${position} of \`${projectRuleFile}\` names it`;

      return yield* refuse({ reason: 'ocr-rules', path, problem: `does not exist${note}` });
    }

    const content = rebaseMarkdownLinks(text, posix.dirname(path), ruleTextPath);

    return { ...rule, rule: content.trimEnd() };
  });

// The project's own review rules, with each rule that names a file replaced by that file's text.
// Returns undefined for a project without the rule file.
export const readProjectRules = Effect.fn('readProjectRules')(function* (
  root: string,
): Effect.fn.Return<
  ProjectRules | undefined,
  SyncRefusal | PlatformError.PlatformError,
  FileSystem.FileSystem
> {
  const text = yield* readText(root, projectRuleFile);

  if (text === undefined) {
    return undefined;
  }

  const parsed = parseProjectRules(text);

  if (parsed.kind === 'broken') {
    return yield* refuse({ reason: 'ocr-rules', path: projectRuleFile, problem: parsed.reason });
  }

  const rules = yield* Effect.all(
    parsed.rules.rules.map((rule, index) => withRuleText(root, rule, index)),
  );

  return { ...parsed.rules, rules };
});
