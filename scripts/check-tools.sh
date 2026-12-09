#!/bin/sh

set -eu

resolve_tool() {
  mise which "$1" || {
    status=$?
    printf 'Could not resolve %s with mise. Run sh scripts/setup-checks.sh from the repository root.\n' "$1" >&2
    return "${status}"
  }
}

typos=$(resolve_tool typos)
taplo=$(resolve_tool taplo)
actionlint=$(resolve_tool actionlint)
shellcheck=$(resolve_tool shellcheck)

"${typos}"
RUST_LOG=warn "${taplo}" fmt --check
"${actionlint}" -shellcheck "${shellcheck}"
