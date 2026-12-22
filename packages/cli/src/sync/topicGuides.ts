// The on-demand guides that the managed AGENTS.md block and the OCR rule texts both link.
export const topicGuides = [
  {
    name: 'structure',
    use: 'when you add, move, or name code, add an import between modules, or edit the module table',
  },
  { name: 'documentation', use: 'when you add or change a document or an ADR' },
  { name: 'testing', use: 'when you add, move, rename, or edit a test, fake, or fixture' },
  { name: 'stylesheet', use: 'when you add or edit CSS' },
  { name: 'ratchet', use: 'for weakened tests and recorded violations' },
  { name: 'compatibility', use: 'when a program saves a file and reads it back' },
  {
    name: 'verification',
    use: 'when you add or change a journey or a law, or choose how to check a change',
  },
] as const;

export const topicGuideKey = (name: string): string => `shared/${name}.md`;

export const topicGuideLine = (name: string, use: string, target: string): string =>
  `- Read [the ${name} guide](${target}) ${use}.`;
