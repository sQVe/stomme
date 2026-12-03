use std::collections::BTreeSet;
use std::io;
use std::path::Path;

use anyhow::Context as _;

use super::Problem;
use crate::agents_block;
use crate::config::Selection;
use crate::full_check::{self, FullCheckError};
use crate::layer::Catalog;
use crate::ocr_rules;
use crate::owned;
use crate::rule::Rule;
use crate::sync::{self, RECORD_FILE, Record, RecordState};
use crate::synced_tree::{self, WalkError};

pub(super) fn check(
    root: &Path,
    selection: &Selection,
    catalog: &Catalog,
    files: &sync::FileEffects,
) -> anyhow::Result<Vec<Problem>> {
    let mut problems = Vec::new();
    let mut invalid_project_rules = false;
    let project = match ocr_rules::read_project(root, &files.ocr_rules_read()) {
        Ok(project) => project,
        Err(error) => {
            problems.push(problem(ocr_rules::PROJECT_RULE_FILE, &error.to_string()));
            invalid_project_rules = true;

            None
        }
    };
    let owned = owned::owned_set(selection, catalog, project.as_ref());

    if let Some(problem) = parent_problem(root, RECORD_FILE, files) {
        problems.push(problem);

        return Ok(problems);
    }

    for file in &owned {
        if let Some(problem) = parent_problem(root, &file.path, files) {
            problems.push(problem);

            return Ok(problems);
        }
    }

    let record = match Record::read(root, files) {
        Ok(Some(record)) => record,
        Ok(None) => {
            problems.push(problem(RECORD_FILE, "is missing; run `stomme sync`"));

            return Ok(problems);
        }
        Err(error) => {
            problems.push(problem(RECORD_FILE, &error.to_string()));

            return Ok(problems);
        }
    };

    if record.version != selection.version {
        let message = format!(
            "records version {}; this stomme is version {}; run `stomme sync`",
            record.version, selection.version
        );

        problems.push(problem(RECORD_FILE, &message));
    }

    let owned_paths: BTreeSet<&str> = owned.iter().map(|file| file.path.as_str()).collect();
    let owned_keys: BTreeSet<&str> = owned
        .iter()
        .filter_map(|file| owned::record_key(&file.path))
        .collect();
    let recorded_paths: BTreeSet<String> = record
        .files
        .keys()
        .map(|key| owned::project_path(key))
        .collect();
    let known_paths: BTreeSet<&str> = owned_paths
        .iter()
        .copied()
        .chain(recorded_paths.iter().map(String::as_str))
        .collect();

    for file in &owned {
        let Some(actual) = read_owned_file(root, file, &mut problems, files)? else {
            continue;
        };

        if invalid_project_rules && file.path == ocr_rules::RULE_FILE {
            check_owned_record(file, &actual, &record, &mut problems);

            continue;
        }

        check_owned_file(file, &actual, &record, &mut problems);
    }

    for key in record.files.keys() {
        // Without valid project rules, the project's rule texts cannot be rendered to compare.
        if invalid_project_rules && is_rule_text_key(key) {
            continue;
        }

        if !owned_keys.contains(key.as_str()) {
            let path = owned::project_path(key);

            problems.push(problem(
                &path,
                "is recorded but not owned by this stomme version; run `stomme sync`",
            ));
        }
    }

    check_block(root, selection, &record, &mut problems, files)?;
    check_extra_files(root, &known_paths, &mut problems, files)?;

    Ok(problems)
}

fn is_rule_text_key(key: &str) -> bool {
    owned::record_key(ocr_rules::RULE_TEXT_FOLDER)
        .and_then(|folder| key.strip_prefix(folder))
        .is_some_and(|rest| rest.starts_with('/'))
}

fn check_block(
    root: &Path,
    selection: &Selection,
    record: &Record,
    problems: &mut Vec<Problem>,
    files: &sync::FileEffects,
) -> anyhow::Result<()> {
    let path = root.join(agents_block::PATH);
    let metadata = match (files.inspect)(&path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => {
            return Err(error).with_context(|| format!("Could not read {}", path.display()));
        }
    };

    if !metadata.is_file() {
        problems.push(block_problem(
            agents_block::PATH,
            "is not a regular file; run `stomme sync`",
        ));

        return Ok(());
    }

    let bytes =
        (files.read)(&path).with_context(|| format!("Could not read {}", path.display()))?;
    let text = match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(_) => {
            problems.push(block_problem(
                agents_block::PATH,
                "is not valid UTF-8; run `stomme sync`",
            ));

            return Ok(());
        }
    };
    let argv = match full_check::read(root, &files.full_check_read()) {
        Ok(argv) => argv,
        Err(FullCheckError::Read { path, source }) => {
            return Err(source).with_context(|| format!("Could not read {path}"));
        }
        Err(
            FullCheckError::Missing
            | FullCheckError::InvalidJson { .. }
            | FullCheckError::LineBreak,
        ) => None,
    };
    let block = agents_block::render(selection, argv.as_deref());
    let range = match agents_block::find(&text) {
        Ok(Some(range)) => range,
        Ok(None) => {
            problems.push(block_problem(
                agents_block::PATH,
                "is missing the managed block; run `stomme sync`",
            ));

            return Ok(());
        }
        Err(error) => {
            problems.push(block_problem(agents_block::PATH, &error.to_string()));

            return Ok(());
        }
    };
    let current = &text[range];
    let actual = sync::hash(current.as_bytes());
    let expected = sync::hash(block.as_bytes());

    if actual != expected {
        problems.push(block_problem(
            agents_block::PATH,
            "differs from the synced block; run `stomme sync`",
        ));

        return Ok(());
    }

    match record.agents.as_deref() {
        Some(recorded) if recorded == actual => {}
        Some(_) => problems.push(block_problem(
            agents_block::PATH,
            "does not match the ownership record; run `stomme sync`",
        )),
        None => problems.push(block_problem(
            agents_block::PATH,
            "is not in the ownership record; run `stomme sync`",
        )),
    }

    Ok(())
}

fn read_owned_file(
    root: &Path,
    file: &owned::OwnedFile,
    problems: &mut Vec<Problem>,
    files: &sync::FileEffects,
) -> anyhow::Result<Option<String>> {
    let path = root.join(&file.path);
    let metadata = match (files.inspect)(&path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            problems.push(problem(&file.path, "is missing; run `stomme sync`"));

            return Ok(None);
        }
        Err(error) => {
            return Err(error).with_context(|| format!("Could not read {}", path.display()));
        }
    };

    if !metadata.is_file() {
        problems.push(problem(
            &file.path,
            "is not a regular file; run `stomme sync`",
        ));

        return Ok(None);
    }

    let bytes =
        (files.read)(&path).with_context(|| format!("Could not read {}", path.display()))?;

    Ok(Some(sync::hash(&bytes)))
}

fn check_owned_file(
    file: &owned::OwnedFile,
    actual: &str,
    record: &Record,
    problems: &mut Vec<Problem>,
) {
    let expected = sync::hash(file.content.as_bytes());

    if actual != expected {
        problems.push(problem(
            &file.path,
            "differs from the synced content; run `stomme sync`",
        ));

        return;
    }

    check_owned_record(file, actual, record, problems);
}

fn check_owned_record(
    file: &owned::OwnedFile,
    actual: &str,
    record: &Record,
    problems: &mut Vec<Problem>,
) {
    let key = owned::record_key(&file.path).expect("an owned path is under docs/stomme");

    match sync::record_state(Some(record), key, actual) {
        RecordState::Matches => {}
        RecordState::Differs => problems.push(problem(
            &file.path,
            "does not match the ownership record; run `stomme sync`",
        )),
        RecordState::Missing => problems.push(problem(
            &file.path,
            "is not in the ownership record; run `stomme sync`",
        )),
    }
}

fn check_extra_files(
    root: &Path,
    known: &BTreeSet<&str>,
    problems: &mut Vec<Problem>,
    files: &sync::FileEffects,
) -> anyhow::Result<()> {
    for item in synced_tree::files(root, &[RECORD_FILE, sync::LOCK_FILE], files.folder_read()) {
        let relative = match item {
            Ok(relative) => relative,
            Err(WalkError::Read { path, source } | WalkError::MissingRoot { path, source }) => {
                return Err(source).with_context(|| format!("Could not read {path}"));
            }
            Err(WalkError::NotUtf8 { path }) => {
                problems.push(problem(&path, "is not valid UTF-8; rename it"));
                continue;
            }
        };

        if !known.contains(relative.as_str()) {
            problems.push(problem(&relative, "is not owned by stomme; remove it"));
        }
    }

    Ok(())
}

fn problem(path: &str, message: &str) -> Problem {
    Problem {
        path: path.to_string(),
        rule: Rule::SyncedFiles,
        message: message.to_string(),
        key: None,
    }
}

fn block_problem(path: &str, message: &str) -> Problem {
    Problem {
        path: path.to_string(),
        rule: Rule::AgentsBlock,
        message: message.to_string(),
        key: None,
    }
}

fn parent_problem(root: &Path, path: &str, files: &sync::FileEffects) -> Option<Problem> {
    let error = sync::check_parent_folders(root, path, files).err()?;
    let path = match &error {
        sync::SyncError::SymlinkedFolder { path }
        | sync::SyncError::NotAFile { path }
        | sync::SyncError::Read { path, .. } => path.clone(),
        _ => String::new(),
    };

    Some(Problem {
        path,
        rule: Rule::SyncedFiles,
        message: error.to_string(),
        key: None,
    })
}

#[cfg(test)]
mod tests;
