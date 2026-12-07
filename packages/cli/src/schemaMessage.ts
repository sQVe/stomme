import type { Schema } from 'effect';

// Effect puts the path of a mismatch on its own line. A problem is printed on one line.
export const schemaMessage = (error: Schema.SchemaError): string =>
  error.message.replaceAll(/\s*\n\s*/gu, ' ');
