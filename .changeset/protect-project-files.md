---
"@sqve/stomme": patch
---

Refuse `stomme guides` when the target folder is owned by a project's `stomme sync`, leaving the
project's synced files unchanged. Give an edited `AGENTS.md` managed block its own `stomme sync`
refusal message advising the user to undo the edit or remove only the marked block.
