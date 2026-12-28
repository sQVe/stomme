import type { Example } from '@sqve/stomme-ui-library';
import { viewExamplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';
import { HtmlLocator } from 'effect/ui/html/testing';

import { button } from './button.ts';

const example = viewExamplesOf('Button', Schema.Finite);

export const examples: readonly Example[] = [
  example(
    'standard',
    0,
    'A thin edge. The number grows with each press.',
    (h, count, change) => button(h, `Pressed ${count}`, change(count + 1)),
    HtmlLocator.role('button', { name: 'Pressed 0' }),
  ),
  example(
    'commit',
    0,
    'Solid, for the one button that commits something.',
    (h, count, change) => button(h, 'Save', change(count + 1), 'commit'),
    HtmlLocator.role('button', { name: 'Save' }),
  ),
];
