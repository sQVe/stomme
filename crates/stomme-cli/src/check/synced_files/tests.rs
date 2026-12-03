use std::fs;
use std::io;
use std::path::Path;

use super::*;
use crate::config::{self, Installation};
use crate::layer;
use crate::ocr_rules::PROJECT_RULE_FILE;
use crate::rule::Rule;
use crate::test_project::complete_project;
use crate::test_support::write_file;

fn selection(root: &Path) -> Selection {
    match config::read(root, layer::catalog(), &config::FileRead::filesystem()) {
        Installation::Valid(selection) => selection,
        other => panic!("expected a valid installation, got {other:?}"),
    }
}

#[test]
fn check_reports_an_edited_synced_file() {
    let root = complete_project();
    let path = "docs/stomme/shared/coding.md";

    write_file(root.path(), path, "edited\n");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(
        problems
            .iter()
            .any(|problem| problem.path == path && problem.rule == Rule::SyncedFiles),
        "{problems:?}"
    );
}

#[test]
fn check_reports_a_stale_ocr_rule_file() {
    let root = complete_project();
    let path = "docs/stomme/ocr-rules.json";

    write_file(
        root.path(),
        PROJECT_RULE_FILE,
        r#"{"rules":[{"name":"rule-1", "path":"src/**","rule":"Keep modules small."}]}"#,
    );

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");
    let problem = problems
        .iter()
        .find(|problem| problem.path == path)
        .expect("the rule file is reported");

    assert!(
        problem.message.contains("differs from the synced content"),
        "{problem:?}"
    );
}

#[test]
fn check_reports_an_invalid_project_rule_file() {
    let root = complete_project();

    write_file(root.path(), PROJECT_RULE_FILE, "{ not json");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");
    let problem = problems
        .iter()
        .find(|problem| problem.path == PROJECT_RULE_FILE)
        .expect("the project rule file is reported");

    assert_eq!(problem.rule, Rule::SyncedFiles);
    assert!(problem.key.is_none(), "{problem:?}");

    fs::remove_dir_all(root.path().join("docs/stomme")).expect("remove the synced output");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, PROJECT_RULE_FILE), "{problems:?}");
    assert!(reported(&problems, RECORD_FILE), "{problems:?}");
}

#[test]
fn check_reports_the_rule_text_of_a_renamed_project_rule() {
    let root = complete_project();

    write_file(
        root.path(),
        PROJECT_RULE_FILE,
        r#"{"rules":[{"name":"before", "path":"src/**","rule":"Keep modules small."}]}"#,
    );
    crate::sync_project(root.path());
    write_file(
        root.path(),
        PROJECT_RULE_FILE,
        r#"{"rules":[{"name":"after", "path":"src/**","rule":"Keep modules small."}]}"#,
    );

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(
        message(&problems, "docs/stomme/ocr-rules/before.md").contains("recorded but not owned"),
        "{problems:?}"
    );
}

#[test]
fn check_reports_an_unowned_guide_while_the_project_rule_file_is_invalid() {
    let root = complete_project();
    let record = root.path().join("docs/stomme/.sync-record.toml");

    write_file(
        root.path(),
        PROJECT_RULE_FILE,
        r#"{"rules":[{"name":"source", "path":"src/**","rule":"Keep modules small."}]}"#,
    );
    crate::sync_project(root.path());
    write_file(root.path(), PROJECT_RULE_FILE, "{ not json");

    let text = fs::read_to_string(&record).expect("read the record");
    let retired = format!("{text}\"shared/retired.md\" = \"{}\"\n", "0".repeat(64));
    fs::write(&record, retired).expect("record a retired guide");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(
        message(&problems, "docs/stomme/shared/retired.md").contains("recorded but not owned"),
        "{problems:?}"
    );
    assert!(
        !reported(&problems, "docs/stomme/ocr-rules/source.md"),
        "{problems:?}"
    );
}

#[test]
fn check_reports_an_invalid_project_rule_file_without_a_stale_rule_problem() {
    let root = complete_project();

    write_file(
        root.path(),
        PROJECT_RULE_FILE,
        r#"{"rules":[{"name":"rule-2", "path":"src/**","rule":"Keep modules small."}]}"#,
    );
    crate::sync_project(root.path());
    write_file(root.path(), PROJECT_RULE_FILE, "{ not json");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(problems[0].path, PROJECT_RULE_FILE);
    assert_eq!(problems[0].rule, Rule::SyncedFiles);
    assert!(
        !reported(&problems, "docs/stomme/ocr-rules.json"),
        "{problems:?}"
    );
}

#[test]
fn check_reports_a_directory_at_the_rule_file_with_an_invalid_project_rule_file() {
    let root = complete_project();
    let path = "docs/stomme/ocr-rules.json";

    write_file(root.path(), PROJECT_RULE_FILE, "{ not json");
    fs::remove_file(root.path().join(path)).expect("remove the rule file");
    fs::create_dir(root.path().join(path)).expect("create a directory in its place");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");
    let problem = problems
        .iter()
        .find(|problem| problem.path == path && problem.rule == Rule::SyncedFiles)
        .expect("the output path is reported");

    assert!(
        problem.message.contains("not a regular file"),
        "{problem:?}"
    );
}

#[test]
fn check_reports_an_invalid_project_rule_file_when_the_output_parent_is_a_file() {
    let root = complete_project();

    write_file(root.path(), PROJECT_RULE_FILE, "{ not json");
    fs::remove_dir_all(root.path().join("docs/stomme")).expect("remove the synced output");
    write_file(root.path(), "docs/stomme", "not a folder\n");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, PROJECT_RULE_FILE), "{problems:?}");
    assert!(reported(&problems, "docs/stomme"), "{problems:?}");
}

#[cfg(unix)]
#[test]
fn check_reports_a_symlinked_shared_folder() {
    use std::os::unix::fs::symlink;

    let root = complete_project();
    let outside = tempfile::tempdir().expect("create an outside directory");

    fs::rename(
        root.path().join("docs/stomme/shared"),
        outside.path().join("shared"),
    )
    .expect("move shared outside the project");
    symlink(
        outside.path().join("shared"),
        root.path().join("docs/stomme/shared"),
    )
    .expect("create the symlink");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");
    let problem =
        synced_problem(&problems, "docs/stomme/shared").expect("the symlinked folder is reported");

    assert!(problem.message.contains("is a symlink"), "{problem:?}");
}

fn rewrite_record(root: &Path, change: impl FnOnce(&mut Record)) {
    let mut record = Record::read(root, &sync::FileEffects::filesystem())
        .expect("read the record")
        .expect("the record exists");

    change(&mut record);

    let text = toml::to_string(&record).expect("serialize the record");

    write_file(root, RECORD_FILE, &text);
}

fn synced_problem<'a>(problems: &'a [Problem], path: &str) -> Option<&'a Problem> {
    problems
        .iter()
        .find(|problem| problem.path == path && problem.rule == Rule::SyncedFiles)
}

fn reported(problems: &[Problem], path: &str) -> bool {
    synced_problem(problems, path).is_some()
}

fn message<'a>(problems: &'a [Problem], path: &str) -> &'a str {
    synced_problem(problems, path)
        .map(|problem| problem.message.as_str())
        .unwrap_or_else(|| panic!("{path} is not reported: {problems:?}"))
}

#[test]
fn check_reports_a_missing_synced_file() {
    let root = complete_project();
    let path = "docs/stomme/shared/coding.md";

    fs::remove_file(root.path().join(path)).expect("remove the synced file");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, path), "{problems:?}");
}

#[test]
fn check_reports_an_extra_file_under_docs_stomme() {
    let root = complete_project();
    let path = "docs/stomme/extra.md";

    write_file(root.path(), path, "extra\n");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, path), "{problems:?}");
}

#[test]
fn check_reports_a_missing_record() {
    let root = complete_project();

    fs::remove_file(root.path().join(RECORD_FILE)).expect("remove the record");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, RECORD_FILE), "{problems:?}");
}

#[test]
fn check_reports_a_malformed_record_with_an_invalid_project_rule_file() {
    let root = complete_project();

    write_file(root.path(), RECORD_FILE, "not toml\n");
    write_file(root.path(), PROJECT_RULE_FILE, "{ not json");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(
        message(&problems, PROJECT_RULE_FILE).contains("is not valid JSON"),
        "{problems:?}"
    );
    assert!(
        message(&problems, RECORD_FILE).contains("is malformed"),
        "{problems:?}"
    );
}

#[test]
fn check_reports_a_nested_parent_file_with_an_invalid_project_rule_file() {
    let root = complete_project();

    write_file(root.path(), PROJECT_RULE_FILE, "{ not json");
    fs::remove_dir_all(root.path().join("docs/stomme/shared")).expect("remove the shared folder");
    write_file(root.path(), "docs/stomme/shared", "not a folder\n");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(
        message(&problems, PROJECT_RULE_FILE).contains("is not valid JSON"),
        "{problems:?}"
    );
    assert!(
        message(&problems, "docs/stomme/shared").contains("is not a regular file"),
        "{problems:?}"
    );
}

#[test]
fn check_reports_a_malformed_record() {
    let root = complete_project();

    write_file(root.path(), RECORD_FILE, "not toml\n");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, RECORD_FILE), "{problems:?}");
}

#[test]
fn check_reports_a_record_version_that_differs() {
    let root = complete_project();

    rewrite_record(root.path(), |record| record.version = "9.9.9".to_string());

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");
    let problem = problems
        .iter()
        .find(|problem| problem.path == RECORD_FILE)
        .expect("the record is reported");

    assert!(problem.message.contains("9.9.9"), "{problem:?}");
    assert!(
        problem.message.contains(env!("CARGO_PKG_VERSION")),
        "{problem:?}"
    );
}

#[test]
fn check_reports_a_record_hash_that_differs() {
    let root = complete_project();
    let path = "docs/stomme/shared/coding.md";

    rewrite_record(root.path(), |record| {
        let key = owned::record_key(path).expect("a project path");

        record.files.insert(key.to_string(), "0".repeat(64));
    });

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, path), "{problems:?}");
}

#[test]
fn check_reports_a_synced_file_missing_from_the_record() {
    let root = complete_project();
    let path = "docs/stomme/shared/coding.md";

    rewrite_record(root.path(), |record| {
        record
            .files
            .remove(owned::record_key(path).expect("a project path"));
    });

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");
    let problem = problems
        .iter()
        .find(|problem| problem.path == path && problem.rule == Rule::SyncedFiles)
        .expect("the file is reported");

    assert!(
        problem.message.contains("not in the ownership record"),
        "{problem:?}"
    );
}

#[cfg(unix)]
#[test]
fn check_reports_a_non_utf8_entry_name() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;

    let root = complete_project();
    let folder = root
        .path()
        .join("docs/stomme")
        .join(OsStr::from_bytes(b"\xff"));

    fs::create_dir_all(&folder).expect("create a folder with a non-UTF-8 name");
    fs::write(folder.join("extra.md"), "extra\n").expect("write the extra file");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");
    let problem = problems
        .iter()
        .find(|problem| problem.message.contains("UTF-8"))
        .expect("the entry is reported");

    assert!(problem.path.contains("\\xFF"), "{problem:?}");
    assert_eq!(problem.rule, Rule::SyncedFiles);
}

#[test]
fn check_reports_a_recorded_file_that_is_not_owned() {
    let root = complete_project();
    let path = "docs/stomme/old.md";

    rewrite_record(root.path(), |record| {
        let key = owned::record_key(path).expect("a project path");

        record.files.insert(key.to_string(), "0".repeat(64));
    });

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, path), "{problems:?}");
}

#[test]
fn check_reports_a_directory_where_a_synced_file_belongs() {
    let root = complete_project();
    let path = "docs/stomme/shared/coding.md";

    fs::remove_file(root.path().join(path)).expect("remove the synced file");
    fs::create_dir(root.path().join(path)).expect("create a directory in its place");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, path), "{problems:?}");
}

#[cfg(unix)]
#[test]
fn check_reports_a_symlinked_docs_folder() {
    use std::os::unix::fs::symlink;

    let root = complete_project();
    let outside = tempfile::tempdir().expect("create an outside directory");

    fs::rename(root.path().join("docs"), outside.path().join("docs"))
        .expect("move docs outside the project");
    symlink(outside.path().join("docs"), root.path().join("docs")).expect("create the symlink");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, "docs"), "{problems:?}");
}

#[cfg(unix)]
#[test]
fn check_reports_a_symlinked_docs_stomme_folder() {
    use std::os::unix::fs::symlink;

    let root = complete_project();
    let outside = tempfile::tempdir().expect("create an outside directory");

    fs::rename(
        root.path().join("docs/stomme"),
        outside.path().join("stomme"),
    )
    .expect("move docs/stomme outside the project");
    symlink(
        outside.path().join("stomme"),
        root.path().join("docs/stomme"),
    )
    .expect("create the symlink");

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(reported(&problems, "docs/stomme"), "{problems:?}");
}

#[test]
fn check_reports_an_edited_agents_block() {
    let root = complete_project();
    let path = crate::agents_block::PATH;
    let text = fs::read_to_string(root.path().join(path)).expect("read AGENTS.md");
    let range = crate::agents_block::find(&text)
        .expect("find the block")
        .expect("the block exists");
    let edited = format!(
        "{}{}\nedited\n{}\n{}",
        &text[..range.start],
        crate::agents_block::START,
        crate::agents_block::END,
        &text[range.end..]
    );

    write_file(root.path(), path, &edited);

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(
        problems
            .iter()
            .any(|problem| problem.path == path && problem.rule == Rule::AgentsBlock),
        "{problems:?}"
    );
}

#[test]
fn check_reports_a_missing_agents_marker() {
    let root = complete_project();
    let path = crate::agents_block::PATH;
    let text = fs::read_to_string(root.path().join(path)).expect("read AGENTS.md");
    let without_end = text.replace(&format!("{}\n", crate::agents_block::END), "");

    write_file(root.path(), path, &without_end);

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");

    assert!(
        problems
            .iter()
            .any(|problem| problem.path == path && problem.rule == Rule::AgentsBlock),
        "{problems:?}"
    );
}

#[test]
fn check_reports_an_agents_block_missing_from_the_record() {
    let root = complete_project();
    let path = crate::agents_block::PATH;

    rewrite_record(root.path(), |record| {
        record.agents = None;
    });

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");
    let problem = problems
        .iter()
        .find(|problem| problem.path == path && problem.rule == Rule::AgentsBlock)
        .expect("the block is reported");

    assert!(
        problem.message.contains("not in the ownership record"),
        "{problem:?}"
    );
}

#[test]
fn check_reports_an_agents_block_record_hash_that_differs() {
    let root = complete_project();
    let path = crate::agents_block::PATH;

    rewrite_record(root.path(), |record| {
        record.agents = Some("0".repeat(64));
    });

    let problems = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("check the project");
    let problem = problems
        .iter()
        .find(|problem| problem.path == path && problem.rule == Rule::AgentsBlock)
        .expect("the block is reported");

    assert!(
        problem
            .message
            .contains("does not match the ownership record"),
        "{problem:?}"
    );
}

#[test]
fn check_reports_a_failed_read_of_the_agents_block() {
    let root = complete_project();
    let files = sync::FileEffects {
        read: deny_agents_block,
        ..sync::FileEffects::filesystem()
    };

    let error = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &files,
    )
    .expect_err("the read fails");
    let cause = error
        .chain()
        .find_map(|cause| cause.downcast_ref::<io::Error>())
        .expect("the I/O error is in the chain");

    assert_eq!(cause.kind(), io::ErrorKind::PermissionDenied);
    assert_eq!(
        error.to_string(),
        format!(
            "Could not read {}",
            root.path().join(crate::agents_block::PATH).display()
        )
    );
}

fn deny_agents_block(path: &Path) -> io::Result<Vec<u8>> {
    if is_agents_block(path) {
        return Err(io::Error::from(io::ErrorKind::PermissionDenied));
    }

    fs::read(path)
}

#[test]
fn check_reports_a_failed_read_of_the_tau_config() {
    let root = complete_project();
    let files = sync::FileEffects {
        read_text: deny_tau_config,
        ..sync::FileEffects::filesystem()
    };

    let error = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &files,
    )
    .expect_err("the read fails");
    let cause = error
        .chain()
        .find_map(|cause| cause.downcast_ref::<io::Error>())
        .expect("the I/O error is in the chain");

    assert_eq!(cause.kind(), io::ErrorKind::PermissionDenied);
    assert_eq!(
        error.to_string(),
        format!("Could not read {}", full_check::TAU_CONFIG)
    );
}

fn deny_tau_config(path: &Path) -> io::Result<String> {
    if path.ends_with(full_check::TAU_CONFIG) {
        return Err(io::Error::from(io::ErrorKind::PermissionDenied));
    }

    fs::read_to_string(path)
}

#[test]
fn check_reports_a_failed_read_of_an_owned_file() {
    let root = complete_project();
    let path = "docs/stomme/shared/coding.md";
    let files = sync::FileEffects {
        read: deny_owned_file,
        ..sync::FileEffects::filesystem()
    };

    let error = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &files,
    )
    .expect_err("the read fails");
    let cause = error
        .chain()
        .find_map(|cause| cause.downcast_ref::<io::Error>())
        .expect("the I/O error is in the chain");

    assert_eq!(cause.kind(), io::ErrorKind::PermissionDenied);
    assert_eq!(
        error.to_string(),
        format!("Could not read {}", root.path().join(path).display())
    );
}

fn deny_owned_file(path: &Path) -> io::Result<Vec<u8>> {
    if is_owned_file(path) {
        return Err(io::Error::from(io::ErrorKind::PermissionDenied));
    }

    fs::read(path)
}

#[test]
fn check_reports_a_failed_metadata_lookup_of_the_agents_block() {
    let root = complete_project();
    let files = sync::FileEffects {
        inspect: deny_agents_block_metadata,
        ..sync::FileEffects::filesystem()
    };

    let error = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &files,
    )
    .expect_err("the metadata lookup fails");
    let cause = error
        .chain()
        .find_map(|cause| cause.downcast_ref::<io::Error>())
        .expect("the I/O error is in the chain");

    assert_eq!(cause.kind(), io::ErrorKind::PermissionDenied);
    assert_eq!(
        error.to_string(),
        format!(
            "Could not read {}",
            root.path().join(crate::agents_block::PATH).display()
        )
    );
}

fn deny_agents_block_metadata(path: &Path) -> io::Result<fs::Metadata> {
    if is_agents_block(path) {
        return Err(io::Error::from(io::ErrorKind::PermissionDenied));
    }

    fs::symlink_metadata(path)
}

#[test]
fn check_reports_a_failed_metadata_lookup_of_an_owned_file() {
    let root = complete_project();
    let path = "docs/stomme/shared/coding.md";
    let files = sync::FileEffects {
        inspect: deny_owned_file_metadata,
        ..sync::FileEffects::filesystem()
    };

    let error = check(
        root.path(),
        &selection(root.path()),
        layer::catalog(),
        &files,
    )
    .expect_err("the metadata lookup fails");
    let cause = error
        .chain()
        .find_map(|cause| cause.downcast_ref::<io::Error>())
        .expect("the I/O error is in the chain");

    assert_eq!(cause.kind(), io::ErrorKind::PermissionDenied);
    assert_eq!(
        error.to_string(),
        format!("Could not read {}", root.path().join(path).display())
    );
}

fn deny_owned_file_metadata(path: &Path) -> io::Result<fs::Metadata> {
    if is_owned_file(path) {
        return Err(io::Error::from(io::ErrorKind::PermissionDenied));
    }

    fs::symlink_metadata(path)
}

fn is_agents_block(path: &Path) -> bool {
    path.ends_with(crate::agents_block::PATH)
}

fn is_owned_file(path: &Path) -> bool {
    path.ends_with("docs/stomme/shared/coding.md")
}

#[test]
fn check_does_not_fail_when_the_tau_config_has_no_full_check_command() {
    let cases = [
        ("missing", "{}"),
        ("invalid json", "{ not json"),
        (
            "line break",
            r#"{"fullCheck":{"argv":["cargo","xtask\ncheck"]}}"#,
        ),
    ];

    for (case, text) in cases {
        let root = complete_project();

        write_file(root.path(), full_check::TAU_CONFIG, text);

        let problems = check(
            root.path(),
            &selection(root.path()),
            layer::catalog(),
            &sync::FileEffects::filesystem(),
        )
        .unwrap_or_else(|error| panic!("{case}: {error:?}"));
        let block_problems: Vec<&Problem> = problems
            .iter()
            .filter(|problem| problem.path == crate::agents_block::PATH)
            .collect();

        assert_eq!(block_problems.len(), 1, "{case}: {problems:?}");
        assert_eq!(block_problems[0].rule, Rule::AgentsBlock, "{case}");
    }
}
