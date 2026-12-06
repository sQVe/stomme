export const decodeUtf8 = (
  bytes: Uint8Array,
  { preserveByteOrderMark = false } = {},
): string | undefined => {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: preserveByteOrderMark }).decode(
      bytes,
    );
  } catch (error) {
    if (!(error instanceof TypeError)) {
      throw error;
    }

    return undefined;
  }
};
