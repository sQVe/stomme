import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { inject, it } from 'vitest';

import { builtCss, installCssConsumer, writeFiles } from './consumer.ts';
import type { PackageTests } from './packageHarness.ts';

const broken = '.a {\n  margin: 0;\n}\n.b {\n  color: #ffffff;\n}\n';
const spaced = '.a {\n  margin: 0;\n}\n\n.b {\n  margin: 0;\n}\n';

export const cssLoadingTests: PackageTests = (context) => {
  it('checks and fixes CSS with the shared rules and the rules a project adds', async ({
    expect,
    onTestFinished,
  }) => {
    const directory = await mkdtemp(join(tmpdir(), 'style-css-'));

    onTestFinished(() => rm(directory, { recursive: true, force: true }));

    const consumer = await installCssConsumer(context.runtime, inject('tarball'), directory);
    const cssFile = join(directory, 'src/a.css');

    await writeFiles(directory, { 'src/a.css': broken, 'src/a.ts': 'export const size = 1;\n' });

    const failed = await consumer.styleLint(['--css']);

    expect(failed.error).toBeUndefined();
    expect(failed.status).not.toBe(0);
    expect(failed.stderr).toContain('src/a.css');
    expect(failed.stderr).toContain('Expected empty line before rule');
    expect(failed.stderr).toContain('Use a color token.');
    expect(failed.stderr).not.toContain('built.css');

    // The formatter expands these blocks, and only then do they need a blank line between them.
    await writeFiles(directory, { 'src/a.css': '.a { margin: 0; }\n.b { margin: 0; }\n' });

    const fixed = await consumer.styleLint(['--css', '--fix']);
    const fixedText = await readFile(cssFile, 'utf8');
    const passed = await consumer.styleLint(['--css']);

    expect(fixed.status).toBe(0);
    expect(fixedText).toBe(spaced);
    expect(passed.status).toBe(0);
    expect(await readFile(join(directory, 'generated/built.css'), 'utf8')).toBe(builtCss);

    await writeFiles(directory, { 'styles/a.css': spaced });

    const cssFolder = await consumer.styleLint(['--css', 'styles']);
    const missingFile = await consumer.styleLint(['--css', 'src/a.ts', 'src/missing.css']);

    expect(cssFolder.status).toBe(0);
    expect(missingFile.status).not.toBe(0);
    expect(missingFile.stderr).toContain('src/missing.css');
  });

  it('ignores CSS and needs no Stylelint without --css', async ({ expect, onTestFinished }) => {
    const { folder } = await context.caseFolder(
      { 'a.css': broken, 'a.ts': 'export const size = 1;\n' },
      onTestFinished,
    );

    const { directory, styleLint } = context.consumer;
    const withoutCss = await styleLint([folder]);
    const withCss = await styleLint(['--css', folder]);

    expect(existsSync(join(directory, 'node_modules/stylelint'))).toBe(false);
    expect(withoutCss.status).toBe(0);
    expect(withCss.status).toBe(1);
    expect(withCss.stderr).toContain('Install `stylelint` and `stylelint-config-standard`.');
  });
};
