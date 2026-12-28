export const make = (
  tag: string,
  className: string,
  ...children: readonly (Node | string)[]
): HTMLElement => {
  const element = document.createElement(tag);

  element.className = className;
  element.append(...children);

  return element;
};

export const link = (text: string, address: string, className = 'library-link'): HTMLElement => {
  const element = document.createElement('a');

  element.className = className;
  element.href = address;
  element.textContent = text;

  return element;
};

export const button = (
  className: string,
  text: string,
  press?: (event: MouseEvent) => void,
): HTMLButtonElement => {
  const element = document.createElement('button');

  element.type = 'button';
  element.className = `library-button ${className}`;
  element.textContent = text;

  if (press !== undefined) {
    element.addEventListener('click', press);
  }

  return element;
};

/** From `noPart` to "No part". */
export const words = (name: string): string => {
  const spaced = name.replaceAll(/[A-Z]/gu, (letter) => ` ${letter.toLowerCase()}`).trim();

  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

export const addressOf = (kind: 'component' | 'example' | 'tokens', name: string): string => {
  const query = new URLSearchParams({ [kind]: name });

  return `?${query.toString()}`;
};
