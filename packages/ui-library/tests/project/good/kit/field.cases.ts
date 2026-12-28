import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';

const example = builtExamplesOf('Field');

const build = () => {
  const element = document.createElement('input');

  element.className = 'field';
  element.dataset['kit'] = 'field';
  element.setAttribute('aria-label', 'Name');
  element.value = 'A text that is longer than the field can show at one time';

  return { element };
};

export const examples: readonly Example[] = [
  example('standard', 'A field with a thin edge.', build),
];
