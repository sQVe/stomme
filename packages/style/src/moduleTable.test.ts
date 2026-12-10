import { expect, it } from 'vitest';

import { parseModules } from './moduleTable.ts';
import { readStommeToml } from './stommeToml.ts';

it('retains the written public paths and exposes their normalized identities', () => {
  const document = readStommeToml(`
[modules.config]
path = "src/config"
public = ["./src/config/models.ts/", "src/config//models.ts", "./"]
`);

  expect(document.kind).toBe('table');

  if (document.kind !== 'table') {
    return;
  }

  const parsed = parseModules(document.table.modules, document.moduleNames);

  expect(parsed.ok && parsed.modules.get('config')).toMatchObject({
    public: [
      { written: './src/config/models.ts/', path: 'src/config/models.ts' },
      { written: 'src/config//models.ts', path: 'src/config/models.ts' },
      { written: './', path: '' },
    ],
  });
});
