#!/bin/sh

set -eu

mise trust mise.toml
sh scripts/install-check-tools.sh
exec mise exec -- pnpm install --frozen-lockfile
