---
"@sqve/stomme": minor
---

The `effect` layer now fails the check on Effect suggestions, such as `allOfMapToForEach` and
`schemaClassMissingBrand`. Its starter `tsconfig.json` sets `ignoreEffectSuggestionsInTscExitCode`
to `false`, and the `effect-diagnostics` rule asks for the same.
