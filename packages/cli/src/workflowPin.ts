import { join } from 'node:path';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { entryKind } from './pathKind.ts';
import type { Problem } from './problem.ts';

interface Call {
  readonly workflow: string;
  readonly owner: string;
  readonly reference: string;
  readonly comment: string;
  readonly isQuoted: boolean;
}

const githubFolder = '.github';
const workflowsFolder = `${githubFolder}/workflows`;
const workflowName = /\.ya?ml$/u;
const workflowsPrefix = 'sqve/stomme/.github/workflows/';
const renovateOwner = 'sQVe/stomme';

const leadingSpaces = /^ */u;

const blockScalarHeader =
  /^(?<indent> *(?:- +)?)(?:(?:[^:#\s'"][^:#]*|(?:"[^"]*"|'[^']*')[ \t]*): +|- +)(?:(?:[!&][^\s#]+) +)*[|>](?:[1-9][+-]?|[+-][1-9]?)?(?: +#.*| *)$/u;

const usesKey = /^\s*(?:-\s+)?uses:(?<value>.*)$/u;
const callValue = /^(?<quote>["']?)(?<called>[^\s@]*)(?:@(?<reference>\S*))?(?<comment>.*)$/u;
const releaseCommit = /^[\da-f]{40}$/u;
const versionComment = /^#\s*v(?<version>.*)$/u;
const releaseVersion = /^[\d.]+(?:-[\d.A-Za-z-]+)?$/u;

// The value of the `uses` key that a line holds as a mapping key or a list item.
const usesValue = (line: string): string | undefined => usesKey.exec(line)?.groups?.value?.trim();

// The call of a stomme workflow that a line makes, or undefined when it makes none.
const stommeCall = (line: string): Call | undefined => {
  const value = usesValue(line);
  const groups = value === undefined ? undefined : callValue.exec(value)?.groups;

  if (groups === undefined) {
    return undefined;
  }

  const { quote = '', called: target = '', reference = '', comment = '' } = groups;
  const called = target.replace(/["']+$/u, '');

  if (!called.toLowerCase().startsWith(workflowsPrefix)) {
    return undefined;
  }

  const [ownerName = '', repository = ''] = called.split('/');

  return {
    workflow: called.split('/').at(-1) ?? called,
    owner: `${ownerName}/${repository}`,
    reference,
    comment: comment.trim(),
    isQuoted: quote !== '',
  };
};

// Renovate moves a call only when it is unquoted, names the owner as Renovate does, and pins a
// commit with a version comment.
const callProblem = (call: Call, version: string): string | undefined => {
  const { workflow, owner, reference, comment } = call;

  if (call.isQuoted) {
    return `quotes the call to \`${workflow}\`; write it unquoted so Renovate can move it`;
  }

  if (owner !== renovateOwner) {
    return `calls \`${workflow}\` through \`${owner}\`; write \`${renovateOwner}\` so Renovate can move it`;
  }

  if (!releaseCommit.test(reference)) {
    return `calls \`${workflow}\` by the moving name \`${reference}\`; pin the release commit of v${version} with \`# v${version}\``;
  }

  if (!comment.startsWith('#')) {
    return `pins \`${workflow}\` at a commit with no version comment; add \`# v${version}\``;
  }

  const pinned = versionComment.exec(comment)?.groups?.version?.trimEnd();

  if (pinned === undefined || !releaseVersion.test(pinned)) {
    return `pins \`${workflow}\` with the comment \`${comment}\`; pin a release commit with \`# v${version}\``;
  }

  if (pinned !== version) {
    return `pins \`${workflow}\` at v${pinned}; this stomme is version ${version}`;
  }

  return undefined;
};

export const findWorkflowPinProblems = (path: string, text: string, version: string): Problem[] => {
  const problems: Problem[] = [];
  let scalarIndent: number | undefined;

  for (const [index, line] of text.split(/\r?\n/u).entries()) {
    if (scalarIndent !== undefined) {
      const indent = leadingSpaces.exec(line)?.[0].length ?? 0;

      if (line.trim() === '' || indent > scalarIndent) {
        continue;
      }

      scalarIndent = undefined;
    }

    const header = blockScalarHeader.exec(line)?.groups?.indent;

    if (header !== undefined) {
      scalarIndent = header.length;

      continue;
    }

    const call = stommeCall(line);
    const message = call === undefined ? undefined : callProblem(call, version);

    if (message !== undefined) {
      problems.push({ rule: 'workflow-pin', path, message, line: index + 1 });
    }
  }

  return problems;
};

// A symbolic link is skipped, so the check reads no file outside the workflows folder.
const workflowNames = (root: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;

    for (const folder of [githubFolder, workflowsFolder]) {
      if ((yield* entryKind(join(root, folder))) !== 'directory') {
        return [];
      }
    }

    const names = yield* fileSystem.readDirectory(join(root, workflowsFolder));
    const candidates = names.filter((name) => workflowName.test(name)).toSorted();

    const kinds = yield* Effect.all(
      candidates.map((name) => entryKind(join(root, workflowsFolder, name))),
    );

    return candidates.filter((_name, index) => kinds[index] === 'file');
  });

export const checkWorkflowPins = (
  root: string,
  version: string,
): Effect.Effect<Problem[], PlatformError.PlatformError, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const names = yield* workflowNames(root);
    const problems: Problem[] = [];

    for (const name of names) {
      const path = `${workflowsFolder}/${name}`;
      const text = yield* fileSystem.readFileString(join(root, path));

      problems.push(...findWorkflowPinProblems(path, text, version));
    }

    return problems;
  });
