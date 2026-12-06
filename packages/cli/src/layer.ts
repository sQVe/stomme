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

const layerNames = new Set<string>(layers);

export const isLayerName = (name: string): name is LayerName => layerNames.has(name);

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
