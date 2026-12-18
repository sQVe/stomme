# Testing guide

Apply these rules when you place, name, or write a test, a fake, or a fixture. The
[TypeScript guide](../languages/typescript/guide.md#test-placement) and the
[coding guide](./coding.md#write-tests-that-can-fail) hold the rules for every session.

## Placement and names

- A unit test sits beside its owner as `<owner>.test.ts` or `<owner><Behavior>.test.ts`.
- `<Behavior>` starts with an uppercase letter. If several single-file module rows in the test's
  folder match, the row with the longest file stem owns the test. A test whose name without
  `.test` is a source file belongs to that file instead.
- Tests that use several modules, or the program from the outside, live in `tests/`. Name them for
  their owner and behavior.
- Tests that run real outside processes or sessions are integration tests. Use the integration
  suffix, as in `report.integration.test.ts`, so they can run apart.
- No test file is named after a campaign or a test technique, such as a mutation round or a fake.
- Existing files that break a rule stay until cleanup work moves them.

## One home per behavior

- A decision table holds every case of one decision.
- An adapter test holds one case per outcome kind and its side effects.
- A shared module's behavior is tested once, in that module, not again through its callers.

## Fakes and assertions

- Production code must not import test support. This is part of the project-local `fixture-import`
  rule.
- Tests replace only the effects a module uses, with fakes and a fake clock.
- Fake the boundary, not the module: a child process, the file system, the clock, or an outside
  service. Pass fakes through the effect mechanism of
  [Narrow effects](./structure.md#narrow-effects).
- Do not fake pure code, and do not add an interface only so a test can fake it.
- Assert outcomes. Read a list of calls only when the call is the behavior.
- When code must refuse, assert the error and that nothing else changed.
- Do not assert inside a fake whose errors the code may catch. Record the value and assert after the
  call.

## Fixtures and support files

- A fixture used by one folder module lives in that module's `fixtures/`. A flat module uses the
  `fixtures/` folder beside its source file. For example, `report.ts` can use
  `fixtures/reportEmpty.json`. A fixture used by two modules or by `tests/` lives in `tests/`.
- Setup shared by two or more test files lives in one shared support module in `tests/`. Setup used
  by one test file stays in it. [Modules and the table](./structure.md#modules-and-the-table)
  defines the import rule for this support code.
- Tests can read immutable shipped data, including checked-in fixtures, in place. A test writes
  files only in a scoped temporary directory.
- A change to a record writer keeps frozen fixture files for each supported version. Tests read the
  previous and current fixtures, and check that newer and malformed fixtures are skipped without
  hiding other records.
