const commit = /^[\da-f]{40}$/u;

// A full commit ID in the form Git prints, which is the only form a workflow pin accepts.
export const isCommit = (value: string): boolean => commit.test(value);
