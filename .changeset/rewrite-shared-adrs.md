---
"@sqve/stomme": minor
---

Replace the shared ADRs 0001 to 0012 with 35 short ADRs, numbered 0013 to 0047. Each new ADR records
one decision. The ADR template in the shared ADRs and in the starter `docs/adr/` now has four
sections: Context, Decision, Consequences and Alternatives considered. Its only metadata is Date and
Status. The index lists the old ADRs in its Retired table.

Links from a project to an old shared ADR file break. Under the `synced-link` rule, `stomme check`
reports broken relative links from the project's `.md` files into `docs/stomme/`. It skips folders
whose names start with `.` and folders such as `node_modules`, `dist`, and `fixtures`. Point each
link at the new file in `docs/stomme/shared/adr/`. A link to a heading may need to point at the
guide that now holds the rule instead. `stomme check` does not check URLs, such as a GitHub link to
an old ADR. It also does not check prose citations by number, such as "shared ADR 0008". Update them
by hand.

Each old ADR and the new ADRs that replace it:

| Old ADR | Title                                                    | New ADRs               |
| ------- | -------------------------------------------------------- | ---------------------- |
| 0001    | Documentation scope and the ADR process                  | 0013, 0014, 0015, 0047 |
| 0002    | Capability modules with a project-owned import table     | 0016, 0017, 0018, 0019 |
| 0003    | Owner folders, entry files, and file names               | 0020, 0021, 0022       |
| 0004    | Shared roles, TypeScript, and framework layers           | 0023, 0024, 0025, 0026 |
| 0005    | Typed results, throws for bugs, and parsing once         | 0027, 0028, 0029, 0030 |
| 0006    | Narrow side effects, as records of functions by default  | 0031, 0032, 0033       |
| 0007    | Test placement, names, and fakes                         | 0039, 0040, 0041       |
| 0008    | Drop backwards compatibility by default                  | 0034, 0035, 0036       |
| 0009    | Size and structure as review signals                     | 0042                   |
| 0010    | Recorded violations with a stale check and a growth gate | 0043, 0044             |
| 0011    | A weakened-test ratchet against the target branch        | 0044, 0045, 0046       |
| 0012    | Effect for errors and services under the `effect` layer  | 0037, 0038             |
