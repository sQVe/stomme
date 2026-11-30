use std::fs;
use std::path::{Path, PathBuf};

use tempfile::TempDir;
use thiserror::Error;

use super::*;
use crate::test_support::temporary_directory;

const ANY_TAG: &str = "*";
const RELEASE_TAG: (&str, &str) = ("v-release.yml", "v**[0-9]+.[0-9]+.[0-9]+*");
const RELEASE_TRIGGER: &str =
    "on:\n  pull_request:\n  push:\n    tags:\n      - 'v**[0-9]+.[0-9]+.[0-9]+*'\n";

fn is_workflow(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension == "yml" || extension == "yaml")
}

fn release_tag_problems(directory: &Path) -> Vec<String> {
    let mut problems = Vec::new();

    if directory.join("release.yml").exists() {
        problems
            .push("release.yml still exists; the Release workflow is v-release.yml".to_string());
    }

    let (release_file, release_pattern) = RELEASE_TAG;
    let mut starts_on_the_release_tag = false;

    for (name, workflow) in workflow_files(directory) {
        let patterns = match tag_push_patterns(&workflow) {
            Ok(patterns) => patterns,
            Err(error) => {
                problems.push(format!("{name}: {error}"));
                continue;
            }
        };

        for pattern in patterns {
            if name == release_file && pattern == release_pattern {
                starts_on_the_release_tag = true;
                continue;
            }

            problems.push(format!(
                "{name} can start on a tag push matching '{pattern}'"
            ));
        }
    }

    if !starts_on_the_release_tag {
        problems.push(format!(
            "{release_file} has no '{release_pattern}' tag push"
        ));
    }

    problems
}

fn workflow_files(directory: &Path) -> Vec<(String, String)> {
    let mut paths: Vec<PathBuf> = fs::read_dir(directory)
        .expect("read the workflows folder")
        .map(|entry| entry.expect("read a workflow entry").path())
        .filter(|path| is_workflow(path))
        .collect();

    paths.sort();

    paths
        .into_iter()
        .map(|path| {
            let name = path
                .file_name()
                .expect("a workflow file has a name")
                .to_string_lossy()
                .into_owned();
            let workflow = fs::read_to_string(&path).expect("read a workflow");

            (name, workflow)
        })
        .collect()
}

fn release_workflows(extra: &[(&str, &str)]) -> TempDir {
    let directory = temporary_directory();

    write_file(directory.path(), RELEASE_TAG.0, RELEASE_TRIGGER);

    for (name, workflow) in extra {
        write_file(directory.path(), name, workflow);
    }

    directory
}

#[derive(Debug, Error, PartialEq, Eq)]
enum TriggerError {
    #[error("the workflow declares no on: trigger")]
    NoTrigger,
    #[error("the guard cannot read the trigger line `{0}`")]
    Unreadable(String),
}

#[derive(Clone, Copy)]
struct TriggerLine<'a> {
    indent: usize,
    text: &'a str,
}

struct PushFilter<'a> {
    key: &'a str,
    values: Vec<String>,
    line: &'a str,
}

fn tag_push_patterns(workflow: &str) -> Result<Vec<String>, TriggerError> {
    let lines = trigger_lines(workflow);
    let trigger = lines
        .iter()
        .position(|line| line.indent == 0 && line.text.starts_with("on:"));

    let Some(index) = trigger else {
        return Err(TriggerError::NoTrigger);
    };

    let line = lines[index];
    let value = line
        .text
        .strip_prefix("on:")
        .expect("the line starts with on:");
    let value = strip_comment(value).trim();

    if value.is_empty() {
        return trigger_block_patterns(block_after(&lines, index));
    }

    event_patterns(value).ok_or_else(|| TriggerError::Unreadable(line.text.to_string()))
}

fn trigger_block_patterns(lines: &[TriggerLine<'_>]) -> Result<Vec<String>, TriggerError> {
    let mut patterns = Vec::new();
    let mut index = 0;

    while index < lines.len() {
        let line = lines[index];
        let children = block_after(lines, index);

        let Some((key, _)) = line.text.split_once(':') else {
            return Err(TriggerError::Unreadable(line.text.to_string()));
        };

        if strip_quotes(key.trim()) == "push" {
            patterns.extend(push_patterns(line.text, children)?);
        }

        index += 1 + children.len();
    }

    Ok(patterns)
}

fn block_after<'a>(lines: &'a [TriggerLine<'a>], index: usize) -> &'a [TriggerLine<'a>] {
    let parent = lines[index].indent;
    let rest = &lines[index + 1..];
    let length = rest
        .iter()
        .position(|line| line.indent <= parent)
        .unwrap_or(rest.len());

    &rest[..length]
}

fn push_patterns(line: &str, children: &[TriggerLine<'_>]) -> Result<Vec<String>, TriggerError> {
    let (_, value) = line
        .split_once(':')
        .expect("a push trigger line has a key and a value");
    let value = strip_comment(value).trim();

    if value.is_empty() {
        return filter_patterns(&block_filters(children)?);
    }

    let filters = flow_filters(line).ok_or_else(|| TriggerError::Unreadable(line.to_string()))?;

    filter_patterns(&filters)
}

fn block_filters<'a>(lines: &'a [TriggerLine<'a>]) -> Result<Vec<PushFilter<'a>>, TriggerError> {
    let mut filters: Vec<PushFilter<'a>> = Vec::new();
    let mut key_indent = None;

    for line in lines {
        if let Some(item) = list_item(line.text) {
            let Some(filter) = filters.last_mut() else {
                return Err(TriggerError::Unreadable(line.text.to_string()));
            };

            filter
                .values
                .push(strip_quotes(strip_comment(item)).to_string());
            continue;
        }

        let indent = *key_indent.get_or_insert(line.indent);

        if line.indent != indent {
            return Err(TriggerError::Unreadable(line.text.to_string()));
        }

        let Some((key, value)) = line.text.split_once(':') else {
            return Err(TriggerError::Unreadable(line.text.to_string()));
        };

        let Some(values) = filter_values(value) else {
            return Err(TriggerError::Unreadable(line.text.to_string()));
        };

        filters.push(PushFilter {
            key: strip_quotes(key.trim()),
            values,
            line: line.text,
        });
    }

    Ok(filters)
}

fn flow_filters(line: &str) -> Option<Vec<PushFilter<'_>>> {
    let (_, value) = line.split_once(':')?;
    let inner = strip_comment(value)
        .trim()
        .strip_prefix('{')?
        .strip_suffix('}')?;
    let mut filters = Vec::new();

    for entry in split_flow(inner) {
        let (key, value) = entry.split_once(':')?;

        filters.push(PushFilter {
            key: strip_quotes(key.trim()),
            values: filter_values(value)?,
            line,
        });
    }

    Some(filters)
}

fn filter_values(value: &str) -> Option<Vec<String>> {
    let value = strip_comment(value).trim();

    if value.is_empty() {
        return Some(Vec::new());
    }

    if value.starts_with('{') {
        return None;
    }

    if value.starts_with('[') {
        return inline_list(value);
    }

    Some(vec![strip_quotes(value).to_string()])
}

fn filter_patterns(filters: &[PushFilter<'_>]) -> Result<Vec<String>, TriggerError> {
    let mut tags: Option<&[String]> = None;
    let mut ignores_tags = false;
    let mut restricts_branches = false;

    for filter in filters {
        match filter.key {
            "tags" => tags = Some(&filter.values),
            "tags-ignore" => ignores_tags = true,
            "branches" | "branches-ignore" => restricts_branches = true,
            "paths" | "paths-ignore" => {}
            _ => return Err(TriggerError::Unreadable(filter.line.to_string())),
        }
    }

    if let Some(tags) = tags {
        return Ok(tags.to_vec());
    }

    if ignores_tags {
        return Ok(vec![ANY_TAG.to_string()]);
    }

    if restricts_branches {
        return Ok(Vec::new());
    }

    Ok(vec![ANY_TAG.to_string()])
}

fn event_patterns(value: &str) -> Option<Vec<String>> {
    let value = strip_quotes(value);

    if value == "push" {
        return Some(vec![ANY_TAG.to_string()]);
    }

    if let Some(events) = inline_list(value) {
        let starts_on_push = events.iter().any(|event| event == "push");

        return Some(if starts_on_push {
            vec![ANY_TAG.to_string()]
        } else {
            Vec::new()
        });
    }

    let is_event_name = value
        .chars()
        .all(|character| character.is_ascii_lowercase() || character == '_');

    if is_event_name {
        return Some(Vec::new());
    }

    None
}

fn split_flow(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut depth = 0usize;
    let mut start = 0;

    for (index, character) in text.char_indices() {
        match character {
            '[' | '{' => depth += 1,
            ']' | '}' => depth = depth.saturating_sub(1),
            ',' if depth == 0 => {
                parts.push(&text[start..index]);
                start = index + 1;
            }
            _ => {}
        }
    }

    parts.push(&text[start..]);

    parts
        .into_iter()
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect()
}

fn trigger_lines(workflow: &str) -> Vec<TriggerLine<'_>> {
    workflow
        .lines()
        .filter_map(|line| {
            let trimmed = line.trim();

            if trimmed.starts_with('#') {
                return None;
            }

            let text = strip_comment(trimmed).trim();

            if text.is_empty() {
                return None;
            }

            Some(TriggerLine {
                indent: indentation(line),
                text,
            })
        })
        .collect()
}

fn list_item(text: &str) -> Option<&str> {
    let rest = text.strip_prefix('-')?;

    if rest.starts_with(char::is_whitespace) {
        return Some(rest.trim());
    }

    None
}

fn inline_list(text: &str) -> Option<Vec<String>> {
    let inner = text.strip_prefix('[')?.strip_suffix(']')?;

    Some(
        inner
            .split(',')
            .map(|item| strip_quotes(strip_comment(item.trim())))
            .filter(|item| !item.is_empty())
            .map(str::to_string)
            .collect(),
    )
}

fn indentation(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

#[cfg(test)]
mod tests;
