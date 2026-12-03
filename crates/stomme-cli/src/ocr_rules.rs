use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use thiserror::Error;

use crate::config::{ROLES, normalize};
use crate::fence::{
    item_content_column, list_item_content, list_marker, opens_block, split_indent, unfenced_lines,
};
use crate::layer::Language;

pub(crate) const RULE_FILE: &str = "docs/stomme/ocr-rules.json";
pub(crate) const RULE_TEXT_FOLDER: &str = "docs/stomme/ocr-rules";
// OCR resolves a file-valued rule from the folder of the rule file that names it.
const RULE_TEXT_REFERENCE_FOLDER: &str = "ocr-rules";
pub(crate) const PROJECT_RULE_FILE: &str = ".opencodereview/rule.json";

const ROLE_ADR: &str =
    include_str!("../../../foundation/shared/adr/0004-roles-languages-and-layers.md");
const ROLE_MARKER_START: &str = "<!-- role:";
const ROLE_MARKER_END: &str = " -->";

const GUIDE_INTRO: &str = "Apply stomme's coding guides below. Each guide starts with its repository path. Resolve its relative links from that path, and read linked files with file_read.";
const GUIDE_OUTRO: &str = "Also apply the rules in the project's AGENTS.md and the decisions in docs/adr/ that cover the change. Read them with file_read.";

#[derive(Debug)]
pub(crate) struct ProjectRules {
    rules: Vec<ProjectRule>,
    include: Vec<String>,
    exclude: Vec<String>,
}

#[derive(Debug)]
struct ProjectRule {
    name: String,
    path: String,
    rule: String,
    language: Option<Language>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ProjectRulesFile {
    #[serde(default)]
    rules: Vec<ProjectRuleFile>,
    #[serde(default)]
    include: Vec<String>,
    #[serde(default)]
    exclude: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct ProjectRuleFile {
    #[serde(default)]
    name: String,
    path: String,
    rule: String,
    #[serde(default, deserialize_with = "present_value")]
    language: Option<Value>,
}

fn present_value<'de, D>(deserializer: D) -> Result<Option<Value>, D::Error>
where
    D: Deserializer<'de>,
{
    Value::deserialize(deserializer).map(Some)
}

pub(crate) struct Guide {
    pub(crate) path: String,
    pub(crate) text: &'static str,
}

pub(crate) struct LanguageGuides {
    pub(crate) rust: Guide,
    pub(crate) typescript: Guide,
}

pub(crate) struct Guides {
    pub(crate) general: Guide,
    pub(crate) languages: LanguageGuides,
    pub(crate) layers: Vec<Guide>,
}

#[derive(Serialize)]
struct Rendered {
    rules: Vec<Entry>,
    include: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    exclude: Vec<String>,
}

pub(crate) struct RuleFiles {
    pub(crate) json: String,
    pub(crate) texts: Vec<RuleText>,
}

pub(crate) struct RuleText {
    pub(crate) path: String,
    pub(crate) content: String,
}

#[derive(Serialize)]
struct Entry {
    path: String,
    rule: String,
    merge_system_rule: bool,
}

#[derive(Debug, Error)]
pub(crate) enum OcrRulesError {
    #[error("could not read {path}: {source}")]
    Read { path: String, source: io::Error },
    #[error("{path} is not valid JSON: {reason}")]
    InvalidJson { path: String, reason: String },
    #[error("{path} is not a rule file OCR accepts: {reason}")]
    Shape { path: String, reason: String },
    #[error("{path} rule {index} has an empty path")]
    EmptyPath { path: String, index: usize },
    #[error("{path} rule {index} has an empty rule")]
    EmptyRule { path: String, index: usize },
    #[error("{path} rule {index} has an unknown language {language}; use rust or typescript")]
    UnknownLanguage {
        path: String,
        index: usize,
        language: String,
    },
    #[error(
        "{path} rule {index} has a language {value} that is not a string; use rust or typescript"
    )]
    LanguageNotString {
        path: String,
        index: usize,
        value: String,
    },
    #[error("{path} is not a regular file")]
    NotAFile { path: String },
    #[error(
        "{path} rule {index} has no name; add a lowercase name such as \"packages\", which names its rule text file"
    )]
    MissingName { path: String, index: usize },
    #[error(
        "{path} rule {index} has the name {name:?}; use lowercase letters and digits, with single hyphens between words"
    )]
    InvalidName {
        path: String,
        index: usize,
        name: String,
    },
    #[error("{path} rule {index} repeats the name {name:?}; give each rule its own name")]
    DuplicateName {
        path: String,
        index: usize,
        name: String,
    },
    #[error(
        "{path} rule {index} has the name {name:?}, which the language rule text uses; choose another name"
    )]
    LanguageName {
        path: String,
        index: usize,
        name: String,
    },
    #[error("{path} rule {index} names {file}, which is not a relative path inside the project")]
    RuleTextOutside {
        path: String,
        index: usize,
        file: String,
    },
    #[error("could not read {file}, which {path} rule {index} names: {source}")]
    RuleTextRead {
        path: String,
        index: usize,
        file: String,
        source: io::Error,
    },
    #[error("{file}, which {path} rule {index} names, is reached through a symbolic link")]
    RuleTextThroughLink {
        path: String,
        index: usize,
        file: String,
    },
    #[error("{file}, which {path} rule {index} names, is not a regular file")]
    RuleTextNotAFile {
        path: String,
        index: usize,
        file: String,
    },
}

#[derive(Clone, Copy)]
pub(crate) struct FileRead {
    pub(crate) inspect: fn(&Path) -> io::Result<fs::Metadata>,
    pub(crate) read: fn(&Path) -> io::Result<Vec<u8>>,
}

pub(crate) fn read_project(
    root: &Path,
    files: &FileRead,
) -> Result<Option<ProjectRules>, OcrRulesError> {
    if !check_folder(root, files)? {
        return Ok(None);
    }

    let path = root.join(PROJECT_RULE_FILE);
    let Some(metadata) = entry_metadata(&path, files)? else {
        return Ok(None);
    };

    if !metadata.is_file() {
        return Err(not_a_file());
    }

    let bytes = (files.read)(&path).map_err(read_error)?;
    let value: Value =
        serde_json::from_slice(&bytes).map_err(|error| OcrRulesError::InvalidJson {
            path: PROJECT_RULE_FILE.to_string(),
            reason: error.to_string(),
        })?;

    let object = value.as_object().ok_or_else(not_an_object)?;

    if let Some(Value::Array(rules)) = object.get("rules") {
        for rule in rules {
            if !rule.is_object() {
                return Err(not_an_object());
            }
        }
    }

    let file: ProjectRulesFile = serde_json::from_slice(&bytes).map_err(shape_error)?;
    let mut project = ProjectRules::from_file(file)?;

    for (position, rule) in project.rules.iter_mut().enumerate() {
        if let Some(file) = rule_text_file(&rule.rule) {
            rule.rule = read_rule_text(root, file, position + 1, files)?;
        }
    }

    Ok(Some(project))
}

// OCR reads a rule as a file path when it has no space or line break and ends in one of these
// extensions, in any case. Anything else is the rule's own text.
const RULE_FILE_EXTENSIONS: [&str; 3] = [".md", ".markdown", ".txt"];

fn rule_text_file(rule: &str) -> Option<&str> {
    let lowercase = rule.to_ascii_lowercase();
    let file_extension = RULE_FILE_EXTENSIONS
        .iter()
        .any(|extension| lowercase.ends_with(extension));

    (file_extension && !rule.contains([' ', '\n'])).then_some(rule)
}

// The path without `.` and `..` parts, or None when it is absolute or leaves the project.
fn inside_project(path: &Path) -> Option<PathBuf> {
    let mut parts = Vec::new();

    for component in path.components() {
        match component {
            Component::Normal(part) => parts.push(part),
            Component::CurDir => {}
            Component::ParentDir => {
                parts.pop()?;
            }
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }

    Some(parts.iter().collect())
}

fn read_rule_text(
    root: &Path,
    file: &str,
    index: usize,
    files: &FileRead,
) -> Result<String, OcrRulesError> {
    let folder = Path::new(PROJECT_RULE_FILE)
        .parent()
        .expect("the project rule file lies inside a folder");
    let Some(relative) = inside_project(&folder.join(file)) else {
        return Err(OcrRulesError::RuleTextOutside {
            path: PROJECT_RULE_FILE.to_string(),
            index,
            file: file.to_string(),
        });
    };
    let read_failure = |source| OcrRulesError::RuleTextRead {
        path: PROJECT_RULE_FILE.to_string(),
        index,
        file: file.to_string(),
        source,
    };
    let mut path = root.to_path_buf();
    let mut parts = relative.components().peekable();

    while let Some(part) = parts.next() {
        path.push(part);

        if parts.peek().is_none() {
            break;
        }

        let folder = (files.inspect)(&path).map_err(read_failure)?;

        if folder.file_type().is_symlink() {
            return Err(OcrRulesError::RuleTextThroughLink {
                path: PROJECT_RULE_FILE.to_string(),
                index,
                file: file.to_string(),
            });
        }
    }

    let metadata = (files.inspect)(&path).map_err(read_failure)?;

    if !metadata.is_file() {
        return Err(OcrRulesError::RuleTextNotAFile {
            path: PROJECT_RULE_FILE.to_string(),
            index,
            file: file.to_string(),
        });
    }

    let bytes = (files.read)(&path).map_err(read_failure)?;
    let text = String::from_utf8(bytes)
        .map_err(|error| read_failure(io::Error::new(io::ErrorKind::InvalidData, error)))?;

    Ok(text.trim_end().to_string())
}

pub(crate) fn render(
    language: Language,
    guides: &Guides,
    roles: &BTreeMap<String, String>,
    project: Option<&ProjectRules>,
) -> RuleFiles {
    let selected = guides.selected(language);
    let selected_text = guide_text(&selected, &role_clauses(roles, &selected));
    let mut rules = Vec::new();
    let mut include = Vec::new();
    let mut exclude = Vec::new();

    let mut texts = Vec::new();
    let mut entry = |path: &str, name: &str, content: String| {
        texts.push(RuleText {
            path: format!("{RULE_TEXT_FOLDER}/{name}.md"),
            content: format!("{content}\n"),
        });
        rules.push(Entry {
            path: path.to_string(),
            rule: format!("{RULE_TEXT_REFERENCE_FOLDER}/{name}.md"),
            merge_system_rule: true,
        });
    };

    if let Some(project) = project {
        for rule in &project.rules {
            entry(
                &rule.path,
                &rule.name,
                rule_text(rule, guides, roles, &selected_text),
            );
        }

        for pattern in &project.include {
            push_unique(&mut include, pattern);
        }

        exclude.clone_from(&project.exclude);
    }

    for pattern in test_includes(language) {
        push_unique(&mut include, pattern);
    }

    if let Some(project) = project {
        for rule in &project.rules {
            let Some(rule_language) = rule.language else {
                continue;
            };

            for pattern in test_includes(rule_language) {
                push_unique(&mut include, pattern);
            }
        }
    }

    entry(
        language_glob(language),
        &language.to_string(),
        selected_text,
    );

    let document = Rendered {
        rules,
        include,
        exclude,
    };

    let mut text = serde_json::to_string_pretty(&document)
        .expect("a document of strings, lists, and booleans serializes");
    text.push('\n');

    RuleFiles { json: text, texts }
}

fn read_error(source: io::Error) -> OcrRulesError {
    OcrRulesError::Read {
        path: PROJECT_RULE_FILE.to_string(),
        source,
    }
}

fn check_folder(root: &Path, files: &FileRead) -> Result<bool, OcrRulesError> {
    let folder = Path::new(PROJECT_RULE_FILE)
        .parent()
        .expect("the project rule file lies inside a folder");

    match entry_metadata(&root.join(folder), files)? {
        Some(metadata) if metadata.is_dir() => Ok(true),
        Some(_) => Err(not_a_file()),
        None => Ok(false),
    }
}

fn entry_metadata(path: &Path, files: &FileRead) -> Result<Option<fs::Metadata>, OcrRulesError> {
    match (files.inspect)(path) {
        Ok(metadata) => Ok(Some(metadata)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(source) => Err(read_error(source)),
    }
}

fn not_a_file() -> OcrRulesError {
    OcrRulesError::NotAFile {
        path: PROJECT_RULE_FILE.to_string(),
    }
}

fn shape_error(error: serde_json::Error) -> OcrRulesError {
    OcrRulesError::Shape {
        path: PROJECT_RULE_FILE.to_string(),
        reason: error.to_string(),
    }
}

fn not_an_object() -> OcrRulesError {
    OcrRulesError::Shape {
        path: PROJECT_RULE_FILE.to_string(),
        reason: "expected an object".to_string(),
    }
}

impl ProjectRules {
    fn from_file(file: ProjectRulesFile) -> Result<Self, OcrRulesError> {
        let mut rules = Vec::with_capacity(file.rules.len());

        for (position, rule) in file.rules.into_iter().enumerate() {
            let index = position + 1;
            let rule = ProjectRule::from_file(rule, index)?;

            if rules
                .iter()
                .any(|earlier: &ProjectRule| earlier.name == rule.name)
            {
                return Err(OcrRulesError::DuplicateName {
                    path: PROJECT_RULE_FILE.to_string(),
                    index,
                    name: rule.name,
                });
            }

            rules.push(rule);
        }

        Ok(Self {
            rules,
            include: file.include,
            exclude: file.exclude,
        })
    }
}

impl ProjectRule {
    fn from_file(file: ProjectRuleFile, index: usize) -> Result<Self, OcrRulesError> {
        check_name(&file.name, index)?;

        if file.path.trim().is_empty() {
            return Err(OcrRulesError::EmptyPath {
                path: PROJECT_RULE_FILE.to_string(),
                index,
            });
        }

        if file.rule.trim().is_empty() {
            return Err(OcrRulesError::EmptyRule {
                path: PROJECT_RULE_FILE.to_string(),
                index,
            });
        }

        let language = match file.language {
            None => None,
            Some(Value::String(name)) => {
                Some(
                    Language::parse(&name).ok_or_else(|| OcrRulesError::UnknownLanguage {
                        path: PROJECT_RULE_FILE.to_string(),
                        index,
                        language: name,
                    })?,
                )
            }
            Some(value) => {
                return Err(OcrRulesError::LanguageNotString {
                    path: PROJECT_RULE_FILE.to_string(),
                    index,
                    value: value.to_string(),
                });
            }
        };

        Ok(Self {
            name: file.name,
            path: file.path,
            rule: file.rule,
            language,
        })
    }
}

fn check_name(name: &str, index: usize) -> Result<(), OcrRulesError> {
    if name.is_empty() {
        return Err(OcrRulesError::MissingName {
            path: PROJECT_RULE_FILE.to_string(),
            index,
        });
    }

    let word = |word: &str| {
        !word.is_empty()
            && word
                .chars()
                .all(|character| character.is_ascii_lowercase() || character.is_ascii_digit())
    };

    if !name.split('-').all(word) {
        return Err(OcrRulesError::InvalidName {
            path: PROJECT_RULE_FILE.to_string(),
            index,
            name: name.to_string(),
        });
    }

    if Language::parse(name).is_some() {
        return Err(OcrRulesError::LanguageName {
            path: PROJECT_RULE_FILE.to_string(),
            index,
            name: name.to_string(),
        });
    }

    Ok(())
}

impl Guides {
    fn selected(&self, language: Language) -> Vec<(&str, &str)> {
        let mut guides = self.general_and_language(language);
        guides.extend(
            self.layers
                .iter()
                .map(|guide| (guide.path.as_str(), guide.text)),
        );

        guides
    }

    fn general_and_language(&self, language: Language) -> Vec<(&str, &str)> {
        let guide = self.language(language);

        vec![
            (self.general.path.as_str(), self.general.text),
            (guide.path.as_str(), guide.text),
        ]
    }

    pub(crate) fn language(&self, language: Language) -> &Guide {
        match language {
            Language::Rust => &self.languages.rust,
            Language::TypeScript => &self.languages.typescript,
        }
    }
}

fn rule_text(
    rule: &ProjectRule,
    guides: &Guides,
    roles: &BTreeMap<String, String>,
    selected_text: &str,
) -> String {
    let Some(language) = rule.language else {
        return format!("{}\n\n{selected_text}", rule.rule);
    };
    let language_guides = guides.general_and_language(language);
    let language_text = guide_text(&language_guides, &role_clauses(roles, &language_guides));

    format!("{}\n\n{language_text}", rule.rule)
}

fn role_clauses(roles: &BTreeMap<String, String>, guides: &[(&str, &str)]) -> Vec<String> {
    let mut clauses = Vec::new();

    for role in ROLES {
        let Some(path) = roles.get(*role) else {
            continue;
        };
        let root = normalize(path);

        if root.is_empty() {
            continue;
        }

        let mut blocks = marked_blocks(ROLE_ADR, role);

        assert!(
            !blocks.is_empty(),
            "ADR 0004 marks no block for the declared role `{role}`"
        );

        for (_, text) in guides {
            blocks.extend(marked_blocks(text, role));
        }

        clauses.push(format!(
            "If the file path starts with {root}/, apply: {}",
            blocks.join("\n\n")
        ));
    }

    clauses
}

fn marked_blocks(text: &str, role: &str) -> Vec<String> {
    let lines: Vec<&str> = text.lines().collect();
    let mut blocks = Vec::new();

    for marker in marked_lines(&lines) {
        if marker.role == role {
            blocks.push(block_text(&lines, &marker));
        }
    }

    blocks
}

struct Marker<'a> {
    index: usize,
    start: usize,
    role: &'a str,
    content: &'a str,
}

fn marked_lines<'a>(lines: &[&'a str]) -> Vec<Marker<'a>> {
    let mut markers = Vec::new();

    for line in unfenced_lines(lines.iter().copied()) {
        let Some((role, content)) = marker(lines[line.index]) else {
            continue;
        };
        let opens_a_nested_item = line.item_start != line.index
            && list_marker(split_indent(lines[line.index]).1).is_some();
        let continues_a_nested_item = line.view.depth > 1;

        assert!(
            !(opens_a_nested_item || continues_a_nested_item),
            "a marked block is a top-level list item, not a nested one"
        );
        assert!(
            list_marker(split_indent(lines[line.item_start]).1).is_some(),
            "a marked block is a list item whose marker ends its last line"
        );
        assert!(
            !item_continues(lines, line.index, line.item_start),
            "a marked block is a list item whose marker ends its last line"
        );

        markers.push(Marker {
            index: line.index,
            start: line.item_start,
            role,
            content,
        });
    }

    markers
}

// A later line belongs to the item when it reaches the item's content column, even inside a code
// block that `unfenced_lines` hides, or when it is paragraph text right below the marker line. A
// blank line keeps the item open.
fn item_continues(lines: &[&str], marker_index: usize, start: usize) -> bool {
    let Some(column) = item_content_column(lines[start]) else {
        return false;
    };
    let following = &lines[marker_index + 1..];
    let Some(next) = following.iter().find(|line| !line.trim().is_empty()) else {
        return false;
    };
    let (indent, content) = split_indent(next);
    let is_adjacent = following
        .first()
        .is_some_and(|line| !line.trim().is_empty());
    let is_lazy = is_adjacent && !opens_block(content);

    indent >= column || is_lazy
}

fn marker(line: &str) -> Option<(&str, &str)> {
    let line = line.trim_end();
    let start = line.rfind(ROLE_MARKER_START)?;
    let rest = &line[start + ROLE_MARKER_START.len()..];
    let role = rest.strip_suffix(ROLE_MARKER_END)?;

    assert!(
        ROLES.contains(&role),
        "a block is marked for the unknown role `{role}`"
    );

    Some((role, &line[..start]))
}

// Removes `column` columns of indentation, the part the item's content column added, and writes
// the rest as spaces so a tab never survives into the text.
fn dedent(line: &str, column: usize) -> String {
    let (indent, content) = split_indent(line);

    if content.is_empty() {
        return String::new();
    }

    format!("{}{content}", " ".repeat(indent.saturating_sub(column)))
}

fn block_text(lines: &[&str], marker: &Marker<'_>) -> String {
    let mut block: Vec<&str> = lines[marker.start..marker.index].to_vec();

    block.push(marker.content.trim_end());

    let column = item_content_column(block[0]).expect("a marked block starts with a list item");
    let first = list_item_content(block[0]).expect("a marked block starts with a list item");
    let mut body = vec![first.to_string()];

    body.extend(block[1..].iter().map(|line| dedent(line, column)));

    body.join("\n")
}

pub(crate) fn without_marked_blocks(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let mut dropped = vec![false; lines.len()];

    for marker in marked_lines(&lines) {
        for flag in &mut dropped[marker.start..=marker.index] {
            *flag = true;
        }
    }

    lines
        .iter()
        .zip(dropped)
        .filter(|(_, drop)| !drop)
        .map(|(line, _)| *line)
        .collect::<Vec<_>>()
        .join("\n")
}

fn guide_text(guides: &[(&str, &str)], clauses: &[String]) -> String {
    let mut text = String::from(GUIDE_INTRO);

    for (path, content) in guides {
        text.push_str("\n\nFile: ");
        text.push_str(path);
        text.push_str("\n\n");
        text.push_str(without_marked_blocks(content).trim_end());
    }

    if !clauses.is_empty() {
        text.push_str("\n\n");
        text.push_str(&clauses.join("\n\n"));
    }

    text.push_str("\n\n");
    text.push_str(GUIDE_OUTRO);

    text
}

fn language_glob(language: Language) -> &'static str {
    match language {
        Language::Rust => "**/*.rs",
        Language::TypeScript => "**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
    }
}

fn test_includes(language: Language) -> &'static [&'static str] {
    match language {
        Language::Rust => &[
            "**/*_test.rs",
            "**/*_tests.rs",
            "**/tests.rs",
            "**/tests/**/*.rs",
            "**/benches/**/*.rs",
        ],
        Language::TypeScript => &[
            "**/*.test.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
            "**/*.spec.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
            "**/__tests__/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}",
        ],
    }
}

fn push_unique(patterns: &mut Vec<String>, pattern: &str) {
    if patterns.iter().any(|existing| existing == pattern) {
        return;
    }

    patterns.push(pattern.to_string());
}

#[cfg(test)]
mod tests;
