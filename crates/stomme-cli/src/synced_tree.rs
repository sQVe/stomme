use std::ffi::OsString;
use std::io;
use std::path::{Path, PathBuf};

use crate::owned::DOCS_FOLDER;

#[derive(Debug)]
pub(crate) enum WalkError {
    MissingRoot { path: String, source: io::Error },
    Read { path: String, source: io::Error },
    NotUtf8 { path: String },
}

#[derive(Clone, Copy)]
pub(crate) struct FolderRead {
    pub(crate) list: fn(&Path) -> io::Result<Vec<io::Result<FolderEntry>>>,
}

#[derive(Debug)]
pub(crate) struct FolderEntry {
    pub(crate) name: OsString,
    pub(crate) is_folder: io::Result<bool>,
}

pub(crate) struct Files<'a> {
    root: &'a Path,
    skip: &'a [&'a str],
    folders_read: FolderRead,
    pending: Option<PathBuf>,
    folders: Vec<(PathBuf, std::vec::IntoIter<io::Result<FolderEntry>>)>,
    done: bool,
}

pub(crate) fn files<'a>(
    root: &'a Path,
    skip: &'a [&'a str],
    folders_read: FolderRead,
) -> Files<'a> {
    Files {
        root,
        skip,
        folders_read,
        pending: Some(root.join(DOCS_FOLDER)),
        folders: Vec::new(),
        done: false,
    }
}

impl Iterator for Files<'_> {
    type Item = Result<String, WalkError>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.done {
            return None;
        }

        if let Some(folder) = self.pending.take() {
            match (self.folders_read.list)(&folder) {
                Ok(entries) => self.folders.push((folder, entries.into_iter())),
                Err(source) if source.kind() == io::ErrorKind::NotFound => {
                    self.done = true;
                    return Some(Err(WalkError::MissingRoot {
                        path: DOCS_FOLDER.to_string(),
                        source,
                    }));
                }
                Err(source) => {
                    self.done = true;
                    return Some(Err(WalkError::Read {
                        path: DOCS_FOLDER.to_string(),
                        source,
                    }));
                }
            }
        }

        while let Some((folder, entries)) = self.folders.last_mut() {
            let folder = folder.clone();
            let Some(entry) = entries.next() else {
                self.folders.pop();
                continue;
            };
            let entry = match entry {
                Ok(entry) => entry,
                Err(source) => {
                    self.done = true;
                    return Some(Err(WalkError::Read {
                        path: describe_relative(self.root, &folder),
                        source,
                    }));
                }
            };
            let path = folder.join(&entry.name);
            let Some(relative) = relative_path(self.root, &path) else {
                return Some(Err(WalkError::NotUtf8 {
                    path: describe_relative(self.root, &path),
                }));
            };

            if self.skip.contains(&relative.as_str()) {
                continue;
            }

            let is_folder = match entry.is_folder {
                Ok(is_folder) => is_folder,
                Err(source) => {
                    self.done = true;
                    return Some(Err(WalkError::Read {
                        path: describe_relative(self.root, &path),
                        source,
                    }));
                }
            };

            if is_folder {
                match (self.folders_read.list)(&path) {
                    Ok(entries) => self.folders.push((path, entries.into_iter())),
                    Err(source) => {
                        self.done = true;
                        return Some(Err(WalkError::Read {
                            path: describe_relative(self.root, &path),
                            source,
                        }));
                    }
                }
            } else {
                return Some(Ok(relative));
            }
        }

        self.done = true;

        None
    }
}

pub(crate) fn relative_path(root: &Path, path: &Path) -> Option<String> {
    let mut parts = Vec::new();

    for component in path.strip_prefix(root).ok()?.components() {
        parts.push(component.as_os_str().to_str()?);
    }

    Some(parts.join("/"))
}

pub(crate) fn describe_relative(root: &Path, path: &Path) -> String {
    describe(path.strip_prefix(root).unwrap_or(path))
}

fn describe(path: &Path) -> String {
    if let Some(text) = path.to_str() {
        return text.to_string();
    }

    #[cfg(unix)]
    {
        use std::fmt::Write as _;
        use std::os::unix::ffi::OsStrExt;

        let mut text = String::new();

        for &byte in path.as_os_str().as_bytes() {
            if byte == b'\\' {
                text.push_str("\\\\");
            } else if byte.is_ascii_graphic() || byte == b' ' {
                text.push(char::from(byte));
            } else {
                write!(&mut text, "\\x{byte:02X}").expect("writing to a string cannot fail");
            }
        }

        text
    }

    #[cfg(not(unix))]
    {
        path.display().to_string()
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::sync::FileEffects;

    #[test]
    fn files_returns_relative_paths_and_skips_the_record_and_the_lock() {
        let root = tempfile::tempdir().expect("create a temporary directory");

        fs::create_dir_all(root.path().join("docs/stomme/layers")).expect("create a folder");
        fs::write(root.path().join("docs/stomme/one.md"), "one\n").expect("write a file");
        fs::write(root.path().join("docs/stomme/layers/two.md"), "two\n").expect("write a file");
        fs::write(root.path().join("docs/stomme/.sync-record.toml"), "").expect("write the record");
        fs::write(root.path().join("docs/stomme/.sync-lock"), "").expect("write the lock file");

        let skip = ["docs/stomme/.sync-record.toml", "docs/stomme/.sync-lock"];
        let mut found = files(root.path(), &skip, FileEffects::filesystem().folder_read())
            .collect::<Result<Vec<_>, _>>()
            .expect("walk the synced tree");

        found.sort();

        assert_eq!(found, ["docs/stomme/layers/two.md", "docs/stomme/one.md"]);
    }

    #[test]
    fn files_reports_a_missing_synced_folder() {
        let root = tempfile::tempdir().expect("create a temporary directory");
        let mut files = files(
            root.path(),
            &[".sync-record.toml"],
            FileEffects::filesystem().folder_read(),
        );

        let error = files
            .next()
            .expect("the walk yields the missing folder")
            .expect_err("the folder is missing");
        let WalkError::MissingRoot { path, source } = error else {
            panic!("expected a missing root, got {error:?}");
        };

        assert_eq!(path, "docs/stomme");
        assert_eq!(source.kind(), io::ErrorKind::NotFound);
    }

    #[cfg(unix)]
    #[test]
    fn files_reports_a_read_error_with_a_utf8_name() {
        use std::os::unix::fs::PermissionsExt as _;

        if running_as_root() {
            return;
        }

        let root = tempfile::tempdir().expect("create a temporary directory");
        let folder = root.path().join("docs/stomme/café");

        fs::create_dir_all(&folder).expect("create the unreadable folder");
        fs::set_permissions(&folder, fs::Permissions::from_mode(0o000))
            .expect("make the folder unreadable");

        let error = files(
            root.path(),
            &[".sync-record.toml"],
            FileEffects::filesystem().folder_read(),
        )
        .find_map(Result::err)
        .expect("the walk reports the unreadable folder");

        fs::set_permissions(&folder, fs::Permissions::from_mode(0o700))
            .expect("restore the folder permissions");

        let WalkError::Read { path, source } = error else {
            panic!("expected a read error, got {error:?}");
        };

        assert_eq!(path, "docs/stomme/café");
        assert_eq!(source.kind(), io::ErrorKind::PermissionDenied);
    }

    #[test]
    fn files_reports_an_entry_error_at_the_folder_path() {
        let root = tempfile::tempdir().expect("create a temporary directory");
        let folders_read = FolderRead { list: fake_listing };

        let error = files(root.path(), &[".sync-record.toml"], folders_read)
            .next()
            .expect("the walk yields the failing listing")
            .expect_err("the listing fails");

        let WalkError::Read { path, source } = error else {
            panic!("expected a read error, got {error:?}");
        };

        assert_eq!(path, "docs/stomme/sub");
        assert_eq!(source.kind(), io::ErrorKind::PermissionDenied);
    }

    #[test]
    fn files_reports_a_failed_file_type_at_the_entry_path() {
        let root = tempfile::tempdir().expect("create a temporary directory");
        let folders_read = FolderRead {
            list: fake_broken_entry,
        };

        let error = files(root.path(), &[".sync-record.toml"], folders_read)
            .next()
            .expect("the walk yields the failing entry")
            .expect_err("the file type fails");

        let WalkError::Read { path, source } = error else {
            panic!("expected a read error, got {error:?}");
        };

        assert_eq!(path, "docs/stomme/broken");
        assert_eq!(source.kind(), io::ErrorKind::PermissionDenied);
    }

    fn fake_listing(folder: &Path) -> io::Result<Vec<io::Result<FolderEntry>>> {
        let name = folder.file_name().and_then(|name| name.to_str());

        match name {
            Some("stomme") => Ok(vec![Ok(FolderEntry {
                name: "sub".into(),
                is_folder: Ok(true),
            })]),
            Some("sub") => Ok(vec![Err(io::Error::from(io::ErrorKind::PermissionDenied))]),
            _ => Ok(Vec::new()),
        }
    }

    fn fake_broken_entry(folder: &Path) -> io::Result<Vec<io::Result<FolderEntry>>> {
        let name = folder.file_name().and_then(|name| name.to_str());

        match name {
            Some("stomme") => Ok(vec![Ok(FolderEntry {
                name: "broken".into(),
                is_folder: Err(io::Error::from(io::ErrorKind::PermissionDenied)),
            })]),
            _ => Ok(Vec::new()),
        }
    }

    #[cfg(unix)]
    fn running_as_root() -> bool {
        std::process::Command::new("id")
            .arg("-u")
            .output()
            .ok()
            .and_then(|output| String::from_utf8(output.stdout).ok())
            .is_some_and(|uid| uid.trim() == "0")
    }
}
