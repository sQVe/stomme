import { posix } from 'node:path';

import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import { checkParents, readExistingText } from './ownedFiles.ts';
import { namesRuleTextFile, parseProjectRules, projectRuleFile } from './projectRules.ts';
import type { ProjectRule, ProjectRules } from './projectRules.ts';
import { resolveLink } from './syncedLinks.ts';
import { refuse } from './syncRefusal.ts';
import type { RefusalReason, SyncRefusal } from './syncRefusal.ts';

type Files<Value> = Effect.Effect<
  Value,
  SyncRefusal | PlatformError.PlatformError,
  FileSystem.FileSystem
>;

const entryProblems: Partial<Record<RefusalReason, string>> = {
  'not-a-file': 'is not a regular file',
  'not-a-folder': 'is not a folder',
  'not-text': 'is not valid UTF-8 text',
  'symbolic-link': 'is a symbolic link; the review rules must stay inside the project',
};

// Rule text ends up in a synced file, so a link must not bring in a file from outside the
// project. The note says which rule names the file.
const readText = (root: string, path: string, note: string): Files<string | undefined> =>
  Effect.gen(function* () {
    yield* checkParents(root, path);

    const file = yield* readExistingText(root, path);

    return file?.text;
  }).pipe(
    Effect.catchTag('SyncRefusal', ({ refusal }) => {
      const problem = entryProblems[refusal.reason] ?? 'cannot be read';

      return refuse({ reason: 'ocr-rules', path: refusal.path, problem: `${problem}${note}` });
    }),
  );

// OCR resolves a rule that names a file from the folder of the rule file.
const withRuleText = (root: string, rule: ProjectRule, index: number): Files<ProjectRule> =>
  Effect.gen(function* () {
    if (!namesRuleTextFile(rule.rule)) {
      return rule;
    }

    const folder = posix.dirname(projectRuleFile);
    const isAbsolute = posix.isAbsolute(rule.rule);
    const path = isAbsolute ? undefined : resolveLink(folder, rule.rule);
    const position = `rule ${index + 1}`;

    if (path === undefined) {
      const problem = `${position} names \`${rule.rule}\`, which is not a relative path inside the project`;

      return yield* refuse({ reason: 'ocr-rules', path: projectRuleFile, problem });
    }

    const note = `; ${position} of \`${projectRuleFile}\` names it`;
    const text = yield* readText(root, path, note);

    if (text === undefined) {
      return yield* refuse({ reason: 'ocr-rules', path, problem: `does not exist${note}` });
    }

    return { ...rule, rule: text.trimEnd() };
  });

// The project's own review rules, with each rule that names a file replaced by that file's text.
// Returns undefined for a project without the rule file.
export const readProjectRules = (
  root: string,
): Effect.Effect<
  ProjectRules | undefined,
  SyncRefusal | PlatformError.PlatformError,
  FileSystem.FileSystem
> =>
  Effect.gen(function* () {
    const text = yield* readText(root, projectRuleFile, '');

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
