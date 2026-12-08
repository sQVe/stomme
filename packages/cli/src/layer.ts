// What shows that a project uses a layer's framework.
export type LayerDetection =
  | { readonly kind: 'dependency'; readonly name: string }
  | { readonly kind: 'field'; readonly name: string }
  | { readonly kind: 'filesTogether'; readonly manifest: string; readonly entry: string };

export const layers = ['effect', 'effect-ui', 'herdr', 'pi', 'react'] as const;

export type LayerName = (typeof layers)[number];

// Mirrors the `requires` field of each `foundation/layers/<name>/layer.toml`.
export const layerRequires: Readonly<Record<LayerName, readonly LayerName[]>> = {
  effect: [],
  'effect-ui': ['effect'],
  herdr: [],
  pi: [],
  react: [],
};

// `effect-ui` has no detection of its own: it builds on `effect`, which its layer requires.
export const layerDetections: Readonly<Record<LayerName, LayerDetection | undefined>> = {
  effect: { kind: 'dependency', name: 'effect' },
  'effect-ui': undefined,
  herdr: { kind: 'filesTogether', manifest: 'mod.json', entry: 'main.ts' },
  pi: { kind: 'field', name: 'pi' },
  react: { kind: 'dependency', name: 'react' },
};

// A layer that names its components in PascalCase owns the names of `.tsx` files.
const namesComponentsInPascalCase: Readonly<Record<LayerName, boolean>> = {
  effect: false,
  'effect-ui': false,
  herdr: false,
  pi: false,
  react: true,
};

const layerNames = new Set<string>(layers);

export const isLayerName = (name: string): name is LayerName => layerNames.has(name);

export const ownsComponentFileNames = (selected: readonly string[]): boolean =>
  selected.some((layer) => isLayerName(layer) && namesComponentsInPascalCase[layer]);

const missingRequiredProblems = (selected: ReadonlySet<LayerName>) =>
  [...selected].flatMap((layer) =>
    layerRequires[layer]
      .filter((required) => !selected.has(required))
      .map((required) => `lists layer \`${layer}\` without the layer \`${required}\` it requires`),
  );

export const layerSetProblems = (listed: readonly string[]): string[] => {
  const problems: string[] = [];
  const selected = new Set<LayerName>();

  for (const layer of listed) {
    if (!isLayerName(layer)) {
      problems.push(`lists unknown layer \`${layer}\``);
    } else if (selected.has(layer)) {
      problems.push(`lists layer \`${layer}\` twice`);
    } else {
      selected.add(layer);
    }
  }

  return [...problems, ...missingRequiredProblems(selected)];
};
