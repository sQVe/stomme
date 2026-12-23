# ADR 0042: Stop crowded folders from growing, and leave file size to review

**Date**: 2026-12-18\
**Status**: Accepted

## Context

Agents add files one change at a time, in parallel branches, and copy the files next to them. No
single change looks wrong, so review does not see a folder fill up. A signal that only gives advice
does not stop it. A check that matches file names cannot tell a family that needs a folder from two
files that share a word. A hard line limit has a similar fault: it does not show ownership.

## Decision

`stomme check` fails a change that raises the number of names over the folder limit, summed over the
project, against the target branch. Projects record no old breaks, because the target branch already
holds them. File and function size stay review signals, and none of them fails a check, a merge, or
a review step on its own. The [structure guide](../structure.md#crowded-folders) holds the folder
rules, and the [coding guide](../coding.md#keep-functions-small) holds the size limits.

## Consequences

A folder cannot fill up unnoticed, and an old crowded folder does not block unrelated work. Two
branches that each add a file can together pass the limit, and the next change that adds one fails.
Because the check sums over the project, a cleanup in one folder can hide growth in another. The
check cannot tell whether a folder has a good name or holds the right code, so review still judges
that.

## Alternatives considered

A failing check on files that share a first word flagged files that do not belong together.

A failing check on helpers that only one module imports flagged entry files and coordinators, and
one new import could change its result.

A fixed limit that also fails old folders would need a recorded exception for each, and two branches
that pass alone could break the target branch together.

A hard line limit of 500 lines in the check does not show ownership. It forces splits of cohesive
files.
