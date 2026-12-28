import { builtExamplesOf } from '@sqve/stomme-ui-library';
import type { Example } from '@sqve/stomme-ui-library';

const example = builtExamplesOf('NoPart');

export const examples: readonly Example[] = [
  {
    ...example('standard', 'One line of text, in the full width.', () => {
      const element = document.createElement('p');

      element.dataset['kit'] = 'noPart';
      element.textContent = 'Nothing here yet';

      const hidden = document.createElement('span');

      hidden.className = 'hidden-text';
      hidden.textContent = 'Only for screen readers';
      element.append(hidden);

      return {
        element,
        close: () => {
          document.documentElement.dataset['closed'] = 'yes';
        },
      };
    }),
    width: 'full',
  },
];
