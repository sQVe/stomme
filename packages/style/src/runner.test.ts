import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { ChildResult, RunStylelint, RunVitePlus } from './runner.ts';
import { runStyle, runStylelint, runVitePlus } from './runner.ts';

interface Call {
  commandArguments: string[];
  styleEnabled: boolean;
}

const recordingRunner = (...results: ChildResult[]) => {
  const calls: Call[] = [];

  const run: RunVitePlus = async (commandArguments, styleEnabled) => {
    calls.push({ commandArguments, styleEnabled });

    return results.shift() ?? { status: 0 };
  };

  return { calls, run };
};

// Records both tools in one list, because the order between them is part of the behavior.
const recordingTools = (...results: ChildResult[]) => {
  const calls: string[][] = [];

  const vitePlus: RunVitePlus = async (commandArguments) => {
    calls.push(['vp', ...commandArguments]);

    return results.shift() ?? { status: 0 };
  };

  const stylelint: RunStylelint = async (commandArguments) => {
    calls.push(['stylelint', ...commandArguments]);

    return results.shift() ?? { status: 0 };
  };

  return { calls, tools: { vitePlus, stylelint } };
};

const stylelintOptions = [
  '--max-warnings=0',
  '--ignore-path=.stylelintignore',
  '--ignore-path=.gitignore',
];

describe('runStyle', () => {
  it('passes the owner signal and environment to each child process', async () => {
    const controller = new AbortController();
    const calls: { signal: AbortSignal; environment: NodeJS.ProcessEnv }[] = [];

    const run = async (
      _commandArguments: string[],
      _styleEnabled: boolean,
      signal: AbortSignal,
      environment: NodeJS.ProcessEnv,
    ): Promise<ChildResult> => {
      calls.push({ signal, environment });

      return { status: 0 };
    };

    const environment = { PATH: '/usr/bin' };

    await runStyle(
      ['--fix'],
      { vitePlus: run, stylelint: runStylelint },
      controller.signal,
      environment,
    );

    expect(calls).toEqual([
      { signal: controller.signal, environment },
      { signal: controller.signal, environment },
    ]);
  });

  const cancellationCases = [[], ['src'], ['--fix'], ['--fix', 'src']];

  it.each(cancellationCases.map((argumentsList) => [argumentsList]))(
    'does not start another child after the owner aborts for arguments %s',
    async (argumentsList) => {
      const controller = new AbortController();
      const calls: string[][] = [];

      const run: RunVitePlus = async (commandArguments) => {
        calls.push(commandArguments);
        controller.abort();

        throw new DOMException('Aborted', 'AbortError');
      };

      const styleRun = runStyle(
        argumentsList,
        { vitePlus: run, stylelint: runStylelint },
        controller.signal,
        { PATH: '/usr/bin' },
      );

      await expect(styleRun).rejects.toThrow('Aborted');

      expect(calls).toHaveLength(1);
    },
  );

  it('lints with house style, denies warnings, and forwards paths', async () => {
    const { calls, run } = recordingRunner();

    await expect(
      runStyle(
        ['src', 'tests/a.ts'],
        { vitePlus: run, stylelint: runStylelint },
        new AbortController().signal,
        { PATH: '/usr/bin' },
      ),
    ).resolves.toBe(0);

    expect(calls).toEqual([
      {
        commandArguments: ['lint', '--deny-warnings', '--', 'src', 'tests/a.ts'],
        styleEnabled: true,
      },
    ]);
  });

  it('fixes, then formats the same paths without house style', async () => {
    const { calls, run } = recordingRunner();

    await expect(
      runStyle(
        ['--fix', 'src'],
        { vitePlus: run, stylelint: runStylelint },
        new AbortController().signal,
        { PATH: '/usr/bin' },
      ),
    ).resolves.toBe(0);

    expect(calls).toEqual([
      { commandArguments: ['lint', '--deny-warnings', '--fix', '--', 'src'], styleEnabled: true },
      { commandArguments: ['fmt', '--', 'src'], styleEnabled: false },
    ]);
  });

  it('treats --fix after a path as a path', async () => {
    const { calls, run } = recordingRunner();

    await runStyle(
      ['src', '--fix'],
      { vitePlus: run, stylelint: runStylelint },
      new AbortController().signal,
      { PATH: '/usr/bin' },
    );

    expect(calls).toEqual([
      { commandArguments: ['lint', '--deny-warnings', '--', 'src', '--fix'], styleEnabled: true },
    ]);
  });

  it('formats even when lint fails, and the lint status wins', async () => {
    const { calls, run } = recordingRunner({ status: 3 }, { status: 4 });

    await expect(
      runStyle(
        ['--fix'],
        { vitePlus: run, stylelint: runStylelint },
        new AbortController().signal,
        { PATH: '/usr/bin' },
      ),
    ).resolves.toBe(3);

    expect(calls).toHaveLength(2);
  });

  it('returns the format status when lint passes', async () => {
    const { run } = recordingRunner({ status: 0 }, { status: 4 });

    await expect(
      runStyle(
        ['--fix'],
        { vitePlus: run, stylelint: runStylelint },
        new AbortController().signal,
        { PATH: '/usr/bin' },
      ),
    ).resolves.toBe(4);
  });

  it('reports 1 when a child ends without a status', async () => {
    const { run } = recordingRunner({ status: null });

    await expect(
      runStyle([], { vitePlus: run, stylelint: runStylelint }, new AbortController().signal, {
        PATH: '/usr/bin',
      }),
    ).resolves.toBe(1);
  });

  it('throws the spawn error and starts no formatter', async () => {
    const spawnError = new Error('spawn failed');
    const { calls, run } = recordingRunner({ status: null, error: spawnError });

    await expect(
      runStyle(
        ['--fix'],
        { vitePlus: run, stylelint: runStylelint },
        new AbortController().signal,
        { PATH: '/usr/bin' },
      ),
    ).rejects.toThrow(spawnError);

    expect(calls).toHaveLength(1);
  });
});

const styleWith = (argumentsList: string[], tools: ReturnType<typeof recordingTools>['tools']) =>
  runStyle(argumentsList, tools, new AbortController().signal, { PATH: '/usr/bin' });

describe('runStyle --css', () => {
  it('checks every CSS file after lint', async () => {
    const { calls, tools } = recordingTools();

    await expect(styleWith(['--css'], tools)).resolves.toBe(0);

    expect(calls).toEqual([
      ['vp', 'lint', '--deny-warnings'],
      ['stylelint', ...stylelintOptions, '--', '**/*.css'],
    ]);
  });

  it.each([[['--css', '--fix']], [['--fix', '--css']]])(
    'formats before and after it fixes CSS for %s',
    async (argumentsList) => {
      const { calls, tools } = recordingTools();

      await expect(styleWith(argumentsList, tools)).resolves.toBe(0);

      expect(calls).toEqual([
        ['vp', 'lint', '--deny-warnings', '--fix'],
        ['vp', 'fmt'],
        ['stylelint', ...stylelintOptions, '--fix', '--', '**/*.css'],
        ['vp', 'fmt'],
      ]);
    },
  );

  it('gives CSS files to Stylelint only, and formats them', async () => {
    const { calls, tools } = recordingTools();

    await styleWith(['--css', '--fix', 'src/a.css'], tools);

    expect(calls).toEqual([
      ['vp', 'fmt', '--', 'src/a.css'],
      ['stylelint', ...stylelintOptions, '--fix', '--', 'src/a.css'],
      ['vp', 'fmt', '--', 'src/a.css'],
    ]);
  });

  it('checks the CSS files inside other paths, which may hold none', async () => {
    const { calls, tools } = recordingTools();

    await styleWith(['--css', 'src/[id]/'], tools);

    expect(calls).toEqual([
      ['vp', 'lint', '--deny-warnings', '--', 'src/[id]/'],
      [
        'stylelint',
        ...stylelintOptions,
        '--allow-empty-input',
        '--',
        String.raw`src/\[id\]/**/*.css`,
      ],
    ]);
  });

  it('fails on a named CSS file that is missing, whatever paths come with it', async () => {
    const { calls, tools } = recordingTools();

    await styleWith(['--css', 'src/a.ts', 'src/missing.css'], tools);

    expect(calls).toEqual([
      ['vp', 'lint', '--deny-warnings', '--', 'src/a.ts'],
      ['stylelint', ...stylelintOptions, '--', 'src/missing.css', 'src/a.ts/**/*.css'],
    ]);
  });

  it('lints a folder, even one named like a CSS file, and lets it hold no source file', async ({
    onTestFinished,
  }) => {
    const { calls, tools } = recordingTools();
    const directory = await mkdtemp(join(tmpdir(), 'style-runner-'));
    const folder = join(directory, 'themes.css');

    onTestFinished(() => rm(directory, { recursive: true, force: true }));
    await mkdir(folder);
    await styleWith(['--css', folder], tools);

    expect(calls).toEqual([
      ['vp', 'lint', '--deny-warnings', '--no-error-on-unmatched-pattern', '--', folder],
      ['stylelint', ...stylelintOptions, '--allow-empty-input', '--', `${folder}/**/*.css`],
    ]);
  });

  it('checks CSS even when lint fails, and the first failure wins', async () => {
    const { calls, tools } = recordingTools({ status: 3 }, { status: 2 });

    await expect(styleWith(['--css'], tools)).resolves.toBe(3);

    expect(calls).toHaveLength(2);
  });

  it('returns the Stylelint status when lint passes', async () => {
    const { tools } = recordingTools({ status: 0 }, { status: 2 });

    await expect(styleWith(['--css'], tools)).resolves.toBe(2);
  });
});

describe('runVitePlus', () => {
  it('passes an already aborted owner signal to the child process', async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await runVitePlus(['--version'], false, controller.signal, {});

    expect(result.error).toMatchObject({ name: 'AbortError' });
  });
});

describe('runStylelint', () => {
  it('passes an already aborted owner signal to the child process', async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await runStylelint(['--version'], controller.signal, {});

    expect(result.error).toMatchObject({ name: 'AbortError' });
  });
});
