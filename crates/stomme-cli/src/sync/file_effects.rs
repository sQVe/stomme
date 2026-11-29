use std::ffi::OsString;
use std::fs;
use std::io;
use std::io::Write as _;
use std::path::Path;

#[derive(Clone, Copy)]
pub(crate) struct FileEffects {
    pub(crate) inspect: fn(&Path) -> io::Result<fs::Metadata>,
    pub(crate) is_file: fn(&Path) -> bool,
    pub(crate) read: fn(&Path) -> io::Result<Vec<u8>>,
    pub(crate) read_text: fn(&Path) -> io::Result<String>,
    pub(crate) list_folder: fn(&Path) -> io::Result<Vec<OsString>>,
    pub(crate) create_folder: fn(&Path) -> io::Result<()>,
    pub(crate) open_for_write: fn(&Path) -> io::Result<()>,
    pub(crate) create_new: fn(&Path, Option<&fs::Permissions>) -> io::Result<fs::File>,
    pub(crate) fill: fn(&mut fs::File, Option<&fs::Permissions>, &[u8]) -> io::Result<()>,
    pub(crate) rename: fn(&Path, &Path) -> io::Result<()>,
    pub(crate) remove: fn(&Path) -> io::Result<()>,
}

impl FileEffects {
    pub(crate) fn filesystem() -> Self {
        Self {
            inspect: inspect_entry,
            is_file: Path::is_file,
            read: read_bytes,
            read_text,
            list_folder,
            create_folder,
            open_for_write,
            create_new,
            fill,
            rename,
            remove,
        }
    }
}

fn inspect_entry(path: &Path) -> io::Result<fs::Metadata> {
    fs::symlink_metadata(path)
}

fn read_bytes(path: &Path) -> io::Result<Vec<u8>> {
    fs::read(path)
}

fn read_text(path: &Path) -> io::Result<String> {
    fs::read_to_string(path)
}

fn list_folder(folder: &Path) -> io::Result<Vec<OsString>> {
    let mut names = Vec::new();

    for entry in fs::read_dir(folder)? {
        names.push(entry?.file_name());
    }

    Ok(names)
}

fn create_folder(folder: &Path) -> io::Result<()> {
    fs::create_dir_all(folder)
}

fn open_for_write(path: &Path) -> io::Result<()> {
    fs::OpenOptions::new().write(true).open(path)?;

    Ok(())
}

fn create_new(path: &Path, permissions: Option<&fs::Permissions>) -> io::Result<fs::File> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);

    #[cfg(unix)]
    if let Some(permissions) = permissions {
        use std::os::unix::fs::{OpenOptionsExt as _, PermissionsExt as _};

        options.mode(permissions.mode() & 0o7777);
    }

    options.open(path)
}

fn fill(
    file: &mut fs::File,
    permissions: Option<&fs::Permissions>,
    bytes: &[u8],
) -> io::Result<()> {
    // The umask can clear bits the creation mode asked for.
    if let Some(permissions) = permissions {
        file.set_permissions(permissions.clone())?;
    }

    file.write_all(bytes)?;
    file.sync_all()
}

fn rename(from: &Path, to: &Path) -> io::Result<()> {
    fs::rename(from, to)
}

fn remove(path: &Path) -> io::Result<()> {
    fs::remove_file(path)
}
