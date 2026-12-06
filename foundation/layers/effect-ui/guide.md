# Effect UI guide

Apply these rules with the [Effect guide](../effect/guide.md) to every package that depends on an
`@effect/ui` package. They add to that guide and never loosen it, except where a rule names the
Effect rule it replaces. Each rule starts with its ID in the [rules table](../../shared/rules.md).

Add the `effectUi` preset of `@sqve/stomme-ts-style` to the lint config, so Effect UI's PascalCase
components, mounts, and schemas pass the naming rule.

Effect UI documents its own conventions in
[`LLMS.md`](https://github.com/Effect-TS/ui/blob/main/LLMS.md). Read it at the commit the project
pins.

## Boundaries

- `effect-ui-role`: Import `@effect/ui` packages only in the `ui`, `kit`, and `app` roles.

## Components

- `effect-ui-component-file`: Name a file that mainly exports one component after that component,
  in PascalCase, such as `NoteEditor.ts`. This treats a component like a class under the file name
  rules of [ADR 0003](../../shared/adr/0003-owner-folders-and-file-names.md). Effect UI uses no
  JSX, so the file uses `.ts`.
- `effect-ui-message-name`: Name messages, events, commands, and mounts as the Naming section of
  Effect UI's `LLMS.md` says. A message states a fact, such as `ClickedDiscard`, and a command or a
  mount states an action, such as `SaveNote`.
- `effect-ui-command-home`: Define a command in the file of the component that runs it.

## Services

- `effect-ui-provide`: This replaces `effect-provide-entry` in the `ui` and `app` roles. A
  component provides the domain layers it needs in its own file, with `Component.provide`. A
  component with domain layers also exports itself without them as `<Name>NoDeps`, for tests. An
  entry module provides only platform layers. Server and command line entries keep
  `effect-provide-entry`.

## Tests

- `effect-ui-test`: Test a component with Effect UI's own harness: its logic as a `Story`, its view
  as a `Scene`, and a wrapper with its headless part as a `Play`. A `Scene` acknowledges every mount
  its view issues.

## Dependencies

- `effect-ui-snapshot-pin`: While Effect UI is not on npm, pin every `@effect/ui` package to the
  same pkg.pr.new commit, and keep the pinned `effect` inside its peer range.
