import { innerSource, parseMarkdown } from '../markdown.ts';

export interface AdrFile {
  readonly name: string;
  readonly number: string;
  readonly text: string;
}

const adrFileName = /^(?<number>\d{4})-[^/]+\.md$/u;
const numberedMarkdownFileName = /^\d.*\.md$/su;

export const adrNumber = (name: string): string | undefined =>
  adrFileName.exec(name)?.groups?.number;

export const isMisnamedAdr = (name: string): boolean =>
  numberedMarkdownFileName.test(name) && adrNumber(name) === undefined;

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
