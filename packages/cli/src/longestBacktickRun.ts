export const longestBacktickRun = (text: string): number => {
  let longest = 0;
  let length = 0;

  for (const character of text) {
    length = character === '`' ? length + 1 : 0;
    longest = Math.max(longest, length);
  }

  return longest;
};
