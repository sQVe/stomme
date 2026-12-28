# stomme-ui-library

A development page that shows each UI component in all its states, published as
`@sqve/stomme-ui-library`. Read the [README](README.md) for usage and
[ADR 0022](../../docs/adr/0022-shared-ui-library.md) for what belongs to the project instead.

- Run `pnpm --filter @sqve/stomme-ui-library run check` before finishing changes. The tests need
  Google Chrome or Chromium.
- Fix style with `pnpm --filter @sqve/stomme-ui-library run style:fix`.
- A change to `src/` needs a changeset. Create it with `pnpm changeset` from the repository root.
- Import `effect/ui` only in `src/effectUi.ts`, so another framework can get its own export.
- Code in `src/page/` runs in the browser of a developer, inside the styles of a project. Give each
  class the prefix `library-`, and take colors from the text around it.
- The commands read the page through its `data-` attributes and `library-` classes. Change both
  sides together.
- `tests/project/` holds the projects that use the packed package. `good` must pass the check, and
  `faulty` must show each kind of fault. Add a new kind of fault to `faulty`.
