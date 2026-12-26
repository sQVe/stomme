# React guide

Apply these rules with the [TypeScript coding guide](../../languages/typescript/guide.md) to every
file of a React project. They add to that guide and never loosen it. Each rule starts with its ID
in the [rules table](../../shared/rules.md).

## Components

- `react-jsx-extension`: Use `.tsx` only for a file that contains JSX. A file without JSX uses
  `.ts`.
- `react-component-file`: Name a file that mainly exports one component after that component, in
  PascalCase, such as `TicketList.tsx`, as
  [the structure guide](../../shared/structure.md#file-names) allows.

<!-- ocr:skip:start -->
## Test placement

This narrows the `## Test placement` section of the
[TypeScript coding guide](../../languages/typescript/guide.md#test-placement).

- `react-test-placement`: A `.tsx` unit test sits beside its owner as `<owner>.test.tsx` or
  `<owner><Behavior>.test.tsx`. A test that renders no JSX uses `.test.ts`.
<!-- ocr:skip:end -->
