export const layers = ['effect', 'effect-ui', 'react'] as const;

export type LayerName = (typeof layers)[number];

// Mirrors the `requires` field of each `foundation/layers/<name>/layer.toml`.
export const layerRequires: Readonly<Record<LayerName, readonly LayerName[]>> = {
  effect: [],
  'effect-ui': ['effect'],
  react: [],
};

// The dependency that shows a project uses a layer's framework. `effect-ui` has no detection of its
// own: it builds on `effect`, which its layer requires.
export const layerDependencies: Readonly<Record<LayerName, string | undefined>> = {
  effect: 'effect',
  'effect-ui': undefined,
  react: 'react',
};

// A layer that names its components in PascalCase lists the extensions of those component files.
const pascalComponentExtensions: Readonly<Record<LayerName, readonly string[]>> = {
  effect: [],
  'effect-ui': ['.ts'],
  react: ['.tsx'],
};

const layerLabels: Readonly<Record<LayerName, string>> = {
  effect: 'Effect',
  'effect-ui': 'Effect UI',
  react: 'React',
};

// Presets from `@sqve/stomme-style` that a layer adds to the starter lint config.
const addedLintPresets: Readonly<Record<LayerName, readonly string[]>> = {
  effect: [],
  'effect-ui': ['effectUi'],
  react: [],
};

const layerNames = new Set<string>(layers);

export const isLayerName = (name: string): name is LayerName => layerNames.has(name);

export const layerLabel = (layer: string): string =>
  isLayerName(layer) ? layerLabels[layer] : layer;

export const componentExtensions = (selected: readonly string[]): ReadonlySet<string> =>
  new Set(
    selected.flatMap((layer) => (isLayerName(layer) ? pascalComponentExtensions[layer] : [])),
  );

export const layerLintPresets = (selected: readonly string[]): string[] =>
  selected.toSorted().flatMap((layer) => (isLayerName(layer) ? addedLintPresets[layer] : []));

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
