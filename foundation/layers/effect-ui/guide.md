# Effect UI guide

Apply these rules with the [Effect guide](../effect/guide.md) to every package that imports an
`effect/ui` module. They add to that guide and never loosen it, except where a rule names the
Effect rule it replaces. Each rule starts with its ID in the [rules table](../../shared/rules.md).

Add the `effectUi` preset of `@sqve/stomme-ts-style` to the lint config, so Effect UI's PascalCase
components, mounts, and schemas pass the naming rule. The view builder is `h`, so a view's `h`
chains, and kit chains whose first call takes an `h` element, may stay inline as arguments, as the
[coding guide](../../shared/coding.md) allows.

Effect UI ships in the `effect` package, under `effect/ui`. Its docs ship there too, in
`node_modules/effect/ai-docs/src/90_ui/`. Read them at the `effect` version the project pins.

## Boundaries

- `effect-ui-role`: Import `effect/ui` modules only in the `ui`, `kit`, and `app` roles. A server
  entry that renders pages with `effect/ui/html` is an `app`, because it owns the rendered UI.

## Components

- `effect-ui-component-file`: Name a file that mainly exports one component after that component,
  in PascalCase, such as `NoteEditor.ts`, as
  [ADR 0003](../../shared/adr/0003-owner-folders-and-file-names.md) allows. Effect UI uses no JSX,
  so the file uses `.ts`.
- `effect-ui-message-name`: Name messages, events, commands, and mounts as Effect UI's naming doc,
  `01_basics/20_naming.ts`, says. A message states a fact, such as `ClickedDiscard`, and a command or
  a mount states an action, such as `SaveNote`.
- `effect-ui-command-home`: Define a command in the file of the component that runs it.

## Services

- `effect-ui-provide`: This replaces `effect-provide-entry` in the `ui` and `app` roles. A
  component provides the domain layers it needs in its own file, with `Component.provide`. A
  component with domain layers also exports itself without them as `<Name>NoDeps`, for tests. An
  entry module provides only platform layers, and the layers of any route that renders no
  component, once, as `effect-provide-entry` says. Command line entries and servers that render no
  pages keep `effect-provide-entry`.

## Tests

- `effect-ui-test`: Test a component with Effect UI's own harness: its logic as a `Story`, its view
  as a `Scene`, and a wrapper with its headless part as a `Play`. A `Scene` acknowledges every mount
  its view issues.
