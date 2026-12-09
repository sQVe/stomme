import { describe, expect, it } from 'vitest';

import type { ChildResult, RunVitePlus } from './runner.ts';
import { runStyle, runVitePlus } from './runner.ts';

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

    await runStyle(['--fix'], run, controller.signal, environment);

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

      const styleRun = runStyle(argumentsList, run, controller.signal, { PATH: '/usr/bin' });

      await expect(styleRun).rejects.toThrow('Aborted');

      expect(calls).toHaveLength(1);
    },
  );

  it('lints with house style, denies warnings, and forwards paths', async () => {
    const { calls, run } = recordingRunner();

    await expect(
      runStyle(['src', 'tests/a.ts'], run, new AbortController().signal, { PATH: '/usr/bin' }),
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
      runStyle(['--fix', 'src'], run, new AbortController().signal, { PATH: '/usr/bin' }),
    ).resolves.toBe(0);

    expect(calls).toEqual([
      { commandArguments: ['lint', '--deny-warnings', '--fix', '--', 'src'], styleEnabled: true },
      { commandArguments: ['fmt', '--', 'src'], styleEnabled: false },
    ]);
  });

  it('treats --fix after a path as a path', async () => {
    const { calls, run } = recordingRunner();

    await runStyle(['src', '--fix'], run, new AbortController().signal, { PATH: '/usr/bin' });

    expect(calls).toEqual([
      { commandArguments: ['lint', '--deny-warnings', '--', 'src', '--fix'], styleEnabled: true },
    ]);
  });

  it('formats even when lint fails, and the lint status wins', async () => {
    const { calls, run } = recordingRunner({ status: 3 }, { status: 4 });

    await expect(
      runStyle(['--fix'], run, new AbortController().signal, { PATH: '/usr/bin' }),
    ).resolves.toBe(3);

    expect(calls).toHaveLength(2);
  });

  it('returns the format status when lint passes', async () => {
    const { run } = recordingRunner({ status: 0 }, { status: 4 });

    await expect(
      runStyle(['--fix'], run, new AbortController().signal, { PATH: '/usr/bin' }),
    ).resolves.toBe(4);
  });

  it('reports 1 when a child ends without a status', async () => {
    const { run } = recordingRunner({ status: null });

    await expect(
      runStyle([], run, new AbortController().signal, { PATH: '/usr/bin' }),
    ).resolves.toBe(1);
  });

  it('throws the spawn error and starts no formatter', async () => {
    const spawnError = new Error('spawn failed');
    const { calls, run } = recordingRunner({ status: null, error: spawnError });

    await expect(
      runStyle(['--fix'], run, new AbortController().signal, { PATH: '/usr/bin' }),
    ).rejects.toThrow(spawnError);

    expect(calls).toHaveLength(1);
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
