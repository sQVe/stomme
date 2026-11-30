use std::fs;

use serde_json::{Value, json};

use super::*;
use crate::test_support::temporary_directory;

const CI: &str = include_str!("../../../.github/workflows/ci.yml");

#[test]
fn ci_shards_the_mutation_changed_job_across_four_runners() {
    let job = workflow_job(CI, "mutation-shard");

    assert!(job.contains("\n    name: Mutation (changed) shard ${{ matrix.shard }}\n"));
    assert!(job.contains("\n    strategy:\n"));
    assert!(job.contains("\n      fail-fast: false\n"));
    assert!(job.contains("\n      matrix:\n        shard: [0, 1, 2, 3]\n"));

    let steps = job_steps(CI, "mutation-shard");
    let mutate = workflow_step(&steps, "Mutate the pull request's diff");
    let script = step_script(mutate);
    let mutate_at = script
        .find("cargo xtask mutation changed \"$BASE_SHA\" --shard \"$SHARD/${{ strategy.job-total }}\"")
        .unwrap_or_else(|| panic!("the step runs one shard: {script}"));

    assert!(mutate.contains("\n          SHARD: ${{ matrix.shard }}\n"));

    for probe in ["free -m", "df -h"] {
        let first = script
            .find(probe)
            .unwrap_or_else(|| panic!("the step logs {probe} before the run: {script}"));
        let last = script
            .rfind(probe)
            .expect("the step logs the probe after the run");

        assert!(first < mutate_at, "{script}");
        assert!(mutate_at < last, "{script}");
    }

    let upload = steps
        .iter()
        .find(|step| step.contains("actions/upload-artifact"))
        .expect("the shard uploads its report");

    assert!(upload.contains("\n        if: always()\n"));
    assert!(upload.contains("name: mutation-shard-${{ matrix.shard }}"));
    assert!(upload.contains("mutation-report.json"));
    assert!(upload.contains("target/mutants/logs/*.log"));
}

#[test]
fn ci_caps_the_test_memory_of_the_mutation_audit() {
    let job = workflow_job(CI, "mutation-audit");
    let steps = job_steps(CI, "mutation-audit");
    let select = workflow_step(&steps, "Select the capped test profile");
    let script = step_script(select);

    assert_eq!(
        script,
        "cargo xtask mutation environment >> \"$GITHUB_ENV\""
    );

    let select_at = workflow_step_index(&steps, "Select the capped test profile");
    let mutate_at = workflow_step_index(&steps, "Mutate the whole workspace");

    assert!(select_at < mutate_at, "the cap is selected before the run");

    let mutate = workflow_step(&steps, "Mutate the whole workspace");
    let mutate_script = step_script(mutate);

    assert!(
        mutate_script.contains("cargo mutants --workspace --test-tool nextest"),
        "{mutate_script}"
    );

    for name in ["MUTATION_TEST_MEMORY_BYTES", "NEXTEST_PROFILE"] {
        assert!(!job.contains(name), "the job holds a second copy of {name}");
    }
}

#[test]
fn ci_shard_records_memory_while_it_mutates() {
    let steps = job_steps(CI, "mutation-shard");
    let mutate = workflow_step(&steps, "Mutate the pull request's diff");
    let script = step_script(mutate);
    let definition = offset_in(
        &script,
        "log_memory() {\n",
        "the step defines the memory log",
    );
    let job_control = offset_in(&script, "set -m\n", "the log gets its own process group");
    let start = offset_in(
        &script,
        "log_memory &\nlogger_pid=$!\n",
        "the step starts the memory log and keeps its process",
    );
    let release = script[start..]
        .find("set +m\n")
        .map(|at| start + at)
        .unwrap_or_else(|| panic!("the step restores job control after the start: {script}"));
    let cleanup = offset_in(
        &script,
        "trap 'kill -- -\"$logger_pid\" 2>/dev/null || kill \"$logger_pid\" 2>/dev/null || true' EXIT\n",
        "the step cleans the log up on every exit",
    );
    let cancel = offset_in(
        &script,
        "trap 'exit 143' INT TERM\n",
        "the step turns a cancel into an exit",
    );
    let mutating = offset_in(
        &script,
        "cargo xtask mutation changed",
        "the step mutates the diff",
    );
    let stop = offset_in(
        &script,
        "kill -- -\"$logger_pid\" 2>/dev/null || kill \"$logger_pid\" 2>/dev/null || true\n",
        "the step stops the memory log and tolerates a failed kill",
    );

    assert!(definition < start, "{script}");
    assert!(job_control < start, "{script}");
    assert!(start < release, "{script}");
    assert!(release < cleanup, "{script}");
    assert!(cleanup < cancel, "{script}");
    assert!(cancel < mutating, "{script}");
    assert!(mutating < stop, "{script}");
}

#[test]
fn ci_memory_log_records_time_memory_and_processes() {
    let steps = job_steps(CI, "mutation-shard");
    let mutate = workflow_step(&steps, "Mutate the pull request's diff");
    let logger = memory_log(&step_script(mutate));
    let reset = offset_in(&logger, "set +m\n", "the log turns off job control");
    let looping = offset_in(&logger, "while true; do\n", "the log repeats its record");
    let recorded_at = offset_in(
        &logger,
        "date -u +%H:%M:%SZ || true\n",
        "the log records when it reads memory",
    );
    let memory = offset_in(&logger, "free -m || true\n", "the log records memory");
    let processes = offset_in(
        &logger,
        "ps -eo rss,args --sort=-rss | head -6 | cut -c1-200 || true\n",
        "the log records the largest processes",
    );
    let pause = offset_in(&logger, "sleep 60\n", "the log waits between records");
    let loop_end = logger
        .rfind("done\n")
        .unwrap_or_else(|| panic!("the log repeats its record: {logger}"));

    assert!(reset < looping, "{logger}");
    assert!(looping < recorded_at, "{logger}");
    assert!(recorded_at < memory, "{logger}");
    assert!(memory < pause, "{logger}");
    assert!(looping < processes, "{logger}");
    assert!(processes < pause, "{logger}");
    assert!(pause < loop_end, "{logger}");
}

fn offset_in(haystack: &str, needle: &str, why: &str) -> usize {
    haystack
        .find(needle)
        .unwrap_or_else(|| panic!("{why}: {haystack}"))
}

fn memory_log(script: &str) -> String {
    let body = script
        .split_once("log_memory() {\n")
        .and_then(|(_, rest)| {
            rest.split_once("\n}\n")
                .map(|(body, _)| format!("{body}\n"))
        })
        .unwrap_or_else(|| panic!("the step defines the memory log: {script}"));

    assert!(
        body.ends_with("done\n"),
        "the memory log ends with its loop: {body}"
    );

    body
}

#[test]
fn ci_aggregates_the_mutation_shards_under_the_gate_name() {
    let named: Vec<&str> = workflow_jobs(CI)
        .into_iter()
        .filter(|(_, job)| {
            job.lines()
                .any(|line| line.trim() == "name: Mutation (changed)")
        })
        .map(|(job, _)| job)
        .collect();

    assert_eq!(named, vec!["mutation"], "one job carries the gate name");

    let job = workflow_job(CI, "mutation");

    assert!(job.contains("\n    if: always() && github.event_name == 'pull_request'\n"));
    assert!(job.contains("\n    needs: [mutation-shard]\n"));

    let steps = job_steps(CI, "mutation");
    let download = steps
        .iter()
        .find(|step| step.contains("actions/download-artifact"))
        .expect("the aggregate downloads the shard reports");
    let failure = steps
        .iter()
        .find(|step| step.contains("needs.mutation-shard.result"))
        .expect("the aggregate fails when a shard failed");

    assert!(download.contains("pattern: mutation-shard-*"));
    assert!(failure.contains("\n        if: needs.mutation-shard.result != 'success'\n"));
    assert!(failure.contains("exit 1"));
}

#[test]
fn ci_merges_the_shard_reports() {
    let steps = job_steps(CI, "mutation");
    let merge = workflow_step(&steps, "Merge the shard reports");
    let cases = [
        (
            "survivors from two shards",
            vec![
                report("survivors", vec![survivor("a.rs", 1)], &["c.rs"]),
                report("survivors", vec![survivor("b.rs", 2)], &["c.rs", "d.rs"]),
            ],
            "survivors",
            vec!["a.rs:1", "b.rs:2"],
            vec!["c.rs", "d.rs"],
        ),
        (
            "an error in one shard",
            vec![report("pass", vec![], &[]), report("error", vec![], &[])],
            "error",
            vec![],
            vec![],
        ),
        (
            "no mutants in any shard",
            vec![
                report("nothing", vec![], &[]),
                report("nothing", vec![], &[]),
            ],
            "nothing",
            vec![],
            vec![],
        ),
    ];

    for (name, reports, status, listed, unmutated) in cases {
        let (merged, summary) = run_merge(merge, &reports);

        assert_eq!(merged["status"], status, "{name}");
        assert_eq!(
            merged["survivors"].as_array().map(Vec::len),
            Some(listed.len()),
            "{name}"
        );
        assert_eq!(merged["unmutated"], json!(unmutated), "{name}");

        for line in listed {
            assert!(summary.contains(line), "{name}: {summary}");
        }
    }
}

fn run_merge(step: &str, reports: &[String]) -> (Value, String) {
    let directory = temporary_directory();
    let root = directory.path();
    let summary = root.join("summary.md");

    for (index, report) in reports.iter().enumerate() {
        let artifact = root.join(format!("shards/mutation-shard-{index}"));

        fs::create_dir_all(&artifact).expect("create the artifact folder");
        fs::write(artifact.join("mutation-report.json"), report).expect("write the report");
    }

    let output = isolated_command("bash", root)
        .arg("-e")
        .arg("-c")
        .arg(step_script(step))
        .env("GITHUB_STEP_SUMMARY", &summary)
        .output()
        .expect("run the merge step");
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);

    assert!(output.status.success(), "{stdout}{stderr}");

    let merged = fs::read_to_string(root.join("mutation-report.json")).expect("read the report");
    let merged = serde_json::from_str(&merged).expect("the merged report is JSON");
    let summary = fs::read_to_string(&summary).expect("read the job summary");

    (merged, summary)
}

fn report(status: &str, survivors: Vec<Value>, unmutated: &[&str]) -> String {
    json!({
        "version": 1,
        "status": status,
        "survivors": survivors,
        "unmutated": unmutated,
    })
    .to_string()
}

fn survivor(file: &str, line: usize) -> Value {
    json!({
        "file": file,
        "line": line,
        "mutator": "BinaryOperator",
        "original": "<=",
        "replacement": ">",
        "covered": true,
    })
}
