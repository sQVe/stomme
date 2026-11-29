use std::collections::{BTreeMap, BTreeSet};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};

use super::*;
use crate::test_fixtures::{copy_tree, with_crate_version};
use crate::test_support::{commit, git};
use crate::{check, layer};

const RULES_FILE: &str = "../../foundation/shared/rules.md";
const LAYERS_FOLDER: &str = "../../foundation/layers";

fn crate_path(relative: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join(relative)
}

fn guide_rule_ids(guide: &str) -> BTreeSet<String> {
    guide
        .lines()
        .filter_map(|line| line.strip_prefix("- `"))
        .filter_map(|rest| rest.split_once("`:"))
        .map(|(id, _)| id.to_string())
        .collect()
}

#[test]
fn each_layer_guide_lists_exactly_the_rules_its_layer_owns() {
    let mut guides: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();

    for entry in fs::read_dir(crate_path(LAYERS_FOLDER)).expect("list the layers") {
        let folder = entry.expect("read a layer entry").path();
        let name = folder
            .file_name()
            .expect("a layer folder has a name")
            .to_string_lossy()
            .into_owned();
        let guide = fs::read_to_string(folder.join("guide.md")).expect("read a layer guide");

        guides.insert(name, guide_rule_ids(&guide));
    }

    let mut owned: BTreeMap<String, BTreeSet<String>> = guides
        .keys()
        .map(|name| (name.clone(), BTreeSet::new()))
        .collect();

    for rule in Rule::ALL {
        if let Owner::Layer(layer) = rule.metadata().owner {
            owned
                .entry(layer.to_string())
                .or_default()
                .insert(rule.id().to_string());
        }
    }

    assert_eq!(guides, owned);
}

#[test]
fn guide_rule_ids_reads_only_list_items_that_start_with_an_id() {
    let guide = "\
# Guide

- `first-rule`: Do one thing.
- `second-rule`: Do another thing.
- Use `code` without an ID.
See `not-a-rule`: in prose.
";
    let expected: BTreeSet<String> = ["first-rule", "second-rule"]
        .into_iter()
        .map(String::from)
        .collect();

    assert_eq!(guide_rule_ids(guide), expected);
}

#[test]
fn rules_table_equals_the_committed_shared_rules() {
    let path = crate_path(RULES_FILE);
    let rewrite = env::var_os("UPDATE").is_some();
    let is_current =
        compare_or_rewrite_table(&path, &markdown_table(), rewrite).expect("read the rules table");

    assert!(
        is_current,
        "{} differs from the rule catalog; rewrite it with `UPDATE=1 cargo nextest run -p stomme rules_table`",
        path.display()
    );
}

#[test]
fn partial_rule_status_names_what_it_cannot_detect() {
    let row = table_row(Rule::LayerDeclared.metadata());
    let status = "partial; not enforced: framework use without a `gpui` or `gpui-component` package in `Cargo.lock`, a `react` dependency or `pi` field in the root `package.json`, or a Herdr `mod.json` beside `main.ts`";

    assert!(row.trim_end().ends_with(&format!("{status} |")), "{row}");
}

#[test]
fn typescript_module_rows_say_the_module_table_is_recorded_but_not_checked() {
    let rows = [
        (
            "typescript-only",
            Rule::LiteralImport,
            "TypeScript module table recorded but not checked",
        ),
        (
            "both-languages",
            Rule::ModuleImports,
            "enforced; TypeScript module table recorded but not checked",
        ),
    ];

    for (name, rule, status) in rows {
        let row = table_row(rule.metadata());

        assert!(
            row.trim_end().ends_with(&format!("| {status} |")),
            "{name}: {row}"
        );
    }
}

#[test]
fn compare_or_rewrite_table_rejects_a_stale_table_and_leaves_it_unchanged() {
    let folder = tempfile::tempdir().expect("create a temporary directory");
    let path = folder.path().join("rules.md");

    fs::write(&path, "stale\n").expect("write the stale table");

    let is_current = compare_or_rewrite_table(&path, "generated\n", false).expect("read the table");

    assert!(!is_current);
    assert_eq!(
        fs::read_to_string(&path).expect("read the table"),
        "stale\n"
    );
}

#[test]
fn compare_or_rewrite_table_rewrites_a_stale_table_when_asked() {
    let folder = tempfile::tempdir().expect("create a temporary directory");
    let path = folder.path().join("rules.md");

    fs::write(&path, "stale\n").expect("write the stale table");

    let is_current =
        compare_or_rewrite_table(&path, "generated\n", true).expect("rewrite the table");

    assert!(is_current);
    assert_eq!(
        fs::read_to_string(&path).expect("read the table"),
        "generated\n"
    );
}

#[test]
fn compare_or_rewrite_table_rejects_a_missing_table() {
    let folder = tempfile::tempdir().expect("create a temporary directory");
    let path = folder.path().join("rules.md");

    let is_current = compare_or_rewrite_table(&path, "generated\n", false).expect("read the table");

    assert!(!is_current);
    assert!(!path.exists());
}

#[test]
fn each_enforced_rule_fails_its_fail_fixture_and_passes_its_pass_fixture() {
    let unenforced: Vec<Rule> = Rule::ALL
        .iter()
        .copied()
        .filter(|rule| rule.metadata().enforcement.check().is_none())
        .collect();

    for &rule in Rule::ALL {
        let metadata = rule.metadata();

        let Some(check) = metadata.enforcement.check() else {
            continue;
        };

        for (case, reports_the_rule) in [("fail", true), ("pass", false)] {
            let source = crate_path(check.fixtures).join(case);

            assert!(
                source.is_dir(),
                "{} has no {case} fixture at {}",
                metadata.id,
                source.display()
            );

            let root = prepare_fixture(&source);
            let problems = check::run(
                root.path(),
                layer::catalog(),
                &check::TargetBranch::git("origin/main".to_string()),
                &crate::config::FileRead::filesystem(),
                &crate::sync::FileEffects::filesystem(),
            )
            .expect("check the fixture");
            let reported = problems.iter().any(|problem| problem.rule == rule);
            let unenforced_reported: Vec<&str> = problems
                .iter()
                .filter(|problem| unenforced.contains(&problem.rule))
                .map(|problem| problem.rule.id())
                .collect();

            assert_eq!(
                reported, reports_the_rule,
                "{} {case}: {problems:?}",
                metadata.id
            );
            assert_eq!(
                unenforced_reported,
                Vec::<&str>::new(),
                "{} {case}",
                metadata.id
            );
        }
    }
}

#[test]
fn weakened_test_fail_fixture_reports_each_form() {
    let source = crate_path("tests/fixtures/rules/weakened-test").join("fail");
    let root = prepare_fixture(&source);
    let problems = check::run(
        root.path(),
        layer::catalog(),
        &check::TargetBranch::git("origin/main".to_string()),
        &crate::config::FileRead::filesystem(),
        &crate::sync::FileEffects::filesystem(),
    )
    .expect("check the fixture");
    let messages: BTreeSet<&str> = problems
        .iter()
        .filter(|problem| problem.rule == Rule::WeakenedTest)
        .map(|problem| problem.message.as_str())
        .collect();
    let expected: BTreeSet<&str> = [
        "line 1: adds the test skip `it.skip(`; keep the test running",
        "line 2: adds the test skip `#[ignore]`; keep the test running",
        "line 7: adds the suppression `#[expect(`; fix the finding instead of hiding it",
        "deletes the test case `removed_case` that `origin/main` declares on line 7; keep the case",
    ]
    .into_iter()
    .collect();

    assert_eq!(messages, expected);
}

#[test]
fn workflow_pin_fail_fixture_reports_each_form() {
    let source = crate_path("tests/fixtures/rules/workflow-pin").join("fail");
    let root = prepare_fixture(&source);
    let problems = check::run(
        root.path(),
        layer::catalog(),
        &check::TargetBranch::git("origin/main".to_string()),
        &crate::config::FileRead::filesystem(),
        &crate::sync::FileEffects::filesystem(),
    )
    .expect("check the fixture");
    let version = env!("CARGO_PKG_VERSION");
    let messages: BTreeSet<String> = problems
        .iter()
        .filter(|problem| problem.rule == Rule::WorkflowPin)
        .map(|problem| problem.message.clone())
        .collect();
    let expected: BTreeSet<String> = [
        "line 4: quotes the call to `ocr-review.yml`; write it unquoted so Renovate can move it"
            .to_string(),
        "line 7: calls `ocr-review.yml` through `sqve/stomme`; write `sQVe/stomme` so Renovate can move it"
            .to_string(),
        format!(
            "line 10: calls `ocr-review.yml` by the moving name `v0.2.0`; pin the release commit of v{version} with `# v{version}`"
        ),
        format!(
            "line 13: pins `ocr-review.yml` at a commit with no version comment; add `# v{version}`"
        ),
        format!(
            "line 16: pins `ocr-review.yml` with the comment `# main at 961e6c7, before the next release`; pin a release commit with `# v{version}`"
        ),
        format!(
            "line 19: pins `ocr-review.yml` at v9.9.9; `stomme.toml` has version {version}"
        ),
    ]
    .into_iter()
    .collect();

    assert_eq!(messages.len(), 6);
    assert_eq!(messages, expected);
}

#[test]
fn each_checker_path_names_an_existing_file() {
    for &rule in Rule::ALL {
        let metadata = rule.metadata();

        for check in metadata.enforcement.files() {
            let checker = crate_path(check.checker);
            let fixtures = crate_path(check.fixtures);

            assert!(checker.is_file(), "{}: {}", metadata.id, checker.display());
            assert!(fixtures.exists(), "{}: {}", metadata.id, fixtures.display());
        }
    }
}

#[test]
fn each_rule_fixture_folder_belongs_to_a_rule() {
    let named: Vec<PathBuf> = Rule::ALL
        .iter()
        .filter_map(|rule| rule.metadata().enforcement.check())
        .map(|check| crate_path(check.fixtures))
        .collect();
    let folder = crate_path("tests/fixtures/rules");

    for entry in fs::read_dir(&folder).expect("list the rule fixtures") {
        let path = entry.expect("read a rule fixture entry").path();

        assert!(named.contains(&path), "{} names no rule", path.display());
    }
}

fn prepare_fixture(source: &Path) -> tempfile::TempDir {
    let root = tempfile::tempdir().expect("create a temporary directory");

    copy_tree(source, root.path());
    rewrite_fixture_version(root.path());

    if root.path().join(".sync").is_file() {
        crate::sync::run(
            root.path(),
            layer::catalog(),
            &crate::config::FileRead::filesystem(),
            &crate::sync::FileEffects::filesystem(),
        )
        .expect("sync the fixture");
        apply_after_sync(root.path());
    }

    if root.path().join(".package-pins").is_file() {
        crate::check::write_pinned_fixture(root.path());
    }

    if root.path().join(".git-base").is_dir() {
        prepare_git_base(root.path());
    }

    root
}

fn prepare_git_base(root: &Path) {
    let marker = root.join(".git-base");
    let base = tempfile::tempdir().expect("create a temporary directory");

    copy_tree(&marker, base.path());
    git(base.path(), &["init", "-q"]);
    commit(base.path(), "base");
    git(
        base.path(),
        &["update-ref", "refs/remotes/origin/main", "HEAD"],
    );
    fs::rename(base.path().join(".git"), root.join(".git"))
        .expect("move the base repository into the fixture");
    fs::remove_dir_all(&marker).expect("remove the marker folder");
    git(root, &["add", "-A"]);
}

fn rewrite_fixture_version(root: &Path) {
    let config = root.join("stomme.toml");

    if config.is_file() {
        let text = fs::read_to_string(&config).expect("read the fixture config");
        let rewritten = with_crate_version(&text);

        if rewritten != text {
            fs::write(&config, rewritten).expect("write the fixture config");
        }
    }

    rewrite_fixture_workflow_versions(root);
}

fn rewrite_fixture_workflow_versions(root: &Path) {
    let workflows = root.join(".github/workflows");

    if !workflows.is_dir() {
        return;
    }

    let version = env!("CARGO_PKG_VERSION");

    for entry in fs::read_dir(&workflows).expect("list the fixture workflows") {
        let path = entry.expect("read a fixture workflow entry").path();
        let text = fs::read_to_string(&path).expect("read the fixture workflow");
        let rewritten = text.replace("# v0.0.0", &format!("# v{version}"));

        if rewritten != text {
            fs::write(&path, rewritten).expect("write the fixture workflow");
        }
    }
}

#[test]
fn prepare_fixture_rewrites_the_root_config_version_once() {
    let source = tempfile::tempdir().expect("create a fixture folder");
    let nested = source.path().join("nested");

    fs::create_dir(&nested).expect("create the nested fixture folder");
    fs::write(
        source.path().join("stomme.toml"),
        "version = \"0.0.0\"\n\n[table]\nversion = \"0.0.0\"\n",
    )
    .expect("write the fixture config");
    fs::write(nested.join("stomme.toml"), "version = \"0.0.0\"\n")
        .expect("write the nested fixture config");

    let root = prepare_fixture(source.path());
    let config =
        fs::read_to_string(root.path().join("stomme.toml")).expect("read the fixture config");
    let nested_config = fs::read_to_string(root.path().join("nested/stomme.toml"))
        .expect("read the nested fixture config");

    assert_eq!(
        config,
        format!(
            "version = \"{}\"\n\n[table]\nversion = \"0.0.0\"\n",
            env!("CARGO_PKG_VERSION")
        )
    );
    assert_eq!(nested_config, "version = \"0.0.0\"\n");
}

#[test]
fn prepare_fixture_leaves_a_fixture_without_a_root_config_alone() {
    let source = tempfile::tempdir().expect("create a fixture folder");

    fs::write(source.path().join("README.md"), "fixture\n").expect("write the fixture file");

    let root = prepare_fixture(source.path());

    assert_eq!(
        fs::read_to_string(root.path().join("README.md")).expect("read the fixture file"),
        "fixture\n"
    );
    assert!(!root.path().join("stomme.toml").exists());
}

fn apply_after_sync(root: &Path) {
    let changes = root.join("after-sync");

    if changes.is_dir() {
        copy_tree(&changes, root);
    }
}
