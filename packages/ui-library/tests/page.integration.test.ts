import { join } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { describe, it } from '@effect/vitest';
import { Effect } from 'effect';
import type { Page } from 'playwright-core';
import { expect, inject } from 'vitest';

import { ask, openLibrary } from '../src/browser/library.ts';

const openGood = Effect.suspend(() => openLibrary(join(inject('consumer'), 'good')));

const backgroundOf = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

describe('the page', () => {
  it.effect('lists the components in their groups and links the ones that use each other', () =>
    Effect.gen(function* () {
      const { open } = yield* openGood;
      const page = yield* open({ component: 'Button' });

      yield* Effect.promise(async () => {
        const menu = page.getByRole('navigation', { name: 'Components' });

        expect(await menu.locator('h2').allTextContents()).toStrictEqual([
          'Pieces',
          'Charts',
          'Reference',
        ]);

        expect(await menu.locator('[data-component]').allTextContents()).toStrictEqual([
          'Button',
          'Card',
          'Dialog',
          'Field',
          'Menu',
          'Tip',
          'No part',
        ]);

        expect(await page.locator('.library-uses').innerText()).toMatch(/Used in\s+Card/u);
        expect(await page.locator('html').getAttribute('data-demo')).toBe('ready');

        await page.getByRole('link', { name: 'Card' }).last().click();
        await page.getByRole('heading', { name: 'Card', level: 1 }).waitFor();
        expect(await page.locator('.library-uses').innerText()).toMatch(/Uses\s+Button/u);
        expect(await page.locator('h1:focus').count()).toBe(1);
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('offers Reset for a used example, and Reset all for a page of them', () =>
    Effect.gen(function* () {
      const { open } = yield* openGood;
      const page = yield* open({ component: 'Button' });

      yield* Effect.promise(async () => {
        const reset = page.getByRole('button', { name: 'Reset', exact: true });
        const resetAll = page.getByRole('button', { name: 'Reset all' });

        expect(await reset.count()).toBe(0);
        expect(await resetAll.isVisible()).toBe(false);

        await page.getByRole('button', { name: 'Pressed 0' }).click();
        await page.getByRole('button', { name: 'Pressed 1' }).waitFor();
        await reset.click();
        await page.getByRole('button', { name: 'Pressed 0' }).waitFor();
        expect(await reset.count()).toBe(0);

        await page.getByRole('button', { name: 'Pressed 0' }).click();
        await resetAll.click();
        await page.getByRole('button', { name: 'Pressed 0' }).waitFor();
        expect(await resetAll.isVisible()).toBe(false);
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('offers Reset after typing, and frees what a built example held', () =>
    Effect.gen(function* () {
      const { open } = yield* openGood;
      const field = yield* open({ component: 'Field' });
      const noPart = yield* open({ example: 'NoPart/standard' });

      yield* Effect.promise(async () => {
        await field.getByRole('textbox', { name: 'Name' }).fill('Ada');
        await field.getByRole('button', { name: 'Reset', exact: true }).click();
        await field.waitForFunction(() => document.querySelector('input')?.value !== 'Ada');

        await noPart.locator('.library-reset').evaluate((reset: HTMLButtonElement) => {
          reset.click();
        });

        await noPart.locator('html[data-closed="yes"]').waitFor();
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('follows the theme of the system until a person picks one', () =>
    Effect.gen(function* () {
      const { open } = yield* openGood;
      const page = yield* open({ component: 'Button' }, { colorScheme: 'dark' });

      yield* Effect.promise(async () => {
        expect(await backgroundOf(page)).toBe('rgb(22, 25, 29)');

        await page.getByRole('button', { name: 'Light' }).click();
        expect(await backgroundOf(page)).toBe('rgb(255, 255, 255)');

        await page.getByRole('link', { name: 'Card' }).first().click();
        await page.getByRole('heading', { name: 'Card', level: 1 }).waitFor();
        expect(await backgroundOf(page)).toBe('rgb(255, 255, 255)');

        await page.getByRole('button', { name: 'System' }).click();
        expect(await backgroundOf(page)).toBe('rgb(22, 25, 29)');
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('lets a sheet of the project change the box of an example', () =>
    Effect.gen(function* () {
      const { open } = yield* openGood;
      const page = yield* open({ component: 'Button' });

      yield* Effect.promise(async () => {
        const stage = page.locator('.library-stage').first();

        expect(await stage.evaluate((box) => getComputedStyle(box).minHeight)).toBe('100px');
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('gives every example the width that a person picks, and keeps it in the address', () =>
    Effect.gen(function* () {
      const { open } = yield* openGood;
      const page = yield* open({ component: 'Card' });
      const widthOfBox = () => page.locator('.library-box').evaluate((box) => box.clientWidth);

      yield* Effect.promise(async () => {
        const widths = page.getByRole('group', { name: 'Box width in pixels' });

        expect(await widths.getByRole('button').allTextContents()).toStrictEqual([
          'Default',
          '240',
          '320',
          '480',
          '768',
        ]);

        const usual = await widthOfBox();

        await page.getByRole('button', { name: 'Finish' }).click();
        await widths.getByRole('button', { name: '240' }).click();
        expect(await widthOfBox()).toBe(240);
        expect(page.url()).toContain('component=Card&width=240');
        expect(await page.getByText('Done.').count()).toBe(1);

        await page.reload();
        await page.locator('#library[data-library]').waitFor();
        expect(await widthOfBox()).toBe(240);

        await widths.getByRole('button', { name: 'Default' }).click();
        expect(await widthOfBox()).toBe(usual);
        expect(page.url()).not.toContain('width');

        await page.goto(`${page.url()}&width=320.0`);
        await widths.getByRole('button', { name: '320', pressed: true }).waitFor();
        const half = page.url().replace('320.0', '320.5');

        await page.goto(half);
        await widths.getByRole('button', { name: 'Default', pressed: true }).waitFor();
        expect(await widthOfBox()).toBe(usual);
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('copies the path of the file, and shows it when it cannot', () =>
    Effect.gen(function* () {
      const { root, open } = yield* openGood;
      const card = { component: 'Card' };
      const permissions = ['clipboard-read', 'clipboard-write'];
      const page = yield* open(card, { permissions });
      const path = join(root, 'kit/card.cases.ts');

      yield* Effect.promise(async () => {
        await page.getByRole('button', { name: 'Copy path: kit/card.cases.ts' }).click();
        await page.getByRole('button', { name: 'Copied: kit/card.cases.ts' }).waitFor();

        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(path);

        await page.getByRole('button', { name: 'Copy path: kit/card.cases.ts' }).waitFor();

        await page.evaluate(() => {
          Object.defineProperty(navigator, 'clipboard', { value: undefined });
        });

        await page.getByRole('button', { name: 'Copy path: kit/card.cases.ts' }).click();
        await page.getByRole('button', { name: path }).waitFor();
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('shows each token with its value in the theme and its use', () =>
    Effect.gen(function* () {
      const { open } = yield* openGood;
      const page = yield* open({ tokens: 'Colors' });

      yield* Effect.promise(async () => {
        const ink = page.locator('[data-token="--color-ink"]');

        expect(await ink.innerText()).toMatch(/--color-ink\s+#1d2329\s+Words/u);
        await page.getByRole('button', { name: 'Dark' }).click();
        expect(await ink.innerText()).toMatch(/--color-ink\s+#e6eaee\s+Words/u);
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('says that a name in the address is unknown', () =>
    Effect.gen(function* () {
      const { open } = yield* openGood;
      const page = yield* open({ example: 'Button/gone' });

      yield* Effect.promise(async () => {
        const alert = page.getByRole('alert');

        expect(await alert.innerText()).toBe('There is no example with the name "Button/gone".');
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});

describe('list.json', () => {
  it.effect('tells what each example shows, and where it stands', () =>
    Effect.gen(function* () {
      const { address, open } = yield* openGood;
      const page = yield* open({ component: 'Card' });
      const reply = yield* Effect.promise(() => page.request.get(`${address}list.json`));
      const list: unknown = yield* Effect.promise(() => reply.json());

      expect(list).toHaveLength(9);

      expect(list).toContainEqual({
        name: 'Card/standard',
        component: 'Card',
        group: 'Pieces',
        shows: 'A title, a line of text and a button.',
        uses: ['Button'],
        usedIn: [],
        file: 'kit/card.cases.ts',
        address: '/ui-library/?example=Card%2Fstandard',
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect('names the page when it stops while a command reads it', () =>
    Effect.gen(function* () {
      const { open } = yield* openGood;
      const page = yield* open({ component: 'Card' });

      yield* Effect.promise(() => page.close());

      const stopped = yield* Effect.flip(ask(page, () => page.title()));

      expect(stopped.address).toBe('/ui-library/?component=Card');
      expect(String(stopped.cause)).toContain('closed');
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
