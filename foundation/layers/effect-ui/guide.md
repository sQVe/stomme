# Effect UI guide

Apply these rules with the [Effect guide](../effect/guide.md) to every package that imports an
`effect/ui` module. They add to that guide and never loosen it, except where a rule names the
Effect rule it replaces. Each rule starts with its ID in the [rules table](../../shared/rules.md).

<!-- ocr:skip:start -->
`stomme init` adds the `effectUi` preset of `@sqve/stomme-style` to `vite.config.ts` when the
`effect-ui` layer is selected. Projects whose lint config lacks it must add the preset so Effect
UI's PascalCase components, mounts, and schemas pass naming checks and view chains stay inline. The
view builder is `h`. Chains starting at `h`, or kit chains whose first call takes an `h` element,
may stay inline as arguments per the [coding guide](../../shared/coding.md).

Effect UI ships in the `effect` package, under `effect/ui`. Its docs ship there too, in
`node_modules/effect/ai-docs/src/90_ui/`. Read them at the `effect` version the project pins.
Where they differ from this guide or a shared ADR, stomme's rule wins. In particular, do not copy
the folders in `02_composition/70_project-structure.ts`. Name folders and files by
[the structure guide](../../shared/structure.md), and declare modules by
[the module rules](../../shared/structure.md#modules-and-the-table).
<!-- ocr:skip:end -->

## Boundaries

- `effect-ui-role`: Import `effect/ui` modules only in the `ui`, `kit`, and `app` roles. A server
  entry that renders pages with `effect/ui/html` is an `app`, because it owns the rendered UI.

## Components

- `effect-ui-component-file`: Name a file that mainly exports one component after that component,
  in PascalCase, such as `NoteEditor.ts`, as
  [the structure guide](../../shared/structure.md#file-names) allows. Effect UI uses no JSX,
  so the file uses `.ts`.
- `effect-ui-message-name`: Name messages, events, commands, and mounts as Effect UI's naming doc,
  `01_basics/20_naming.ts`, says. A message states a fact, such as `ClickedDiscard`, and a command or
  a mount states an action, such as `SaveNote`.
- `effect-ui-command-home`: Define a command in the file of the component that runs it.

## Services

- `effect-ui-provide`: Replaces `effect-provide-entry` in the `ui` and `app` roles. A component
  provides its domain layers in its own file with `Component.provide`. A component with domain
  layers also exports itself without them as `<Name>NoDeps` for tests. Entry modules provide
  platform layers and layers for routes that render no component once, as `effect-provide-entry`
  requires. CLI entries and non-HTML servers keep `effect-provide-entry`.

<!-- ocr:skip:start -->
## Examples

- `effect-ui-example`: In a project that installs `@sqve/stomme-ui-library`, keep a component's
  examples in a `*.cases.ts` file beside it.
  - Give each state that looks different one example, and say what a person must see in it.
  - Set `opens` on an example whose menu, dialog or tooltip starts closed, so the check looks inside.
  - Set `widths` on an example that must also fit narrow places, so the check draws it there.
  - After you change how a component looks or works, update its examples and run the project's UI
    library check. It finds faults such as cut text. It cannot tell whether the result looks good,
    so open the page and look.
  - Read `/ui-library/list.json` on the development server to find a component before you add one.

## Tests

- `effect-ui-test`: Test a component with Effect UI's own harness: its logic as a `Story`, its view
  as a `Scene`, and a wrapper with its headless part as a `Play`. A `Scene` acknowledges every mount
  its view issues.
<!-- ocr:skip:end -->
