---
"@sqve/stomme": minor
---

Make Open Code Review runs faster and more focused:

- Run OCR with `--effort low` in the reusable workflow across initial, resumed, and fallback runs.
- Omit `merge_system_rule` from generated `docs/stomme/ocr-rules.json` entries so OCR skips its
  built-in language checklist while keeping its core review prompt.
- Stop adding test file patterns to `include` in `docs/stomme/ocr-rules.json`, so OCR skips test
  files by default unless a project opts in through `.opencodereview/rule.json`.
- Strip `<!-- ocr:skip -->` list items and `<!-- ocr:skip:start -->` / `<!-- ocr:skip:end -->`
  blocks from guides when rendering `docs/stomme/ocr-rules/*.md`, and mark linter-enforced, setup,
  and test-only sections in the shared and layer guides.
