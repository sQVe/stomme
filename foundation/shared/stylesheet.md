# Stylesheet guide

Apply these rules when you add or edit CSS. A project opts in to the Stylelint check of these rules
through `@sqve/stomme-style`. The package's README holds the steps.

- Put one blank line between blocks.
- Nest at most one level deep. A media query counts as a level when it sits inside a rule, and not
  when it wraps the rule from the top of the file.
- Write an import as a string: `@import './button.css'`, not `@import url('./button.css')`.
- Give each `stylelint-disable` comment a reason after `--`. Prefer fixing the style.
- Run the project's style fix command first. It adds the blank lines. Fix what it still reports by
  hand.
- Follow the project's own rules for class names, tokens, and colors.
