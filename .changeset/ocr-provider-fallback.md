---
'@sqve/stomme': minor
---

Add optional fallback provider support (defaulting to Anthropic `claude-sonnet-5-5` via
`fallback-model-token: ${{ secrets.ANTHROPIC_API_KEY }}`) and `llm-auth-header` to the reusable
OCR review workflow. When the primary provider fails with a provider error or its secret is unset,
OCR automatically switches to the fallback provider.
