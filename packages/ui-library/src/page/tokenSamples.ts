import { make } from './elements.ts';
import { kindOf } from './tokens.ts';
import type { Token } from './tokens.ts';

/** The widest length that has room in its column. */
const widestDrawn = 220;

const sampleText = 'The quick brown fox, 0123456789';

const valueOf = ({ name }: Token) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const styled = (
  className: string,
  properties: Readonly<Record<string, string>>,
  ...children: readonly (Node | string)[]
) => {
  const sample = make('span', className, ...children);

  for (const [property, value] of Object.entries(properties)) {
    sample.style.setProperty(property, value);
  }

  return sample;
};

const block = () => make('span', '');

const textSample = (reference: string, value: string) => {
  const property = ['font', 'font-size', 'font-family'].find((name) => CSS.supports(name, value));

  return property === undefined
    ? make('span', '')
    : styled('library-text', { [property]: reference }, sampleText);
};

const lengthSample = (reference: string) => {
  const sample = styled('library-length', { width: reference });

  document.body.append(sample);

  const { width } = sample.getBoundingClientRect();

  sample.remove();

  return width > widestDrawn ? make('span', 'library-note', 'Too wide to draw here') : sample;
};

const drawers: Readonly<Record<string, (reference: string, value: string) => HTMLElement>> = {
  color: (reference) => styled('library-color', { background: reference }),
  text: textSample,
  font: textSample,
  gap: (reference) => styled('library-gap', { 'column-gap': reference }, block(), block()),
  inset: (reference) => styled('library-inset', { padding: reference }, block()),
  space: lengthSample,
  size: lengthSample,
  corner: (reference) => styled('library-shape library-solid', { 'border-radius': reference }),
  radius: (reference) => styled('library-shape library-solid', { 'border-radius': reference }),
  border: (reference) => styled('library-shape', { 'border-top': `${reference} solid` }),
  focus: (reference) =>
    styled('library-shape', { outline: '2px solid', 'outline-offset': reference }),
  outline: (reference, value) =>
    CSS.supports('outline', value)
      ? styled('library-shape', { outline: reference })
      : styled('library-shape', { 'box-shadow': reference }),
  shadow: (reference) => styled('library-shape', { 'box-shadow': reference }),
  duration: (reference) => styled('library-move', { transition: `transform ${reference}` }),
  ease: (reference) => styled('library-move', { transition: `transform 1s ${reference}` }),
};

/** How a token looks now, its name and value, and its use. */
export const tokenRow = (token: Token): HTMLElement => {
  const value = valueOf(token);
  const draw = drawers[kindOf(token)] ?? (() => make('span', ''));
  const sample = draw(`var(${token.name})`, value);
  const names = make('div', '', token.name, make('small', 'library-note', value));
  const row = make('div', 'library-token', sample, names, make('p', '', token.use));

  row.dataset['token'] = token.name;

  return row;
};
