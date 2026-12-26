# stomme

The stomme CLI, published as `@sqve/stomme`. It checks a project against shared stomme rules, writes
the shared guides into `docs/stomme/`, and creates new projects. It runs on Node 24 and Bun 1.4.

The package ships the guides, starter files, and package pins for its release. Consumers need no
checkout of the stomme repository.

## Install

To start a new project, run `pnpm dlx @sqve/stomme init --name <name>` in an empty directory. See
[Commands](#commands) for the layers it accepts.

To adopt stomme in an existing project:

1. Add the CLI as an exact development dependency:

   ```sh
   pnpm add --save-dev --save-exact @sqve/stomme
   ```

2. Create `stomme.toml` at the repository root:

   ```toml
   schema = 1
   full_check = ["pnpm", "run", "check"]
   ```

   Add an optional `layers` list, such as `layers = ["react"]`, and optional `[roles]` and
   `[modules]` tables as needed. [Commands](#commands) lists the layers.

3. Add any missing required project files: `docs/README.md`, `docs/development.md`,
   `docs/adr/README.md`, `docs/adr/TEMPLATE.md`, `AGENTS.md`, `renovate.json`, and `LICENSE`
   (required unless `package.json` sets `"private": true`). `AGENTS.md` and `docs/adr/README.md`
   must exist before you run `stomme sync`, because `stomme sync` only updates an existing
   `AGENTS.md` and checks its managed links.
4. Extend the shared Renovate preset in `renovate.json`:

   ```json
   {
     "extends": ["github>sQVe/stomme//renovate/stomme"]
   }
   ```

5. Run `pnpm exec stomme sync`. It writes `docs/stomme/`, the OCR rule files, and the managed
   `AGENTS.md` block. It also sets each package pinned by the release (such as `@sqve/stomme-style`
   and `vite-plus`) already declared in `dependencies` or `devDependencies` to its pinned version,
   and adds no packages. Run `pnpm install` when it changes a version.
6. Make `stomme check` part of the project's full check command (the command in `full_check`), then
   run `pnpm exec stomme check` to check the setup. In a repository with commits, it compares with
   `origin/main` by default. Pass `--base <ref>` when the target branch has another name.

## Commands

| Command                                         | Purpose                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `stomme check [--base <ref>]`                   | Check the project in the current directory. `--base` names the target branch.                           |
| `stomme sync`                                   | Write `docs/stomme/`, OCR rule files, the managed `AGENTS.md` block, and declared release package pins. |
| `stomme guides <dir>`                           | Write every guide to `<dir>`, with no project needed.                                                   |
| `stomme init --name <name> [--layers <layers>]` | Create a project in the current empty directory.                                                        |
| `stomme ocr-coverage <result-file>`             | Classify an Open Code Review JSON result.                                                               |

Valid `--layers` values are a comma-separated list from `effect`, `effect-ui`, and `react`
(`effect-ui` requires `effect`).

## Sync updates in CI

Add `.github/workflows/sync-update.yml` to refresh synced files on `renovate/stomme`. `stomme init`
writes the pinned release commit. When copying by hand, look up the commit of tag `v<version>` with
`gh api repos/sQVe/stomme/commits/v<version> --jq .sha`. Replace `<commit>` and `<version>` in the
workflow below:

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
      second-fallback-model-token: ${{ secrets.GEMINI_API_KEY }}
      third-fallback-model-token: ${{ secrets.ANTHROPIC_API_KEY_2 }}
```

Set at least one of the secrets. The caller grants `contents: write` and `pull-requests: write`.

The review tries the providers in this order and skips each one whose secret is unset:

| Order | Caller secret                 | Default model       |
| ----- | ----------------------------- | ------------------- |
| 1     | `model-token`                 | `gpt-6.2-sol`       |
| 2     | `fallback-model-token`        | `claude-sonnet-5-5` |
| 3     | `second-fallback-model-token` | `gemini-helium`     |
| 4     | `third-fallback-model-token`  | `claude-sonnet-5-5` |

The two Claude entries can use keys from different accounts. The workflow moves to the next provider
when every unreviewed file fails with a `provider` error, and keeps the files already reviewed.
Timeouts and setup errors do not trigger a switch.

Google may use content sent with an unpaid Gemini key to improve its products. Use a key from a
project with billing for a private repository.

To choose other models or another order, pass the `providers` input. It is a JSON list with one
entry per secret, in the same order, and it replaces the whole default list:

```yaml
with:
  providers: |
    [
      {
        "url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "model": "gemini-helium",
        "protocol": "openai"
      }
    ]
secrets:
  model-token: ${{ secrets.GEMINI_API_KEY }}
```

| Field         | Notes                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------- |
| `url`         | Required API URL.                                                                                   |
| `model`       | Required model name.                                                                                |
| `protocol`    | Required. `openai-responses`, `openai` or `anthropic`. `gpt-6.2-sol` tool calls need the first.     |
| `auth_header` | Optional. Applied only when `protocol` is `anthropic`. The OpenAI protocols always use Bearer auth. |
| `extra_body`  | Optional JSON object to add to each request.                                                        |

Review behavior:

- OCR reviews a pull request once from its merge base at `--effort low` and adds the `ocr-reviewed`
  label after a complete review. Re-run the job on the current head, or remove the label to request
  a review on the next push.
- `stomme sync` renders `docs/stomme/ocr-rules.json` without `merge_system_rule` and without adding
  test patterns to `include`, so OCR skips test files by default and applies stomme's trimmed guides
  without OCR's built-in language checklist. Projects that want test files reviewed can opt in with
  `include` in `.opencodereview/rule.json`; because test-only sections (including layer test rules)
  are stripped from `docs/stomme/ocr-rules/*.md`, add or reference any test rules you want checked
  in a project rule entry.
- Findings stay advisory. The workflow drops `low` findings and posts all remaining findings as
  inline comments. A finding without a line, or a rejected inline post, lands in the summary comment
  with its reason.
- Require the `review / OCR review` check in branch protection so pull requests cannot merge with an
  incomplete review when OCR runs. Pushes after `ocr-reviewed` pass without running OCR again. The
  check fails when no token is set. It also fails on fork pull requests, which receive no secrets
  and are not supported.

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
