# ADR 0017: Review pull requests with Open Code Review

**Date**: 2026-11-23\
**Status**: Accepted

## Context

Manual reviewers check a pull request against the rules they remember. A review bot checks the same
rules consistently, but separate copies of those rules drift away from the coding guides.

Open Code Review (OCR) reviews a diff using one rule file of path globs and rule text. It applies
the first matching entry per file. stomme already generates a project's coding guides from the
layers and roles in `stomme.toml`, so review rules follow the same selection.

## Decision

stomme owns OCR's workflow settings, generates OCR's rule file from the synced guides, and runs the
review as a required coverage check whose findings stay advisory.

### The workflow

- Projects call stomme's reusable OCR workflow pinned by release commit with a `# v<version>`
  comment ([ADR 0016](./0016-pin-the-sync-workflow-by-release-commit.md)). Renovate updates the pin
  together with `@sqve/stomme`.
- The workflow installs the pinned OCR CLI, configures the provider, reviews the diff with
  `docs/stomme/ocr-rules.json` at `--effort low` (one review pass per file group instead of two,
  with OCR's post-filtering still enabled), and posts comments through OCR's posting helper. The
  same effort setting applies when resuming or falling back to another provider.
- For consumer projects, the workflow installs only the exact `@sqve/stomme` version declared in
  `package.json` outside the checkout ([ADR 0020](./0020-npm-distribution.md)). No step executes
  code from the pull request or its dependencies.
- stomme's own callers set `workspace-cli`. The job checks out the pull request's base commit and
  classifies reviews with that commit's CLI.
- Pull request runs read the rule file from the merge commit checkout with full history so Git can
  find the merge base. Public repositories drop checkout credentials after cloning. Private
  repositories keep them for later fetches.
- Fork pull requests receive no secrets and are not supported.
- The workflow trusts anyone who can push to the repository, because a branch pusher can edit the
  caller workflow in the change. It uses trusted tooling for classification so a dependency update
  cannot execute code with the model token.

### Review once

- OCR reviews a pull request once from its merge base. A complete review that posts its summary
  adds the `ocr-reviewed` label. Later pushes pass the required check without calling the model
  again.
- To request another review, re-run the job on the current head, or remove the `ocr-reviewed` label
  before the next push. A partial or failed review leaves the label unchanged.
- Reviews queue per pull request so a push during a review sees the label once the review finishes.
  GitHub keeps only one pending run in the group. Re-run the job for the latest head if an older
  re-run displaces it.

### Targeted reviews

A manual dispatch reviews one commit or commit range in an open pull request. It uses the default
branch's rule file and posts a separate advisory summary naming the reviewed SHAs. The required
check and `ocr-reviewed` label still describe only the full review. Pushes never trigger targeted
reviews.

### The rule file

- `stomme sync` generates `docs/stomme/ocr-rules.json` and one Markdown rule file per entry under
  `docs/stomme/ocr-rules/`: `typescript.md` for the language entry and `<name>.md` for each project
  entry.
- Each rule file embeds the general guide, TypeScript guide, and selected layer guides, stripping
  blocks marked with `<!-- ocr:skip -->` (top-level list items) or `<!-- ocr:skip:start -->` and
  `<!-- ocr:skip:end -->` (top-level ranges). Embedding the text prevents the model from skipping
  separate guide reads, while stripping linter-enforced, setup, and test-only rules keeps the prompt
  focused without removing those rules from the human and agent guides. Markdown files also keep
  diffs readable, unlike escaped JSON.
- OCR falls back to built-in rules if a rule file is missing. To prevent silent fallback,
  `stomme check` checks every synced rule file locally. The workflow also fails before reviewing if
  any referenced file is missing or not a regular file.
- The rule file uses one language entry with inline role clauses rather than one entry per role.
  OCR sends each distinct rule text as its own prompt block, so per-role entries would repeat the
  shared guides across roles.
- Each declared role adds one clause in closed order (`core`, `ui`, `kit`, `app`, `cli`):
  `If the file path starts with <root>/, apply: <role text>`. Each `<root>` ends with `/` so
  `src/ui/` does not match `src/uikit`.
- Role clauses come from one source: blocks marked with inline `<!-- role:<role> -->` comments in
  the shared structure guide and selected layer guides. A rule that applies only inside one role moves into
  that role's clause. Rules constraining other roles stay in the global guide text.

### Project rules

- Projects may extend review rules in `.opencodereview/rule.json` using `rules` (`name`, `path`,
  `rule`), `include`, and `exclude`. Unknown keys, including `merge_system_rule`, are rejected.
- `name` must be unique lowercase kebab-case and never `typescript`. Each entry writes
  `docs/stomme/ocr-rules/<name>.md` with the project text followed by the shared guides and role
  clauses.
- A `rule` value with no space or line break ending in `.md`, `.markdown`, or `.txt` resolves
  relative to `.opencodereview/` inside the project. It must stay outside `docs/stomme/` and never
  be a symlink. Any other value is literal rule text.
- `stomme sync` places project entries before the TypeScript entry because OCR applies only the
  first matching rule. Entries omit `merge_system_rule` so OCR skips its built-in language checklist
  (which duplicates CI linters and generates discarded `low` findings) while keeping OCR's core
  review prompt.
- OCR's default path filter skips test files, and `stomme sync` leaves that default in place.
  Projects that want test files reviewed may opt in through `include` in
  `.opencodereview/rule.json`. Because test-only guide sections (including layer test rules) are
  stripped from `ocr-rules/*.md`, projects that opt in should also add or reference any test rules
  they want enforced in their project rules. `exclude` passes through unchanged so projects can
  exclude intentional rule-breaking fixtures.
- Framework rules belong in layer guides, not a second rule system.

### Provider configuration

The reusable workflow tries up to four providers in order: OpenAI, Anthropic Claude, Google Gemini,
then Claude again with a key from a second account. One provider running out of usage blocks every
merge that needs a review, so the order alternates vendors and accounts. Callers may pass the
`providers` input to choose other models, providers or another order. See
[the CLI README](../../packages/cli/README.md#review-pull-requests-with-ocr) for the default
values and fields.

The workflow skips a provider whose token is unset. It moves to the next provider when every
unreviewed file fails with a provider error. It passes `--model` when resuming a session so
completed files are reused. The secrets supply tokens at request time without storing them in the
OCR configuration.

### The check

- When OCR runs, the required check passes only when `stomme ocr-coverage` reports every selected
  file as reviewed (completed or reused in the session). Failed or waived files fail the check,
  while excluded files leave no gap. Pushes after `ocr-reviewed` skip OCR and pass without a new
  review.
- A budget-only partial review resumes once with no token budget, covering only unreviewed files.
  Each provider with a token gets one attempt on a provider failure, and the last one gets one retry.
  A run always allows at least three attempts. Setup or classification errors fail at once without
  retrying.
- Findings stay advisory, matching
  [shared ADR 0042](../stomme/shared/adr/0042-review-signals.md).
- Before posting, the workflow drops `low` findings and posts all remaining findings as inline
  comments. Unanchored findings and rejected inline posts land in the summary comment with their
  reason. The job summary records the dropped count, and the uploaded artifact keeps all findings.
- Dropping `low` findings prevents review-fix loops where agents fix minor comments and trigger
  fresh low-severity comments on every push.

## Consequences

### Positive

- Every project reviews pull requests against the same synced guides with no copied rule files.
- Reviewing once per pull request and dropping `low` findings keeps reviews focused and prevents
  fix-push loops.
- Findings never block merges, while the required check prevents merging an incomplete review when
  OCR runs.
- Project-specific rules combine cleanly with shared rules in one file.
- Callers can select an OpenAI-compatible provider without maintaining a copy of the reusable
  workflow.

### Negative

- Editing `.opencodereview/rule.json` fails `stomme check` until `stomme sync` runs.
- Each repository sets at least one provider secret and branch protection by hand, and manages
  provider billing separately.
- An OCR or provider outage blocks merges until the review succeeds.
- Pushes after a complete review are skipped unless someone re-runs the job or removes
  `ocr-reviewed`.
- Findings rely on a model and do not replace human review. Real defects labeled `low` appear only
  in the uploaded artifact.
- A model that stops early while OCR records the file as completed passes the check, because the
  check trusts OCR's coverage record.
- The workflow depends on OCR's internal posting helper API.
- In stomme itself, CLI classification changes take effect once merged to the base branch.
- Lexical role path prefixes can match two clauses for nested roles or miss a symlinked role root.

## Alternatives considered

### A copy of the workflow and rules in each project

Each project keeps its own OCR workflow and rule file. Rejected because copies drift from the
guides and every fix must be repeated across projects.

### One rule entry per role

Give each role its own rule entry. Rejected because OCR sends each distinct rule text as a separate
block, repeating the full guides for every role. Revisit if OCR shares base rules across entries or
the closed role list grows.

### A stomme rule file next to a project rule file

Sync one shared rule file beside a separate project rule file. Rejected because OCR applies only
one rule file and uses the first matching rule.

### Rule text that points to the guides

List guide file paths in the rule and ask the model to read them. Rejected because the model can
skip file reads and review without the guides.

### Compose the rules in CI with the stomme CLI

Generate the rule file inside the workflow instead of syncing it. Rejected because stomme's own
pull requests would review against the previous release's rules rather than the change's rules.

### Pass a partial review with a list of unreviewed files

Pass the check and list unreviewed files in the summary. Rejected because unreviewed code could
merge silently.

### Pass above a reviewed share

Pass the check once most selected files are reviewed. Rejected because any threshold allows unread
code through and treats large files the same as small ones.

### Read the result with a script in the workflow

Classify coverage with `jq` in YAML instead of the CLI. Rejected because shell parsing lacks tests
against real result payloads and breaks only at runtime.

### Review each push with a scope

Review only changed lines on every push after the first review. Rejected because every fix push
commissions another review and drives repeated low-value churn loops.

### Route low findings to the summary comment

Post `low` findings in the summary instead of inline threads. Rejected because agents fix summary
findings too, continuing the same fix-push loop.

### Ask the model for medium and above in the rule text

Instruct the model to omit `low` findings in the prompt. Rejected because the model controls
severity labels and tends to upgrade low findings to medium. Filtering in the workflow is exact.
