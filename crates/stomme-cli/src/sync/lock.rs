use std::fs;
use std::io;
use std::path::Path;

use super::{LOCK_NAME, SyncError, file_effects::FileEffects};

pub(crate) struct Lock {
    _file: fs::File,
}

impl Lock {
    // Blocks while another stomme run holds the lock for `folder`.
    #[expect(
        clippy::print_stderr,
        reason = "the wait can outlast a reader's patience, and no caller prints a hint"
    )]
    pub(crate) fn acquire(
        folder: &Path,
        label: &str,
        files: &FileEffects,
    ) -> Result<Self, SyncError> {
        (files.create_folder)(folder).map_err(|source| SyncError::Write {
            path: label.to_string(),
            source,
        })?;

        let path = folder.join(LOCK_NAME);

        // The check is best effort: another process can still put a link here between the two
        // calls, and a stat failure leaves the open below to report it.
        if let Ok(metadata) = (files.inspect)(&path)
            && !metadata.is_file()
        {
            return Err(SyncError::NotAFile {
                path: label.to_string(),
            });
        }

        let file = (files.open_lock)(&path).map_err(|source| SyncError::Lock {
            path: label.to_string(),
            source,
        })?;

        let wait = |source: io::Error| SyncError::Lock {
            path: label.to_string(),
            source,
        };

        match (files.try_lock)(&file) {
            Ok(()) => {}
            Err(fs::TryLockError::WouldBlock) => {
                eprintln!("stomme: waiting for another run to finish with {label}");

                (files.wait_for_lock)(&file).map_err(wait)?;
            }
            Err(fs::TryLockError::Error(source)) => return Err(wait(source)),
        }

        Ok(Self { _file: file })
    }
}
