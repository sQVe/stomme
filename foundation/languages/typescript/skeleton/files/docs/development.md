# Development

## Set up

1. Install [mise](https://mise.jdx.dev).
2. Run `mise trust mise.toml` after you open `mise.toml` and check the tools it pins. The command
   marks the file as trusted, so mise reads it.
3. Run `mise install`. It installs the Node and pnpm that `mise.toml` pins.
4. For each layer in `layers` in `stomme.toml`, complete any machine prerequisites in
   `docs/<layer>.md` when that file exists. Some layers require tools that `mise install` does not
   install on every platform, and `pnpm install` can fail without them.
5. Run `pnpm install`. It installs the `stomme` CLI with the other packages that `package.json`
   pins.
6. On the first run, commit the `pnpm-lock.yaml` that `pnpm install` writes. The CI workflow runs
   `pnpm install` because a new project has no lockfile. Once the lockfile is committed, CI can use
   `pnpm install --frozen-lockfile` and the `cache: pnpm` option of `actions/setup-node`.

## Check while you work

Run the smallest checks that cover your change:

| Change                             | Commands                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| TypeScript source                  | `pnpm run typecheck`, `pnpm run style:fix <files>`, `pnpm exec vp test related <files> --run` |
| Tests only                         | `pnpm run typecheck`, `pnpm run style:fix <files>`, `pnpm exec vp test <files> --run`         |
| Documentation or a workflow        | `pnpm run format <files>`, `pnpm exec stomme check`                                           |
| `stomme.toml`                      | `pnpm run style:check`, `pnpm exec stomme check`                                              |
| Dependencies or tool configuration | `pnpm run check`                                                                              |

Replace `<files>` with the files you changed. Without them, `style:fix` and `format` rewrite the
whole project.

`vp test related` runs the tests that import the files you name, directly or through other files.
Also run each test that reads a changed file from disk, because `related` does not find it.

For a workflow, these commands find broken YAML and wrong stomme pins, but not a misspelled key.

## Run the full check

Run the full check before you finish a change:

```sh
pnpm run check
```

The check runs these steps in order and stops at the first step that fails:

1. `pnpm run typecheck`: `tsc --noEmit`, or the type checker a layer sets in its place
2. `stomme-style`
3. `vp fmt --check`
4. `vp test`
5. `stomme check`

Once the project has a commit, `stomme check` compares it with a target branch. The default is
`refs/remotes/origin/main`, or the pull request's base branch on `origin` in GitHub Actions. Without
that ref, the check fails with "the ref `refs/remotes/origin/main` does not resolve". Push `main` to
`origin` first, or run `stomme check --base <ref>` with a local ref that shares history with `HEAD`.

Fix style and format problems with `pnpm run style:fix`.

## Verify a change

The full check covers static checks and tests. Read
[the verification index](../verification/README.md) for the journeys and laws a change can affect,
how to check them, and what evidence to keep.
