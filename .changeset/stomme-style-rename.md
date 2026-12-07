---
"@sqve/stomme-style": major
---

Rename `@sqve/stomme-ts-style` to `@sqve/stomme-style`, with the command `stomme-style`. The
package now holds the `stomme-imports` plugin, so `@sqve/stomme-ts-imports` is gone. The plugin and
rule names stay the same, and the `lint` config still loads the import rules in every project. The
old names get no new versions.

To move a project:

1. Replace the `@sqve/stomme-ts-style` dependency with `@sqve/stomme-style` at the version stomme
   pins, and remove any `@sqve/stomme-ts-imports` dependency.
2. Change the imports from `@sqve/stomme-ts-style` and `@sqve/stomme-ts-style/plugin` to
   `@sqve/stomme-style` and `@sqve/stomme-style/plugin`.
3. Change `stomme-ts-style` to `stomme-style` in scripts, such as `style:check` and `style:fix`, and
   in staged hooks.
4. Replace both old names with `@sqve/stomme-style` in `minimumReleaseAgeExclude` and any other
   package lists, then install again.
