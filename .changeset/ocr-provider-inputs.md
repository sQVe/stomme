---
'@sqve/stomme': minor
---

Switch the default OCR review provider from Morph to OpenAI (`gpt-6.2-sol` over
`openai-responses`, with `OPENAI_API_KEY` as `model-token`) and allow callers to override
`llm-url`, `llm-model`, `llm-protocol`, and `llm-extra-body`. Update existing
`.github/workflows/ocr.yml` callers from `MORPH_API_KEY` to `OPENAI_API_KEY`.
