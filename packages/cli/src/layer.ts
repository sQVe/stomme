export const layers = ['effect', 'herdr', 'pi', 'react'] as const;

export type LayerName = (typeof layers)[number];

const layerNames = new Set<string>(layers);

export const layerSetProblems = (listed: readonly string[]): string[] => {
  const problems: string[] = [];
  const seen = new Set<string>();

  for (const layer of listed) {
    if (!layerNames.has(layer)) {
      problems.push(`lists unknown layer \`${layer}\``);
    } else if (seen.has(layer)) {
      problems.push(`lists layer \`${layer}\` twice`);
    } else {
      seen.add(layer);
    }
  }

  return problems;
};
