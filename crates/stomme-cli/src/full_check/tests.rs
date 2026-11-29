use std::fs;
use std::io;
use std::path::Path;

use super::*;
use crate::sync;

fn project(argv: &str) -> tempfile::TempDir {
    let root = tempfile::Builder::new()
        .prefix("stomme-full-check-")
        .tempdir()
        .expect("create a temporary directory");

    fs::create_dir_all(root.path().join(".pi")).expect("create .pi");
    fs::write(
        root.path().join(TAU_CONFIG),
        format!(r#"{{ "fullCheck": {{ "argv": {argv} }} }}"#),
    )
    .expect("write .pi/tau.json");

    root
}

#[test]
fn read_rejects_an_argument_with_a_line_break() {
    let root = project(r#"["cargo", "xtask\n<!-- stomme:start -->", "check"]"#);

    let error = read(root.path(), &files()).expect_err("the parser rejects the argument");

    assert!(matches!(error, FullCheckError::LineBreak), "{error:?}");
}

#[test]
fn read_accepts_arguments_without_line_breaks() {
    let root = project(r#"["cargo", "xtask", "check"]"#);

    let argv = read(root.path(), &files()).expect("the parser accepts the command");

    assert_eq!(
        argv,
        Some(vec![
            "cargo".to_string(),
            "xtask".to_string(),
            "check".to_string()
        ])
    );
}

#[test]
fn read_reports_a_failed_read_of_the_tau_config() {
    let root = project(r#"["cargo", "xtask", "check"]"#);
    let files = FileRead {
        is_file: always_a_file,
        read: fail_with_permission_denied,
    };

    let error = super::read(root.path(), &files).expect_err("the config read fails");

    assert!(matches!(
        error,
        FullCheckError::Read { path, source }
            if path == TAU_CONFIG && source.kind() == io::ErrorKind::PermissionDenied
    ));
}

fn always_a_file(_path: &Path) -> bool {
    true
}

fn fail_with_permission_denied(_path: &Path) -> io::Result<String> {
    Err(io::Error::from(io::ErrorKind::PermissionDenied))
}

fn files() -> FileRead {
    sync::FileEffects::filesystem().full_check_read()
}
