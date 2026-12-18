# Documentation guide

Apply these rules when you add or change a document, an ADR, or the ADR index.

## Where content lives

- ADRs record lasting decisions and their reasons. Include only the details needed to understand or
  follow the decision.
- `docs/` holds only what no feature owns: the documentation index, the development guide, the
  synced guides in `docs/stomme/`, and the ADRs. List any extra documents in `extra_docs` under
  `[exceptions]` in `stomme.toml` using project-relative paths under `docs/` outside `docs/stomme/`,
  with no `..` segments. `stomme check` validates each listed path. Extra documents cover checks,
  settings, or local changes and their reasons, such as an agent QA guide or a record of changes to
  vendored code.
- The root README introduces the project and links to the rest. Topic details go in `docs/` and are
  linked from the documentation index.
- A published package may keep a usage reference for its public interface in its README, because
  the README ships with the package and gives its users a direct entry point.

## Adding and changing documents

Do not add a page that explains how a feature works. Write an ADR only for a choice with a lasting
reason and a credible alternative. Every ADR follows the template, with Context, Decision,
Consequences, and Alternatives considered.

## Keeping ADRs current

- When several ADRs hold parts of one decision, merge them into one ADR that states the whole current
  rule. Its Supersedes line names each merged ADR, and the merged files leave the tree.
- The only status is Accepted. Merging the change is the approval, so there is no Proposed stage. A
  retired ADR leaves the tree.
- The metadata is Date, Status, and at most one Supersedes line and one Related line.
- Do not write ticket IDs, benchmark tables, version numbers, or file lists that go stale. Name a
  file only when the decision is about that file, or when it holds the evidence the ADR rests on.

## The index

The index in the ADR folder's `README.md` groups current ADRs by area. Each entry is a list item
that holds only the link `[NNNN: Title](./NNNN-slug.md)`, whose label repeats the ADR's first
heading. Write it on one line as `- [NNNN: Title](./NNNN-slug.md)`. Any list marker works, and an
entry may be nested in another list item. An ADR file is named `NNNN-slug.md` with a kebab-case slug,
and its first heading is the level-one heading `ADR NNNN: Title`, written as `# ADR NNNN: Title`.
The index ends with a Retired table that gives each retired ADR's number, title, replacement, and
last commit. Numbers are never reused. Git keeps the history, and `git show
<commit>:<folder>/<file>` prints a retired ADR. `stomme check` checks the index against the files.
