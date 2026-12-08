# stomme

A shared foundation for project structure, coding rules, and documentation.

stomme provides versioned rules and starter files for TypeScript projects. Each project owns its
modules and decisions. During the TypeScript port, projects can keep using the `0.2.14` release.
That release's `stomme check` checks the current project, and `stomme init` creates a project in an
empty directory:

```sh
stomme init --name demo --language typescript --layers react
```

Install that release with mise:

```sh
mise use -g github:sQVe/stomme@0.2.14
```

## Use stomme in a project

Pin the binary in `mise.toml`:

```toml
[tools]
"github:sQVe/stomme" = "0.2.14"
```

Set the same version in `stomme.toml`:

```toml
version = "0.2.14"
```

Extend the Renovate preset in `renovate.json`:

```json
{
  "extends": ["github>sQVe/stomme//renovate/stomme"]
}
```

Add a workflow that syncs the update branch. `stomme init` writes the commit, and a reader copying
by hand uses the commit of tag `v0.2.14`, from
`gh api repos/sQVe/stomme/commits/v0.2.14 --jq .sha`, which works for annotated and lightweight
tags. Use that output in place of `<commit>` below:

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
    uses: sQVe/stomme/.github/workflows/sync-update.yml@<commit> # v0.2.14
    secrets:
      app-id: ${{ secrets.STOMME_APP_ID }}
      app-private-key: ${{ secrets.STOMME_APP_PRIVATE_KEY }}
```

The workflow takes an optional `guides-directory` input. Leave it unset for the behavior above. When
it is set, the job runs `stomme guides <directory>` after `stomme sync` and commits that folder with
the rest of the sync, so the folder holds the current release's shared guides. The folder must be
inside the repository, and Git must be able to stage its files, so Git must not ignore the folder or
any file inside it. When Git ignores a file the refresh wrote, the job fails instead of committing
an incomplete folder. It must not be inside another Git repository. It must not be `docs/stomme` or
a folder inside it:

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
    uses: sQVe/stomme/.github/workflows/sync-update.yml@<commit> # v0.2.14
    with:
      guides-directory: docs/guides
    secrets:
      app-id: ${{ secrets.STOMME_APP_ID }}
      app-private-key: ${{ secrets.STOMME_APP_PRIVATE_KEY }}
```

The workflow also takes an optional `after-sync` input: a shell command that runs after `stomme
sync` and the guides refresh, before the lockfile refresh. The job commits the files it writes with
the rest of the sync, so a project that renders files from the synced guides keeps them current on
the Renovate branch. The command runs in Bash with `-eo pipefail`, like a `run` step with `shell:
bash`, and a failure fails the sync. It runs in the sync job, which has a read-only token and no
secrets. It runs before any project dependencies are installed, so it can use only Node 24, the
pinned `stomme` command, the runner's tools and the files in the repository. Git leaves out files it
ignores, so the command must not write its output to an ignored path. The input needs v0.6.0 or
later, so use the commit of tag `v0.6.0` or a later release in place of `<commit>`:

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
    uses: sQVe/stomme/.github/workflows/sync-update.yml@<commit> # v0.6.0
    with:
      after-sync: node scripts/syncGlobalRules.ts
    secrets:
      app-id: ${{ secrets.STOMME_APP_ID }}
      app-private-key: ${{ secrets.STOMME_APP_PRIVATE_KEY }}
```

The TypeScript style package in [packages/style](packages/style/README.md) is published as
`@sqve/stomme-style` with its own version.

## Review pull requests with OCR

`stomme init` writes `.github/workflows/ocr.yml`, which calls the reusable OCR workflow in stomme by
release commit with a version comment:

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
    uses: sQVe/stomme/.github/workflows/ocr-review.yml@<commit> # v0.2.14
    secrets:
      model-token: ${{ secrets.MORPH_API_KEY }}
```

Set the `MORPH_API_KEY` repository secret to the Morph token. The caller grants `contents: write`
and `pull-requests: write`. The review posts a finding at or above the severity floor as an inline
comment beside the line it describes, and a finding below the floor in the summary comment. The
floor is `medium` on a full review and `high` on a scoped one. A finding with no line, or an inline
post that GitHub rejects, still lands in the summary comment with the reason.

Require the `review / OCR review` check in branch protection, so a pull request merges only after
the review covers every selected file. The check fails until the secret is set. A fork pull request
gets no secrets, so it fails the check too; fork pull requests are not supported.

See [ADR 0017](docs/adr/0017-open-code-review.md) for the review rules and the coverage check.

See [the documentation](docs/README.md) for the development guide and architecture decisions.
