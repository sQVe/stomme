#!/bin/sh

set -eu

tool_rows=$(NO_COLOR=1 mise ls --project --current --no-header)
argument_count=$#

while read -r tool _; do
  if [ -n "${tool}" ]; then
    set -- "$@" "${tool}"
  fi
done <<EOF
${tool_rows}
EOF

if [ "$#" -eq "${argument_count}" ]; then
  echo "No tools found in the repository's mise config." >&2
  exit 1
fi

exec mise install --locked "$@"
