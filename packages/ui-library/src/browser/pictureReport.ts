/** Each example's name with its picture, as PNG in base64. */
export type Pictures = ReadonlyMap<string, string>;

export interface PictureChange {
  readonly name: string;
  readonly kind: 'changed' | 'new' | 'removed';
  readonly before: string | undefined;
  readonly after: string | undefined;
}

const kindOf = (before: string | undefined, after: string | undefined): PictureChange['kind'] => {
  if (before === undefined) {
    return 'new';
  }

  return after === undefined ? 'removed' : 'changed';
};

export const comparePictures = (before: Pictures, after: Pictures): readonly PictureChange[] => {
  const names = [...new Set([...after.keys(), ...before.keys()])];

  return names
    .filter((name) => before.get(name) !== after.get(name))
    .map((name) => {
      const old = before.get(name);
      const fresh = after.get(name);

      return { name, kind: kindOf(old, fresh), before: old, after: fresh };
    });
};

const countOf = (changes: readonly PictureChange[]) =>
  changes.length === 0
    ? 'No example looks different.'
    : `Examples that look different: ${changes.length}.`;

/** Markdown, for the summary of a CI run. */
export const summaryOf = (changes: readonly PictureChange[], notes: readonly string[]): string => {
  const lines = changes.map(({ name, kind }) => `- ${name}: ${kind}`);
  const said = notes.flatMap((note) => [note, '']);

  return ['## Pictures of the UI library', '', ...said, countOf(changes), '', ...lines].join('\n');
};

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

const figureOf = (label: string, picture: string | undefined) => {
  const shown =
    picture === undefined
      ? '<p>None</p>'
      : `<img alt="${label}" src="data:image/png;base64,${picture}">`;

  return `<figure><figcaption>${label}</figcaption>${shown}</figure>`;
};

/** One file that holds its pictures, so it opens without anything beside it. */
export const pageOf = (changes: readonly PictureChange[]): string => {
  const sections = changes.map(({ name, kind, before, after }) => {
    const title = `<h2>${escapeHtml(name)}: ${kind}</h2>`;

    return `${title}<div>${figureOf('Before', before)}${figureOf('After', after)}</div>`;
  });

  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Pictures of the UI library</title>
<style>
body { margin: 24px; font: 14px/20px sans-serif; }
h2 { font-size: 14px; }
div { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
figure { margin: 0; }
img { max-width: 100%; }
</style>
<h1>Pictures of the UI library</h1>
<p>${countOf(changes)}</p>
${sections.join('\n')}
</html>
`;
};
