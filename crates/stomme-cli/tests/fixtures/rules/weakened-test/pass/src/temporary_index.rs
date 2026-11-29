use std::fs;
use std::io::{self, Write as _};
use std::path::PathBuf;

struct TemporaryIndex {
    path: PathBuf,
}

impl Drop for TemporaryIndex {
    fn drop(&mut self) {
        if let Err(error) = fs::remove_file(&self.path)
            && error.kind() != io::ErrorKind::NotFound
        {
            let message = format!(
                "stomme: could not remove {}: {error}\n",
                self.path.display()
            );
            let mut stderr = io::stderr().lock();

            match stderr.write_all(message.as_bytes()) {
                Ok(()) | Err(_) => {}
            }
        }
    }
}
