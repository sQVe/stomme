# stomme

The stomme CLI, published as `@sqve/stomme`. It checks a project against shared stomme rules, writes
the shared guides into `docs/stomme/`, and creates new projects. It runs on Node 24 and Bun 1.4.

The package ships the guides, starter files, and package pins for its release. Consumers need no
checkout of the stomme repository.

## Install

Add the CLI as an exact development dependency:

```sh
pnpm add --save-dev --save-exact @sqve/stomme
```

Create `stomme.toml` at the repository root:

```toml
schema = 1
full_check = ["pnpm", "run", "check"]
```

Add optional `layers` (listed under [Commands](#commands)), `[roles]`, and `[modules]` tables as
needed. Make sure `AGENTS.md` and `docs/adr/README.md` exist first (run `pnpm exec stomme check` to
list any other required files), because `stomme sync` only updates an existing `AGENTS.md` and
checks its managed links. Then run `pnpm exec stomme sync` to write `docs/stomme/`, the OCR rule
files, and the managed `AGENTS.md` block.

Extend the shared Renovate preset in `renovate.json`:

```json
{
  "extends": ["github>sQVe/stomme//renovate/stomme"]
}
```

## Commands

| Command                                         | Purpose                                                                       |
| ----------------------------------------------- | ----------------------------------------------------------------------------- |
| `stomme check [--base <ref>]`                   | Check the project in the current directory. `--base` names the target branch. |
| `stomme signals [--json]`                       | List structure signals for review. Signals never fail the command.            |
| `stomme sync`                                   | Write `docs/stomme/`, the OCR rule files, and the managed `AGENTS.md` block.  |
| `stomme guides <dir>`                           | Write every guide to `<dir>`, with no project needed.                         |
| `stomme init --name <name> [--layers <layers>]` | Create a project in the current empty directory.                              |
| `stomme ocr-coverage <result-file>`             | Classify an Open Code Review JSON result.                                     |

Valid `--layers` values are a comma-separated list from `effect`, `effect-ui`, `herdr`, `pi`, and
`react` (`effect-ui` requires `effect`).

## Sync updates in CI

Add `.github/workflows/sync-update.yml` to refresh synced files on `renovate/stomme`. `stomme init`
writes the pinned release commit. When copying by hand, look up the commit of tag `v<version>` with
`gh api repos/sQVe/stomme/commits/v<version> --jq .sha` and replace `<commit>` and `<version>`:

```yaml
name: Sync stomme

on:
  push:
    branches: [renovate/stomme]

permissions:
  contents: read
  actions: read

jobs:
  sync:
    uses: sQVe/stomme/.github/workflows/sync-update.yml@<commit> # v<version>
    secrets:
      app-id: ${{ secrets.STOMME_APP_ID }}
      app-private-key: ${{ secrets.STOMME_APP_PRIVATE_KEY }}
```

Create a GitHub App with `Contents: Read and write` permission and install it on the repository.
Store its App ID in `STOMME_APP_ID` and its private key in `STOMME_APP_PRIVATE_KEY`.

Optional workflow inputs:

| Input              | Purpose                                                                    |
| ------------------ | -------------------------------------------------------------------------- |
| `guides-directory` | Run `stomme guides <dir>` after `stomme sync` and commit the folder.       |
| `after-sync`       | Run a Bash command after sync and guides refresh, before lockfile refresh. |

- `guides-directory` must stay inside the repository, outside `.git` and `docs/stomme`, and outside
  any nested Git repository. Git must not ignore the folder or any file written into it, or the job
  fails.
- `after-sync` runs in Bash with `-eo pipefail`, a read-only token, and no secrets. It runs before
  project dependencies install, so it can use only Node 24, the pinned `stomme` CLI, runner tools,
  and repository files. Git skips ignored files, so write outputs to paths Git does not ignore.

## Review pull requests with OCR

Add `.github/workflows/ocr.yml` to run Open Code Review on pull requests (`stomme init` writes this
file pinned to the release commit):

```yaml
name: OCR

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]

jobs:
  review:
    permissions:
      contents: write
      pull-requests: write
    uses: sQVe/stomme/.github/workflows/ocr-review.yml@<commit> # v<version>
    secrets:
      model-token: ${{ secrets.OPENAI_API_KEY }}
      fallback-model-token: ${{ secrets.ANTHROPIC_API_KEY }}
```

Set `OPENAI_API_KEY` (primary), `ANTHROPIC_API_KEY` (fallback), or both. When `OPENAI_API_KEY` is
unset, the review starts on the fallback provider; when both are set, the workflow switches to the
fallback provider if every unreviewed file fails with a `provider` error (timeouts and setup errors
do not trigger fallback). The caller grants `contents: write` and `pull-requests: write`.

The reusable workflow defaults to OpenAI primary with Anthropic Claude fallback and accepts optional
override inputs:

- `llm-url` (default `https://api.openai.com/v1`)
- `llm-model` (default `gpt-6.2-sol`)
- `llm-protocol` (default `openai-responses`, required for `gpt-6.2-sol` tool calls)
- `llm-auth-header` (default empty; only applied when `llm-protocol` is `anthropic` — OpenAI
  protocols always use Bearer auth)
- `llm-extra-body` (default empty, leaving `llm.extra_body` unset)
- `fallback-llm-url` (default `https://api.anthropic.com`)
- `fallback-llm-model` (default `claude-sonnet-5-5`)
- `fallback-llm-protocol` (default `anthropic`)
- `fallback-llm-auth-header` (default `x-api-key`; only applied when `fallback-llm-protocol` is
  `anthropic`)
- `fallback-llm-extra-body` (default empty)

Review behavior:

- OCR reviews a pull request once from its merge base and adds the `ocr-reviewed` label after a
  complete review. Re-run the job on the current head, or remove the label to request a review on
  the next push.
- Findings stay advisory. The workflow drops `low` findings and posts all remaining findings as
  inline comments. A finding without a line, or a rejected inline post, lands in the summary comment
  with its reason.
- Require the `review / OCR review` check in branch protection so pull requests cannot merge with an
  incomplete review when OCR runs. Pushes after `ocr-reviewed` pass without running OCR again. The
  check fails when neither `model-token` nor `fallback-model-token` is set, and on fork pull
  requests, which receive no secrets and are not supported.

See [ADR 0017](../../docs/adr/0017-open-code-review.md) for review rules and coverage checks.

## Development

From the repository root:

```sh
pnpm install
pnpm --filter @sqve/stomme run check
```

`check` runs typechecking, the style check through `stomme-style`, the format check, the build, and
all tests.

Decisions and their reasons live in [docs/adr](../../docs/adr/README.md).
