import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';

const example = builtExamplesOf('Tip');

const build = (opens: 'pointerenter' | 'focus') => () => {
  const element = document.createElement('div');
  const button = document.createElement('button');
  const tip = document.createElement('p');
  const list = document.createElement('ul');

  button.type = 'button';
  button.className = 'button';
  button.textContent = 'Copy';
  button.setAttribute('aria-describedby', `tip-${opens}`);
  tip.id = `tip-${opens}`;
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = 'Copies the name';
  tip.dataset['open'] = 'no';

  button.addEventListener(opens, () => {
    tip.dataset['open'] = 'yes';
  });

  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Names');
  list.innerHTML = '<li role="option" aria-selected="true" tabindex="0">Ada</li>';
  element.append(list, button, tip);

  return { element };
};

export const examples: readonly Example[] = [
  {
    ...example('hovered', 'The tip shows under the pointer.', build('pointerenter')),
    opens: { hover: 'button' },
  },
  {
    ...example('focused', 'The tip shows for the keyboard.', build('focus')),
    opens: { focus: 'button' },
  },
];
