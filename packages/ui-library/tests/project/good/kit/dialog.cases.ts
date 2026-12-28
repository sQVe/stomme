import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';

const example = builtExamplesOf('Dialog');

const build = () => {
  const element = document.createElement('div');
  const dialog = document.createElement('dialog');
  const button = document.createElement('button');

  dialog.className = 'dialog';
  dialog.textContent = 'All changes are saved.';
  dialog.setAttribute('aria-label', 'Saved');
  button.type = 'button';
  button.className = 'button';
  button.textContent = 'Save';

  button.addEventListener('click', () => {
    dialog.showModal();
  });

  element.append(button, dialog);

  return { element };
};

export const examples: readonly Example[] = [
  {
    ...example('standard', 'Press the button to open the dialog.', build),
    opens: { click: 'button' },
  },
];
