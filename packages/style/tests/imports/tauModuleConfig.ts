export const tauModuleConfig = `schema = 1

[modules.checkRecord]
path = "src/checkRecord"
public = ["src/checkRecord/identity.ts", "src/checkRecord/reuseDecision.ts"]
imports = ["errors", "git", "record"]

[modules.codemode]
path = "src/codemode"
public = ["src/codemode/controlTools.ts", "src/codemode/fullOutput.ts", "src/codemode/guidelines.ts"]

[modules.command]
path = "src/command.ts"
imports = ["schema"]

[modules.config]
path = "src/config"
public = ["src/config/models.ts"]
imports = ["errors", "schema"]

[modules.dialog]
path = "src/dialog"
public = ["src/dialog/blockedStatus.ts", "src/dialog/box.ts", "src/dialog/keys.ts"]
imports = ["worker"]

[modules.errors]
path = "src/errors.ts"

[modules.fileLock]
path = "src/fileLock"
imports = ["errors", "process", "schema"]

[modules.git]
path = "src/git.ts"
imports = ["errors"]

[modules.github]
path = "src/github"
public = ["src/github/repositoryTarget.ts", "src/github/repositoryTargetDecisions.ts"]
imports = ["command", "errors", "git", "schema"]

[modules.hc]
path = "src/hc"
public = ["src/hc/connect.ts", "src/hc/events.ts"]
imports = ["command", "errors", "schema"]

[modules.improvement]
path = "src/improvement"
public = ["src/improvement/event.ts", "src/improvement/projectRoot.ts", "src/improvement/transcript.ts", "src/improvement/workerRecord.ts"]
imports = ["errors", "git", "record", "schema", "tauDirectory"]

[modules.inbox]
path = "src/inbox"
public = ["src/inbox/receiptDecision.ts"]
imports = ["errors", "fileLock", "hc", "record", "schema", "wake"]

[modules.instructions]
path = "src/instructions"
public = ["src/instructions/systemPrompt.ts", "src/instructions/typescriptRules.ts"]

[modules.linear]
path = "src/linear"
public = ["src/linear/descriptionMatch.ts", "src/linear/ownership.ts"]
imports = ["command", "errors"]

[modules.process]
path = "src/process.ts"
imports = ["errors"]

[modules.record]
path = "src/record.ts"
imports = ["errors", "schema", "tauDirectory"]

[modules.reviewBots]
path = "src/reviewBots"
imports = ["command", "config", "github", "schema"]

[modules.reviewCapture]
path = "src/reviewCapture"
public = ["src/reviewCapture/evidence.ts", "src/reviewCapture/reports.ts"]
imports = ["command", "errors", "git", "github", "record", "schema", "skillTools", "tauDirectory"]

[modules.schema]
path = "src/schema.ts"

[modules.shell]
path = "src/shell.ts"

[modules.skillTools]
path = "src/skillTools.ts"
imports = ["github"]

[modules.tauDirectory]
path = "src/tauDirectory.ts"
imports = ["errors", "git"]

[modules.wake]
path = "src/wake"

[modules.worker]
path = "src/worker.ts"
imports = ["schema"]

[modules."skills/tdd"]
path = "src/skills/tdd"

[modules."extensions/coding"]
path = "src/extensions/coding.ts"

[modules."extensions/commit"]
path = "src/extensions/commit"

[modules."extensions/probe"]
path = "src/extensions/probe"
imports = ["config", "errors"]

[modules."extensions/flat"]
path = "src/extensions/flat.ts"
imports = ["errors"]

[modules."extensions/snippets"]
path = "src/extensions/snippets"
imports = ["skillTools"]

[modules."extensions/inbox"]
path = "src/extensions/inbox"
imports = ["inbox"]

[modules."extensions/subagents"]
path = "src/extensions/subagents"
imports = ["extensions/subagents/controller"]

[modules."extensions/subagents/controller"]
path = "src/extensions/subagents/controller"
public = ["src/extensions/subagents/controller/budget.ts", "src/extensions/subagents/controller/record.ts"]
imports = ["extensions/subagents"]

[modules."extensions/tdd"]
path = "src/extensions/tdd"
imports = ["extensions/tdd/runner"]

[modules."extensions/tdd/runner"]
path = "src/extensions/tdd/runner"
public = ["src/extensions/tdd/runner/constants.ts", "src/extensions/tdd/runner/report.ts", "src/extensions/tdd/runner/retention.ts", "src/extensions/tdd/runner/runners.ts", "src/extensions/tdd/runner/types.ts", "src/extensions/tdd/runner/vitest.ts"]

[modules.tau]
path = "src/tau.ts"
imports = [
  "checkRecord",
  "codemode",
  "command",
  "config",
  "dialog",
  "errors",
  "fileLock",
  "git",
  "github",
  "hc",
  "improvement",
  "inbox",
  "instructions",
  "linear",
  "process",
  "record",
  "reviewBots",
  "reviewCapture",
  "schema",
  "shell",
  "skillTools",
  "skills/tdd",
  "tauDirectory",
  "wake",
  "worker",
  "extensions/coding",
  "extensions/commit",
  "extensions/flat",
  "extensions/inbox",
  "extensions/probe",
  "extensions/snippets",
  "extensions/subagents",
  "extensions/subagents/controller",
  "extensions/tdd",
  "extensions/tdd/runner",
]
`;
