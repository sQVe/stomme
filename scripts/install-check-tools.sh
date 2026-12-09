#!/bin/sh

set -eu

tool_rows=$(mise config get --file mise.toml tools)
argument_count=$#

while read -r tool assignment version; do
  [ -n "${tool}" ] || continue

  case "${assignment} ${version}" in
    '= "'*'"') ;;
    *)
      echo "Expected a version string for ${tool} in mise.toml." >&2
      exit 1
      ;;
  esac

  tool=${tool#\"}
  tool=${tool%\"}
  version=${version#\"}
  version=${version%\"}

  set -- "$@" "${tool}@${version}"
done <<EOF
${tool_rows}
EOF

if [ "$#" -eq "${argument_count}" ]; then
  echo "No tools found in the repository's mise config." >&2
  exit 1
fi

exec mise install --locked "$@"
