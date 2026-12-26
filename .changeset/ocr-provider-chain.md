---
"@sqve/stomme": minor
---

Let the reusable OCR review workflow try up to four providers in order: OpenAI, Claude, Gemini, then
a second Claude account. Add the `GEMINI_API_KEY` and `ANTHROPIC_API_KEY_2` secrets and pass them as
`second-fallback-model-token` and `third-fallback-model-token` to use the last two. The `providers`
input replaces the `llm-*` and `fallback-llm-*` inputs.
