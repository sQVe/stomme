use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use super::*;
use crate::layer;

fn snapshot(root: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut files = BTreeMap::new();

    collect(root, root, &mut files);

    files
}

fn collect(root: &Path, folder: &Path, files: &mut BTreeMap<String, Vec<u8>>) {
    for entry in fs::read_dir(folder).expect("read a folder") {
        let entry = entry.expect("read a folder entry");
        let path = entry.path();
        let relative = path
            .strip_prefix(root)
            .expect("a file lies inside the root")
            .to_string_lossy()
            .replace('\\', "/");

        if entry.file_type().expect("read the file type").is_dir() {
            collect(root, &path, files);
        } else if entry.file_type().expect("read the file type").is_symlink() {
            let target = fs::read_link(&path).expect("read a symlink target");
            let target = format!("symlink:{}", target.display());

            files.insert(relative, target.into_bytes());
        } else {
            files.insert(relative, fs::read(&path).expect("read a file"));
        }
    }
}

fn save_record(root: &Path, record: &Record) {
    let text = toml::to_string(record).expect("serialize the record");

    fs::write(root.join(BUNDLE_RECORD), text).expect("write the record");
}

fn record(root: &Path) -> Record {
    let text = fs::read_to_string(root.join(BUNDLE_RECORD)).expect("read the bundle record");

    toml::from_str(&text).expect("parse the bundle record")
}

#[test]
fn guides_writes_every_file_and_a_matching_record() {
    let root = tempfile::tempdir().expect("create a temporary directory");
    let expected = owned::bundle_set(layer::catalog());

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    for file in &expected {
        let key = owned::record_key(&file.path).expect("a bundle path is under docs/stomme");
        let written = fs::read(root.path().join(key)).expect("read a bundled file");

        assert_eq!(written, file.content.as_bytes(), "{key}");
    }

    let record = record(root.path());

    assert_eq!(record.schema, RECORD_SCHEMA);
    assert_eq!(record.version, env!("CARGO_PKG_VERSION"));
    assert_eq!(record.agents, None);
    assert_eq!(record.files.len(), expected.len());

    for file in &expected {
        let key = owned::record_key(&file.path).expect("a bundle path is under docs/stomme");

        assert_eq!(
            record.files.get(key),
            Some(&sync::hash(file.content.as_bytes())),
            "{key}"
        );
    }
}

#[test]
fn guides_bundle_has_no_ocr_rule_file() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    assert!(!root.path().join("ocr-rules.json").exists());
    assert!(!root.path().join("ocr-rules").exists());
    assert!(!record(root.path()).files.contains_key("ocr-rules.json"));
}

#[test]
fn guides_twice_changes_nothing() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");
    let first = snapshot(root.path());

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("rewrite the bundle");

    assert_eq!(snapshot(root.path()), first);
}

#[test]
fn guides_twice_writes_no_file() {
    use std::fs::FileTimes;
    use std::time::{Duration, SystemTime};

    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let paths = [
        root.path().join(BUNDLE_RECORD),
        root.path().join("shared/coding.md"),
    ];
    let modified = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000);

    for path in &paths {
        let file = fs::OpenOptions::new()
            .write(true)
            .open(path)
            .expect("open a written file");

        file.set_times(FileTimes::new().set_modified(modified))
            .expect("set the modification time");
    }

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("rewrite the bundle");

    for path in &paths {
        let actual = fs::metadata(path)
            .expect("read the metadata")
            .modified()
            .expect("read the modification time");

        assert_eq!(actual, modified, "{}", path.display());
    }
}

#[test]
fn guides_refuses_a_record_hash_that_differs_from_unchanged_bytes() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let mut saved = record(root.path());

    saved
        .files
        .insert("shared/coding.md".to_string(), "0".repeat(64));
    save_record(root.path(), &saved);

    let before = snapshot(root.path());
    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::Edited { ref path } if path == "shared/coding.md"),
        "{error:?}"
    );
    assert_eq!(snapshot(root.path()), before);
}

#[test]
fn guides_refuses_a_missing_record_entry_beside_unchanged_bytes() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let mut saved = record(root.path());

    saved.files.remove("shared/coding.md");
    save_record(root.path(), &saved);

    let before = snapshot(root.path());
    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::Unrecorded { ref path } if path == "shared/coding.md"),
        "{error:?}"
    );
    assert_eq!(snapshot(root.path()), before);
}

#[test]
fn guides_refuses_a_missing_record_beside_unchanged_files() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");
    fs::remove_file(root.path().join(BUNDLE_RECORD)).expect("remove the record");

    let before = snapshot(root.path());
    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(matches!(error, GuidesError::Unrecorded { .. }), "{error:?}");
    assert_eq!(snapshot(root.path()), before);
}

#[test]
fn guides_refuses_a_non_regular_bundled_target() {
    let root = tempfile::tempdir().expect("create a temporary directory");
    let path = root.path().join("shared/coding.md");

    fs::create_dir_all(&path).expect("create a directory in place of a file");
    fs::write(root.path().join(sync::LOCK_NAME), "").expect("write the lock file");

    let before = snapshot(root.path());
    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::NotAFile { ref path } if path == "shared/coding.md"),
        "{error:?}"
    );
    assert_eq!(snapshot(root.path()), before);
    assert!(path.is_dir());
    assert!(!root.path().join(BUNDLE_RECORD).exists());
}

#[test]
fn guides_refuses_an_edited_obsolete_file() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let mut saved = record(root.path());
    let path = root.path().join("old.md");

    fs::write(&path, "old\n").expect("write the old file");
    saved
        .files
        .insert("old.md".to_string(), sync::hash(b"old\n"));
    save_record(root.path(), &saved);
    fs::write(&path, "edited\n").expect("edit the old file");

    let before = snapshot(root.path());
    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::Edited { ref path } if path == "old.md"),
        "{error:?}"
    );
    assert_eq!(snapshot(root.path()), before);
    assert_eq!(
        fs::read_to_string(&path).expect("read the old file"),
        "edited\n"
    );
}

#[test]
fn guides_refuses_an_edited_file() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let path = root.path().join("shared/coding.md");

    fs::write(&path, "local\n").expect("edit the bundled file");

    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::Edited { ref path } if path == "shared/coding.md"),
        "{error:?}"
    );
    assert_eq!(fs::read_to_string(&path).expect("read the file"), "local\n");
}

#[test]
fn guides_refuses_an_unrecorded_file() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    fs::create_dir(root.path().join("shared")).expect("create the shared folder");
    fs::write(root.path().join("shared/coding.md"), "local\n").expect("write the local file");

    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::Unrecorded { ref path } if path == "shared/coding.md"),
        "{error:?}"
    );
    assert!(!root.path().join(BUNDLE_RECORD).exists());
}

#[test]
fn guides_refuses_a_malformed_record() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    fs::write(root.path().join(BUNDLE_RECORD), "not toml\n").expect("write the record");

    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(
            error,
            GuidesError::Sync(SyncError::MalformedRecord { ref path, .. }) if path == BUNDLE_RECORD
        ),
        "{error:?}"
    );
    assert!(!root.path().join("shared/coding.md").exists());
}

#[test]
fn guides_refuses_another_schema() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    fs::write(
        root.path().join(BUNDLE_RECORD),
        "schema = 2\nversion = \"1.0.0\"\n",
    )
    .expect("write the record");

    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");
    let message = error.to_string();

    assert!(message.contains("schema 2"), "{message}");
    assert!(message.contains("schema 1"), "{message}");
}

#[test]
fn guides_waits_for_a_run_that_holds_the_lock() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let held = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(root.path().join(sync::LOCK_NAME))
        .expect("open the lock file");

    held.lock().expect("take the lock");

    let staging = root
        .path()
        .join("shared")
        .join(".stomme-staging.4242.0.coding.md");

    fs::write(&staging, "partial\n").expect("write the live staging file");

    let path = root.path().to_path_buf();
    let (started, started_rx) = mpsc::channel();
    let (done, done_rx) = mpsc::channel();
    let worker = thread::spawn(move || {
        started.send(()).expect("send the start");
        done.send(run(
            &path,
            layer::catalog(),
            &sync::FileEffects::filesystem(),
        ))
        .expect("send the result");
    });

    started_rx
        .recv_timeout(Duration::from_secs(60))
        .expect("the second run starts");

    let waited = done_rx.recv_timeout(Duration::from_secs(1));

    assert_eq!(
        waited.expect_err("the second run finished while another run held the lock"),
        mpsc::RecvTimeoutError::Timeout
    );
    assert!(
        staging.exists(),
        "the second run removed a live staging file"
    );

    drop(held);

    let result = done_rx
        .recv_timeout(Duration::from_secs(60))
        .expect("the second run finishes once the lock is free");

    result.expect("the second run succeeds");
    worker.join().expect("the run thread joins");

    assert!(
        !staging.exists(),
        "the second run removes the staging file after the wait"
    );
}

#[test]
fn guides_removes_a_stale_staging_file_beside_an_unchanged_guide() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let guide = root.path().join("shared/coding.md");
    let stale = root
        .path()
        .join("shared")
        .join(".stomme-staging.4242.0.coding.md");
    let before = fs::read(&guide).expect("read the unchanged guide");

    fs::write(&stale, "partial\n").expect("write the stale staging file");
    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("rewrite the bundle");

    assert!(!stale.exists());
    assert_eq!(fs::read(&guide).expect("read the unchanged guide"), before);
}

#[test]
fn guides_removes_a_stale_staging_file_beside_the_record() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let stale = root.path().join(".stomme-staging.4242.0..sync-record.toml");

    fs::write(&stale, "partial\n").expect("write the stale staging file");
    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("rewrite the bundle");

    assert!(!stale.exists());
}

#[test]
fn guides_keeps_a_stale_staging_file_when_it_refuses() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let stale = root
        .path()
        .join("shared")
        .join(".stomme-staging.4242.0.coding.md");

    fs::write(&stale, "partial\n").expect("write the stale staging file");
    fs::write(root.path().join("shared/coding.md"), "local\n").expect("edit the guide");

    let before = snapshot(root.path());
    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::Edited { ref path } if path == "shared/coding.md"),
        "{error:?}"
    );
    assert_eq!(snapshot(root.path()), before);
}

#[test]
fn guides_removes_a_stale_staging_file_beside_a_dropped_guide() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let mut saved = record(root.path());
    let folder = root.path().join("layers/old");
    let guide = folder.join("guide.md");
    let stale = folder.join(".stomme-staging.4242.0.guide.md");

    fs::create_dir_all(&folder).expect("create the layer folder");
    fs::write(&guide, "old\n").expect("write the dropped guide");
    fs::write(&stale, "partial\n").expect("write the stale staging file");
    saved
        .files
        .insert("layers/old/guide.md".to_string(), sync::hash(b"old\n"));

    save_record(root.path(), &saved);
    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("rewrite the bundle");

    assert!(!guide.exists());
    assert!(!stale.exists());
}

#[test]
fn guides_removes_a_recorded_file_the_release_dropped() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let mut saved = record(root.path());
    let path = root.path().join("old.md");

    fs::write(&path, "old\n").expect("write the old file");
    saved
        .files
        .insert("old.md".to_string(), sync::hash(b"old\n"));

    let text = toml::to_string(&saved).expect("serialize the record");

    fs::write(root.path().join(BUNDLE_RECORD), text).expect("write the record");
    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("rewrite the bundle");

    assert!(!path.exists());
    assert!(!record(root.path()).files.contains_key("old.md"));
}

#[test]
fn guides_leaves_an_unrelated_file_alone() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    fs::write(root.path().join("notes.md"), "notes\n").expect("write an unrelated file");
    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    assert_eq!(
        fs::read_to_string(root.path().join("notes.md")).expect("read the file"),
        "notes\n"
    );
}

#[test]
fn guides_refuses_a_file_as_the_directory() {
    let root = tempfile::tempdir().expect("create a temporary directory");
    let path = root.path().join("bundle");

    fs::write(&path, "file\n").expect("write a file");

    let error = run(&path, layer::catalog(), &sync::FileEffects::filesystem())
        .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::NotADirectory { .. }),
        "{error:?}"
    );
}

#[test]
fn guides_refuses_a_directory_it_cannot_read() {
    let root = tempfile::tempdir().expect("create a temporary directory");
    let directory = root.path().join("x".repeat(300));
    let expected = directory.display().to_string();
    let error = run(
        &directory,
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::Read { ref path, .. } if path == &expected),
        "{error:?}"
    );
    assert_eq!(snapshot(root.path()), BTreeMap::new());
}

#[test]
fn guides_refuses_a_recorded_path_it_cannot_read() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let mut saved = record(root.path());
    let key = format!("retired/{}.md", "x".repeat(300));

    fs::create_dir(root.path().join("retired")).expect("create the retired folder");
    saved.files.insert(key.clone(), "0".repeat(64));
    save_record(root.path(), &saved);

    let before = snapshot(root.path());
    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(error, GuidesError::Read { ref path, .. } if path == &key),
        "{error:?}"
    );
    assert_eq!(snapshot(root.path()), before);
}

#[cfg(unix)]
#[test]
fn guides_refuses_an_obsolete_parent_that_is_a_symlink() {
    use std::os::unix::fs::symlink;

    let root = tempfile::tempdir().expect("create a temporary directory");
    let outside = tempfile::tempdir().expect("create an outside directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let mut saved = record(root.path());

    fs::write(outside.path().join("victim.md"), "victim\n").expect("write the outside file");
    saved
        .files
        .insert("retired/victim.md".to_string(), sync::hash(b"victim\n"));
    save_record(root.path(), &saved);
    symlink(outside.path(), root.path().join("retired")).expect("create the symlink");

    let before_root = snapshot(root.path());
    let before_outside = snapshot(outside.path());
    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(
            error,
            GuidesError::Sync(SyncError::SymlinkedFolder { ref path }) if path == "retired"
        ),
        "{error:?}"
    );
    assert_eq!(snapshot(root.path()), before_root);
    assert_eq!(snapshot(outside.path()), before_outside);
}

#[cfg(unix)]
#[test]
fn guides_refuses_a_symlinked_parent() {
    use std::os::unix::fs::symlink;

    let root = tempfile::tempdir().expect("create a temporary directory");
    let outside = tempfile::tempdir().expect("create an outside directory");

    symlink(outside.path(), root.path().join("shared")).expect("create the symlink");

    let error = run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect_err("the run refuses");

    assert!(
        matches!(
            error,
            GuidesError::Sync(SyncError::SymlinkedFolder { ref path }) if path == "shared"
        ),
        "{error:?}"
    );
    assert_eq!(snapshot(outside.path()), BTreeMap::new());
}

#[test]
fn run_reports_a_failed_read_of_a_bundle_file() {
    let root = tempfile::tempdir().expect("create a temporary directory");

    run(
        root.path(),
        layer::catalog(),
        &sync::FileEffects::filesystem(),
    )
    .expect("write the bundle");

    let files = sync::FileEffects {
        read: fail_unless_record,
        ..sync::FileEffects::filesystem()
    };

    let before = snapshot(root.path());
    let error = run(root.path(), layer::catalog(), &files).expect_err("the read fails");
    let bundle = owned::bundle_set(layer::catalog());
    let key = owned::record_key(&bundle[0].path).expect("a bundle path is under docs/stomme");

    assert!(matches!(
        error,
        GuidesError::Read { path, source }
            if path == key && source.kind() == io::ErrorKind::PermissionDenied
    ));
    assert_eq!(snapshot(root.path()), before);
}

fn fail_unless_record(path: &Path) -> io::Result<Vec<u8>> {
    let is_record = path.file_name().is_some_and(|name| name == BUNDLE_RECORD);

    if is_record {
        return fs::read(path);
    }

    Err(io::Error::from(io::ErrorKind::PermissionDenied))
}
