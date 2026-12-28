import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';

import { entriesOf } from './entry.ts';

const example = (name: string) => ({ name, shows: 'Something', mount: () => Effect.void });

const fileWithWidth = (width: number) => ({
  '/menu.cases.ts': { examples: [{ ...example('Menu/standard'), widths: [width] }] },
});

describe('entriesOf', () => {
  it('orders the components of each group by name and keeps their states in order', () => {
    const entries = entriesOf({
      Pieces: {
        '/menu.cases.ts': { examples: [example('Menu/standard'), example('Menu/open')] },
        '/button.cases.ts': { examples: [example('Button/standard')] },
      },
      Charts: { '/axis.cases.ts': { examples: [example('Axis/standard')] } },
    });

    expect(entries.map((entry) => `${entry.group}: ${entry.example.name}`)).toStrictEqual([
      'Pieces: Button/standard',
      'Pieces: Menu/standard',
      'Pieces: Menu/open',
      'Charts: Axis/standard',
    ]);
  });

  it('says in which file each example is written, from the root', () => {
    const files = { '/src/menu.cases.ts': { examples: [example('Menu/standard')] } };

    expect(entriesOf({ Pieces: files })).toMatchObject([{ file: 'src/menu.cases.ts' }]);
  });

  it('names a file that exports no list of examples', () => {
    expect(() => entriesOf({ Pieces: { '/menu.cases.ts': {} } })).toThrow(
      '/menu.cases.ts must export a list named `examples`.',
    );
  });

  it('says what is wrong with an example, and in which file', () => {
    const file = { examples: [example('Menu/standard'), { name: 'Menu/open', shows: 'It' }] };

    expect(() => entriesOf({ Pieces: { '/menu.cases.ts': file } })).toThrow(
      /^\/menu\.cases\.ts holds an example that is not right\. .*\[1\]\["mount"\]/su,
    );
  });

  it('refuses a width that is no whole number of pixels', () => {
    expect(entriesOf({ Pieces: fileWithWidth(280) })).toHaveLength(1);
    expect(() => entriesOf({ Pieces: fileWithWidth(280.5) })).toThrow('["widths"]');
    expect(() => entriesOf({ Pieces: fileWithWidth(0) })).toThrow('["widths"]');
  });

  it('refuses a name without a component and a state', () => {
    const file = { examples: [example('Button')] };

    expect(() => entriesOf({ Pieces: { '/button.cases.ts': file } })).toThrow('"Button" must name');
  });

  it('refuses the same name in two groups', () => {
    const file = { examples: [example('Button/standard')] };

    expect(() =>
      entriesOf({ Pieces: { '/a.cases.ts': file }, Charts: { '/b.cases.ts': file } }),
    ).toThrow('Two examples have the name "Button/standard".');
  });
});
