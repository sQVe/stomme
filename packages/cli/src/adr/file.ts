import { innerSource, parseMarkdown } from '../markdown.ts';

export interface AdrName {
  readonly kind: 'adr';
  readonly name: string;
  readonly number: string;
}

export interface MisnamedAdr {
  readonly kind: 'misnamed';
  readonly name: string;
}

export interface AdrFile extends AdrName {
  readonly text: string;
}

export type AdrEntry = AdrFile | MisnamedAdr;

const adrFileName = /^(?<number>\d{4})-[^/]+\.md$/u;
const kebabAdrFileName = /^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/u;
const numberedMarkdownFileName = /^\d.*\.md$/su;

export const adrNumber = (name: string): string | undefined =>
  adrFileName.exec(name)?.groups?.number;

export const hasKebabSlug = (name: string): boolean => kebabAdrFileName.test(name);

export const classifyAdrName = (name: string): AdrName | MisnamedAdr | undefined => {
  const number = adrNumber(name);

  if (number !== undefined) {
    return { kind: 'adr', name, number };
  }

  return numberedMarkdownFileName.test(name) ? { kind: 'misnamed', name } : undefined;
};

export const headingTitle = (file: AdrFile): string | undefined => {
  const document = parseMarkdown(file.text);
  const heading = document.tree.children.find((node) => node.type === 'heading');

  if (heading?.depth !== 1) {
    return undefined;
  }

  const prefix = `ADR ${file.number}: `;
  const source = innerSource(document, heading);

  if (!source.startsWith(prefix)) {
    return undefined;
  }

  const title = source.slice(prefix.length).trim();

  return title === '' ? undefined : title;
};
