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

mise install --locked "$@"
shift "${argument_count}"

for request in "$@"; do
  tool=${request%@*}
  executable=${tool##*/}
  pinned_path=$(mise which --tool "${request}" "${executable}")

  if ! active_path=$(mise which "${executable}"); then
    printf 'mise could not select %s. Check for a mise version override.\n' "${request}" >&2
    exit 1
  fi

  if [ "${active_path}" != "${pinned_path}" ]; then
    printf 'Expected %s for %s, but mise selected %s.\n' "${pinned_path}" "${executable}" "${active_path}" >&2
    exit 1
  fi
done
