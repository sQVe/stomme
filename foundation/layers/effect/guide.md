# Effect guide

Apply these rules with the [TypeScript coding guide](../../languages/typescript/guide.md) to every
package whose `package.json` lists `effect` as a dependency or a peer dependency. Other packages of the project keep the default
mechanisms. Each rule starts with its ID in the [rules table](../../shared/rules.md).

These rules replace the default mechanism of
[ADR 0005](../../shared/adr/0005-results-and-parse-once.md) and of
[ADR 0006](../../shared/adr/0006-side-effect-records.md). The principles of both ADRs still apply.
[ADR 0012](../../shared/adr/0012-effect-mechanism.md) gives the reasons.

## Version

- `effect-pin`: Pin `effect` and every `@effect/*` package that releases with it to one exact
  version, and change them together.

## Where Effect applies

- `effect-pure-code`: Keep domain calculations as plain functions that return plain values and run
  without an Effect runtime. A synchronous decoder at a boundary may use `Schema` and return a plain
  value.
- `effect-signature`: Write out the full `Effect.Effect<Value, Error, Services>` type of an exported
  function that returns an `Effect`.
- `effect-run-edge`: Run an `Effect` only in an entry point or a test. Other code returns it.

## Errors

- `effect-tagged-error`: Make a failure that a caller branches on its own `Data.TaggedError` class
  in the error channel. Keep a failed platform operation as the platform's own error, unless a
  caller branches on the wrapped condition.
- `effect-defect`: Throw a bug where it happens, or use `Effect.die`. A bug never goes in the error
  channel.
- `effect-schema-boundary`: Parse untrusted data once with Effect Schema, where it enters.

## Services

- `effect-service`: A side effect reaches code as a service that the code yields where it uses it.
  Use Effect's own service when one exists, such as `FileSystem`. Code outside a layer imports no
  I/O module, such as `node:fs`.
- `effect-provide-entry`: The entry point provides the layers, once. A layer that requires `effect`
  may replace this rule in the `ui` and `app` roles.

## Tests

- `effect-test-run`: Use plain Vitest, and run an `Effect` through one shared helper. A test that
  touches files uses a scoped temporary directory and the real platform layer. A test fakes only the
  service operation the real boundary cannot produce, with `Effect.updateService`.
