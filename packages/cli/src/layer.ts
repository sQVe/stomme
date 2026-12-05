export interface LayerManifest {
  readonly requires: readonly string[];
  readonly conflicts: readonly string[];
}

export type LayerCatalog = Readonly<Record<string, LayerManifest>>;

export const layers = {
  herdr: { requires: [], conflicts: [] },
  pi: { requires: [], conflicts: [] },
  react: { requires: [], conflicts: [] },
} as const satisfies LayerCatalog;

export type LayerName = keyof typeof layers;

const selectLayers = (catalog: LayerCatalog, listed: readonly string[], problems: string[]) => {
  const selected = new Map<string, LayerManifest>();

  for (const layer of listed) {
    const manifest = Object.hasOwn(catalog, layer) ? catalog[layer] : undefined;

    if (manifest === undefined) {
      problems.push(`lists unknown layer \`${layer}\``);
    } else if (selected.has(layer)) {
      problems.push(`lists layer \`${layer}\` twice`);
    } else {
      selected.set(layer, manifest);
    }
  }

  return selected;
};

// A conflict counts in both directions, so a pair is reported once even when both layers name it.
const conflictProblems = (selected: ReadonlyMap<string, LayerManifest>) => {
  const problems = new Set<string>();

  for (const [layer, manifest] of selected) {
    for (const conflict of manifest.conflicts.filter((name) => selected.has(name))) {
      const first = layer < conflict ? layer : conflict;
      const second = layer < conflict ? conflict : layer;

      problems.add(`lists layers \`${first}\` and \`${second}\`, which conflict`);
    }
  }

  return [...problems];
};

export const layerSetProblems = (catalog: LayerCatalog, listed: readonly string[]): string[] => {
  const problems: string[] = [];
  const selected = selectLayers(catalog, listed, problems);

  for (const [layer, manifest] of selected) {
    for (const required of manifest.requires.filter((name) => !selected.has(name))) {
      problems.push(
        `lists layer \`${layer}\`, which requires layer \`${required}\`; add \`${required}\` to \`layers\``,
      );
    }
  }

  return [...problems, ...conflictProblems(selected)];
};
