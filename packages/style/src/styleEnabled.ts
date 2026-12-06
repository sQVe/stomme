// The `stomme-ts-style` command sets this for its lint child only, so editors keep ordinary diagnostics.
// eslint-disable-next-line node/no-process-env -- The style switch is the runner's contract with this config.
export const styleEnabled = process.env.STOMME_STYLE === '1';
