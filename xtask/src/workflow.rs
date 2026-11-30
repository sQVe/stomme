use std::fs;
use std::path::Path;
use std::process::Command;

use crate::git_isolation::isolate_git;

mod ci;
mod release_tag;
mod sync_update;

const TOKEN_ACTION: &str = "actions/create-github-app-token";
const CONTENTS: &str = "permission-contents";

fn permission_problems(workflow: &str) -> Vec<String> {
    let mut token_lines = Vec::new();
    let mut read_contents_lines = Vec::new();
    let mut problems = Vec::new();

    for (index, line) in workflow.lines().enumerate() {
        let number = index + 1;

        if line.contains(TOKEN_ACTION) {
            token_lines.push(number);
        }

        let Some((key, value)) = permission_entry(line) else {
            continue;
        };

        if key == CONTENTS && value == "read" {
            read_contents_lines.push(number);
        }

        if value != "read" {
            problems.push(format!("line {number}: {key} is {value}"));
        }
    }

    let token_steps = token_lines.len();

    if token_steps == 0 {
        problems.push("line 1: no app token step".to_string());
    } else if read_contents_lines.len() != token_steps {
        problems.push(format!(
            "line {}: found {} permission-contents: read lines for {} token steps",
            token_lines[0],
            read_contents_lines.len(),
            token_steps
        ));
    }

    problems
}

fn permission_entry(line: &str) -> Option<(&str, &str)> {
    let trimmed = line.trim();
    let entry = trimmed.strip_prefix("- ").unwrap_or(trimmed).trim();

    if entry.starts_with('#') {
        return None;
    }

    let (key, value) = entry.split_once(':')?;
    let key = strip_quotes(key.trim());
    let value = strip_quotes(strip_comment(value.trim()));

    if key.starts_with("permission-") {
        Some((key, value))
    } else {
        None
    }
}

fn strip_comment(value: &str) -> &str {
    match value.find(" #") {
        Some(index) => value[..index].trim(),
        None => value,
    }
}

fn strip_quotes(text: &str) -> &str {
    let unquoted = text
        .strip_prefix('\'')
        .and_then(|rest| rest.strip_suffix('\''))
        .or_else(|| {
            text.strip_prefix('"')
                .and_then(|rest| rest.strip_suffix('"'))
        });

    unquoted.unwrap_or(text)
}

fn write_file(root: &Path, path: &str, contents: &str) {
    let path = root.join(path);
    let parent = path.parent().expect("the file has a parent folder");

    fs::create_dir_all(parent).expect("create the file's folder");
    fs::write(&path, contents).expect("write the file");
}

fn isolated_command(program: &str, directory: &Path) -> Command {
    let mut command = Command::new(program);

    command
        .current_dir(directory)
        .env("HOME", directory)
        .env("XDG_CONFIG_HOME", directory);
    isolate_git(&mut command);

    command
}

fn step_script(step: &str) -> String {
    let script = step
        .split_once("        run: |\n")
        .unwrap_or_else(|| panic!("the step runs a script: {step}"))
        .1;

    script
        .lines()
        .map(|line| line.strip_prefix("          ").unwrap_or(line))
        .collect::<Vec<_>>()
        .join("\n")
}

fn workflow_steps(workflow: &str) -> Vec<&str> {
    let mut steps = Vec::new();
    let mut remaining = workflow;

    while let Some(start) = remaining.find("\n      - ") {
        let step = &remaining[start + 1..];
        let end = step.find("\n      - ").unwrap_or(step.len());
        steps.push(&step[..end]);
        remaining = &step[end..];
    }

    steps
}

fn workflow_step<'a>(steps: &[&'a str], name: &str) -> &'a str {
    let header = format!("      - name: {name}\n");

    steps
        .iter()
        .copied()
        .find(|step| step.starts_with(header.as_str()))
        .unwrap_or_else(|| panic!("the workflow has a step named {name}"))
}

fn workflow_step_index(steps: &[&str], name: &str) -> usize {
    let header = format!("      - name: {name}\n");

    steps
        .iter()
        .position(|step| step.starts_with(header.as_str()))
        .unwrap_or_else(|| panic!("the workflow has a step named {name}"))
}

fn step_index_containing(steps: &[&str], marker: &str) -> usize {
    steps
        .iter()
        .position(|step| step.contains(marker))
        .unwrap_or_else(|| panic!("the workflow has a step with {marker}"))
}

fn step_if(step: &str) -> Option<&str> {
    step.lines()
        .find_map(|line| line.strip_prefix("        if: "))
}

fn workflow_jobs(workflow: &str) -> Vec<(&str, &str)> {
    let body = workflow
        .split_once("\njobs:\n")
        .unwrap_or_else(|| panic!("the workflow declares jobs"))
        .1;
    let mut jobs = Vec::new();
    let mut current: Option<(usize, &str)> = None;
    let mut offset = 0;

    for line in body.split_inclusive('\n') {
        if let Some(name) = job_header(line) {
            if let Some((start, previous)) = current.take() {
                jobs.push((previous, &body[start..offset]));
            }

            current = Some((offset, name));
        }

        offset += line.len();
    }

    if let Some((start, name)) = current {
        jobs.push((name, &body[start..]));
    }

    jobs
}

fn job_header(line: &str) -> Option<&str> {
    let line = line.strip_suffix('\n').unwrap_or(line);
    let name = line.strip_prefix("  ")?.strip_suffix(':')?;

    if name.is_empty() || name.starts_with(' ') || name.starts_with('#') {
        return None;
    }

    Some(name)
}

fn workflow_job<'a>(workflow: &'a str, name: &str) -> &'a str {
    workflow_jobs(workflow)
        .into_iter()
        .find(|(job, _)| *job == name)
        .unwrap_or_else(|| panic!("the workflow has a job named {name}"))
        .1
}

fn job_steps<'a>(workflow: &'a str, job: &str) -> Vec<&'a str> {
    workflow_steps(workflow_job(workflow, job))
}

#[cfg(test)]
mod tests;
