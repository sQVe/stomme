export const rules = [
  'adr-duplicate-number',
  'adr-file-name',
  'adr-heading',
  'adr-index-count',
  'adr-index-entry',
  'adr-index-label',
  'adr-index-missing-file',
  'adr-retired-number',
] as const;

export type Rule = (typeof rules)[number];
