use std::io;
use std::path::Path;

use serde_json::Value;
use thiserror::Error;

pub(crate) const TAU_CONFIG: &str = ".pi/tau.json";

#[derive(Debug, Error)]
pub(crate) enum FullCheckError {
    #[error("could not read {path}: {source}")]
    Read { path: String, source: io::Error },
    #[error("is not valid JSON: {reason}")]
    InvalidJson { reason: String },
    #[error("needs `fullCheck.argv` as a non-empty array of strings")]
    Missing,
    #[error("has a `fullCheck.argv` argument with a line break; use one line")]
    LineBreak,
}

#[derive(Clone, Copy)]
pub(crate) struct FileRead {
    pub(crate) is_file: fn(&Path) -> bool,
    pub(crate) read: fn(&Path) -> io::Result<String>,
}

pub(crate) fn read(root: &Path, files: &FileRead) -> Result<Option<Vec<String>>, FullCheckError> {
    let path = root.join(TAU_CONFIG);

    if !(files.is_file)(&path) {
        return Ok(None);
    }

    let text = (files.read)(&path).map_err(|source| FullCheckError::Read {
        path: TAU_CONFIG.to_string(),
        source,
    })?;
    let config: Value =
        serde_json::from_str(&text).map_err(|error| FullCheckError::InvalidJson {
            reason: error.to_string(),
        })?;
    let Some(argv) = config.pointer("/fullCheck/argv").and_then(Value::as_array) else {
        return Err(FullCheckError::Missing);
    };

    if argv.is_empty() || !argv.iter().all(Value::is_string) {
        return Err(FullCheckError::Missing);
    }

    let argv: Vec<String> = argv
        .iter()
        .map(|value| {
            value
                .as_str()
                .expect("every argument is a string")
                .to_string()
        })
        .collect();

    if argv
        .iter()
        .any(|argument| argument.contains('\n') || argument.contains('\r'))
    {
        return Err(FullCheckError::LineBreak);
    }

    Ok(Some(argv))
}

#[cfg(test)]
mod tests;
