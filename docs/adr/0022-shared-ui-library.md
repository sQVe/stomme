# ADR 0022: Share the UI library as a package

**Date**: 2026-12-28\
**Status**: Accepted

## Context

A UI library is a development page that shows each component in all its states. Several projects
wrote their own, with their own checks, and the copies drifted: each lacked checks and fixes that
another had. The projects differ in components, tokens, themes, and folders, and in how strict they
want to be. Most of them use Effect UI, and one uses React.

## Decision

`@sqve/stomme-ui-library` holds the page, the format of the examples, the browser check, and the
pictures of changed examples. A project keeps its components, examples, and tokens.

- One Vite plugin in the project's config names the example files and the token files. The page
  exists on the development server only. The commands read the same config, so nothing is said twice.
- The shared check finds only what is wrong in any project, such as an error, an accessibility
  fault, or cut text. A project that wants more, such as an example for every component, writes its
  own test over the package's list of examples.
- An example names the widths that it must fit. The page changes the width of the box and not of the
  window, so all states stay on one page. A layout that asks about the window needs the project's own
  browser test.
- Text styles are checked only with a flag, because a project can use text without tokens.
- A project can skip an accessibility rule by name. Such a rule can conflict with a choice that the
  project made on purpose, so [ADR 0008](./0008-zero-configuration.md) does not apply to it.
- Pictures never fail a check. A changed look can be right, and only a person can tell.
- The format of an example does not depend on a framework. One export adds Effect UI, and the rest
  of the package does not import it. Another framework needs its own export.
- `effect` and `vite-plus` are peer dependencies, because the page must use the project's own copy.
  `effect` accepts patches of one minor version, so a project can take a fix without a new release
  of this package. The project still pins one exact version.
  `stomme sync` moves the package with the `vite-plus` pin, as [ADR 0011](./0011-exact-pins.md) says
  for the style package.

## Consequences

A fix to the page or its checks reaches every project through an update.

The package follows each minor version of Effect, so a project cannot move to a new one before the
package does. The check needs Chrome or Chromium, so it stays outside the full check of a project
that must run without a browser. A project without Effect would get it through the peer dependency.

## Alternatives considered

Starter files copied into each project would need no package. They would drift again, because
[ADR 0014](./0014-starter-files.md) leaves starter files to their project.

Controls that change the props of a component on the page would suit free play. Nothing could check
or compare what a person made with them, so each state is a written example.

Storybook has only a very young adapter for Effect UI, and it would bring many packages into every
project.

A part of `@sqve/stomme-style` would save a release. Every project that lints would then install a
browser driver.
