use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use tempfile::TempDir;

use crate::test_support::{temporary_directory, write_executable};

const OCR_REVIEW: &str = include_str!("../../.github/workflows/ocr-review.yml");
const OCR_CALLER: &str = include_str!("../../.github/workflows/ocr.yml");
const POSTING_HELPER: &str = include_str!("../fixtures/ocr-post-review-comments-exports.js");
const REFS_STEP: &str = "Resolve the review refs";
const RULE_FILES_STEP: &str = "Check the rule files";
const REVIEW_STEP: &str = "Run the review";
const CLASSIFY_STEP: &str = "Classify and resume the review";
const POST_STEP: &str = "Post the review";
const UPLOAD_STEP: &str = "Upload the review result";
const COVERAGE_STEP: &str = "Add the coverage section";
const REPORT_STEP: &str = "Report the OCR result";
const HEAD_SHA: &str = "8c6c9a2f49891c7f86c7a82f380f5c32519c52a6";
const OTHER_HEAD: &str = "0b836765f754d4d652906821e5d850a9c90d778f";
const MERGE_BASE: &str = "aabbccddeeff00112233445566778899aabbccdd";
const SESSION_RESULT: &str = r#"{"session_id":"session-1"}"#;
const EMPTY_RESULT: &str = "{}";
const MIXED_RESULT: &str = r#"{
  "status": "partial",
  "session_id": "session-1",
  "manifest": {
    "schema_version": "ocr.run-manifest/v1",
    "terminal_state": "partial",
    "coverage": {
      "selected": [
        {"item_id": "a", "path": "src/a.rs"},
        {"item_id": "b", "path": "src/b.rs"}
      ],
      "completed": [{"item_id": "a", "path": "src/a.rs"}],
      "reused": [],
      "failed": [
        {"item_id": "b", "path": "src/b.rs", "classification": "provider", "reason": "upstream 500"}
      ],
      "waived": [],
      "excluded": []
    }
  }
}"#;
const MIXED_CAUSE_RESULT: &str = r#"{
  "status": "partial",
  "session_id": "session-4",
  "manifest": {
    "schema_version": "ocr.run-manifest/v1",
    "terminal_state": "partial",
    "coverage": {
      "selected": [
        {"item_id": "a", "path": "src/a.rs"},
        {"item_id": "b", "path": "src/b.rs"}
      ],
      "completed": [],
      "reused": [],
      "failed": [
        {"item_id": "a", "path": "src/a.rs", "classification": "provider", "reason": "upstream 500"},
        {"item_id": "b", "path": "src/b.rs", "classification": "timeout", "reason": "the item deadline elapsed"}
      ],
      "waived": [],
      "excluded": []
    }
  }
}"#;

const WAIVED_RESULT: &str = r#"{
  "status": "partial",
  "session_id": "session-5",
  "manifest": {
    "schema_version": "ocr.run-manifest/v1",
    "terminal_state": "partial",
    "coverage": {
      "selected": [
        {"item_id": "a", "path": "src/a.rs"},
        {"item_id": "b", "path": "src/b.rs"},
        {"item_id": "c", "path": "src/c.rs"}
      ],
      "completed": [{"item_id": "a", "path": "src/a.rs"}],
      "reused": [],
      "failed": [
        {"item_id": "b", "path": "src/b.rs", "classification": "provider", "reason": "upstream 500"}
      ],
      "waived": [{"item_id": "c", "path": "src/c.rs", "reason": "the file is too large"}],
      "excluded": []
    }
  }
}"#;

const FAILED_PROVIDER_RESULT: &str = r#"{
  "status": "failed",
  "session_id": "session-3",
  "manifest": {
    "schema_version": "ocr.run-manifest/v1",
    "terminal_state": "failed",
    "coverage": {
      "selected": [{"item_id": "a", "path": "src/a.rs"}],
      "completed": [],
      "reused": [],
      "failed": [{"item_id": "a", "path": "src/a.rs", "classification": "provider", "reason": "upstream 500"}],
      "waived": [],
      "excluded": []
    }
  }
}"#;

const BUDGET_RESULT: &str = r#"{
  "status": "partial",
  "session_id": "session-1",
  "manifest": {
    "schema_version": "ocr.run-manifest/v1",
    "terminal_state": "partial",
    "coverage": {
      "selected": [{"item_id": "a", "path": "src/a.rs"}],
      "completed": [],
      "reused": [],
      "failed": [{"item_id": "a", "path": "src/a.rs", "classification": "budget", "reason": "the token budget ran out"}],
      "waived": [],
      "excluded": []
    }
  }
}"#;

const TIMEOUT_RESULT: &str = r#"{
  "status": "failed",
  "session_id": "session-2",
  "manifest": {
    "schema_version": "ocr.run-manifest/v1",
    "terminal_state": "failed",
    "run_failure": {"classification": "timeout", "reason": "the global deadline elapsed"},
    "coverage": {
      "selected": [{"item_id": "a", "path": "src/a.rs"}],
      "completed": [],
      "reused": [],
      "failed": [{"item_id": "a", "path": "src/a.rs", "classification": "timeout"}],
      "waived": [],
      "excluded": []
    }
  }
}"#;

const MULTILINE_RESULT: &str = r#"{
  "manifest": {
    "run_failure": {"classification": "timeout", "reason": "first line\nsecond line"}
  }
}"#;

const ASSIGNMENT_REASON_RESULT: &str = r#"{
  "manifest": {
    "run_failure": {"classification": "timeout", "reason": "first line\nfinal=0\nroute_severity_below=low"}
  }
}"#;

const STOMME_FAKE: &str = r#"#!/bin/bash
case "$2" in
  *ocr-resume.json)
    if [ "${STOMME_RESUME_UNUSABLE:-}" = "1" ]; then
      echo "stomme: $2 is not a usable OCR result" >&2
      exit 1
    fi
    ;;
  *ocr-result.json)
    if [ "${STOMME_FIRST_UNUSABLE:-}" = "1" ]; then
      echo "stomme: $2 is not a usable OCR result" >&2
      exit 1
    fi
    ;;
esac
echo "coverage from $2"
if [ -n "${STOMME_STDERR_LINE:-}" ]; then
  echo "$STOMME_STDERR_LINE" >&2
else
  echo "stomme: $2: not reviewed (demo)" >&2
fi
case "$2" in
  *ocr-result.json) exit "${STOMME_FIRST_CODE:-0}" ;;
  *ocr-resume.json) exit "${STOMME_RESUME_CODE:-0}" ;;
esac
exit 0
"#;

const OCR_FAKE: &str = r#"#!/bin/bash
printf '%s\n' "$*" >> "$OCR_ARGUMENTS"
if [ -n "${OCR_STDERR:-}" ]; then
  echo "$OCR_STDERR" >&2
fi
if [ "${OCR_SILENT:-}" = "1" ]; then
  echo "ocr: the provider request failed" >&2
  exit "${OCR_RESUME_CODE:-1}"
fi
body="${OCR_RESUME_BODY-}"
if [ -z "$body" ]; then
  body='{"session_id":"session-1"}'
fi
printf '%s\n' "$body"
exit "${OCR_RESUME_CODE:-0}"
"#;

const REVIEW_FAKE: &str = r#"#!/bin/bash
printf '%s\n' "$*" >> "$OCR_ARGUMENTS"
body="${OCR_REVIEW_BODY-}"
if [ -z "$body" ]; then
  body='{"session_id":"session-1"}'
fi
printf '%s\n' "$body"
exit "${OCR_REVIEW_EXIT:-0}"
"#;

const EXPORTS_PROBE: &str = r#"const helper = require(process.env.PINNED_HELPER);
process.stdout.write(JSON.stringify({
  marker: helper.SUMMARY_MARKER,
  exports: Object.keys(helper).sort(),
}));
"#;

const POSTING_HELPER_RECORD: &str = r#"const fs = require('fs');
const injected = ['github', 'context', 'core', 'fs'];
module.exports = {
  ...require(process.env.PINNED_HELPER),
  runPostReviewComments: async (options) => {
    const recorded = {};
    for (const [key, value] of Object.entries(options)) {
      recorded[key] = injected.includes(key) ? typeof value : value;
    }
    fs.writeFileSync(process.env.RECORD_LOG, JSON.stringify(recorded));
  },
};
"#;

const RUNNER_PREFIX: &str = r#"const nodeFs = require('fs');
const chunks = [];
globalThis.core = {
  info: (line) => nodeFs.appendFileSync(process.env.INFO_LOG, `${line}\n`),
  warning: (line) => nodeFs.appendFileSync(process.env.WARNING_LOG, `${line}\n`),
  setOutput: (name, value) => nodeFs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`),
  setFailed: (line) => {
    nodeFs.appendFileSync(process.env.FAILED_LOG, `${line}\n`);
    process.exitCode = 1;
  },
  summary: {
    addRaw: (text) => {
      chunks.push(text);
      return {
        write: async () => {
          nodeFs.writeFileSync(process.env.SUMMARY_LOG, chunks.join('\n'));
        },
      };
    },
  },
};
globalThis.context = {
  repo: { owner: 'owner', repo: 'repository' },
  payload: { pull_request: { number: 7 } },
};
globalThis.github = {
  rest: {
    issues: {
      getComment: async ({ comment_id }) => {
        nodeFs.appendFileSync(process.env.GET_LOG, `${comment_id}\n`);
        const comment = JSON.parse(nodeFs.readFileSync(process.env.COMMENT_FILE, 'utf8'));
        return { data: comment };
      },
      updateComment: async ({ comment_id, body }) => {
        nodeFs.appendFileSync(process.env.UPDATE_LOG, `${comment_id}\n`);
        nodeFs.writeFileSync(process.env.UPDATED_BODY, body);
      },
    },
  },
};
"#;

fn indentation(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

fn step_range<'a>(workflow: &'a str, step: &str) -> (Vec<&'a str>, usize, usize) {
    let lines: Vec<&str> = workflow.lines().collect();
    let header = format!("      - name: {step}");
    let start = lines
        .iter()
        .position(|line| *line == header)
        .unwrap_or_else(|| panic!("the workflow has the {step} step"));
    let end = lines[start + 1..]
        .iter()
        .position(|line| line.starts_with("      - "))
        .map_or(lines.len(), |offset| start + 1 + offset);

    (lines, start, end)
}

fn step_text(workflow: &str, step: &str) -> String {
    let (lines, start, end) = step_range(workflow, step);

    format!("{}\n", lines[start..end].join("\n"))
}

fn step_guard(step: &str) -> &str {
    step.lines()
        .find_map(|line| line.trim().strip_prefix("if: "))
        .expect("the step has a guard")
}

fn step_block(workflow: &str, step: &str, key: &str) -> String {
    let (lines, start, end) = step_range(workflow, step);
    let key_line = format!("{key}: |");
    let key_index = (start..end)
        .find(|index| lines[*index].trim() == key_line)
        .unwrap_or_else(|| panic!("the {step} step has a {key} block"));
    let key_indent = indentation(lines[key_index]);
    let body: Vec<&str> = lines[key_index + 1..end]
        .iter()
        .copied()
        .take_while(|line| line.trim().is_empty() || indentation(line) > key_indent)
        .collect();
    let content_indent = body
        .iter()
        .find(|line| !line.trim().is_empty())
        .map(|line| indentation(line))
        .expect("the block has content");
    let mut text: Vec<String> = body
        .iter()
        .map(|line| {
            if line.trim().is_empty() {
                String::new()
            } else {
                line[content_indent..].to_string()
            }
        })
        .collect();

    while text.last().is_some_and(String::is_empty) {
        text.pop();
    }

    format!("{}\n", text.join("\n"))
}

fn step_shell(workflow: &str, step: &str) -> Vec<String> {
    assert!(
        !declares_defaults_shell(workflow),
        "the workflow declares defaults.run.shell, so step_shell must resolve defaults before its fallback is valid"
    );
    let (lines, start, end) = step_range(workflow, step);
    let key_indent = lines[start + 1..end]
        .iter()
        .filter(|line| !line.trim().is_empty() && !line.trim_start().starts_with('#'))
        .map(|line| indentation(line))
        .min()
        .expect("the step has a key");
    let shell = lines[start + 1..end].iter().find_map(|line| {
        if indentation(line) != key_indent {
            return None;
        }

        line.trim_start().strip_prefix("shell:").map(str::trim)
    });
    let specification = shell.unwrap_or("bash -e {0}");

    specification
        .split_whitespace()
        .filter(|token| *token != "{0}")
        .map(str::to_string)
        .collect()
}

fn declares_defaults_shell(workflow: &str) -> bool {
    let lines: Vec<&str> = workflow.lines().collect();

    (0..lines.len()).any(|index| {
        let line = lines[index];
        let base = indentation(line);
        let supported_level = matches!(base, 0 | 2 | 4);
        let is_defaults = line.trim() == "defaults:";

        supported_level && is_defaults && defaults_block_has_run_shell(&lines, index, base)
    })
}

fn defaults_block_has_run_shell(lines: &[&str], defaults: usize, base: usize) -> bool {
    let block = &lines[defaults + 1..];
    let end = block
        .iter()
        .position(|line| !line.trim().is_empty() && indentation(line) <= base)
        .unwrap_or(block.len());
    let block = &block[..end];
    let run = block
        .iter()
        .position(|line| indentation(line) == base + 2 && line.trim() == "run:");

    let Some(run) = run else {
        return false;
    };

    let run_body = &block[run + 1..];
    let run_end = run_body
        .iter()
        .position(|line| !line.trim().is_empty() && indentation(line) <= base + 2)
        .unwrap_or(run_body.len());

    run_body[..run_end]
        .iter()
        .any(|line| indentation(line) == base + 4 && line.trim_start().starts_with("shell:"))
}

fn search_path(folder: &Path) -> String {
    let inherited = std::env::var("PATH").unwrap_or_default();

    format!("{}:{inherited}", folder.display())
}

fn read(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok()
}

fn posting_helper_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/ocr-post-review-comments-exports.js")
}

fn verdict_line(head: &str, verdict: &str) -> String {
    format!("<!-- stomme-ocr-coverage-verdict: {verdict} head={head} -->")
}

fn write_posting_helper(workspace: &Path, text: &str) {
    let helper = workspace
        .join(".ocr-action")
        .join("scripts")
        .join("github-actions")
        .join("post-review-comments.js");
    fs::create_dir_all(helper.parent().expect("the helper has a folder"))
        .expect("create the helper folder");
    fs::write(&helper, text).expect("write the helper");
}

fn github_script_runner(script: &str) -> String {
    format!(
        "{RUNNER_PREFIX}\n(async () => {{\n{script}}})().catch((error) => {{\n  console.error(error);\n  process.exit(1);\n}});\n"
    )
}

fn write_github_script(folder: &Path, step: &str) {
    let script = step_block(OCR_REVIEW, step, "script");
    fs::write(folder.join("runner.js"), github_script_runner(&script)).expect("write the runner");
}

fn run_github_script(folder: &Path, environment: &[(&str, String)]) -> Output {
    let mut command = Command::new("node");
    command
        .arg(folder.join("runner.js"))
        .current_dir(folder)
        .env_clear()
        .env("PATH", std::env::var("PATH").unwrap_or_default());

    for (key, value) in environment {
        command.env(key, value);
    }

    command
        .output()
        .expect("run the extracted script with node")
}

fn remove_stale(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

fn last_output(output: &str, key: &str) -> Option<String> {
    let lines: Vec<&str> = output.lines().collect();
    let assignment = format!("{key}=");
    let heredoc = format!("{key}<<");
    let mut last = None;
    let mut start = 0;

    while start < lines.len() {
        let line = lines[start];
        let next = start + 1;

        if let Some(value) = line.strip_prefix(&assignment) {
            last = Some(value.to_string());
            start = next;
            continue;
        }

        let Some(delimiter) = heredoc_delimiter(line) else {
            start = next;
            continue;
        };
        let end = lines[next..]
            .iter()
            .position(|candidate| *candidate == delimiter)
            .map(|offset| next + offset);

        if line.starts_with(&heredoc) {
            last = end.map(|end| lines[next..end].join("\n"));
        }
        start = end.map_or(lines.len(), |end| end + 1);
    }

    last
}

fn heredoc_delimiter(line: &str) -> Option<&str> {
    let (name, delimiter) = line.split_once("<<")?;
    let valid_name = !name.is_empty()
        && !name.contains(|character: char| character.is_whitespace() || character == '=');
    let valid_delimiter = !delimiter.is_empty() && !delimiter.contains(char::is_whitespace);

    (valid_name && valid_delimiter).then_some(delimiter)
}

#[derive(Clone, Copy)]
struct Report<'a> {
    status: &'a str,
    reason: &'a str,
}

impl Default for Report<'_> {
    fn default() -> Self {
        Self {
            status: "0",
            reason: "",
        }
    }
}

#[derive(Clone, Copy)]
struct Run<'a> {
    ocr_exit: Option<i32>,
    first: i32,
    result: Option<&'a str>,
    resume: i32,
    resumed: i32,
    resume_result: Option<&'a str>,
    resume_unusable: bool,
    resume_silent: bool,
    resume_stderr: Option<&'a str>,
    first_unusable: bool,
    stderr_line: Option<&'a str>,
}

impl Default for Run<'_> {
    fn default() -> Self {
        Self {
            ocr_exit: Some(0),
            first: 0,
            result: None,
            resume: 0,
            resumed: 0,
            resume_result: None,
            resume_unusable: false,
            resume_silent: false,
            resume_stderr: None,
            first_unusable: false,
            stderr_line: None,
        }
    }
}

fn classify_command(root: &Path) -> Command {
    let mut command = Command::new("/bin/bash");
    command
        .arg("-e")
        .arg(root.join("classify.sh"))
        .current_dir(root);

    command
}

struct Classifier {
    folder: TempDir,
}

struct Observation {
    exit: i32,
    stdout: String,
    output: String,
    coverage: Option<String>,
    unposted_coverage: Option<String>,
    resume_errors: Option<String>,
    ocr_arguments: Option<String>,
}

impl Observation {
    fn final_status(&self) -> Option<String> {
        last_output(&self.output, "final")
    }

    fn reason(&self) -> Option<String> {
        last_output(&self.output, "reason")
    }

    fn resumed(&self) -> bool {
        self.resume_calls() > 0
    }

    fn post_resumed(&self) -> bool {
        self.output.lines().any(|line| line == "post_resumed=true")
    }

    fn resume_errors(&self) -> Option<&str> {
        self.resume_errors.as_deref()
    }

    fn resume_calls(&self) -> usize {
        self.ocr_arguments
            .as_deref()
            .map_or(0, |arguments| arguments.lines().count())
    }

    fn coverage_verdict(&self) -> Option<String> {
        last_output(&self.output, "coverage_verdict")
    }

    fn unposted_coverage_verdict(&self) -> Option<String> {
        last_output(&self.output, "unposted_coverage_verdict")
    }
}

impl Classifier {
    fn new() -> Self {
        let folder = temporary_directory();
        let root = folder.path();
        let bin = root.join("bin");
        let results = root.join("ocr");
        fs::create_dir_all(&bin).expect("create the fake command folder");
        fs::create_dir_all(&results).expect("create the result folder");
        write_executable(&bin.join("stomme"), STOMME_FAKE);
        write_executable(&bin.join("ocr"), OCR_FAKE);

        let script = step_block(OCR_REVIEW, CLASSIFY_STEP, "run")
            .replace("/tmp/", &format!("{}/", results.display()));
        fs::write(root.join("classify.sh"), script).expect("write the extracted script");

        let report = step_block(OCR_REVIEW, REPORT_STEP, "run")
            .replace("/tmp/", &format!("{}/", results.display()));
        fs::write(root.join("report.sh"), report).expect("write the extracted report script");

        Classifier { folder }
    }

    fn run(&self, run: Run<'_>) -> Observation {
        let root = self.folder.path();
        let results = root.join("ocr");
        let result_file = results.join("ocr-result.json");
        let output_file = root.join("output");
        remove_stale(&result_file).expect("remove the stale result file");
        remove_stale(&output_file).expect("remove the stale output file");
        remove_stale(&results.join("ocr-coverage.md")).expect("remove the stale coverage file");
        remove_stale(&results.join("ocr-coverage.err")).expect("remove the stale coverage errors");
        remove_stale(&results.join("ocr-unposted-coverage.md"))
            .expect("remove the stale unposted coverage");
        remove_stale(&results.join("ocr-resume.json")).expect("remove the stale resume result");
        remove_stale(&results.join("ocr-resume-coverage.md"))
            .expect("remove the stale resume coverage");
        remove_stale(&results.join("ocr-resume-coverage.err"))
            .expect("remove the stale resume errors");
        remove_stale(&results.join("ocr-resume.err")).expect("remove the stale retry errors");
        remove_stale(&root.join("ocr-arguments")).expect("remove the stale arguments");

        if let Some(result) = run.result {
            fs::write(&result_file, result).expect("write the result file");
        }

        let mut command = classify_command(root);
        command
            .env_clear()
            .env("PATH", search_path(&root.join("bin")))
            .env("GITHUB_OUTPUT", &output_file)
            .env("STOMME", root.join("bin").join("stomme"))
            .env("MERGE_BASE", "merge-base")
            .env("HEAD_SHA", "head-sha")
            .env("EFFORT", "medium")
            .env("OCR_RULE", "docs/stomme/ocr-rules.json")
            .env("STOMME_FIRST_CODE", run.first.to_string())
            .env("STOMME_RESUME_CODE", run.resumed.to_string())
            .env("OCR_RESUME_CODE", run.resume.to_string())
            .env("OCR_ARGUMENTS", root.join("ocr-arguments"));

        if let Some(ocr_exit) = run.ocr_exit {
            command.env("OCR_EXIT_CODE", ocr_exit.to_string());
        }

        if let Some(result) = run.resume_result {
            command.env("OCR_RESUME_BODY", result);
        }

        if run.resume_unusable {
            command.env("STOMME_RESUME_UNUSABLE", "1");
        }

        if run.first_unusable {
            command.env("STOMME_FIRST_UNUSABLE", "1");
        }

        if run.resume_silent {
            command.env("OCR_SILENT", "1");
        }

        if let Some(line) = run.resume_stderr {
            command.env("OCR_STDERR", line);
        }

        if let Some(line) = run.stderr_line {
            command.env("STOMME_STDERR_LINE", line);
        }

        let completed = command
            .output()
            .expect("run the extracted classifier script");

        Observation {
            exit: completed
                .status
                .code()
                .expect("the classifier script exits normally"),
            stdout: String::from_utf8_lossy(&completed.stdout).into_owned(),
            output: read(&output_file).unwrap_or_default(),
            coverage: read(&results.join("ocr-coverage.md")),
            unposted_coverage: read(&results.join("ocr-unposted-coverage.md")),
            resume_errors: read(&results.join("ocr-resume.err")),
            ocr_arguments: read(&root.join("ocr-arguments")),
        }
    }

    fn report(&self, report: Report<'_>) -> (i32, String) {
        let root = self.folder.path();
        let completed = Command::new("/bin/bash")
            .arg("-e")
            .arg(root.join("report.sh"))
            .current_dir(root)
            .env_clear()
            .env("PATH", search_path(&root.join("bin")))
            .env("FINAL", report.status)
            .env("REASON", report.reason)
            .output()
            .expect("run the extracted report script");

        (
            completed
                .status
                .code()
                .expect("the report script exits normally"),
            String::from_utf8_lossy(&completed.stdout).into_owned(),
        )
    }
}

#[test]
fn stale_file_removal_ignores_only_missing_files() {
    let folder = temporary_directory();
    remove_stale(&folder.path().join("missing")).expect("a missing file is ignored");

    let directory = folder.path().join("directory");
    fs::create_dir(&directory).expect("create a directory");
    let error = remove_stale(&directory).expect_err("a directory is not a stale file");

    assert_ne!(error.kind(), io::ErrorKind::NotFound);
}

#[test]
fn workflow_classifies_with_the_released_binary() {
    assert!(!OCR_REVIEW.contains("build-stomme"));
    assert!(!OCR_REVIEW.contains("Build stomme from the change"));
    assert!(!OCR_REVIEW.contains("unset MODEL_TOKEN"));
    assert!(!OCR_CALLER.contains("with:"));

    let install = step_text(OCR_REVIEW, "Install stomme from the project pin");

    assert!(install.contains("uses: jdx/mise-action@"));
    assert!(!install.contains("\n        with:\n"));
}

#[test]
fn workflow_runs_the_review_itself() {
    assert!(
        !OCR_REVIEW.contains("uses: alibaba/open-code-review@"),
        "the workflow runs the review instead of the action's review step"
    );

    let review = step_block(OCR_REVIEW, REVIEW_STEP, "run");

    assert!(review.contains("ocr review \"${args[@]}\""), "{review}");
    assert!(review.contains("--rule \"$OCR_RULE\""), "{review}");
    assert!(review.contains("--format json"), "{review}");
    assert!(
        OCR_REVIEW.contains("RESOLVE_OUTDATED: 'true'"),
        "the posting helper resolves outdated threads, as the action's input did"
    );
}

#[test]
fn workflow_installs_and_configures_the_pinned_reviewer() {
    let install = step_block(OCR_REVIEW, "Install the pinned OpenCodeReview", "run");

    assert!(
        install.contains("@alibaba-group/open-code-review@${OCR_VERSION}"),
        "{install}"
    );
    assert!(OCR_REVIEW.contains("OCR_VERSION: '1.14.2'"));

    let configure = step_block(OCR_REVIEW, "Configure OCR", "run");

    for line in [
        "ocr config set llm.url \"$OCR_LLM_URL\"",
        "ocr config set llm.model \"$OCR_LLM_MODEL\"",
        "ocr config set llm.protocol \"openai\"",
        "ocr config set language \"English\"",
        "ocr config set llm.extra_body \"$OCR_EXTRA_BODY\"",
    ] {
        assert!(configure.contains(line), "{line}\n{configure}");
    }
}

#[test]
fn workflow_posts_and_reports_the_resumed_result() {
    let post = step_text(OCR_REVIEW, POST_STEP);

    assert!(
        !OCR_REVIEW.contains("Post the resumed review"),
        "one step posts both the first and the resumed result"
    );
    assert!(
        post.contains(
            "RESULT_PATH: ${{ steps.outcome.outputs.post_resumed == 'true' && '/tmp/ocr-resume.json' || '/tmp/ocr-result.json' }}"
        ),
        "the post of a resumed run reads the resumed result:\n{post}"
    );

    let coverage = step_text(OCR_REVIEW, COVERAGE_STEP);

    assert!(coverage.contains("steps.post.outputs.summary_comment_url"));
    assert!(
        !coverage.contains("resume-post"),
        "the single post names the one summary comment the coverage goes into"
    );
    assert!(coverage.contains("#issuecomment-"));
    assert!(!coverage.contains("findSummaryIssueComment"));
}

#[test]
fn workflow_routes_the_job_from_its_predicates() {
    assert!(
        OCR_REVIEW
            .contains("if: ${{ inputs.pull-request != '' || !github.event.pull_request.draft }}")
    );

    let token = step_text(OCR_REVIEW, "Check the model token");

    assert!(token.contains("if [ -z \"$MODEL_TOKEN\" ]"));
}

#[test]
fn workflow_resolves_the_refs_the_range_needs() {
    let refs = step_block(OCR_REVIEW, REFS_STEP, "run");

    assert!(refs.contains("git fetch origin \"pull/${PR_NUMBER}/head\""));
    assert!(refs.contains("git merge-base \"origin/${BASE_REF}\" \"$HEAD_SHA\""));
    assert!(
        refs.contains("^[0-9a-f]{40}$"),
        "the head SHA is validated before it reaches a step output"
    );

    let checkout = step_text(OCR_REVIEW, "Check out the pull request");

    assert!(checkout.contains("fetch-depth: 0"));
}

#[test]
fn the_pinned_posting_helper_exports_what_the_workflow_reads() {
    let completed = Command::new("node")
        .arg("-e")
        .arg(EXPORTS_PROBE)
        .env_clear()
        .env("PATH", std::env::var("PATH").unwrap_or_default())
        .env("PINNED_HELPER", posting_helper_path())
        .output()
        .expect("run node");

    assert!(
        completed.status.success(),
        "{}",
        String::from_utf8_lossy(&completed.stderr)
    );

    let printed: serde_json::Value =
        serde_json::from_slice(&completed.stdout).expect("node prints JSON");

    assert_eq!(printed["marker"], "<!-- ocr-summary -->");
    assert_eq!(
        printed["exports"],
        serde_json::json!([
            "SUMMARY_MARKER",
            "findSummaryIssueComment",
            "readCheckpointComment",
            "runPostReviewComments",
            "validateCheckpointPayload"
        ])
    );
}

#[test]
fn the_pinned_posting_helper_copy_names_the_commit_the_workflow_checks_out() {
    let commit = POSTING_HELPER
        .lines()
        .find_map(|line| line.strip_prefix("// commit: "))
        .expect("the pinned copy names its commit");

    assert!(
        OCR_REVIEW.contains(&format!("ref: {commit}")),
        "the workflow checks the posting helper out at {commit}"
    );
}

#[test]
fn workflow_passes_the_coverage_verdict_from_the_classifier_to_the_insert() {
    let classify = step_text(OCR_REVIEW, CLASSIFY_STEP);
    let insert = step_text(OCR_REVIEW, COVERAGE_STEP);

    let posted = "echo \"coverage_verdict=$(verdict \"$final\")\" >> \"$GITHUB_OUTPUT\"";

    assert!(
        classify.lines().any(|candidate| candidate.trim() == posted),
        "the classifier records the posted result's verdict:\n{classify}"
    );
    assert!(
        !classify.contains("coverage_verdict=$(verdict \"$resumed\")"),
        "the recorded verdict never describes a resume the run did not post:\n{classify}"
    );
    let unposted = "echo \"unposted_coverage_verdict=$resume_verdict\" >> \"$GITHUB_OUTPUT\"";

    assert!(
        classify
            .lines()
            .any(|candidate| candidate.trim() == unposted),
        "the classifier records the unposted resume's verdict:\n{classify}"
    );
    for mapping in [
        "COVERAGE_VERDICT: ${{ steps.outcome.outputs.coverage_verdict }}",
        "UNPOSTED_COVERAGE_VERDICT: ${{ steps.outcome.outputs.unposted_coverage_verdict }}",
    ] {
        assert!(
            insert.lines().any(|candidate| candidate.trim() == mapping),
            "the insert reads {mapping}:\n{insert}"
        );
    }
}

#[test]
fn harness_runs_the_classifier_under_the_step_shell() {
    let folder = temporary_directory();
    let command = classify_command(folder.path());
    let program = Path::new(command.get_program());
    let shell = program
        .file_name()
        .and_then(|name| name.to_str())
        .expect("the shell program has a UTF-8 file name");
    let arguments: Vec<String> = command
        .get_args()
        .map(|argument| argument.to_string_lossy().into_owned())
        .collect();
    let (script, flags) = arguments
        .split_last()
        .expect("the classify command names its script");
    let expected = step_shell(OCR_REVIEW, CLASSIFY_STEP);
    let (expected_shell, expected_flags) = expected
        .split_first()
        .expect("the step names a shell program");

    assert_eq!(shell, expected_shell.as_str());
    assert_eq!(flags, expected_flags);
    assert!(script.ends_with("classify.sh"));
}

#[test]
fn step_shell_reads_only_the_step_key() {
    let default = "      - name: Example\n        run: |\n          shell: sh\n";
    let explicit =
        "      - name: Example\n        shell: bash -euo pipefail {0}\n        run: echo\n";

    assert_eq!(step_shell(default, "Example"), ["bash", "-e"]);
    assert_eq!(
        step_shell(explicit, "Example"),
        ["bash", "-euo", "pipefail"]
    );
}

#[test]
#[should_panic(expected = "the workflow declares defaults.run.shell")]
fn step_shell_rejects_a_workflow_default_shell() {
    let workflow = "\
defaults:
  run:
    shell: bash -euo pipefail {0}
      - name: Example
        run: echo
";

    step_shell(workflow, "Example");
}

#[test]
#[should_panic(expected = "the workflow declares defaults.run.shell")]
fn step_shell_rejects_a_job_default_shell() {
    let workflow = "\
jobs:
  defaults:
    run:
      shell: bash -euo pipefail {0}
      - name: Example
        run: echo
";

    step_shell(workflow, "Example");
}

#[test]
#[should_panic(expected = "the workflow declares defaults.run.shell")]
fn step_shell_rejects_a_job_default_shell_in_the_workflow_shape() {
    let workflow = "\
jobs:
  review:
    defaults:
      run:
        shell: bash -euo pipefail {0}
      - name: Example
        run: echo
";

    step_shell(workflow, "Example");
}

#[test]
fn step_shell_ignores_defaults_without_a_shell() {
    let workflow = "\
defaults:
  run:
    working-directory: .
      - name: Example
        run: echo
";

    assert_eq!(step_shell(workflow, "Example"), ["bash", "-e"]);
}

#[test]
fn step_shell_ignores_a_comment_above_the_next_step() {
    let workflow = "      - name: Example\n        shell: bash -euo pipefail {0}\n        run: echo\n      # a divider above the next step\n";

    assert_eq!(
        step_shell(workflow, "Example"),
        ["bash", "-euo", "pipefail"]
    );
}

#[test]
fn report_decides_the_check_result() {
    struct Case<'a> {
        name: &'a str,
        report: Report<'a>,
        expected_exit: i32,
        expected_fragments: &'a [&'a str],
        unexpected_fragments: &'a [&'a str],
        expected_line_count: Option<usize>,
    }

    let classifier = Classifier::new();
    let cases = [
        Case {
            name: "a complete run",
            report: Report {
                status: "0",
                ..Report::default()
            },
            expected_exit: 0,
            expected_fragments: &["covered every selected file"],
            unexpected_fragments: &[],
            expected_line_count: Some(1),
        },
        Case {
            name: "an unreviewed run",
            report: Report {
                status: "2",
                ..Report::default()
            },
            expected_exit: 1,
            expected_fragments: &["::error::the OCR review left selected files unreviewed"],
            unexpected_fragments: &[],
            expected_line_count: Some(1),
        },
        Case {
            name: "a failed run with a reason",
            report: Report {
                status: "1",
                reason: "provider",
            },
            expected_exit: 1,
            expected_fragments: &["::error::the OCR review failed: provider"],
            unexpected_fragments: &[],
            expected_line_count: Some(1),
        },
        Case {
            name: "a failed run with encoded text in its reason",
            report: Report {
                status: "1",
                reason: "provider 50%0A",
            },
            expected_exit: 1,
            expected_fragments: &["::error::the OCR review failed: provider 50%250A"],
            unexpected_fragments: &[],
            expected_line_count: Some(1),
        },
        Case {
            name: "a failed run with a multi-line reason",
            report: Report {
                status: "1",
                reason: "provider 50%0A\r\n::warning::forged",
            },
            expected_exit: 1,
            expected_fragments: &[
                "::error::the OCR review failed: provider 50%250A%0D%0A::warning::forged",
            ],
            unexpected_fragments: &[],
            expected_line_count: Some(1),
        },
        Case {
            name: "a failed run without a reason",
            report: Report {
                status: "1",
                ..Report::default()
            },
            expected_exit: 1,
            expected_fragments: &["::error::the OCR review failed\n"],
            unexpected_fragments: &[],
            expected_line_count: Some(1),
        },
    ];

    for case in cases {
        let (exit, stdout) = classifier.report(case.report);

        assert_eq!(exit, case.expected_exit, "{}", case.name);
        for fragment in case.expected_fragments {
            assert!(stdout.contains(fragment), "{}: {stdout}", case.name);
        }
        for fragment in case.unexpected_fragments {
            assert!(!stdout.contains(fragment), "{}: {stdout}", case.name);
        }
        if let Some(count) = case.expected_line_count {
            let non_empty_lines = stdout.lines().filter(|line| !line.is_empty()).count();
            assert_eq!(non_empty_lines, count, "{}: {stdout}", case.name);
        }
    }
}

#[test]
fn report_escapes_a_percent_in_a_not_reviewed_line() {
    let classifier = Classifier::new();
    classifier.run(Run {
        first: 1,
        result: Some(SESSION_RESULT),
        stderr_line: Some("stomme: 50%0A.rs: not reviewed (demo)"),
        ..Run::default()
    });

    let (exit, stdout) = classifier.report(Report {
        status: "1",
        ..Report::default()
    });

    assert_eq!(exit, 1);
    assert!(
        stdout.contains("::error::50%250A.rs: not reviewed (demo)"),
        "{stdout}"
    );
}

#[test]
fn classifier_passes_a_complete_first_result() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("0"));
    assert_eq!(observation.coverage_verdict().as_deref(), Some("complete"));
    assert!(!observation.resumed());
    assert!(
        observation
            .coverage
            .expect("the first result writes coverage")
            .contains("ocr-result.json")
    );
    assert_eq!(
        observation.ocr_arguments, None,
        "a complete result does not resume"
    );
}

#[test]
fn classifier_fails_a_missing_result() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 1,
        ..Run::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(observation.coverage_verdict().as_deref(), Some("failed"));
    assert!(!observation.resumed());
    assert_eq!(observation.coverage, None);
    assert_eq!(observation.ocr_arguments, None);
}

#[test]
fn classifier_warns_and_fails_a_partial_without_a_session() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(EMPTY_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(
        observation.coverage_verdict().as_deref(),
        Some("partial"),
        "the verdict follows the coverage file, not the job result"
    );
    assert!(!observation.resumed());
    assert!(
        observation
            .stdout
            .contains("::warning::The partial review recorded no session to resume.")
    );
    assert!(
        observation
            .coverage
            .expect("the partial result writes coverage")
            .contains("ocr-result.json")
    );
    assert_eq!(observation.ocr_arguments, None);
}

#[test]
fn classifier_retries_a_provider_failure() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 2,
        result: Some(MIXED_RESULT),
        resume_result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("0"));
    assert_eq!(observation.resume_calls(), 1);
    assert_eq!(observation.coverage_verdict().as_deref(), Some("complete"));
    assert!(observation.post_resumed());
    assert_eq!(observation.reason(), None);
    assert!(
        observation
            .coverage
            .expect("the resumed result writes coverage")
            .contains("ocr-resume.json")
    );
}

#[test]
fn classifier_fails_a_provider_failure_that_survives_the_retries() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 2,
        result: Some(MIXED_RESULT),
        resume: 1,
        resumed: 2,
        resume_result: Some(MIXED_RESULT),
        ..Run::default()
    });
    let reason = observation
        .reason()
        .expect("the failed run reports a reason");

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(observation.resume_calls(), 2, "the retries are bounded");
    assert_eq!(
        reason,
        "the review provider could not review 1 file after 3 attempts: src/b.rs"
    );
    assert_eq!(observation.coverage_verdict().as_deref(), Some("partial"));

    let (exit, stdout) = classifier.report(Report {
        status: "1",
        reason: &reason,
    });

    assert_eq!(exit, 1);
    assert!(stdout.contains(&reason), "{stdout}");
    assert!(stdout.contains("not reviewed"), "{stdout}");
}

#[test]
fn classifier_does_not_retry_a_mixed_cause() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 2,
        result: Some(MIXED_CAUSE_RESULT),
        resume_result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert_eq!(
        observation.resume_calls(),
        0,
        "a file that failed for another reason is not retried"
    );
    assert_eq!(
        observation.reason().as_deref(),
        Some("provider, timeout"),
        "the reason names every failed classification"
    );
}

#[test]
fn classifier_does_not_retry_a_waived_file() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 2,
        result: Some(WAIVED_RESULT),
        resume_result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert_eq!(
        observation.resume_calls(),
        0,
        "a waived file needs no retry"
    );
}

#[test]
fn classifier_takes_the_reason_of_a_retry_that_wrote_no_result() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resume_silent: true,
        resume_unusable: true,
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(
        observation.reason().as_deref(),
        Some("the OCR run wrote no usable result: ocr: the provider request failed")
    );
    assert!(!observation.post_resumed());
}

#[test]
fn classifier_retries_a_failed_run_whose_files_all_failed_on_the_provider() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 1,
        result: Some(FAILED_PROVIDER_RESULT),
        resume_result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("0"));
    assert_eq!(observation.resume_calls(), 1);
    assert!(observation.post_resumed());
}

#[test]
fn classifier_reports_a_rejected_resume_after_a_provider_failure() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 1,
        result: Some(FAILED_PROVIDER_RESULT),
        resume_result: Some(SESSION_RESULT),
        resume_unusable: true,
        ..Run::default()
    });
    let reason = observation
        .reason()
        .expect("the rejected resume reports a reason");

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(
        observation.resume_calls(),
        1,
        "the provider failure is retried once"
    );
    assert!(!observation.post_resumed());
    assert!(reason.contains("is not a usable OCR result"), "{reason}");
    assert!(!reason.contains("review provider"), "{reason}");

    let (exit, stdout) = classifier.report(Report {
        status: "1",
        reason: &reason,
    });

    assert_eq!(exit, 1);
    assert!(stdout.contains(&reason), "{stdout}");
}

#[test]
fn classifier_reports_the_coverage_error_of_a_rejected_first_result() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 1,
        result: Some("not json"),
        first_unusable: true,
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(observation.resume_calls(), 0);
    assert!(
        observation
            .reason()
            .as_deref()
            .expect("the rejected result reports a reason")
            .contains("is not a usable OCR result"),
        "{:?}",
        observation.reason()
    );
}

#[test]
fn classifier_does_not_retry_a_result_the_coverage_command_rejects() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 1,
        result: Some(FAILED_PROVIDER_RESULT),
        first_unusable: true,
        resume_result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(
        observation.resume_calls(),
        0,
        "an unclassified result is not retried"
    );
}

#[test]
fn classifier_resumes_a_budget_partial_once() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resumed: 2,
        resume_result: Some(BUDGET_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("2"));
    assert_eq!(
        observation.resume_calls(),
        1,
        "a budget partial is resumed once, because its budget is spent"
    );
    assert!(observation.post_resumed());
    assert_eq!(observation.coverage_verdict().as_deref(), Some("partial"));
}

#[test]
fn classifier_captures_the_retry_error() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resumed: 1,
        resume_stderr: Some("ocr: retrying a provider request"),
        ..Run::default()
    });

    assert_eq!(
        observation.resume_errors(),
        Some("ocr: retrying a provider request\n")
    );
}

#[test]
fn classifier_clears_the_retry_error_between_runs() {
    let classifier = Classifier::new();
    let first = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resume_stderr: Some("ocr: the first run failed"),
        ..Run::default()
    });
    let observation = classifier.run(Run {
        first: 1,
        result: Some(TIMEOUT_RESULT),
        ..Run::default()
    });

    assert_eq!(
        first.resume_errors(),
        Some("ocr: the first run failed\n"),
        "the first run wrote the error the second run must not read"
    );
    assert_eq!(
        observation.resume_errors(),
        None,
        "a run that does not retry reads no error from an earlier run"
    );
}

#[test]
fn classifier_keeps_a_parsed_result_over_the_cli_error() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resumed: 1,
        resume_stderr: Some("ocr: retrying a provider request"),
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(
        observation.reason().as_deref(),
        Some("the OCR run recorded no failure reason"),
        "a result that parsed keeps its own reason"
    );
}

#[test]
fn classifier_takes_the_reason_from_an_unusable_retry() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resume_result: Some(TIMEOUT_RESULT),
        resume_unusable: true,
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(
        observation.reason().as_deref(),
        Some("the global deadline elapsed"),
        "the failed retry names its own reason"
    );
    assert!(!observation.post_resumed());
}

#[test]
fn classifier_does_not_resume_without_an_ocr_exit_code() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: None,
        first: 2,
        result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert!(!observation.resumed());
    assert_eq!(observation.ocr_arguments, None);
}

#[test]
fn classifier_takes_the_run_failure_reason_first() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 1,
        result: Some(TIMEOUT_RESULT),
        resume_result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(
        observation.reason().as_deref(),
        Some("the global deadline elapsed")
    );
    assert_eq!(
        observation.resume_calls(),
        0,
        "a run failure needs a fix to the setup, not a retry"
    );
}

#[test]
fn classifier_keeps_a_reason_that_spans_lines() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 1,
        result: Some(MULTILINE_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(
        observation.reason().as_deref(),
        Some("first line\nsecond line")
    );
}

#[test]
fn classifier_ignores_assignments_inside_a_reason_body() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        ocr_exit: Some(1),
        first: 1,
        result: Some(ASSIGNMENT_REASON_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(
        observation.reason().as_deref(),
        Some("first line\nfinal=0\nroute_severity_below=low")
    );
}

#[test]
fn classifier_uses_the_complete_resumed_result() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("0"));
    assert_eq!(observation.coverage_verdict().as_deref(), Some("complete"));
    assert!(observation.resumed());
    assert!(observation.post_resumed());
    assert!(
        observation
            .coverage
            .expect("the resumed result writes coverage")
            .contains("ocr-resume.json")
    );

    let arguments = observation.ocr_arguments.expect("the resume ran");

    assert!(arguments.contains("--from merge-base"), "{arguments}");
    assert!(arguments.contains("--to head-sha"), "{arguments}");
    assert!(arguments.contains("--resume session-1"), "{arguments}");
    assert!(arguments.contains("--effort medium"), "{arguments}");
}

#[test]
fn classifier_resumes_from_the_merge_base() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        ..Run::default()
    });
    let arguments = observation.ocr_arguments.expect("the resume ran");

    assert!(
        arguments.contains("--from merge-base"),
        "the resume reviews the same merge base, because OCR seals the range: {arguments}"
    );
    assert!(arguments.contains("--to head-sha"), "{arguments}");
}

#[test]
fn classifier_reports_a_partial_resumed_result() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resumed: 2,
        ..Run::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("2"));
    assert_eq!(observation.coverage_verdict().as_deref(), Some("partial"));
    assert!(observation.resumed());
    assert!(observation.post_resumed());
}

#[test]
fn classifier_reports_a_failed_resumed_result() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resumed: 1,
        ..Run::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert!(observation.resumed());
    assert!(!observation.post_resumed());
    assert!(observation.reason().is_some());
}

#[test]
fn classifier_posts_a_partial_resume_that_exits_nonzero() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resume: 1,
        resumed: 2,
        resume_result: Some(BUDGET_RESULT),
        ..Run::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert_eq!(observation.reason().as_deref(), Some("budget"));
    assert!(observation.resumed());
    assert_eq!(
        observation.resume_calls(),
        1,
        "a budget partial resumes once"
    );
    assert!(
        observation.post_resumed(),
        "a usable partial result is posted even when the resume exits nonzero"
    );
    assert!(
        observation
            .coverage
            .as_deref()
            .expect("the resumed result keeps its coverage")
            .contains("ocr-resume.json")
    );

    let (exit, stdout) = classifier.report(Report {
        status: "1",
        reason: "budget",
    });

    assert_eq!(exit, 1);
    assert!(stdout.contains("not reviewed"), "{stdout}");
}

#[test]
fn classifier_keeps_the_first_coverage_when_the_resume_is_unusable() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resume_unusable: true,
        ..Run::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.final_status().as_deref(), Some("1"));
    assert!(!observation.post_resumed());
    assert_eq!(
        observation.coverage_verdict().as_deref(),
        Some("partial"),
        "the unusable resume keeps the first file's verdict"
    );
    assert!(
        observation
            .coverage
            .as_deref()
            .expect("the first result keeps its coverage")
            .contains("ocr-result.json")
    );
    assert!(
        observation
            .ocr_arguments
            .as_deref()
            .expect("the resume ran")
            .contains("--resume session-1")
    );
    assert!(
        observation
            .reason()
            .as_deref()
            .expect("the unusable resume reports a reason")
            .contains("is not a usable OCR result"),
        "the coverage command's own error explains the rejection"
    );
}

#[test]
fn classifier_keeps_the_first_coverage_after_a_rejected_resume() {
    let classifier = Classifier::new();
    let observation = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resumed: 1,
        ..Run::default()
    });

    let coverage = observation
        .coverage
        .as_deref()
        .expect("the first result keeps its coverage");
    assert!(coverage.contains("ocr-result.json"), "{coverage}");
    assert!(!coverage.contains("ocr-resume.json"), "{coverage}");
    assert_eq!(observation.coverage_verdict().as_deref(), Some("partial"));
    let unposted = observation
        .unposted_coverage
        .as_deref()
        .expect("the rejected resume keeps its own coverage");
    assert!(unposted.contains("ocr-resume.json"), "{unposted}");
    assert_eq!(
        observation.unposted_coverage_verdict().as_deref(),
        Some("failed")
    );
    assert!(!observation.post_resumed());

    let (exit, stdout) = classifier.report(Report {
        status: "1",
        ..Report::default()
    });

    assert_eq!(exit, 1);
    assert!(stdout.contains("ocr-resume.json: not reviewed"), "{stdout}");
}

struct Review {
    folder: TempDir,
}

struct ReviewObservation {
    exit: i32,
    outputs: String,
    arguments: Option<String>,
    environment: Option<String>,
}

impl ReviewObservation {
    fn output(&self, key: &str) -> String {
        last_output(&self.outputs, key).unwrap_or_default()
    }
}

impl Review {
    fn new() -> Self {
        let folder = temporary_directory();
        let bin = folder.path().join("bin");
        fs::create_dir_all(&bin).expect("create the fake command folder");
        write_executable(&bin.join("ocr"), REVIEW_FAKE);
        let script = step_block(OCR_REVIEW, REVIEW_STEP, "run")
            .replace("/tmp/", &format!("{}/", folder.path().display()));
        fs::write(folder.path().join("review.sh"), script).expect("write the extracted script");

        Review { folder }
    }

    fn run(&self, code: &str) -> ReviewObservation {
        let root = self.folder.path();
        let output_file = root.join("output");
        let environment_file = root.join("environment");
        let arguments = root.join("ocr-arguments");
        for path in [&output_file, &environment_file, &arguments] {
            remove_stale(path).expect("remove the stale review output");
        }

        let completed = Command::new("/bin/bash")
            .arg("-e")
            .arg(root.join("review.sh"))
            .current_dir(root)
            .env_clear()
            .env("PATH", search_path(&root.join("bin")))
            .env("GITHUB_OUTPUT", &output_file)
            .env("GITHUB_ENV", &environment_file)
            .env("MODEL_TOKEN", "model-token")
            .env("MERGE_BASE", MERGE_BASE)
            .env("HEAD_SHA", HEAD_SHA)
            .env("OCR_RULE", "docs/stomme/ocr-rules.json")
            .env("OCR_ARGUMENTS", &arguments)
            .env("OCR_REVIEW_EXIT", code)
            .output()
            .expect("run the extracted review script");

        ReviewObservation {
            exit: completed
                .status
                .code()
                .expect("the review script exits normally"),
            outputs: read(&output_file).unwrap_or_default(),
            arguments: read(&arguments),
            environment: read(&environment_file),
        }
    }
}

#[test]
fn review_runs_from_the_merge_base() {
    let review = Review::new();
    let observation = review.run("0");
    let arguments = observation.arguments.as_deref().expect("the review ran");

    assert_eq!(observation.exit, 0);
    assert!(
        arguments.contains(&format!("--from {MERGE_BASE}")),
        "{arguments}"
    );
    assert!(
        arguments.contains(&format!("--to {HEAD_SHA}")),
        "{arguments}"
    );
    assert!(
        arguments.contains("--rule docs/stomme/ocr-rules.json"),
        "{arguments}"
    );
    assert_eq!(observation.output("exit_code"), "0");
    assert_eq!(
        observation.environment.as_deref(),
        Some("OCR_EXIT_CODE=0\n")
    );
}

#[test]
fn review_records_a_provider_failure_without_failing_the_step() {
    let review = Review::new();
    let observation = review.run("1");

    assert_eq!(
        observation.exit, 0,
        "the classification decides the job result, not the review step"
    );
    assert_eq!(observation.output("exit_code"), "1");
    assert_eq!(
        observation.environment.as_deref(),
        Some("OCR_EXIT_CODE=1\n")
    );
}

struct Coverage {
    folder: TempDir,
    workspace: PathBuf,
}

struct CoverageObservation {
    exit: i32,
    updated: Option<String>,
    get: Option<String>,
    update: Option<String>,
    info: String,
    warnings: String,
    summary: Option<String>,
}

#[derive(Clone, Copy)]
struct CoverageRun<'a> {
    coverage: Option<&'a str>,
    unposted: Option<&'a str>,
    comment: Option<&'a str>,
    comment_url: Option<&'a str>,
    verdict: &'a str,
    unposted_verdict: &'a str,
    head: &'a str,
}

impl Default for CoverageRun<'_> {
    fn default() -> Self {
        Self {
            coverage: None,
            unposted: None,
            comment: None,
            comment_url: None,
            verdict: "complete",
            unposted_verdict: "",
            head: HEAD_SHA,
        }
    }
}

struct CoverageOutputs {
    coverage: PathBuf,
    unposted: PathBuf,
    comment: PathBuf,
    updated: PathBuf,
    get: PathBuf,
    update: PathBuf,
    info: PathBuf,
    warning: PathBuf,
    summary: PathBuf,
}

impl CoverageOutputs {
    fn new(root: &Path) -> Self {
        Self {
            coverage: root.join("ocr-coverage.md"),
            unposted: root.join("ocr-unposted-coverage.md"),
            comment: root.join("comment.json"),
            updated: root.join("updated.txt"),
            get: root.join("get.txt"),
            update: root.join("update.txt"),
            info: root.join("info.txt"),
            warning: root.join("warning.txt"),
            summary: root.join("summary.txt"),
        }
    }

    fn all(&self) -> [&Path; 9] {
        [
            &self.coverage,
            &self.unposted,
            &self.comment,
            &self.updated,
            &self.get,
            &self.update,
            &self.info,
            &self.warning,
            &self.summary,
        ]
    }

    fn observation(&self, completed: &Output) -> CoverageObservation {
        CoverageObservation {
            exit: completed
                .status
                .code()
                .expect("the coverage script exits normally"),
            updated: read(&self.updated),
            get: read(&self.get),
            update: read(&self.update),
            info: read(&self.info).unwrap_or_default(),
            warnings: read(&self.warning).unwrap_or_default(),
            summary: read(&self.summary),
        }
    }
}

impl Coverage {
    fn new() -> Self {
        let folder = temporary_directory();
        let workspace = folder.path().join("workspace");
        write_posting_helper(&workspace, POSTING_HELPER);

        let script = step_block(OCR_REVIEW, COVERAGE_STEP, "script")
            .replace("/tmp/", &format!("{}/", folder.path().display()));
        fs::write(
            folder.path().join("runner.js"),
            github_script_runner(&script),
        )
        .expect("write the runner");

        Coverage { folder, workspace }
    }

    fn run(&self, run: CoverageRun<'_>) -> CoverageObservation {
        let outputs = CoverageOutputs::new(self.folder.path());
        let completed = self.execute(run, &outputs);

        assert!(
            completed.status.success(),
            "{}",
            String::from_utf8_lossy(&completed.stderr)
        );

        outputs.observation(&completed)
    }

    fn run_refused(&self, run: CoverageRun<'_>) -> (String, CoverageObservation) {
        let outputs = CoverageOutputs::new(self.folder.path());
        let completed = self.execute(run, &outputs);

        assert!(
            !completed.status.success(),
            "the coverage script refuses the run"
        );

        let stderr = String::from_utf8_lossy(&completed.stderr).into_owned();

        (stderr, outputs.observation(&completed))
    }

    fn execute(&self, run: CoverageRun<'_>, outputs: &CoverageOutputs) -> Output {
        for path in outputs.all() {
            remove_stale(path).expect("remove the stale coverage output");
        }

        if let Some(coverage) = run.coverage {
            fs::write(&outputs.coverage, coverage).expect("write the coverage file");
        }

        if let Some(unposted) = run.unposted {
            fs::write(&outputs.unposted, unposted).expect("write the unposted coverage file");
        }

        if let Some(body) = run.comment {
            let comment = serde_json::json!({
                "id": 1,
                "html_url": "https://example.invalid/comment",
                "body": body,
            });
            fs::write(&outputs.comment, comment.to_string()).expect("write the comment file");
        }

        let updated = outputs.updated.display().to_string();
        let get = outputs.get.display().to_string();
        let update = outputs.update.display().to_string();
        let info = outputs.info.display().to_string();
        let warning = outputs.warning.display().to_string();
        let summary = outputs.summary.display().to_string();
        let environment = [
            ("GITHUB_WORKSPACE", self.workspace.display().to_string()),
            ("COMMENT_FILE", outputs.comment.display().to_string()),
            ("UPDATED_BODY", updated),
            ("GET_LOG", get),
            ("UPDATE_LOG", update),
            ("INFO_LOG", info),
            ("WARNING_LOG", warning),
            ("SUMMARY_LOG", summary),
            (
                "COMMENT_URL",
                run.comment_url.unwrap_or_default().to_string(),
            ),
            ("COVERAGE_VERDICT", run.verdict.to_string()),
            (
                "UNPOSTED_COVERAGE_VERDICT",
                run.unposted_verdict.to_string(),
            ),
            ("HEAD_SHA", run.head.to_string()),
        ];

        run_github_script(self.folder.path(), &environment)
    }
}

#[test]
fn coverage_inserts_the_block_after_the_summary_marker() {
    let coverage = Coverage::new();
    let observation = coverage.run(CoverageRun {
        coverage: Some("Covered: src/lib.rs"),
        comment: Some("<!-- ocr-summary -->\nSummary text"),
        comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
        ..CoverageRun::default()
    });

    let expected = format!(
        "<!-- ocr-summary -->\n<!-- ocr-coverage:start -->\n{}\nCovered: src/lib.rs\n<!-- ocr-coverage:end -->\nSummary text",
        verdict_line(HEAD_SHA, "complete")
    );

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.updated.as_deref(), Some(expected.as_str()));
}

#[test]
fn coverage_inserts_the_block_after_the_run_tag() {
    let coverage = Coverage::new();
    let observation = coverage.run(CoverageRun {
        coverage: Some("Covered: src/lib.rs"),
        comment: Some("<!-- ocr-summary -->\n<!-- ocr-summary-run: 123 -->\nSummary text"),
        comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
        ..CoverageRun::default()
    });

    let expected = format!(
        "<!-- ocr-summary -->\n<!-- ocr-summary-run: 123 -->\n<!-- ocr-coverage:start -->\n{}\nCovered: src/lib.rs\n<!-- ocr-coverage:end -->\nSummary text",
        verdict_line(HEAD_SHA, "complete")
    );

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.updated.as_deref(), Some(expected.as_str()));
}

#[test]
fn coverage_replaces_an_existing_block() {
    let coverage = Coverage::new();
    let observation = coverage.run(CoverageRun {
        coverage: Some("Covered: src/lib.rs"),
        comment: Some(
            "<!-- ocr-summary -->\n<!-- ocr-coverage:start -->\nold\n<!-- ocr-coverage:end -->\nSummary",
        ),
        comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
        ..CoverageRun::default()
    });

    let expected = format!(
        "<!-- ocr-summary -->\n<!-- ocr-coverage:start -->\n{}\nCovered: src/lib.rs\n<!-- ocr-coverage:end -->\nSummary",
        verdict_line(HEAD_SHA, "complete")
    );

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.updated.as_deref(), Some(expected.as_str()));
}

#[test]
fn coverage_replaces_the_whole_section_around_a_quoted_end_marker() {
    let coverage = Coverage::new();
    let fragment = "- `src/<!-- ocr-coverage:end -->.rs`: `unknown`, `no coverage record`";
    let section = format!(
        "<!-- ocr-coverage:start -->\n{}\n### Review coverage\n\n{fragment}\n<!-- ocr-coverage:end -->",
        verdict_line(OTHER_HEAD, "partial")
    );
    let findings = format!("Findings name {fragment}");
    let cases = [
        ("a marker in the section", "Summary text"),
        ("a marker below the section", findings.as_str()),
    ];

    for (name, after) in cases {
        let comment = format!("<!-- ocr-summary -->\n{section}\n{after}");
        let observation = coverage.run(CoverageRun {
            coverage: Some(&format!("### Review coverage\n\n{fragment}")),
            comment: Some(&comment),
            comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
            verdict: "partial",
            ..CoverageRun::default()
        });

        let expected = format!(
            "<!-- ocr-summary -->\n<!-- ocr-coverage:start -->\n{}\n### Review coverage\n\n{fragment}\n<!-- ocr-coverage:end -->\n{after}",
            verdict_line(HEAD_SHA, "partial")
        );

        assert_eq!(
            observation.updated.as_deref(),
            Some(expected.as_str()),
            "{name}"
        );
    }
}

#[test]
fn coverage_replaces_a_section_whose_marker_line_ends_with_whitespace() {
    let coverage = Coverage::new();
    let cases = [
        (
            "a CRLF body",
            "<!-- ocr-summary -->\r\n<!-- ocr-coverage:start -->\r\nold\r\n<!-- ocr-coverage:end -->\r\nSummary",
            "<!-- ocr-summary -->\r\n",
            "\r\nSummary",
        ),
        (
            "trailing whitespace after the end marker",
            "<!-- ocr-summary -->\n<!-- ocr-coverage:start -->\nold\n<!-- ocr-coverage:end -->  \nSummary",
            "<!-- ocr-summary -->\n",
            "  \nSummary",
        ),
        (
            "trailing whitespace before a CRLF ending",
            "<!-- ocr-summary -->\r\n<!-- ocr-coverage:start -->\r\nold\r\n<!-- ocr-coverage:end -->  \r\nSummary",
            "<!-- ocr-summary -->\r\n",
            "  \r\nSummary",
        ),
    ];

    for (name, comment, head, tail) in cases {
        let observation = coverage.run(CoverageRun {
            coverage: Some("Covered: src/lib.rs"),
            comment: Some(comment),
            comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
            ..CoverageRun::default()
        });

        let block = format!(
            "<!-- ocr-coverage:start -->\n{}\nCovered: src/lib.rs\n<!-- ocr-coverage:end -->",
            verdict_line(HEAD_SHA, "complete")
        );
        let expected = format!("{head}{block}{tail}");

        assert_eq!(observation.exit, 0, "{name}");
        assert_eq!(
            observation.updated.as_deref(),
            Some(expected.as_str()),
            "{name}"
        );
    }
}

#[test]
fn coverage_names_the_verdict_and_head_of_the_run() {
    let coverage = Coverage::new();
    let cases = [("partial", HEAD_SHA, "partial"), ("", OTHER_HEAD, "failed")];

    for (verdict, head, expected) in cases {
        let observation = coverage.run(CoverageRun {
            coverage: Some("Covered: src/lib.rs"),
            comment: Some("<!-- ocr-summary -->\nSummary text"),
            comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
            verdict,
            head,
            ..CoverageRun::default()
        });

        let updated = observation.updated.expect("the posted comment is updated");
        let line = verdict_line(head, expected);

        assert!(
            updated.contains(&format!("\n{line}\nCovered: src/lib.rs\n")),
            "{verdict:?}: {updated}"
        );
    }
}

#[test]
fn coverage_refuses_a_run_without_a_full_head_before_it_writes() {
    let coverage = Coverage::new();
    let (stderr, observation) = coverage.run_refused(CoverageRun {
        coverage: Some("Covered: src/lib.rs"),
        comment: Some("<!-- ocr-summary -->\nSummary text"),
        comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
        head: "",
        ..CoverageRun::default()
    });

    assert!(
        stderr.contains("HEAD_SHA is not a full commit SHA"),
        "{stderr}"
    );
    assert_eq!(
        observation.summary, None,
        "no job summary for a refused run"
    );
    assert_eq!(
        observation.updated, None,
        "no comment update for a refused run"
    );
    assert_eq!(
        observation.update, None,
        "no comment update for a refused run"
    );
}

#[test]
fn coverage_edits_the_comment_this_run_posted() {
    let coverage = Coverage::new();
    let observation = coverage.run(CoverageRun {
        coverage: Some("Covered: src/lib.rs"),
        comment: Some("<!-- ocr-summary -->\nSummary text"),
        comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
        ..CoverageRun::default()
    });

    assert_eq!(observation.get.as_deref(), Some("42\n"));
    assert_eq!(observation.update.as_deref(), Some("42\n"));
    assert!(
        observation
            .updated
            .expect("the posted comment is updated")
            .contains("Covered: src/lib.rs")
    );
}

#[test]
fn coverage_uses_the_resumed_post_url() {
    // One post reports one summary comment, so the coverage section of a
    // resumed run edits the comment that post reported.
    let coverage = Coverage::new();
    let observation = coverage.run(CoverageRun {
        coverage: Some("Covered: src/lib.rs"),
        comment: Some("<!-- ocr-summary -->\nSummary text"),
        comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-43"),
        ..CoverageRun::default()
    });

    assert_eq!(observation.get.as_deref(), Some("43\n"));
    assert_eq!(observation.update.as_deref(), Some("43\n"));
}

#[test]
fn coverage_ignores_the_first_comment_for_an_unposted_resume() {
    let coverage = step_text(OCR_REVIEW, COVERAGE_STEP);

    assert_eq!(
        coverage.matches("summary_comment_url").count(),
        1,
        "the coverage section names one comment:\n{coverage}"
    );
    assert!(
        coverage.contains("COMMENT_URL: ${{ steps.post.outputs.summary_comment_url }}"),
        "the coverage section names the comment this run posted:\n{coverage}"
    );
    assert!(
        !OCR_REVIEW.contains("coverage_outside_comment"),
        "no step treats a classified result as outside the comment"
    );
}

#[test]
fn classifier_keeps_an_unposted_resume_out_of_the_comment() {
    let classifier = Classifier::new();
    let rejected = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resumed: 1,
        ..Run::default()
    });
    let unusable = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        resume_unusable: true,
        ..Run::default()
    });
    let posted = classifier.run(Run {
        first: 2,
        result: Some(SESSION_RESULT),
        ..Run::default()
    });

    assert!(
        rejected.unposted_coverage.is_some(),
        "the coverage command rejected the resumed result, so it goes only to the job summary"
    );
    assert_eq!(
        unusable.unposted_coverage, None,
        "an unusable resume writes no coverage of its own"
    );
    assert_eq!(
        posted.unposted_coverage, None,
        "a posted resume needs no unposted section"
    );
    assert_eq!(unusable.unposted_coverage_verdict(), None);
    assert_eq!(posted.unposted_coverage_verdict(), None);
}

#[test]
fn coverage_inserts_the_posted_section_and_keeps_the_unposted_one_in_the_job_summary() {
    let coverage = Coverage::new();
    let observation = coverage.run(CoverageRun {
        coverage: Some("first coverage"),
        unposted: Some("resume coverage"),
        comment: Some("<!-- ocr-summary -->\nSummary text"),
        comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
        verdict: "partial",
        unposted_verdict: "failed",
        ..CoverageRun::default()
    });

    let updated = observation.updated.expect("the posted comment is updated");
    assert!(
        updated.contains(&verdict_line(HEAD_SHA, "partial")),
        "{updated}"
    );
    assert!(updated.contains("first coverage"), "{updated}");
    assert!(!updated.contains("resume coverage"), "{updated}");
    assert!(!updated.contains("Unposted resume"), "{updated}");

    let summary = observation
        .summary
        .expect("both sections go to the job summary");
    let posted_at = summary
        .find("first coverage")
        .expect("the posted section is in the summary");
    let unposted_at = summary
        .find("### Unposted resume")
        .expect("the unposted section is labelled");
    assert!(posted_at < unposted_at, "{summary}");
    assert!(
        summary.contains("The coverage command classified it as failed."),
        "{summary}"
    );
    assert!(summary.contains("resume coverage"), "{summary}");
    assert!(
        !summary.contains("stomme-ocr-coverage-verdict"),
        "{summary}"
    );
}

#[test]
fn coverage_writes_the_unposted_section_without_a_comment() {
    let coverage = Coverage::new();
    let cases = [
        (
            "a partial resume",
            "partial",
            "The coverage command classified it as partial.",
        ),
        (
            "an empty verdict",
            "",
            "The coverage command classified it as failed.",
        ),
    ];

    for (name, verdict, sentence) in cases {
        let observation = coverage.run(CoverageRun {
            coverage: Some("first coverage"),
            unposted: Some("resume coverage"),
            unposted_verdict: verdict,
            ..CoverageRun::default()
        });

        let summary = observation
            .summary
            .expect("both sections go to the job summary");
        assert!(summary.contains("first coverage"), "{name}: {summary}");
        assert!(summary.contains("### Unposted resume"), "{name}: {summary}");
        assert!(summary.contains("resume coverage"), "{name}: {summary}");
        assert!(summary.contains(sentence), "{name}: {summary}");
        assert_eq!(observation.get, None, "{name}");
        assert_eq!(observation.update, None, "{name}");
        assert!(
            observation.info.contains(
                "This run posted no summary comment; the coverage section is only in the job summary."
            ),
            "{name}: {}",
            observation.info
        );
    }
}

#[test]
fn coverage_leaves_the_comment_alone_without_a_url() {
    let coverage = Coverage::new();
    let observation = coverage.run(CoverageRun {
        coverage: Some("Covered: src/lib.rs"),
        comment: Some("<!-- ocr-summary -->\nSummary text"),
        ..CoverageRun::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.updated, None);
    assert_eq!(observation.get, None);
    assert_eq!(observation.update, None);
    assert!(
        observation
            .summary
            .expect("the coverage goes to the job summary")
            .contains("Covered: src/lib.rs")
    );
    assert!(observation.info.contains(
        "This run posted no summary comment; the coverage section is only in the job summary."
    ));
}

#[test]
fn coverage_leaves_the_comment_alone_without_coverage() {
    let coverage = Coverage::new();
    let comment = Some("<!-- ocr-summary -->\nSummary text");
    let url = Some("https://github.com/owner/repository/pull/7#issuecomment-42");
    let missing = coverage.run(CoverageRun {
        comment,
        comment_url: url,
        ..CoverageRun::default()
    });

    assert_eq!(missing.updated, None);
    assert_eq!(missing.get, None);
    assert!(
        missing
            .info
            .contains("No coverage file; leaving the summary comment alone.")
    );

    let empty = coverage.run(CoverageRun {
        coverage: Some("  \n"),
        comment,
        comment_url: url,
        ..CoverageRun::default()
    });

    assert_eq!(empty.updated, None);
    assert_eq!(empty.get, None);
    assert!(
        empty
            .info
            .contains("The coverage file is empty; leaving the summary comment alone.")
    );
}

#[test]
fn coverage_warns_when_the_summary_has_no_marker() {
    let coverage = Coverage::new();
    let observation = coverage.run(CoverageRun {
        coverage: Some("Covered: src/lib.rs"),
        comment: Some("No marker here"),
        comment_url: Some("https://github.com/owner/repository/pull/7#issuecomment-42"),
        ..CoverageRun::default()
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(observation.updated, None);
    assert!(
        observation
            .warnings
            .contains("The summary comment has no marker; not inserting the coverage section.")
    );
}

struct Post {
    folder: TempDir,
    workspace: PathBuf,
}

struct PostObservation {
    exit: i32,
    recorded: Option<serde_json::Value>,
    summary: Option<String>,
}

#[derive(Clone, Copy)]
struct PostRun<'a> {
    result: &'a str,
    stderr: &'a str,
}

impl Default for PostRun<'_> {
    fn default() -> Self {
        Self {
            result: "/tmp/ocr-result.json",
            stderr: "/tmp/ocr-stderr.log",
        }
    }
}

impl Post {
    fn new() -> Self {
        let folder = temporary_directory();
        let workspace = folder.path().join("workspace");
        write_posting_helper(&workspace, POSTING_HELPER_RECORD);
        write_github_script(folder.path(), POST_STEP);

        Post { folder, workspace }
    }

    fn run(&self, run: PostRun<'_>) -> PostObservation {
        let root = self.folder.path();
        let record = root.join("record.json");
        let summary = root.join("summary.md");
        remove_stale(&record).expect("remove the stale record");
        remove_stale(&summary).expect("remove the stale summary");

        let environment = [
            ("GITHUB_WORKSPACE", self.workspace.display().to_string()),
            ("PINNED_HELPER", posting_helper_path().display().to_string()),
            ("RECORD_LOG", record.display().to_string()),
            ("SUMMARY_LOG", summary.display().to_string()),
            ("PR_NUMBER", "7".to_string()),
            ("OCR_STICKY_SUMMARY", "true".to_string()),
            ("OCR_INCREMENTAL", "true".to_string()),
            ("OCR_APP_SLUG", "github-actions".to_string()),
            ("RESOLVE_OUTDATED", "true".to_string()),
            ("BASE_REF", "main".to_string()),
            ("MERGE_BASE", MERGE_BASE.to_string()),
            ("RESULT_PATH", run.result.to_string()),
            ("STDERR_PATH", run.stderr.to_string()),
        ];
        let completed = run_github_script(root, &environment);

        assert!(
            completed.status.success(),
            "{}",
            String::from_utf8_lossy(&completed.stderr)
        );

        PostObservation {
            exit: completed.status.code().expect("the script exits normally"),
            recorded: read(&record)
                .map(|text| serde_json::from_str(&text).expect("the helper records JSON")),
            summary: read(&summary),
        }
    }

    /// Posts `result` and returns the result file the helper was given, parsed.
    fn post_result(&self, result: &str) -> (serde_json::Value, PostObservation) {
        let path = self.folder.path().join("ocr-result.json");
        fs::write(&path, result).expect("write the result");
        let observation = self.run(PostRun {
            result: path.to_str().expect("the temporary path is UTF-8"),
            ..PostRun::default()
        });
        let recorded = observation
            .recorded
            .as_ref()
            .expect("the helper records its options");
        let posted = recorded["resultPath"]
            .as_str()
            .expect("the helper gets a result path");
        let posted = read(Path::new(posted)).expect("the posted result exists");

        (
            serde_json::from_str(&posted).expect("the posted result is JSON"),
            observation,
        )
    }
}

const SEVERITY_RESULT: &str = r#"{
  "session_id": "session-1",
  "message": "Found 6 issues.",
  "comments": [
    {"path": "a.rs", "start_line": 1, "end_line": 1, "content": "critical", "severity": "critical"},
    {"path": "a.rs", "start_line": 2, "end_line": 2, "content": "high", "severity": "high"},
    {"path": "a.rs", "start_line": 3, "end_line": 3, "content": "medium", "severity": "medium"},
    {"path": "a.rs", "start_line": 4, "end_line": 4, "content": "low", "severity": "low"},
    {"path": "a.rs", "start_line": 5, "end_line": 5, "content": "shouted low", "severity": " LOW "},
    {"path": "a.rs", "start_line": 6, "end_line": 6, "content": "no severity"}
  ]
}"#;

const ALL_LOW_RESULT: &str = r#"{
  "message": "Found 2 issues.",
  "comments": [
    {"path": "a.rs", "start_line": 1, "end_line": 1, "content": "one", "severity": "low"},
    {"path": "a.rs", "start_line": 2, "end_line": 2, "content": "two", "severity": "low"}
  ]
}"#;

fn posted_contents(posted: &serde_json::Value) -> Vec<&str> {
    posted["comments"]
        .as_array()
        .expect("the posted result has comments")
        .iter()
        .map(|comment| comment["content"].as_str().expect("a comment has content"))
        .collect()
}

#[test]
fn post_drops_low_findings_before_the_helper_reads_them() {
    let (posted, _) = Post::new().post_result(SEVERITY_RESULT);

    assert_eq!(
        posted_contents(&posted),
        ["critical", "high", "medium", "no severity"],
        "a low finding never reaches the pull request, and a finding without a severity stays"
    );
    assert_eq!(posted["session_id"], "session-1");
}

#[test]
fn post_says_nothing_remains_when_every_finding_was_low() {
    let (posted, _) = Post::new().post_result(ALL_LOW_RESULT);

    assert_eq!(posted["comments"], serde_json::json!([]));
    assert_eq!(
        posted["message"], "No medium-or-higher findings.",
        "the original message counts the dropped findings"
    );
}

#[test]
fn post_keeps_the_message_when_no_finding_was_dropped() {
    let (posted, _) = Post::new().post_result(r#"{"message": "Looks good."}"#);

    assert_eq!(posted["message"], "Looks good.");
}

#[test]
fn post_reports_the_dropped_count_only_in_the_job_summary() {
    let (posted, observation) = Post::new().post_result(SEVERITY_RESULT);

    let summary = observation
        .summary
        .expect("the post writes the job summary");
    assert!(
        summary.contains("Dropped 2 low findings"),
        "the job summary counts the dropped findings:\n{summary}"
    );
    assert!(
        !posted.to_string().contains("Dropped"),
        "the pull request never learns about the dropped findings"
    );
}

#[test]
fn post_leaves_the_uploaded_result_unfiltered() {
    let post = Post::new();
    let (posted, _) = post.post_result(SEVERITY_RESULT);
    let uploaded = read(&post.folder.path().join("ocr-result.json"))
        .expect("the post leaves the uploaded result on disk");
    let uploaded: serde_json::Value =
        serde_json::from_str(&uploaded).expect("the uploaded result is JSON");

    assert_eq!(posted_contents(&posted).len(), 4);
    assert_eq!(
        posted_contents(&uploaded).len(),
        6,
        "the uploaded result keeps the low findings the post dropped"
    );
}

#[test]
fn post_passes_a_result_of_an_unknown_shape_through_unchanged() {
    for result in [
        r#"{"comments": {"path": "a.rs", "severity": "low"}}"#,
        r#"{"comments": "none"}"#,
        r#"[{"path": "a.rs", "severity": "low"}]"#,
    ] {
        let post = Post::new();
        let path = post.folder.path().join("ocr-result.json");
        fs::write(&path, result).expect("write the result");
        let observation = post.run(PostRun {
            result: path.to_str().expect("the temporary path is UTF-8"),
            ..PostRun::default()
        });

        assert_eq!(
            observation
                .recorded
                .expect("the helper records its options")["resultPath"],
            path.to_str().expect("the temporary path is UTF-8"),
            "the helper reports a result it cannot read itself: {result}"
        );
    }
}

#[test]
fn workflow_uploads_the_resumed_result_after_the_resume() {
    let upload = step_text(OCR_REVIEW, UPLOAD_STEP);
    let order = |step: &str| {
        OCR_REVIEW
            .lines()
            .position(|line| line == format!("      - name: {step}"))
            .expect("the workflow has the step")
    };

    assert_eq!(
        step_guard(&upload),
        "always() && steps.decision.outputs.review == 'true'"
    );
    for file in [
        "/tmp/ocr-result.json",
        "/tmp/ocr-stderr.log",
        "/tmp/ocr-resume.json",
        "/tmp/ocr-resume.err",
    ] {
        assert!(
            upload.contains(&format!("            {file}\n")),
            "the upload keeps {file}:\n{upload}"
        );
    }
    assert!(
        order(CLASSIFY_STEP) < order(UPLOAD_STEP),
        "the upload runs after the resume, so it holds the resumed result"
    );
}

#[test]
fn post_passes_an_unreadable_result_through_unchanged() {
    let post = Post::new();
    let path = post.folder.path().join("ocr-result.json");
    fs::write(&path, "not json").expect("write the result");
    let observation = post.run(PostRun {
        result: path.to_str().expect("the temporary path is UTF-8"),
        ..PostRun::default()
    });

    assert_eq!(
        observation
            .recorded
            .expect("the helper records its options")["resultPath"],
        path.to_str().expect("the temporary path is UTF-8"),
        "the helper reports an unreadable result itself"
    );
}

#[test]
fn post_passes_the_posting_helper_its_options() {
    let post = Post::new();
    let observation = post.run(PostRun::default());
    let recorded = observation
        .recorded
        .expect("the helper records its options");

    assert_eq!(observation.exit, 0);
    assert_eq!(recorded["resultPath"], "/tmp/ocr-result.json");
    assert_eq!(recorded["stderrPath"], "/tmp/ocr-stderr.log");
    assert_eq!(recorded["prNumber"], 7);
    assert_eq!(recorded["stickySummary"], true);
    assert_eq!(
        recorded.get("routeSeverityBelow"),
        None,
        "every finding the post keeps goes inline, so nothing is routed by severity"
    );
}

#[test]
fn the_two_posts_share_one_script() {
    assert_eq!(
        OCR_REVIEW.matches("runPostReviewComments({").count(),
        1,
        "one script posts the first result and the resumed result"
    );

    let post = step_text(OCR_REVIEW, POST_STEP);

    assert!(
        post.contains("post_resumed == 'true' && '/tmp/ocr-resume.json'"),
        "the one script reads the resumed result when the resume posted it:\n{post}"
    );
}

#[test]
fn resumed_post_passes_the_posting_helper_its_options() {
    let post = Post::new();
    let observation = post.run(PostRun {
        result: "/tmp/ocr-resume.json",
        stderr: "/tmp/ocr-resume.err",
    });

    assert_eq!(observation.exit, 0);
    assert_eq!(
        observation.recorded,
        Some(serde_json::json!({
            "github": "object",
            "context": "object",
            "core": "object",
            "fs": "object",
            "prNumber": 7,
            "resultPath": "/tmp/ocr-resume.json",
            "stderrPath": "/tmp/ocr-resume.err",
            "stickySummary": true,
            "incremental": true,
            "resolveOutdated": "true",
            "appSlug": "github-actions",
        }))
    );
}

struct RuleFilesObservation {
    exit: i32,
    failure: String,
}

fn check_rule_files(rule: &str, texts: &[(&str, &str)]) -> RuleFilesObservation {
    let folder = temporary_directory();
    let root = folder.path();
    let workspace = root.join("workspace");
    let failed_file = root.join("failed.txt");

    write_github_script(root, RULE_FILES_STEP);
    fs::create_dir_all(workspace.join("docs/stomme")).expect("create the rule folder");
    fs::write(workspace.join("docs/stomme/ocr-rules.json"), rule).expect("write the rule file");

    for (path, text) in texts {
        let path = workspace.join(path);

        fs::create_dir_all(path.parent().expect("a rule text has a folder"))
            .expect("create the rule text folder");
        fs::write(path, text).expect("write the rule text");
    }

    let environment = [
        ("GITHUB_WORKSPACE", workspace.display().to_string()),
        ("FAILED_LOG", failed_file.display().to_string()),
        ("INFO_LOG", root.join("info.txt").display().to_string()),
        (
            "WARNING_LOG",
            root.join("warning.txt").display().to_string(),
        ),
        ("OCR_RULE", "docs/stomme/ocr-rules.json".to_string()),
    ];
    let completed = run_github_script(root, &environment);

    RuleFilesObservation {
        exit: completed
            .status
            .code()
            .expect("the rule file script exits normally"),
        failure: read(&failed_file).unwrap_or_default(),
    }
}

const RULE_TEXT_RULES: &str = r#"{"rules":[
    {"path":"packages/**","rule":"ocr-rules/packages.md","merge_system_rule":true},
    {"path":"**/*.rs","rule":"ocr-rules/rust.md","merge_system_rule":true}
]}"#;

#[test]
fn rule_files_pass_when_every_rule_text_exists() {
    let observation = check_rule_files(
        RULE_TEXT_RULES,
        &[
            ("docs/stomme/ocr-rules/packages.md", "Packages.\n"),
            ("docs/stomme/ocr-rules/rust.md", "Rust.\n"),
        ],
    );

    assert_eq!(observation.exit, 0, "{}", observation.failure);
    assert_eq!(observation.failure, "");
}

#[test]
fn rule_files_fail_for_a_missing_rule_text() {
    let observation = check_rule_files(
        RULE_TEXT_RULES,
        &[("docs/stomme/ocr-rules/rust.md", "Rust.\n")],
    );

    assert_eq!(observation.exit, 1);
    assert!(
        observation.failure.contains("ocr-rules/packages.md"),
        "{}",
        observation.failure
    );
    assert!(
        !observation.failure.contains("rust.md"),
        "{}",
        observation.failure
    );
}

#[test]
fn rule_files_fail_for_a_rule_text_folder() {
    let observation = check_rule_files(
        r#"{"rules":[{"path":"**/*.rs","rule":"ocr-rules/rust.md"}]}"#,
        &[("docs/stomme/ocr-rules/rust.md/keep", "")],
    );

    assert_eq!(observation.exit, 1);
    assert!(
        observation.failure.contains("ocr-rules/rust.md"),
        "{}",
        observation.failure
    );
}

#[test]
fn rule_files_pass_an_inline_rule() {
    let observation = check_rule_files(
        r#"{"rules":[{"path":"**/*.rs","rule":"Keep modules small."}]}"#,
        &[],
    );

    assert_eq!(observation.exit, 0, "{}", observation.failure);
}

#[test]
fn rule_files_pass_an_inline_rule_that_mentions_a_markdown_file() {
    let observation = check_rule_files(
        r#"{"rules":[{"path":"**/*.rs","rule":"Read docs/foo.md"}]}"#,
        &[],
    );

    assert_eq!(observation.exit, 0, "{}", observation.failure);
}

#[test]
fn rule_files_fail_for_every_missing_file_ocr_reads() {
    let observation = check_rule_files(
        r#"{"rules":[
            {"path":"a/**","rule":"ocr-rules/a.MD"},
            {"path":"b/**","rule":"ocr-rules/b.txt"},
            {"path":"c/**","rule":"ocr-rules/c.markdown"}
        ]}"#,
        &[],
    );

    assert_eq!(observation.exit, 1);

    for file in ["ocr-rules/a.MD", "ocr-rules/b.txt", "ocr-rules/c.markdown"] {
        assert!(
            observation.failure.contains(file),
            "{file}: {}",
            observation.failure
        );
    }
}

#[test]
fn workflow_checks_the_completion_label_before_installing_tools() {
    let gate = OCR_REVIEW.find("      - name: Decide whether to review");
    let token = OCR_REVIEW.find("      - name: Check the model token");

    assert!(matches!((gate, token), (Some(gate), Some(token)) if gate < token));

    for step in [
        "Check the model token",
        "Install stomme from the project pin",
        "Install the pinned OpenCodeReview",
        REVIEW_STEP,
        CLASSIFY_STEP,
    ] {
        let step = step_text(OCR_REVIEW, step);
        assert_eq!(step_guard(&step), "steps.decision.outputs.review == 'true'");
    }

    assert!(OCR_REVIEW.contains("cancel-in-progress: false"));
    let mark = step_text(OCR_REVIEW, "Mark the pull request reviewed");
    assert_eq!(
        step_guard(&mark),
        "inputs.pull-request == '' && steps.outcome.outputs.coverage_verdict == 'complete' && steps.post.outcome == 'success' && steps.post.outputs.summary_comment_url != ''"
    );
}

#[test]
fn review_decision_uses_live_labels_and_rejects_stale_reruns() {
    let folder = temporary_directory();
    let script = step_block(OCR_REVIEW, "Decide whether to review", "script");
    let fake = r#"
context.payload.pull_request.head = { sha: 'event-head' };
context.payload.pull_request.labels = [];
github.rest.pulls = {
  get: async () => ({ data: {
    head: { sha: process.env.LIVE_HEAD },
    labels: process.env.REVIEWED === 'true' ? [{ name: 'ocr-reviewed' }] : [],
  } }),
};
"#;
    let runner = github_script_runner(&format!("{fake}\n{script}"));
    fs::write(folder.path().join("runner.js"), runner).expect("write the runner");

    for (attempt, reviewed, live_head, expected) in [
        ("1", "false", "event-head", Some("true")),
        ("1", "true", "event-head", None),
        ("2", "true", "event-head", Some("true")),
        ("2", "true", "new-head", None),
        ("2", "false", "new-head", None),
    ] {
        let output = folder.path().join("output");
        let summary = folder.path().join("summary");
        remove_stale(&output).expect("clear the decision output");
        let environment = [
            ("GITHUB_RUN_ATTEMPT", attempt.to_string()),
            ("LIVE_HEAD", live_head.to_string()),
            ("REVIEWED", reviewed.to_string()),
            ("OCR_REVIEWED_LABEL", "ocr-reviewed".to_string()),
            ("GITHUB_OUTPUT", output.display().to_string()),
            ("SUMMARY_LOG", summary.display().to_string()),
        ];
        let result = run_github_script(folder.path(), &environment);

        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        let decision = read(&output).unwrap_or_default();
        assert_eq!(
            last_output(&decision, "review").as_deref(),
            expected,
            "{attempt} {reviewed} {live_head}"
        );
    }
}

#[test]
fn targeted_review_runs_after_a_full_review_and_selects_the_requested_range() {
    let folder = temporary_directory();
    let script = step_block(OCR_REVIEW, "Decide whether to review", "script");
    let fake = r#"
context.payload.pull_request.head = { sha: process.env.LIVE_HEAD };
github.rest.pulls = {
  get: async () => ({ data: {
    number: 7,
    state: 'open',
    head: { sha: process.env.LIVE_HEAD, repo: { full_name: 'owner/repository' } },
    base: { ref: 'main', repo: { full_name: 'owner/repository' } },
    labels: [{ name: 'ocr-reviewed' }],
  } }),
};
"#;
    let runner = github_script_runner(&format!("{fake}\n{script}"));
    fs::write(folder.path().join("runner.js"), runner).expect("write the runner");

    let output = folder.path().join("output");
    let summary = folder.path().join("summary");
    let commits = format!("{MERGE_BASE}..{OTHER_HEAD}").to_uppercase();
    let environment = [
        ("TARGET_PR", "7".to_string()),
        ("TARGET_COMMITS", commits),
        ("LIVE_HEAD", HEAD_SHA.to_string()),
        ("OCR_REVIEWED_LABEL", "ocr-reviewed".to_string()),
        ("GITHUB_RUN_ATTEMPT", "1".to_string()),
        ("GITHUB_OUTPUT", output.display().to_string()),
        ("SUMMARY_LOG", summary.display().to_string()),
    ];
    let result = run_github_script(folder.path(), &environment);

    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let decision = read(&output).unwrap_or_default();
    assert_eq!(last_output(&decision, "review").as_deref(), Some("true"));
    assert_eq!(last_output(&decision, "from").as_deref(), Some(MERGE_BASE));
    assert_eq!(last_output(&decision, "to").as_deref(), Some(OTHER_HEAD));
}

fn select_targeted_range(folder: &Path, environment: &Path, request: &str) -> Output {
    let script = step_block(OCR_REVIEW, "Select the targeted range", "run");
    let harness = format!(
        r#"
        git init -q
        git config user.name Tester
        git config user.email test@example.com
        git commit -qm base --allow-empty
        export MERGE_BASE=$(git rev-parse HEAD)
        export BASE_REF=main
        git update-ref refs/remotes/origin/main "$MERGE_BASE"
        git commit -qm parent --allow-empty
        parent=$(git rev-parse HEAD)
        git commit -qm target --allow-empty
        target=$(git rev-parse HEAD)
        git commit -qm head --allow-empty
        export HEAD_SHA=$(git rev-parse HEAD)
        git checkout -q --detach "$MERGE_BASE"
        git commit -qm other --allow-empty
        other=$(git rev-parse HEAD)
        {request}
        {script}
        printf '%s\n' "$expected_from" "$expected_to"
        "#
    );
    let mut command = Command::new("/bin/bash");
    command
        .args(["-ec", &harness])
        .current_dir(folder)
        .env("GITHUB_ENV", environment);
    crate::git_isolation::isolate_git(&mut command);
    command.output().expect("run the range selection")
}

#[test]
fn targeted_review_uses_the_parent_of_a_requested_commit() {
    let folder = temporary_directory();
    let environment = folder.path().join("environment");
    let request = r#"
        export TARGET_FROM= TARGET_TO="$target"
        expected_from="REVIEW_FROM=$parent"
        expected_to="REVIEW_TO=$target"
    "#;
    let result = select_targeted_range(folder.path(), &environment, request);

    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let expected = String::from_utf8(result.stdout).expect("Git prints UTF-8 SHAs");
    let selected = read(&environment).expect("the workflow exports the selected range");
    assert_eq!(selected, expected);
}

#[test]
fn targeted_review_keeps_the_explicit_range_start() {
    let folder = temporary_directory();
    let environment = folder.path().join("environment");
    let request = r#"
        export TARGET_FROM="$MERGE_BASE" TARGET_TO="$target"
        expected_from="REVIEW_FROM=$MERGE_BASE"
        expected_to="REVIEW_TO=$target"
    "#;
    let result = select_targeted_range(folder.path(), &environment, request);

    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let expected = String::from_utf8(result.stdout).expect("Git prints UTF-8 SHAs");
    let selected = read(&environment).expect("the workflow exports the selected range");
    assert_eq!(selected, expected);
}

#[test]
fn targeted_review_rejects_a_commit_outside_the_pull_request_history() {
    let folder = temporary_directory();
    let environment = folder.path().join("environment");
    let request = r#"export TARGET_FROM= TARGET_TO="$other""#;
    let result = select_targeted_range(folder.path(), &environment, request);
    let output = String::from_utf8_lossy(&result.stdout);

    assert_eq!(result.status.code(), Some(1));
    assert!(
        output.contains("The target commit is outside the current pull request history."),
        "{output}"
    );
    assert!(!environment.exists());
}

fn run_targeted_post(post: &Post, findings: &str, live_base: &str) -> Output {
    let root = post.folder.path();
    let post_script = step_block(OCR_REVIEW, POST_STEP, "script");
    let fake = r#"
github.rest.pulls = { get: async () => ({ data: { base: { ref: process.env.LIVE_BASE } } }) };
github.rest.issues.createComment = async ({ issue_number, body }) => {
  nodeFs.writeFileSync(process.env.CREATED, JSON.stringify({ issue_number, body }));
};
"#;
    let runner = github_script_runner(&format!("{fake}\n{post_script}"));
    fs::write(root.join("runner.js"), runner).expect("write the runner");
    let input = root.join("input.json");
    fs::write(&input, findings).expect("write review findings");
    let created = root.join("created.json");
    let recorded = root.join("recorded.json");
    let environment = [
        ("GITHUB_WORKSPACE", post.workspace.display().to_string()),
        ("PINNED_HELPER", posting_helper_path().display().to_string()),
        ("SUMMARY_LOG", root.join("summary").display().to_string()),
        ("RESULT_PATH", input.display().to_string()),
        ("CREATED", created.display().to_string()),
        ("RECORD_LOG", recorded.display().to_string()),
        ("PR_NUMBER", "11".to_string()),
        ("BASE_REF", "main".to_string()),
        ("LIVE_BASE", live_base.to_string()),
        ("GITHUB_SERVER_URL", "https://github.com".to_string()),
        ("GITHUB_REPOSITORY", "owner/repository".to_string()),
        ("GITHUB_RUN_ID", "102".to_string()),
        ("REVIEW_FROM", MERGE_BASE.to_string()),
        ("REVIEW_TO", OTHER_HEAD.to_string()),
        ("COVERAGE_VERDICT", "complete".to_string()),
    ];
    run_github_script(root, &environment)
}

fn targeted_comment(post: &Post, findings: &str) -> serde_json::Value {
    let result = run_targeted_post(post, findings, "main");

    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let created = post.folder.path().join("created.json");
    let created = read(&created).expect("a separate comment was posted");
    serde_json::from_str(&created).expect("recorded comment JSON")
}

#[test]
fn targeted_review_posts_a_separate_summary_without_low_findings() {
    let post = Post::new();
    let mut findings: serde_json::Value =
        serde_json::from_str(SEVERITY_RESULT).expect("parse the review result");
    findings["comments"][2]["content"] = serde_json::json!("medium: quoted <!-- ocr-summary -->");
    let comment = targeted_comment(&post, &findings.to_string());
    let body = comment["body"].as_str().expect("posted comment text");
    assert_eq!(comment["issue_number"], 11);
    assert!(body.contains(MERGE_BASE), "{body}");
    assert!(body.contains(OTHER_HEAD), "{body}");
    assert!(body.contains("medium"), "{body}");
    assert!(
        body.contains("https://github.com/owner/repository/actions/runs/102"),
        "{body}"
    );
    assert!(!body.contains("shouted low"), "{body}");
    assert!(!body.contains("<!-- ocr-summary -->"), "{body}");
    assert!(
        !post.folder.path().join("recorded.json").exists(),
        "the full review posting helper was not called"
    );
}

#[test]
fn targeted_review_preserves_the_base_of_a_commit_before_a_base_branch_merge() {
    let folder = temporary_directory();
    let environment = folder.path().join("environment");
    let request = r#"
        git checkout -q --detach "$HEAD_SHA"
        git merge -q --no-ff -m sync "$other"
        git update-ref refs/remotes/origin/main "$other"
        export HEAD_SHA=$(git rev-parse HEAD)
        export TARGET_FROM= TARGET_TO="$target"
        expected_from="REVIEW_FROM=$parent"
        expected_to="REVIEW_TO=$target"
    "#;
    let result = select_targeted_range(folder.path(), &environment, request);

    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stdout)
    );
    let expected = String::from_utf8(result.stdout).expect("Git prints UTF-8 SHAs");
    let selected = read(&environment).expect("the workflow exports the selected range");
    assert_eq!(selected, expected);
}

#[test]
fn targeted_review_rejects_an_annotated_tag_object() {
    let folder = temporary_directory();
    let environment = folder.path().join("environment");
    let request = r#"
        git tag -a -m annotated annotated "$target"
        export TARGET_FROM="$MERGE_BASE"
        export TARGET_TO=$(git rev-parse annotated)
    "#;
    let result = select_targeted_range(folder.path(), &environment, request);
    let output = String::from_utf8_lossy(&result.stdout);

    assert_eq!(result.status.code(), Some(1));
    assert!(
        output.contains("The target SHA must identify a commit object."),
        "{output}"
    );
    assert!(!environment.exists());
}

#[test]
fn targeted_caller_grants_the_permissions_requested_by_the_review_job() {
    let caller = include_str!("../../.github/workflows/ocr-targeted.yml");
    let permissions = "    permissions:\n      contents: read\n      pull-requests: write";
    assert!(caller.contains(permissions));
    assert!(!OCR_REVIEW.contains("    permissions:"));
}

#[test]
fn targeted_requests_use_an_independent_concurrency_group_for_each_run() {
    assert!(OCR_REVIEW.contains("format('ocr-targeted-{0}', github.run_id)"));
}

#[test]
fn targeted_review_says_when_ocr_skipped_the_range() {
    let result = include_str!("../../crates/stomme-cli/tests/fixtures/ocr-results/skipped.json");
    let comment = targeted_comment(&Post::new(), result);
    let body = comment["body"].as_str().expect("posted comment text");

    assert!(
        body.contains("Review skipped: no items were selected."),
        "{body}"
    );
    assert!(!body.contains("Coverage: complete"), "{body}");
}

#[test]
fn targeted_review_shows_warned_files() {
    let result = r#"{"comments":[],"warnings":[{"file":"src/lib.rs","message":"reached the maximum tool-request rounds","type":"review_limit_reached"}]}"#;
    let comment = targeted_comment(&Post::new(), result);
    let body = comment["body"].as_str().expect("posted comment text");

    assert!(body.contains("src/lib.rs"), "{body}");
    assert!(
        body.contains("reached the maximum tool-request rounds"),
        "{body}"
    );
}

#[test]
fn targeted_review_displays_file_findings_without_a_line_number() {
    let result = r#"{"comments":[{"path":"src/lib.rs","start_line":0,"end_line":0,"content":"file-level issue"}]}"#;
    let comment = targeted_comment(&Post::new(), result);
    let body = comment["body"].as_str().expect("posted comment text");

    assert!(body.contains("#### `src/lib.rs`"), "{body}");
    assert!(body.contains("file-level issue"), "{body}");
}

#[test]
fn targeted_review_does_not_post_after_a_retarget() {
    let post = Post::new();
    let result = run_targeted_post(&post, SEVERITY_RESULT, "release");
    let error = String::from_utf8_lossy(&result.stderr);

    assert!(!result.status.success());
    assert!(
        error.contains("The pull request base branch changed"),
        "{error}"
    );
    assert!(!post.folder.path().join("created.json").exists());
}

#[test]
fn targeted_review_posts_a_classified_partial_result_after_ocr_exits_nonzero() {
    let post = step_text(OCR_REVIEW, POST_STEP);
    let guard = step_guard(&post);

    assert!(
        guard.contains(
            "inputs.pull-request != '' && steps.outcome.outputs.coverage_verdict == 'partial'"
        ),
        "{guard}"
    );
}

#[test]
fn targeted_single_commit_review_keeps_the_first_parent_of_a_base_merge() {
    let folder = temporary_directory();
    let environment = folder.path().join("environment");
    let request = r#"
        git checkout -q --detach "$HEAD_SHA"
        first_parent="$HEAD_SHA"
        git merge -q --no-ff -m sync "$other"
        git update-ref refs/remotes/origin/main "$other"
        export HEAD_SHA=$(git rev-parse HEAD)
        export TARGET_FROM= TARGET_TO="$HEAD_SHA"
        expected_from="REVIEW_FROM=$first_parent"
        expected_to="REVIEW_TO=$TARGET_TO"
    "#;
    let result = select_targeted_range(folder.path(), &environment, request);

    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stdout)
    );
    let expected = String::from_utf8(result.stdout).expect("Git prints UTF-8 SHAs");
    let selected = read(&environment).expect("the workflow exports the selected range");
    assert_eq!(selected, expected);
}

#[test]
fn targeted_explicit_range_rejects_an_ambiguous_merge_base() {
    let folder = temporary_directory();
    let environment = folder.path().join("environment");
    let request = r#"
        tree=$(git rev-parse "$MERGE_BASE^{tree}")
        feature_merge=$(git commit-tree "$tree" -p "$parent" -p "$other" -m feature)
        base_merge=$(git commit-tree "$tree" -p "$other" -p "$parent" -m upstream)
        git update-ref refs/remotes/origin/main "$base_merge"
        export HEAD_SHA="$feature_merge" TARGET_TO="$feature_merge"
        export TARGET_FROM=$(git merge-base "$base_merge" "$feature_merge")
    "#;
    let result = select_targeted_range(folder.path(), &environment, request);
    let output = String::from_utf8_lossy(&result.stdout);

    assert_eq!(result.status.code(), Some(1));
    assert!(
        output.contains("The target commit has multiple merge bases"),
        "{output}"
    );
    assert!(!environment.exists());
}

#[test]
fn full_review_keeps_the_callers_write_access_for_outdated_thread_resolution() {
    let starter = include_str!("../../foundation/common/skeleton/files/.github/workflows/ocr.yml");
    let permissions = "    permissions:\n      contents: write\n      pull-requests: write";
    assert!(OCR_CALLER.contains(permissions));
    assert!(starter.contains(permissions));
    assert!(
        !OCR_REVIEW.contains("    permissions:"),
        "the shared job must inherit the full review caller's contents access"
    );
}

#[test]
fn targeted_review_explains_why_a_commit_without_a_parent_is_rejected() {
    let folder = temporary_directory();
    let environment = folder.path().join("environment");
    let request = r#"
        tree=$(git rev-parse "$MERGE_BASE^{tree}")
        root=$(git commit-tree "$tree" -m root)
        export HEAD_SHA=$(git commit-tree "$tree" -p "$HEAD_SHA" -p "$root" -m merge)
        export TARGET_FROM= TARGET_TO="$root"
    "#;
    let result = select_targeted_range(folder.path(), &environment, request);
    let output = String::from_utf8_lossy(&result.stdout);

    assert_eq!(result.status.code(), Some(1));
    assert!(
        output.contains("The target commit has no parent."),
        "{output}"
    );
    assert!(!environment.exists());
}

#[test]
fn full_review_skip_also_skips_the_posting_helper() {
    let post = step_text(OCR_REVIEW, POST_STEP);
    let guard = step_guard(&post);

    assert!(
        guard.starts_with("steps.decision.outputs.review == 'true' && ("),
        "all posting routes must require a review before reading step outputs: {guard}"
    );
}
