---
"@sqve/stomme": minor
---

Give projects a shared verification layout. A new verification guide and shared ADRs 0048–0057 say
where journeys and laws live and how to choose a check. `stomme init` adds `verification/README.md`.

- `law-change` reports each added, edited, or deleted file in `verification/laws/` or a
  `tests/laws/` folder against the target branch. Label the pull request `stomme:law-change` after
  the owner approves. Outside a pull request, such as in a pre-commit hook, the check prints a
  notice and does not fail. A pull request run that cannot read its event file still fails.
- `stomme init` now runs and type-checks tests under `tests/`, where law checks live. Existing
  projects can add `tests/**/*.test.ts` and `tests/**/*.test.tsx` to the Vitest `include`, and
  `tests/**/*.ts` and `tests/**/*.tsx` to the `tsconfig.json` `include`.
- `required-part` requires `verification/README.md` once `verification/` exists. A project without
  `verification/` keeps passing.
- Add `labeled` and `unlabeled` to the pull request triggers of the workflow that runs
  `stomme check`, if they are missing, so the new label reruns it.

To adopt, add `verification/README.md` from a new project's starter files, and move any written law
into `verification/laws/`.
