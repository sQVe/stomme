use std::fs;
use std::io::Write as _;
use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;
use std::process::{Command, Stdio};

use tempfile::{Builder, TempDir};

pub(crate) fn strings(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| value.to_string()).collect()
}

pub(crate) fn temporary_directory() -> TempDir {
    Builder::new()
        .prefix("stomme-xtask-test-")
        .tempdir()
        .expect("create a temporary directory")
}

pub(crate) fn write_executable(path: &Path, text: &str) {
    // Write through a child process: a write descriptor held by this multi-threaded test process
    // can leak into another thread's fork and make exec of this file fail with ETXTBSY.
    let mut child = Command::new("/bin/sh")
        .args(["-c", r#"cat > "$1""#, "sh"])
        .arg(path)
        .stdin(Stdio::piped())
        .spawn()
        .expect("the shell starts");
    let mut stdin = child.stdin.take().expect("the child has piped stdin");

    stdin
        .write_all(text.as_bytes())
        .expect("the shell reads the fake command");
    drop(stdin);

    let status = child.wait().expect("the shell exits");

    assert!(status.success(), "the shell writes the fake command");

    let mut permissions = fs::metadata(path)
        .expect("the fake command exists")
        .permissions();

    permissions.set_mode(0o755);
    fs::set_permissions(path, permissions).expect("make the fake command executable");
}
