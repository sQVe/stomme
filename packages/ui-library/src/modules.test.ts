import { describe, expect, it } from 'vitest';

import { entriesModule, globsOf, pageHtml, pageModule } from './modules.ts';

const options = {
  title: 'Salt & <Pepper>',
  examples: { Pieces: './src/pieces/*.cases.ts', Charts: ['/src/a.cases.ts', 'src/b.cases.ts'] },
};

describe('globsOf', () => {
  it('starts every glob at the Vite root', () => {
    expect(globsOf(options)).toStrictEqual([
      '/src/pieces/*.cases.ts',
      '/src/a.cases.ts',
      '/src/b.cases.ts',
    ]);
  });
});

describe('entriesModule', () => {
  it('keeps the groups in the order of the config', () => {
    expect(entriesModule(options)).toContain(
      [
        '  "Pieces": import.meta.glob(["/src/pieces/*.cases.ts"], { eager: true }),',
        '  "Charts": import.meta.glob(["/src/a.cases.ts","/src/b.cases.ts"], { eager: true }),',
      ].join('\n'),
    );
  });
});

describe('pageModule', () => {
  it('needs only a title and examples', () => {
    const module = pageModule(options, '/project');

    expect(module).toContain(String.raw`title: "Salt & \u003cPepper\u003e"`);
    expect(module).toContain('tokenSheets: []');
    expect(module).toContain('setUp: async () => {  }');
  });

  it('applies the token sheets before the others, each once', () => {
    const module = pageModule(
      { ...options, styles: ['a.css', 't.css'], tokens: ['t.css'] },
      '/project',
    );

    expect(module.match(/^import "\/.*$/gmu)).toStrictEqual([
      'import "/t.css";',
      'import "/a.css";',
    ]);
  });
});

describe('pageHtml', () => {
  it('escapes the title', () => {
    expect(pageHtml(options, '/page')).toContain(
      '<title>Salt &amp; &lt;Pepper> UI library</title>',
    );
  });
});
