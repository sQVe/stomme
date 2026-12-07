// A test that starts a child process can outlast Vitest's 5-second default on a busy CI runner.
export const spawnedTestTimeout = 120_000;
