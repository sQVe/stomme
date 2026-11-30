use std::fs;
use std::path::Path;
use std::process::Output;

use super::*;
use crate::test_support::temporary_directory;

mod bundle;

const SYNC_GUARD: &str = "Check the trigger";

const SYNC_UPDATE: &str = include_str!("../../../.github/workflows/sync-update.yml");

#[test]
fn sync_update_declares_an_optional_guides_directory_input() {
    let entry = input_entry(guides_input(SYNC_UPDATE), "guides-directory");

    assert_eq!(
        entry,
        vec![
            "      guides-directory:",
            "        required: false",
            "        type: string",
        ]
    );
}

#[test]
fn sync_update_writes_the_guides_before_the_commit() {
    let sync = line_index(SYNC_UPDATE, "name: Sync stomme files");
    let guides = line_index(SYNC_UPDATE, "name: Write the guides");
    let commit = line_index(SYNC_UPDATE, "name: Commit the sync");

    assert!(sync < guides && guides < commit);

    let step = workflow_step(&job_steps(SYNC_UPDATE, "sync"), "Write the guides");

    assert!(step.contains(
        "\n        if: steps.guard.outputs.run == 'true' && steps.check.outputs.run == 'true' && inputs['guides-directory'] != ''\n"
    ));
    assert!(step.contains(
        "\n        env:\n          GUIDES_DIRECTORY: ${{ inputs['guides-directory'] }}\n"
    ));
    assert!(step.ends_with("\n        run: stomme guides \"$GUIDES_DIRECTORY\""));
}

#[test]
fn sync_update_checks_the_guides_directory_before_writing() {
    let validation = line_index(SYNC_UPDATE, "name: Check the guides directory");
    let guides = line_index(SYNC_UPDATE, "name: Write the guides");

    assert!(validation < guides);

    let step = workflow_step(
        &job_steps(SYNC_UPDATE, "sync"),
        "Check the guides directory",
    );

    assert!(step.contains(
        "\n        if: steps.guard.outputs.run == 'true' && steps.check.outputs.run == 'true' && inputs['guides-directory'] != ''\n"
    ));
    assert!(step.contains(
        "\n        env:\n          GUIDES_DIRECTORY: ${{ inputs['guides-directory'] }}\n"
    ));
    assert!(step.contains("\n        run: |\n"));
    assert!(step.contains("\n          root=$(realpath -m -- \"$PWD\")\n"));
    assert!(step.contains("\n          destination=$(realpath -m -- \"$GUIDES_DIRECTORY\")\n"));
    assert!(step.contains("\n            \"$root\"/*) ;;\n"));
    assert!(step.contains("\n            \"$root/.git\" | \"$root/.git\"/*)\n"));
    assert!(step.contains("\n            \"$root/docs/stomme\" | \"$root/docs/stomme\"/*)\n"));
    assert!(step.contains("\n          probe=$destination\n"));
    assert!(step.contains("\n          while [ \"$probe\" != \"$root\" ]; do\n"));
    assert!(step.contains(
        "\n            if [ -e \"$probe/.git\" ] || git ls-files --stage -- \"$probe\" | grep -q '^160000'; then\n"
    ));
    assert!(
        step.contains("::error::The guides directory must not be inside another Git repository:")
    );
    assert!(step.contains("\n            probe=$(dirname \"$probe\")\n"));
    assert!(step.contains("\n          done\n"));
    assert!(step.contains(
        "\n          status=0\n          git check-ignore -q -- \"$destination\" || status=$?\n\n          if [ \"$status\" -eq 1 ]; then\n            status=0\n            git check-ignore -q -- \"$destination/\" || status=$?\n          fi\n"
    ));
    assert!(step.contains("\n          if [ \"$status\" -eq 0 ]; then\n"));
    assert!(step.contains("\n          if [ \"$status\" -ne 1 ]; then\n"));
    assert!(step.contains("::error::The guides directory must be a folder inside the repository:"));
    assert!(step.contains("::error::The guides directory must not be inside the Git folder:"));
    assert!(step.contains(
        "::error::The guides directory must not be the project's synced guides folder or a folder inside it:"
    ));
    assert!(step.contains(
        "::error::Git ignores the guides directory, so the sync cannot commit the guides:"
    ));
    assert!(step.contains("::error::Git could not check the guides directory:"));
    assert_eq!(step.matches("exit 1").count(), 6);
}

#[test]
fn sync_update_checks_the_written_guides_before_the_commit() {
    let guides = line_index(SYNC_UPDATE, "name: Write the guides");
    let check = line_index(SYNC_UPDATE, "name: Check the written guides");
    let commit = line_index(SYNC_UPDATE, "name: Commit the sync");

    assert!(guides < check && check < commit);

    let step = workflow_step(&job_steps(SYNC_UPDATE, "sync"), "Check the written guides");

    assert!(step.contains(
        "\n        if: steps.guard.outputs.run == 'true' && steps.check.outputs.run == 'true' && inputs['guides-directory'] != ''\n"
    ));
    assert!(step.contains(
        "\n        env:\n          GUIDES_DIRECTORY: ${{ inputs['guides-directory'] }}\n"
    ));
}

#[test]
fn sync_update_fails_when_git_ignores_a_written_guide() {
    let cases = [
        ("an ignored guide file", Some("/vendor/stomme/shared/\n"), 1),
        ("no ignored guide file", None, 0),
    ];

    for (name, ignore_rule, expected) in cases {
        let repository = temporary_directory();
        let root = repository.path();

        write_file(root, ".gitignore", ignore_rule.unwrap_or(""));
        write_file(root, "vendor/stomme/coding.md", "a\n");
        write_file(root, "vendor/stomme/shared/coding.md", "b\n");

        let step = workflow_step(&job_steps(SYNC_UPDATE, "sync"), "Check the written guides");
        let output = run_step(step, root);
        let code = output.status.code();
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);

        assert_eq!(code, Some(expected), "{name}: {stdout}{stderr}");

        if expected == 0 {
            continue;
        }

        assert!(
            stdout.contains("vendor/stomme/shared/coding.md"),
            "{name}: {stdout}{stderr}"
        );
        assert!(
            stdout.contains("::error::Git ignores files inside the guides directory"),
            "{name}: {stdout}{stderr}"
        );
    }
}

#[test]
fn sync_update_guards_the_trigger_before_creating_the_app_token() {
    let sync = job_steps(SYNC_UPDATE, "sync");
    let guard = workflow_step_index(&sync, SYNC_GUARD);
    let push = job_steps(SYNC_UPDATE, "push");

    assert_eq!(guard, 0, "the guard is the first sync step");
    assert!(
        !sync
            .iter()
            .any(|step| step.contains("actions/create-github-app-token")),
        "the sync job creates the app token"
    );
    assert!(
        push.iter()
            .any(|step| step.contains("actions/create-github-app-token"))
    );

    let step = sync[guard];

    assert!(step.contains("\n        id: guard\n"));
    assert!(step.contains(
        "\n        env:\n          EVENT_NAME: ${{ github.event_name }}\n          REF: ${{ github.ref }}\n          ACTOR_ID: ${{ github.actor_id }}\n"
    ));
    assert!(step.contains("if [ \"$EVENT_NAME\" != \"push\" ]"));
    assert!(step.contains("if [ \"$REF\" != \"refs/heads/renovate/stomme\" ]"));
    assert!(step.contains("if [ \"$ACTOR_ID\" != \"29139614\" ]"));
}

#[test]
fn sync_update_creates_the_app_token_only_in_the_push_job() {
    let jobs = workflow_jobs(SYNC_UPDATE);

    assert!(jobs.iter().any(|(name, _)| *name == "push"));

    for (name, job) in &jobs {
        let creates_token = job.contains("actions/create-github-app-token");
        let references_token = job.contains("steps.token");
        let reads_secrets = job.contains("app-id") || job.contains("app-private-key");

        if *name == "push" {
            assert!(creates_token, "the push job creates the app token");
            continue;
        }

        assert!(!creates_token, "the {name} job creates the app token");
        assert!(!references_token, "the {name} job references the app token");
        assert!(!reads_secrets, "the {name} job references the app secrets");
    }
}

#[test]
fn sync_update_pushes_from_a_trusted_job() {
    let sync = workflow_job(SYNC_UPDATE, "sync");
    let push = workflow_job(SYNC_UPDATE, "push");

    assert!(sync.contains(
        "\n    outputs:\n      changed: ${{ steps.commit.outputs.changed }}\n      commit: ${{ steps.commit.outputs.commit }}\n      artifact: ${{ steps.upload.outputs.artifact-id }}\n"
    ));
    assert!(push.starts_with("  push:\n"));
    assert!(push.contains("\n    needs: sync\n"));
    assert!(push.contains("\n    if: needs.sync.outputs.changed == 'true'\n"));
}

#[test]
fn sync_update_push_job_runs_no_branch_setup() {
    let push = workflow_job(SYNC_UPDATE, "push");

    for marker in [
        "actions/checkout@",
        "actions/download-artifact",
        "jdx/mise-action@",
        "pnpm/action-setup@",
        "actions/setup-node@",
        "oven-sh/setup-bun@",
        "stomme sync",
        "stomme guides",
    ] {
        assert!(!push.contains(marker), "the push job runs {marker}");
    }
}

#[test]
fn sync_update_validates_the_bundle_before_the_token() {
    let steps = job_steps(SYNC_UPDATE, "push");
    let fetch = workflow_step_index(&steps, "Fetch the sync artifact");
    let bundle = workflow_step_index(&steps, "Check the sync bundle");
    let token = step_index_containing(&steps, "actions/create-github-app-token");
    let step = steps[bundle];

    assert!(fetch < bundle, "the fetch runs before the bundle check");
    assert!(
        bundle < token,
        "the bundle check runs before the token step"
    );
    assert!(step.contains("\n          EXPECTED_COMMIT: ${{ needs.sync.outputs.commit }}\n"));
    assert!(step.contains("git bundle verify sync.bundle"));
    assert!(step.contains("git bundle list-heads sync.bundle"));
    assert!(step.contains("git rev-list --count \"$EXPECTED_SHA..$tip\""));
    assert!(step.contains("git rev-list --parents -n 1 \"$tip\""));
    assert!(step.contains("\"$tip $EXPECTED_SHA\""));
}

#[test]
fn sync_update_gates_every_sync_step_on_the_full_condition() {
    let steps = job_steps(SYNC_UPDATE, "sync");
    let guard = "steps.guard.outputs.run == 'true'";
    let checked = "steps.guard.outputs.run == 'true' && steps.check.outputs.run == 'true'";
    let guides = "steps.guard.outputs.run == 'true' && steps.check.outputs.run == 'true' && inputs['guides-directory'] != ''";
    let pnpm = "steps.guard.outputs.run == 'true' && steps.check.outputs.run == 'true' && steps.lockfile.outputs.kind == 'pnpm'";
    let bun = "steps.guard.outputs.run == 'true' && steps.check.outputs.run == 'true' && steps.lockfile.outputs.kind == 'bun'";
    let changed = "steps.guard.outputs.run == 'true' && steps.check.outputs.run == 'true' && steps.commit.outputs.changed == 'true'";
    let cases = [
        ("actions/checkout@", guard),
        ("name: Check the update commit", guard),
        ("jdx/mise-action@", checked),
        ("name: Sync stomme files", checked),
        ("name: Check the guides directory", guides),
        ("name: Write the guides", guides),
        ("name: Check the written guides", guides),
        ("name: Detect the lockfile", checked),
        ("pnpm/action-setup@", pnpm),
        ("actions/setup-node@", pnpm),
        ("name: Refresh the pnpm lockfile", pnpm),
        ("oven-sh/setup-bun@", bun),
        ("name: Refresh the Bun lockfile", bun),
        ("name: Commit the sync", checked),
        ("actions/upload-artifact@", changed),
    ];

    assert_eq!(
        steps.len(),
        cases.len() + 1,
        "every step after the guard is in the table"
    );

    for (marker, condition) in cases {
        let index = step_index_containing(&steps, marker);
        let actual = step_if(steps[index])
            .unwrap_or_else(|| panic!("the step with {marker} has no if condition"));

        assert_eq!(actual, condition, "{marker}");
    }
}

#[test]
fn sync_update_checks_out_without_credentials() {
    let steps = job_steps(SYNC_UPDATE, "sync");
    let step = steps[step_index_containing(&steps, "actions/checkout@")];

    assert!(
        !step.contains("token:"),
        "the checkout passes no token: {step}"
    );
    assert!(
        step.contains("\n          persist-credentials: false"),
        "the checkout persists no credentials: {step}"
    );
}

#[test]
fn sync_update_pushes_with_the_app_token_and_no_hooks() {
    let step = workflow_step(&job_steps(SYNC_UPDATE, "push"), "Push the sync");

    assert!(step.contains("\n          GH_TOKEN: ${{ steps.token.outputs.token }}\n"));
    assert!(step.contains("\n          TIP: ${{ steps.bundle.outputs.tip }}\n"));
    assert!(step.contains("--force-with-lease=\"refs/heads/renovate/stomme:${EXPECTED_SHA}\""));
    assert!(step.contains("core.hooksPath=/dev/null"));
    assert!(step.contains("http.https://github.com/.extraheader=$auth"));
    assert!(step.contains("grep -qE 'non-fast-forward|fetch first|stale info'"));
    assert!(
        step.contains("push conflict on renovate/stomme; the branch moved, so nothing was pushed")
    );
}

#[test]
fn sync_update_fetches_the_artifact_without_extracting_it() {
    let steps = job_steps(SYNC_UPDATE, "push");
    let fetch = workflow_step_index(&steps, "Fetch the sync artifact");
    let bundle = workflow_step_index(&steps, "Check the sync bundle");
    let token = step_index_containing(&steps, "actions/create-github-app-token");
    let fetch_step = steps[fetch];
    let bundle_step = steps[bundle];

    assert!(fetch < bundle && bundle < token);
    assert!(!SYNC_UPDATE.contains("actions/download-artifact"));
    assert!(fetch_step.contains("\n          ARTIFACT_ID: ${{ needs.sync.outputs.artifact }}\n"));
    assert!(fetch_step.contains("directory=$(mktemp -d \"$RUNNER_TEMP/sync.XXXXXX\")"));
    assert!(fetch_step.contains(
        "gh api \"/repos/${REPOSITORY}/actions/artifacts/${ARTIFACT_ID}/zip\" > \"$directory/sync-artifact.zip\""
    ));
    assert!(bundle_step.contains("\n          WORK: ${{ steps.artifact.outputs.directory }}\n"));
    assert!(bundle_step.contains("unzip -p \"$archive\" sync.bundle > \"$WORK/sync.bundle\""));
    assert!(bundle_step.contains("if [ ! -f \"$archive\" ]; then"));
    assert!(bundle_step.contains("if [ ! -f sync.bundle ] || [ ! -s sync.bundle ]; then"));
    assert!(bundle_step.contains("git init --quiet ."));
}

#[test]
fn sync_update_pins_the_upload_artifact_action() {
    assert!(
        SYNC_UPDATE
            .contains("actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2"),
        "the workflow pins the upload action"
    );
    assert!(!SYNC_UPDATE.contains("actions/download-artifact"));
}

#[test]
fn sync_update_guard_allows_only_a_renovate_push() {
    let matching = run_guard(&[
        ("EVENT_NAME", "push"),
        ("REF", "refs/heads/renovate/stomme"),
        ("ACTOR_ID", "29139614"),
    ]);

    assert_eq!(matching, "run=true\n");

    let cases = [
        (
            "another event",
            "workflow_dispatch",
            "refs/heads/renovate/stomme",
            "29139614",
        ),
        ("another branch", "push", "refs/heads/main", "29139614"),
        ("another actor", "push", "refs/heads/renovate/stomme", "1"),
    ];

    for (name, event, reference, actor) in cases {
        let output = run_guard(&[
            ("EVENT_NAME", event),
            ("REF", reference),
            ("ACTOR_ID", actor),
        ]);

        assert_eq!(output, "run=false\n", "{name}");
    }
}

fn run_guard(environment: &[(&str, &str)]) -> String {
    let directory = temporary_directory();
    let output = directory.path().join("output");

    fs::write(&output, "").expect("create the guard output file");

    let step = workflow_step(&job_steps(SYNC_UPDATE, "sync"), SYNC_GUARD);
    let result = isolated_command("bash", directory.path())
        .arg("-e")
        .arg("-c")
        .arg(step_script(step))
        .env("GITHUB_OUTPUT", &output)
        .envs(environment.iter().copied())
        .output()
        .expect("run the guard step");

    assert!(result.status.success(), "{result:?}");

    fs::read_to_string(&output).expect("read the guard output")
}

fn run_step(step: &str, directory: &Path) -> Output {
    let script = step_script(step);

    let init = isolated_command("git", directory)
        .args(["init", "--quiet", "."])
        .output()
        .expect("run git init");

    assert!(init.status.success(), "git init failed: {init:?}");

    isolated_command("bash", directory)
        .arg("-e")
        .arg("-c")
        .arg(script)
        .env("GUIDES_DIRECTORY", "vendor/stomme")
        .output()
        .expect("run the workflow step")
}

fn guides_input(workflow: &str) -> &str {
    let trigger = workflow
        .split_once("  workflow_call:\n")
        .expect("the workflow declares a reusable workflow trigger")
        .1;
    let inputs = trigger
        .split_once("    inputs:\n")
        .expect("the trigger declares inputs")
        .1;

    inputs
        .split_once("\n    secrets:")
        .expect("the inputs end at the secrets block")
        .0
}

fn input_entry<'a>(inputs: &'a str, name: &str) -> Vec<&'a str> {
    let header = format!("      {name}:");
    let mut lines = inputs.lines();
    let mut entry = Vec::new();

    while let Some(line) = lines.next() {
        if line != header {
            continue;
        }

        entry.push(line);

        for line in lines.by_ref() {
            if !line.starts_with("        ") {
                break;
            }

            entry.push(line);
        }

        break;
    }

    entry
}

fn line_index(workflow: &str, needle: &str) -> usize {
    workflow
        .lines()
        .position(|line| line.contains(needle))
        .unwrap_or_else(|| panic!("{needle} is in the workflow"))
}
