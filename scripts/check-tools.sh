#!/bin/sh

set -eu

typos=$(mise which typos)
taplo=$(mise which taplo)
actionlint=$(mise which actionlint)
shellcheck=$(mise which shellcheck)

"${typos}"
RUST_LOG=warn "${taplo}" fmt --check
"${actionlint}" -shellcheck "${shellcheck}"
