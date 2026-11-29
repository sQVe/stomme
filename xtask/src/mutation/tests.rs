use std::cell::RefCell;
use std::ffi::OsStr;
use std::num::NonZeroUsize;
use std::os::unix::fs::PermissionsExt as _;
use std::rc::Rc;

use tempfile::TempDir;

use serde_json::json;

use super::*;
use crate::test_support::strings;

const LISTING: &str =
    r#"[{"file":"a.rs"},{"file":"a.rs"},{"file":"b.rs"},{"file":"b.rs"},{"file":"c.rs"}]"#;
const DIFF: &str = "diff --git a/a.rs b/a.rs";

const EMPTY_OUTCOMES: &str = r#"{"outcomes":[]}"#;

struct Fixture {
    folder: TempDir,
}

fn write_outcomes(outcomes: &str) -> String {
    format!("printf '%s' '{outcomes}' > \"$output/mutants.out/outcomes.json\"")
}

fn run_folder(root: &Path) -> PathBuf {
    root.join(RUNS_DIRECTORY)
        .join(format!("run-{}", std::process::id()))
}

fn log_file(root: &Path) -> PathBuf {
    root.join(LOGS_DIRECTORY)
        .join(format!("run-{}.log", std::process::id()))
}

fn set_age(path: &Path, age: Duration) {
    let file = fs::File::open(path).expect("open an entry to set its age");
    let modified = SystemTime::now() - age;

    file.set_modified(modified)
        .expect("set the modification time of an entry");
}

impl Fixture {
    fn new() -> Self {
        let folder = crate::test_support::temporary_directory();

        for file in ["a.rs", "b.rs", "c.rs"] {
            fs::write(folder.path().join(file), "").expect("write a source file");
        }

        Self { folder }
    }

    fn tool(&self, name: &str, script: &str) -> String {
        let path = self.folder.path().join(name);

        fs::write(&path, format!("#!/bin/sh\n{script}\n")).expect("write a fake tool");
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755))
            .expect("make the fake tool runnable");

        path.to_str()
            .expect("the fake tool path is UTF-8")
            .to_string()
    }

    fn cargo(&self, listing: &str, list_exit: u8, run: &str) -> String {
        self.cargo_with_sharded_listing(listing, listing, list_exit, run)
    }

    fn cargo_with_sharded_listing(
        &self,
        listing: &str,
        sharded: &str,
        list_exit: u8,
        run: &str,
    ) -> String {
        let outcomes = write_outcomes(EMPTY_OUTCOMES);
        let script = format!(
            "printf '%s\\n' \"$*\" >> \"$(dirname \"$0\")/cargo.log\"\n\
             case \"$*\" in *--list*)\n\
               case \"$*\" in *--shard*) printf '%s' '{sharded}';; *) printf '%s' '{listing}';; esac\n\
               exit {list_exit};;\n\
             esac\n\
             output=\n\
             in_diff=\n\
             while [ \"$#\" -gt 0 ]; do\n\
               if [ \"$1\" = --output ]; then shift; output=$1; fi\n\
               if [ \"$1\" = --in-diff ]; then shift; in_diff=$1; fi\n\
               shift\n\
             done\n\
             mkdir -p \"$output/mutants.out\"\n\
             printf 'debug\\n' > \"$output/mutants.out/debug.log\"\n\
             if [ -n \"$in_diff\" ]; then cat \"$in_diff\" > \"$(dirname \"$0\")/in-diff.log\"; fi\n\
             {outcomes}\n\
             {run}"
        );

        self.tool("cargo", &script)
    }

    fn git(&self, diff: &str, untracked: &[&str], exit: u8) -> String {
        self.git_with_listing_exit(diff, untracked, exit, 0)
    }

    fn git_with_listing_exit(
        &self,
        diff: &str,
        untracked: &[&str],
        diff_exit: u8,
        listing_exit: u8,
    ) -> String {
        let listing = match untracked.is_empty() {
            true => ":".to_string(),
            false => {
                let formats = untracked
                    .iter()
                    .map(|path| format!("{path}\\0"))
                    .collect::<String>();

                format!("printf '{formats}'")
            }
        };
        let script = format!(
            "printf '%s\\n' \"$*\" >> \"$(dirname \"$0\")/git.log\"\n\
             case \"$*\" in\n\
             *ls-files*) {listing}\nexit {listing_exit};;\n\
             esac\n\
             if [ \"$1\" != \"-c\" ] || [ \"$2\" != \"core.quotePath=false\" ] || [ \"$3\" != \"diff\" ]; then\n\
               printf 'misplaced quotePath flag: %s\\n' \"$*\" >&2\n\
               exit 129\n\
             fi\n\
             case \" $* \" in\n\
             *\" --no-index \"*) ;;\n\
             *\" --no-renames \"*) ;;\n\
             *) printf 'missing --no-renames: %s\\n' \"$*\" >&2\n\
               exit 130;;\n\
             esac\n\
             case \"$*\" in\n\
             *--name-only*)\n\
               if [ -f \"$(dirname \"$0\")/changed\" ]; then cat \"$(dirname \"$0\")/changed\"; fi\n\
               exit 0;;\n\
             *--no-index*)\n\
               for path in \"$@\"; do :; done\n\
               [ -f \"$path\" ] || exit 128\n\
               printf 'diff --git a/%s b/%s\\nnew file mode 100644\\n--- /dev/null\\n+++ b/%s\\n@@ -0,0 +1 @@\\n+fn added() {{}}\\n' \"$path\" \"$path\" \"$path\"\n\
               exit 1;;\n\
             esac\n\
             printf '%s' '{diff}'\nexit {diff_exit}"
        );

        self.tool("git", &script)
    }

    fn changed(&self, paths: &[&str]) {
        let mut contents = Vec::new();

        for path in paths {
            contents.extend_from_slice(path.as_bytes());
            contents.push(0);
        }

        fs::write(self.folder.path().join("changed"), contents).expect("write the changed paths");
    }

    fn git_calls(&self) -> Vec<String> {
        let log = fs::read_to_string(self.folder.path().join("git.log")).expect("read git.log");

        log.lines().map(str::to_string).collect()
    }

    fn cargo_calls(&self) -> Vec<String> {
        let log = fs::read_to_string(self.folder.path().join("cargo.log")).expect("read cargo.log");

        log.lines().map(str::to_string).collect()
    }

    fn report(&self, arguments: &[&str], cargo: &str, git: &str) -> (Value, u8) {
        report(self.folder.path(), &strings(arguments), cargo, git)
    }

    fn report_with_cleanup(
        &self,
        arguments: &[&str],
        cargo: &str,
        git: &str,
        cleanup: Cleanup,
    ) -> (Value, u8) {
        report_with_cleanup(self.folder.path(), &strings(arguments), cargo, git, cleanup)
    }

    fn audit(&self, cargo: &str) -> (Value, u8) {
        let git = self.git("", &[], 0);

        self.report(&["audit", "a.rs"], cargo, &git)
    }
}

#[test]
fn cleanup_reports_a_failed_copy_or_removal() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let run = run_folder(root);
    let debug_log = run.join(MUTANTS_OUTPUT).join(DEBUG_LOG);
    let kept_log = log_file(root);
    let messages = Rc::new(RefCell::new(Vec::new()));
    let cases = [
        (
            "copy",
            Cleanup {
                copy: Box::new(failed_copy),
                remove: Box::new(allowed_remove),
                diagnose: Box::new(|_| {}),
            },
            format!(
                "stomme: could not copy {} to {}: denied\n",
                debug_log.display(),
                kept_log.display()
            ),
        ),
        (
            "removal",
            Cleanup {
                copy: Box::new(allowed_copy),
                remove: Box::new(failed_remove),
                diagnose: Box::new(|_| {}),
            },
            format!("stomme: could not remove {}: denied\n", run.display()),
        ),
    ];

    for (name, cleanup, expected) in cases {
        let recorded = Rc::clone(&messages);
        let cleanup = Cleanup {
            diagnose: Box::new(move |message| recorded.borrow_mut().push(message.to_string())),
            ..cleanup
        };
        let cargo = fixture.cargo(LISTING, 0, "exit 0");
        let git = fixture.git("", &[], 0);

        let report = fixture.report_with_cleanup(&["audit", "a.rs"], &cargo, &git, cleanup);

        assert_eq!(status(&report), (Some("pass"), 0), "{name}");
        assert_eq!(messages.borrow().as_slice(), [expected], "{name}");

        messages.borrow_mut().clear();
    }
}

fn failed_copy(_: &Path, _: &Path) -> io::Result<()> {
    Err(denied())
}

fn allowed_copy(_: &Path, _: &Path) -> io::Result<()> {
    Ok(())
}

fn failed_remove(_: &Path) -> io::Result<()> {
    Err(denied())
}

fn allowed_remove(_: &Path) -> io::Result<()> {
    Ok(())
}

fn denied() -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, "denied")
}

struct RejectingWriter;

impl Write for RejectingWriter {
    fn write(&mut self, _: &[u8]) -> io::Result<usize> {
        Err(denied())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn running_as_root() -> bool {
    std::process::Command::new("id")
        .arg("-u")
        .output()
        .ok()
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .is_some_and(|uid| uid.trim() == "0")
}

fn status(report: &(Value, u8)) -> (Option<&str>, u8) {
    (report.0["status"].as_str(), report.1)
}

#[test]
fn run_fails_on_bad_arguments() {
    let fixture = Fixture::new();
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();

    let exit = run_with_output(
        fixture.folder.path(),
        &strings(&["other"]),
        &mut stdout,
        &mut stderr,
    );

    let document: Value = serde_json::from_slice(&stdout).expect("the error document is JSON");
    assert_eq!(document["status"], "error");
    assert_eq!(
        document["error"],
        "Unknown mode other. Use changed or audit."
    );
    assert!(stderr.is_empty(), "{stderr:?}");
    assert_eq!(exit, ExitCode::FAILURE);
}

#[test]
fn report_keeps_request_errors_in_json_without_starting_work() {
    let root = crate::test_support::temporary_directory();
    let actual = report(
        root.path(),
        &strings(&["other", "a.rs"]),
        "/unused-cargo",
        "/unused-git",
    );
    let expected = json!({
        "version": 1, "status": "error",
        "survivors": [], "unmutated": [],
        "error": "Unknown mode other. Use changed or audit.",
    });

    assert_eq!(actual.1, 1);
    assert_eq!(actual.0, expected);
    assert_eq!(actual.0.to_string(), expected.to_string());
    assert_eq!(
        fs::read_dir(root.path())
            .expect("list the untouched root")
            .count(),
        0
    );
}

#[test]
fn report_fails_when_the_listing_fails() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo("[]", 1, "exit 0");

    assert_eq!(status(&fixture.audit(&cargo)), (Some("error"), 1));
}

#[test]
fn report_fails_when_the_listing_is_not_json() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo("not json", 0, "exit 0");

    assert_eq!(status(&fixture.audit(&cargo)), (Some("error"), 1));
}

#[test]
fn report_reads_the_exit_code_of_the_mutants_run() {
    let cases = [
        ("exit 0", (Some("pass"), 0)),
        ("exit 2", (Some("pass"), 0)),
        ("exit 3", (Some("pass"), 0)),
        ("exit 4", (Some("error"), 1)),
        ("exit 1", (Some("error"), 1)),
        ("kill -9 $$", (Some("error"), 1)),
    ];

    for (run, expected) in cases {
        let fixture = Fixture::new();
        let cargo = fixture.cargo(LISTING, 0, run);

        assert_eq!(status(&fixture.audit(&cargo)), expected, "{run}");
    }
}

#[test]
fn report_names_the_unmutated_tree() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo(LISTING, 0, "exit 4");
    let (report, exit) = fixture.audit(&cargo);

    assert_eq!(exit, 1);
    assert_eq!(
        report["error"],
        "The unmutated tree fails to build or pass its tests."
    );
}

#[test]
fn report_builds_mutants_in_an_empty_scratch_folder_on_disk() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let run = run_folder(root);
    let leftover = run.join(TMP_DIRECTORY).join("leftover");

    fs::create_dir_all(leftover.parent().expect("the leftover has a folder"))
        .expect("create the run's own leftover folder");
    fs::write(&leftover, "").expect("write the run's own leftover file");

    let cargo = fixture.cargo(
        LISTING,
        0,
        "printf '%s' \"$TMPDIR\" > \"$(dirname \"$0\")/tmpdir.log\"\nls -A \"$TMPDIR\" > \"$(dirname \"$0\")/tmp.log\"",
    );

    assert_eq!(status(&fixture.audit(&cargo)), (Some("pass"), 0));

    let tmpdir = fs::read_to_string(root.join("tmpdir.log")).expect("read TMPDIR");
    let contents = fs::read_to_string(root.join("tmp.log")).expect("read the tmp listing");

    assert_eq!(tmpdir, run.join(TMP_DIRECTORY).display().to_string());
    assert_eq!(contents, "");
}

#[test]
fn report_keeps_the_folder_of_another_run() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let other = root.join(RUNS_DIRECTORY).join("run-424242");
    let marker = other.join("tmp/marker");

    fs::create_dir_all(other.join("tmp")).expect("create another run's tmp folder");
    fs::write(&marker, "").expect("write the other run's marker");

    let cargo = fixture.cargo(
        LISTING,
        0,
        "printf '%s' \"$TMPDIR\" > \"$(dirname \"$0\")/tmpdir.log\"",
    );

    assert_eq!(status(&fixture.audit(&cargo)), (Some("pass"), 0));

    let tmpdir = fs::read_to_string(root.join("tmpdir.log")).expect("read TMPDIR");

    assert!(marker.exists(), "another run's fresh folder was removed");
    assert_eq!(tmpdir, run_folder(root).join("tmp").display().to_string());
}

#[test]
fn report_removes_its_run_folder_when_the_run_ends() {
    let fixture = Fixture::new();
    let run = run_folder(fixture.folder.path());

    for run_exit in ["exit 0", "exit 4"] {
        let cargo = fixture.cargo(
            LISTING,
            0,
            &format!(
                "printf '%s' \"$(dirname \"$TMPDIR\")\" > \"$(dirname \"$0\")/run.log\"\n\
                 touch \"$(dirname \"$TMPDIR\")/marker\"\n\
                 {run_exit}"
            ),
        );

        let _ = fixture.audit(&cargo);

        let used = fs::read_to_string(fixture.folder.path().join("run.log"))
            .expect("read the run folder the cargo-mutants run used");

        assert_eq!(used, run.display().to_string(), "{run_exit}");
        assert!(!run.exists(), "the run folder survived {run_exit}");
    }
}

#[test]
fn report_writes_the_mutants_output_into_the_run_folder() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let run = run_folder(root);
    let cargo = fixture.cargo(
        LISTING,
        0,
        "printf '%s' \"$output\" > \"$(dirname \"$0\")/output.log\"",
    );

    assert_eq!(status(&fixture.audit(&cargo)), (Some("pass"), 0));

    let output = fs::read_to_string(root.join("output.log")).expect("read the output folder");

    assert_eq!(output, run.display().to_string());
}

#[test]
fn report_keeps_the_mutants_debug_log_after_cleanup() {
    for run_exit in ["exit 0", "exit 4"] {
        let fixture = Fixture::new();
        let root = fixture.folder.path();
        let log = log_file(root);
        let cargo = fixture.cargo(LISTING, 0, run_exit);

        let _ = fixture.audit(&cargo);

        let kept = fs::read_to_string(&log)
            .unwrap_or_else(|error| panic!("read the kept debug log after {run_exit}: {error}"));

        assert_eq!(kept, "debug\n", "{run_exit}");
        assert!(
            !run_folder(root).exists(),
            "the run folder survived {run_exit}"
        );
    }
}

#[test]
fn max_age_is_one_day() {
    assert_eq!(MAX_AGE, Duration::from_hours(24));
}

#[test]
fn is_old_compares_the_age_with_the_limit() {
    let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000);
    let max_age = Duration::from_secs(60);
    let cases: [(&str, i64, bool); 3] = [
        ("at the limit", 60, false),
        ("past the limit", 61, true),
        ("from the future", -1, false),
    ];

    for (name, age, expected) in cases {
        let modified = match age >= 0 {
            true => now - Duration::from_secs(age.unsigned_abs()),
            false => now + Duration::from_secs(age.unsigned_abs()),
        };

        assert_eq!(is_old(modified, now, max_age), expected, "{name}");
    }
}

#[test]
fn remove_old_keeps_fresh_entries_and_removes_old_ones() {
    let fixture = Fixture::new();
    let directory = fixture.folder.path().join("sweep");
    let fresh_folder = directory.join("run-1");
    let old_folder = directory.join("run-2");
    let fresh_log = directory.join("run-1.log");
    let old_log = directory.join("run-2.log");

    fs::create_dir_all(&fresh_folder).expect("create a fresh folder");
    fs::create_dir_all(&old_folder).expect("create an old folder");
    fs::write(&fresh_log, "").expect("write a fresh log");
    fs::write(&old_log, "").expect("write an old log");

    for path in [&old_folder, &old_log] {
        set_age(path, MAX_AGE + Duration::from_secs(1));
    }

    remove_old(&directory, SystemTime::now(), MAX_AGE).expect("the sweep runs");

    assert!(fresh_folder.exists(), "a fresh folder was removed");
    assert!(fresh_log.exists(), "a fresh log was removed");
    assert!(!old_folder.exists(), "an old folder survived");
    assert!(!old_log.exists(), "an old log survived");
}

#[test]
fn remove_old_ignores_a_missing_directory() {
    let fixture = Fixture::new();
    let missing = fixture.folder.path().join("missing");

    remove_old(&missing, SystemTime::now(), MAX_AGE)
        .expect("an absent directory has nothing to remove");
}

#[test]
fn remove_old_fails_when_the_directory_cannot_be_read() {
    let fixture = Fixture::new();
    let file = fixture.folder.path().join("file");

    fs::write(&file, "content").expect("write a file instead of a directory");

    let error = remove_old(&file, SystemTime::now(), MAX_AGE)
        .expect_err("a file cannot be read as a directory");
    let source = error
        .downcast_ref::<io::Error>()
        .expect("the read error is kept");

    assert_eq!(source.kind(), io::ErrorKind::NotADirectory);
    assert_eq!(
        fs::read_to_string(&file).expect("read the file after the failed read"),
        "content"
    );
}

#[test]
fn remove_if_old_skips_an_entry_that_disappeared() {
    let fixture = Fixture::new();
    let folder = fixture.folder.path().join("entries");
    let file = folder.join("file");

    fs::create_dir_all(&folder).expect("create a folder to list");
    fs::write(&file, "").expect("write a listed file");

    let entry = fs::read_dir(&folder)
        .expect("read the folder")
        .next()
        .expect("the folder has an entry")
        .expect("read the listed entry");

    fs::remove_file(&file).expect("remove the file after listing it");

    remove_if_old(entry, SystemTime::now(), MAX_AGE).expect("an entry already removed is cleaned");
}

#[test]
fn remove_entry_ignores_a_missing_folder() {
    let fixture = Fixture::new();
    let missing = fixture.folder.path().join("missing");

    remove_entry(&missing).expect("an absent folder is already removed");
}

#[test]
fn remove_entry_fails_when_the_file_cannot_be_removed() {
    if running_as_root() {
        return;
    }

    let fixture = Fixture::new();
    let folder = fixture.folder.path().join("locked");
    let file = folder.join("file");

    fs::create_dir_all(&folder).expect("create a folder to lock");
    fs::write(&file, "content").expect("write a file in the folder");
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o555))
        .expect("remove the write permission from the folder");

    let result = remove_entry(&file);

    fs::set_permissions(&folder, fs::Permissions::from_mode(0o755))
        .expect("restore the write permission of the folder");

    let error = result.expect_err("a file in a read-only folder cannot be removed");
    let source = error
        .downcast_ref::<io::Error>()
        .expect("the removal error is kept");

    assert_eq!(source.kind(), io::ErrorKind::PermissionDenied);
    assert_eq!(
        fs::read_to_string(&file).expect("read the file after the failed removal"),
        "content"
    );
}

#[test]
fn run_folder_creation_fails_before_it_creates_the_folder_when_the_logs_cannot_be_swept() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let logs = root.join(LOGS_DIRECTORY);

    fs::create_dir_all(logs.parent().expect("the logs path has a parent"))
        .expect("create the mutants folder");
    fs::write(&logs, "").expect("write a file where the logs folder belongs");

    let error = match RunFolder::create(root, production_cleanup()) {
        Ok(_) => panic!("a file cannot be swept as a logs folder"),
        Err(error) => error,
    };
    let source = error
        .downcast_ref::<io::Error>()
        .expect("the sweep error is kept");

    assert_eq!(source.kind(), io::ErrorKind::NotADirectory);
    assert!(
        !run_folder(root).exists(),
        "the run folder was created before the logs sweep"
    );
}

#[test]
fn run_folder_creation_replaces_a_dangling_own_folder_symlink() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let run = run_folder(root);

    fs::create_dir_all(run.parent().expect("the run folder has a parent"))
        .expect("create the runs folder");
    std::os::unix::fs::symlink(root.join("missing"), &run)
        .expect("link the run folder to a missing path");

    let folder =
        RunFolder::create(root, production_cleanup()).expect("a dangling own folder is replaced");

    assert!(
        folder.path().join(TMP_DIRECTORY).is_dir(),
        "the run folder was not created"
    );
}

#[test]
fn report_fails_when_git_diff_fails() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo(LISTING, 0, "exit 0");
    let git = fixture.git("", &[], 128);

    let report = fixture.report(&["changed", "main"], &cargo, &git);

    assert_eq!(status(&report), (Some("error"), 1));
}

#[test]
fn report_fails_when_git_ls_files_fails() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo(LISTING, 0, "exit 0");
    let git = fixture.git_with_listing_exit(DIFF, &["new.rs"], 0, 128);

    let report = fixture.report(&["changed", "main"], &cargo, &git);

    assert_eq!(status(&report), (Some("error"), 1));
}

#[test]
fn report_finds_nothing_without_work() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo("[]", 0, "exit 0");
    let git = fixture.git("", &[], 0);

    let empty_diff = fixture.report(&["changed", "main"], &cargo, &git);
    let empty_listing = fixture.audit(&cargo);

    let expected = (
        json!({ "version": 1, "status": "nothing", "survivors": [], "unmutated": [] }),
        0,
    );

    assert_eq!(empty_diff, expected);
    assert_eq!(empty_listing, expected);
}

#[test]
fn report_finds_nothing_when_the_listing_prints_nothing() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo("", 0, "exit 0");
    let git = fixture.git(DIFF, &[], 0);

    let report = fixture.report(&["changed", "main"], &cargo, &git);

    assert_eq!(status(&report), (Some("nothing"), 0));
}

#[test]
fn report_passes_the_shard_to_the_listing_and_the_run() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo(LISTING, 0, "exit 0");
    let git = fixture.git("", &[], 0);

    let report = fixture.report(&["audit", "a.rs", "--shard", "1/4"], &cargo, &git);
    let calls = fixture.cargo_calls();
    let sharded = "--shard 1/4 --sharding round-robin";

    assert_eq!(status(&report), (Some("pass"), 0));
    assert_eq!(calls.len(), 3);
    assert!(!calls[0].contains("--shard"), "{}", calls[0]);
    assert!(
        calls[1].contains("--list") && calls[1].contains(sharded),
        "{}",
        calls[1]
    );
    assert!(
        !calls[2].contains("--list") && calls[2].contains(sharded),
        "{}",
        calls[2]
    );
}

#[test]
fn report_runs_every_file_the_unsharded_listing_names() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo_with_sharded_listing(LISTING, r#"[{"file":"c.rs"}]"#, 0, "exit 0");
    let git = fixture.git("", &[], 0);

    let report = fixture.report(&["audit", "a.rs", "--shard", "1/4"], &cargo, &git);
    let calls = fixture.cargo_calls();

    assert_eq!(status(&report), (Some("pass"), 0));
    assert_eq!(calls.len(), 3);
    assert!(
        calls[2].ends_with(" --file a.rs --file b.rs --file c.rs"),
        "{}",
        calls[2]
    );
}

#[test]
fn report_passes_an_empty_shard_without_running() {
    struct Case {
        name: &'static str,
        cap: Option<&'static str>,
        status: &'static str,
        exit: u8,
        unmutated: Value,
    }

    let cases = [
        Case {
            name: "without a cap",
            cap: None,
            status: "pass",
            exit: 0,
            unmutated: json!([]),
        },
        Case {
            name: "with unmutated files",
            cap: Some("4"),
            status: "error",
            exit: 1,
            unmutated: json!(["c.rs"]),
        },
    ];

    for case in cases {
        let fixture = Fixture::new();
        let cargo = fixture.cargo_with_sharded_listing(LISTING, "[]", 0, "exit 0");
        let git = fixture.git(DIFF, &[], 0);
        let mut arguments = vec!["changed", "main", "--shard", "1/4"];

        if let Some(cap) = case.cap {
            arguments.extend(["--max-mutants", cap]);
        }

        let report = fixture.report(&arguments, &cargo, &git);
        let calls = fixture.cargo_calls();

        assert_eq!(
            status(&report),
            (Some(case.status), case.exit),
            "{}",
            case.name
        );
        assert_eq!(report.0["unmutated"], case.unmutated, "{}", case.name);
        assert_eq!(calls.len(), 2, "{}: {calls:?}", case.name);
        assert!(
            calls.iter().all(|call| call.contains("--list")),
            "{}: a run started for an empty shard: {calls:?}",
            case.name
        );
        assert!(
            !log_file(fixture.folder.path()).exists(),
            "{}: a run kept a debug log",
            case.name
        );
    }
}

#[test]
fn report_runs_the_selected_files_within_the_diff() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo(LISTING, 0, "exit 0");
    let git = fixture.git(DIFF, &[], 0);
    let diff = run_folder(fixture.folder.path()).join("changes.diff");

    let report = fixture.report(&["changed", "main", "--max-mutants", "4"], &cargo, &git);
    let calls = fixture.cargo_calls();

    assert_eq!(report.0["unmutated"], json!(["c.rs"]));
    assert_eq!(calls.len(), 2);
    assert!(
        calls[0].ends_with(&format!("--list --json --in-diff {}", diff.display())),
        "{}",
        calls[0]
    );
    assert!(
        calls[1].ends_with(&format!(
            "--in-diff {} --file a.rs --file b.rs",
            diff.display()
        )),
        "{}",
        calls[1]
    );
}

#[test]
fn report_runs_an_untracked_file_in_changed_mode() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"new.rs"}]"#, 0, "exit 0");
    let git = fixture.git("", &["new.rs"], 0);
    let diff = run_folder(root).join("changes.diff");

    fs::write(root.join("new.rs"), "")
        .expect("write the untracked source file a diff does not show");

    let report = fixture.report(&["changed", "main"], &cargo, &git);
    let calls = fixture.cargo_calls();

    assert_eq!(status(&report), (Some("pass"), 0));
    assert_eq!(calls.len(), 2);
    assert!(
        calls[0].ends_with(&format!("--list --json --in-diff {}", diff.display())),
        "{}",
        calls[0]
    );
    assert_eq!(count_flag(&calls[1], "--in-diff"), 1, "{}", calls[1]);
}

#[test]
fn report_builds_one_diff_from_the_tracked_and_untracked_changes() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"a.rs"},{"file":"new.rs"}]"#, 0, "exit 0");
    let git = fixture.git(DIFF, &["new.rs"], 0);

    fs::write(root.join("new.rs"), "").expect("write the untracked source file");

    let report = fixture.report(&["changed", "main"], &cargo, &git);
    let calls = fixture.cargo_calls();
    let written =
        fs::read_to_string(root.join("in-diff.log")).expect("read the diff the run received");

    assert_eq!(status(&report), (Some("pass"), 0));
    assert_eq!(calls.len(), 2);
    assert_eq!(count_flag(&calls[0], "--in-diff"), 1, "{}", calls[0]);
    assert_eq!(count_flag(&calls[0], "--file"), 0, "{}", calls[0]);
    assert_eq!(count_flag(&calls[1], "--in-diff"), 1, "{}", calls[1]);
    assert!(written.contains(DIFF), "{written}");
    assert!(written.contains("+++ b/new.rs"), "{written}");
    assert!(written.contains("+fn added() {}"), "{written}");
}

#[test]
fn report_passes_no_ext_diff_to_the_untracked_diff() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"new.rs"}]"#, 0, "exit 0");
    let git = fixture.git("", &["new.rs"], 0);

    fs::write(root.join("new.rs"), "").expect("write the untracked source file");

    let report = fixture.report(&["changed", "main"], &cargo, &git);
    let calls = fixture.git_calls();
    let no_index = calls
        .iter()
        .find(|call| call.contains("--no-index"))
        .unwrap_or_else(|| panic!("no --no-index call: {calls:?}"));

    assert_eq!(status(&report), (Some("pass"), 0));
    assert!(no_index.contains("--no-ext-diff"), "{no_index}");
}

#[test]
fn report_asks_git_not_to_quote_the_untracked_path() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"new.rs"}]"#, 0, "exit 0");
    let git = fixture.git("", &["new.rs"], 0);

    fs::write(root.join("new.rs"), "").expect("write the untracked source file");

    let report = fixture.report(&["changed", "main"], &cargo, &git);
    let calls = fixture.git_calls();
    let no_index = calls
        .iter()
        .find(|call| call.contains("--no-index"))
        .unwrap_or_else(|| panic!("no --no-index call: {calls:?}"));

    assert_eq!(status(&report), (Some("pass"), 0));
    assert!(no_index.contains("-c core.quotePath=false"), "{no_index}");
}

#[test]
fn report_asks_git_not_to_quote_the_tracked_path() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"café.rs"}]"#, 0, "exit 0");
    let unquoted = "diff --git a/café.rs b/café.rs\n--- a/café.rs\n+++ b/café.rs\n@@ -0,0 +1 @@\n+fn added() {}\n";
    let git = fixture.git(unquoted, &[], 0);

    let report = fixture.report(&["changed", "main"], &cargo, &git);
    let written =
        fs::read_to_string(root.join("in-diff.log")).expect("read the diff the run received");

    assert_eq!(status(&report), (Some("pass"), 0));
    assert!(written.contains("+++ b/café.rs"), "{written}");
}

#[test]
fn report_skips_a_changed_rust_source_git_quotes() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"ok.rs"}]"#, 0, "exit 0");
    let ok =
        "diff --git a/ok.rs b/ok.rs\n--- a/ok.rs\n+++ b/ok.rs\n@@ -0,0 +1 @@\n+fn added() {}\n";
    let git = fixture.git(ok, &[], 0);
    let quoted = Path::new("we\"ird.rs");
    let expected = format!(
        "stomme: skipping the changed Rust source {quoted:?}: git quotes its path in a diff header, and cargo mutants cannot read every quoted path\n"
    );
    let messages = Rc::new(RefCell::new(Vec::new()));
    let recorded = Rc::clone(&messages);
    let cleanup = Cleanup {
        copy: Box::new(allowed_copy),
        remove: Box::new(allowed_remove),
        diagnose: Box::new(move |message| recorded.borrow_mut().push(message.to_string())),
    };

    fixture.changed(&["ok.rs", "we\"ird.rs"]);

    let report = fixture.report_with_cleanup(&["changed", "main"], &cargo, &git, cleanup);
    let calls = fixture.git_calls();
    let written =
        fs::read_to_string(root.join("in-diff.log")).expect("read the diff the run received");
    let tracked = calls
        .iter()
        .find(|call| call.contains(":(exclude,literal)"))
        .unwrap_or_else(|| panic!("no tracked diff call: {calls:?}"));

    assert_eq!(status(&report), (Some("pass"), 0));
    assert_eq!(messages.borrow().as_slice(), [expected]);
    assert!(
        tracked.ends_with("-- *.rs :(exclude,literal)we\"ird.rs"),
        "{tracked}"
    );
    assert!(written.contains("+++ b/ok.rs"), "{written}");
}

#[test]
fn report_finds_nothing_when_every_changed_source_is_quoted() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo("[]", 0, "exit 0");
    let git = fixture.git("", &[], 0);
    let quoted = Path::new("we\"ird.rs");
    let expected = format!(
        "stomme: skipping the changed Rust source {quoted:?}: git quotes its path in a diff header, and cargo mutants cannot read every quoted path\n"
    );
    let messages = Rc::new(RefCell::new(Vec::new()));
    let recorded = Rc::clone(&messages);
    let cleanup = Cleanup {
        copy: Box::new(allowed_copy),
        remove: Box::new(allowed_remove),
        diagnose: Box::new(move |message| recorded.borrow_mut().push(message.to_string())),
    };

    fixture.changed(&["we\"ird.rs"]);

    let report = fixture.report_with_cleanup(&["changed", "main"], &cargo, &git, cleanup);

    assert_eq!(status(&report), (Some("nothing"), 0));
    assert!(!root.join("cargo.log").exists(), "cargo was called");
    assert_eq!(messages.borrow().as_slice(), [expected]);
}

#[test]
fn list_changed_names_the_listing_command_when_it_fails() {
    let fixture = Fixture::new();
    let git = fixture.tool("git", "exit 128");

    let error = list_changed(&git, fixture.folder.path(), "main")
        .expect_err("a failing git diff --name-only is an error");

    assert_eq!(
        error.to_string(),
        "git diff --name-only main failed with exit status: 128."
    );
}

#[test]
fn quoted_by_git_flags_the_bytes_git_quotes() {
    let cases: [(&str, bool); 8] = [
        ("ok.rs", false),
        ("café.rs", false),
        ("sp ace.rs", false),
        ("we\"ird.rs", true),
        ("back\\slash.rs", true),
        ("ta\tb.rs", true),
        ("del\u{7f}.rs", true),
        ("new\nline.rs", true),
    ];

    for (path, expected) in cases {
        assert_eq!(quoted_by_git(Path::new(path)), expected, "{path:?}");
    }
}

#[test]
fn rust_sources_skips_an_untracked_path_git_quotes() {
    let quoted = Path::new("we\"ird.rs");
    let expected = format!(
        "stomme: skipping the untracked Rust source {quoted:?}: git quotes its path in a diff header, and cargo mutants cannot read every quoted path\n"
    );
    let messages = Rc::new(RefCell::new(Vec::new()));
    let recorded = Rc::clone(&messages);
    let diagnose: Box<Diagnose> =
        Box::new(move |message| recorded.borrow_mut().push(message.to_string()));
    let paths = vec![
        PathBuf::from("ok.rs"),
        PathBuf::from(quoted),
        PathBuf::from("notes.md"),
    ];

    let sources = rust_sources(paths, &*diagnose);

    assert_eq!(sources, [PathBuf::from("ok.rs")]);
    assert_eq!(messages.borrow().as_slice(), [expected]);
}

#[test]
fn changed_diff_with_real_git_leaves_out_quoted_paths() {
    let folder = crate::test_support::temporary_directory();
    let fixture = Fixture { folder };
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"ok.rs"}]"#, 0, "exit 0");
    let quoted = "we\"ird.rs";
    let deleted = "deleted\u{7f}.txt";
    let expected = format!(
        "stomme: skipping the changed Rust source {quoted:?}: git quotes its path in a diff header, and cargo mutants cannot read every quoted path\n",
        quoted = Path::new(quoted)
    );
    let messages = Rc::new(RefCell::new(Vec::new()));
    let recorded = Rc::clone(&messages);
    let cleanup = Cleanup {
        copy: Box::new(allowed_copy),
        remove: Box::new(allowed_remove),
        diagnose: Box::new(move |message| recorded.borrow_mut().push(message.to_string())),
    };
    let paths = ["ok.rs", quoted, deleted, "notes.txt"];

    for path in paths {
        fs::write(root.join(path), "fn before() {}\n").expect("write a committed file");
    }

    run_git(root, &["init", "--quiet"]);
    run_git(root, &["add", "--all"]);
    run_git(root, &["commit", "--quiet", "-m", "initial"]);

    for path in paths {
        fs::write(root.join(path), "fn after() {}\n").expect("change a committed file");
    }

    let report = fixture.report_with_cleanup(&["changed", "HEAD"], &cargo, "git", cleanup);
    let written =
        fs::read_to_string(root.join("in-diff.log")).expect("read the diff the run received");

    assert_eq!(status(&report), (Some("pass"), 0));
    assert!(written.contains("diff --git a/ok.rs b/ok.rs"), "{written}");
    assert!(
        !written
            .lines()
            .any(|line| line.starts_with("diff --git \"")),
        "{written}"
    );
    assert!(!written.contains("notes.txt"), "{written}");
    assert_eq!(messages.borrow().as_slice(), [expected]);
}

#[test]
fn changed_diff_with_real_git_skips_a_renamed_quoted_path() {
    let folder = crate::test_support::temporary_directory();
    let fixture = Fixture { folder };
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"ok.rs"}]"#, 0, "exit 0");
    let quoted = "we\"ird.rs";
    let expected = format!(
        "stomme: skipping the changed Rust source {quoted:?}: git quotes its path in a diff header, and cargo mutants cannot read every quoted path\n",
        quoted = Path::new(quoted)
    );
    let messages = Rc::new(RefCell::new(Vec::new()));
    let recorded = Rc::clone(&messages);
    let cleanup = Cleanup {
        copy: Box::new(allowed_copy),
        remove: Box::new(allowed_remove),
        diagnose: Box::new(move |message| recorded.borrow_mut().push(message.to_string())),
    };

    for path in ["ok.rs", quoted] {
        fs::write(root.join(path), "fn before() {}\n").expect("write a committed file");
    }

    run_git(root, &["init", "--quiet"]);
    run_git(root, &["add", "--all"]);
    run_git(root, &["commit", "--quiet", "-m", "initial"]);
    run_git(root, &["mv", quoted, "renamed.rs"]);

    fs::write(root.join("ok.rs"), "fn after() {}\n").expect("change a committed file");

    let report = fixture.report_with_cleanup(&["changed", "HEAD"], &cargo, "git", cleanup);
    let written =
        fs::read_to_string(root.join("in-diff.log")).expect("read the diff the run received");

    assert_eq!(status(&report), (Some("pass"), 0));
    assert!(written.contains("diff --git a/ok.rs b/ok.rs"), "{written}");
    assert!(
        !written
            .lines()
            .any(|line| line.starts_with("diff --git \"")),
        "{written}"
    );
    assert_eq!(messages.borrow().as_slice(), [expected]);
}

fn run_git(root: &Path, arguments: &[&str]) {
    let mut command = Command::new("git");

    command
        .args([
            "-c",
            "user.name=stomme",
            "-c",
            "user.email=stomme@example.invalid",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(arguments)
        .current_dir(root);
    crate::git_isolation::isolate_git(&mut command);

    let output = command.output().expect("start git");

    assert!(
        output.status.success(),
        "git {arguments:?} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn report_fails_when_git_cannot_diff_an_untracked_source() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo(r#"[{"file":"main.rs"}]"#, 0, "exit 0");
    let git = fixture.git("", &["missing.rs"], 0);

    let report = fixture.report(&["changed", "main"], &cargo, &git);

    assert_eq!(status(&report), (Some("error"), 1));
}

#[test]
fn report_skips_untracked_files_that_are_not_rust_sources() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"main.rs"}]"#, 0, "exit 0");
    let git = fixture.git("", &["notes.md", "main.rs"], 0);

    fs::write(root.join("notes.md"), "").expect("write an untracked note");
    fs::write(root.join("main.rs"), "").expect("write an untracked source file");

    let report = fixture.report(&["changed", "main"], &cargo, &git);
    let written =
        fs::read_to_string(root.join("in-diff.log")).expect("read the diff the run received");

    assert_eq!(status(&report), (Some("pass"), 0));
    assert!(written.contains("+++ b/main.rs"), "{written}");
    assert!(!written.contains("notes.md"), "{written}");
}

#[test]
fn report_continues_past_an_untracked_path_that_is_not_utf8() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"new.rs"}]"#, 0, "exit 0");
    let git = fixture.git("", &["new.rs", "\\351.rs"], 0);
    let skipped = Path::new(OsStr::from_bytes(b"\xe9.rs"));

    fs::write(root.join("new.rs"), "").expect("write the untracked source file");
    fs::write(root.join(skipped), "").expect("write the untracked non-UTF-8 source file");

    let report = fixture.report(&["changed", "main"], &cargo, &git);
    let written =
        fs::read_to_string(root.join("in-diff.log")).expect("read the diff the run received");

    assert_eq!(status(&report), (Some("pass"), 0));
    assert!(written.contains("+++ b/new.rs"), "{written}");
    assert!(!written.contains('\u{FFFD}'), "{written}");
}

#[test]
fn report_names_an_untracked_path_that_is_not_utf8() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let cargo = fixture.cargo(r#"[{"file":"new.rs"}]"#, 0, "exit 0");
    let git = fixture.git("", &["new.rs", "\\351.rs"], 0);
    let messages = Rc::new(RefCell::new(Vec::new()));
    let recorded = Rc::clone(&messages);
    let cleanup = Cleanup {
        copy: Box::new(allowed_copy),
        remove: Box::new(allowed_remove),
        diagnose: Box::new(move |message| recorded.borrow_mut().push(message.to_string())),
    };

    fs::write(root.join("new.rs"), "").expect("write the untracked source file");

    let report = fixture.report_with_cleanup(&["changed", "main"], &cargo, &git, cleanup);

    assert_eq!(status(&report), (Some("pass"), 0));
    assert_eq!(
        messages.borrow().as_slice(),
        ["stomme: skipping the untracked Rust source \"\\xE9.rs\": its path is not valid UTF-8\n"]
    );
}

fn count_flag(call: &str, flag: &str) -> usize {
    call.split_whitespace()
        .filter(|argument| *argument == flag)
        .count()
}

#[test]
fn report_runs_the_requested_audit_files() {
    let fixture = Fixture::new();
    let cargo = fixture.cargo(r#"[{"file":"a.rs"},{"file":"b.rs"}]"#, 0, "exit 0");
    let git = fixture.git("", &[], 0);

    let report = fixture.report(&["audit", "a.rs", "./b.rs"], &cargo, &git);
    let calls = fixture.cargo_calls();

    assert_eq!(status(&report), (Some("pass"), 0));
    assert_eq!(calls.len(), 2);
    assert!(
        calls[0].ends_with("--list --json --file a.rs --file b.rs"),
        "{}",
        calls[0]
    );
    assert!(
        calls[1].ends_with(" --file a.rs --file b.rs"),
        "{}",
        calls[1]
    );
    assert!(
        calls.iter().all(|call| !call.contains("--in-diff")),
        "{calls:?}"
    );
}

#[test]
fn report_keeps_survivor_exit_codes_for_each_requested_mode() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let outcomes = json!({ "outcomes": [{
        "summary": "MissedMutant",
        "scenario": { "Mutant": {
            "file": "a.rs", "genre": "BinaryOperator", "replacement": ">",
            "span": { "start": { "line": 1, "column": 6 }, "end": { "line": 1, "column": 8 } },
        } },
    }] });
    fs::write(root.join("a.rs"), "left <= right\n").expect("write source");
    let cargo = fixture.cargo(
        r#"[{"file":"a.rs"}]"#,
        0,
        &format!("{}\nexit 0", write_outcomes(&outcomes.to_string())),
    );
    let git = fixture.git(DIFF, &[], 0);

    for (arguments, exit) in [(["changed", "main"], 2), (["audit", "a.rs"], 0)] {
        let actual = fixture.report(&arguments, &cargo, &git);

        assert_eq!(status(&actual), (Some("survivors"), exit), "{arguments:?}");
        assert_eq!(actual.0["survivors"][0]["original"], "<=", "{arguments:?}");
    }
}

#[test]
fn report_reports_a_shard_whose_mutants_all_time_out() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let outcomes = json!({ "outcomes": [{
        "summary": "Timeout",
        "scenario": { "Mutant": {
            "file": "a.rs", "genre": "BinaryOperator", "replacement": ">",
            "span": { "start": { "line": 1, "column": 6 }, "end": { "line": 1, "column": 8 } },
        } },
    }] });
    fs::write(root.join("a.rs"), "left <= right\n").expect("write source");
    let cargo = fixture.cargo(
        r#"[{"file":"a.rs"}]"#,
        0,
        &format!("{}\nexit 3", write_outcomes(&outcomes.to_string())),
    );
    let git = fixture.git("", &[], 0);

    let actual = fixture.report(&["audit", "a.rs", "--shard", "1/4"], &cargo, &git);

    assert_eq!(status(&actual), (Some("survivors"), 0));
    assert_eq!(actual.0["survivors"][0]["file"], "a.rs");
    assert_eq!(actual.0["survivors"][0]["original"], "<=");
}

#[test]
fn report_fails_when_a_tool_cannot_start() {
    let missing = "/nonexistent/stomme-missing-program";
    let fixture = Fixture::new();
    let cargo = fixture.cargo(LISTING, 0, "exit 0");
    let git = fixture.git(DIFF, &[], 0);

    let without_git = fixture.report(&["changed", "main"], &cargo, missing);
    let without_cargo = fixture.report(&["audit", "a.rs"], missing, &git);

    assert_eq!(status(&without_git), (Some("error"), 1));
    assert_eq!(status(&without_cargo), (Some("error"), 1));
}

#[test]
fn report_fails_when_cargo_cannot_start_the_run() {
    let fixture = Fixture::new();
    let cargo = fixture.tool(
        "cargo",
        &format!("case \"$*\" in *--list*) printf '%s' '{LISTING}'; rm \"$0\";; esac"),
    );

    assert_eq!(status(&fixture.audit(&cargo)), (Some("error"), 1));
    assert!(!Path::new(&cargo).exists());
}

#[test]
fn scope_arguments_keep_flag_and_value_order() {
    let diff = PathBuf::from("out/changes.diff");
    let cases = [
        (None, vec![], vec![]),
        (
            Some(diff.clone()),
            vec![],
            strings(&["--in-diff", "out/changes.diff"]),
        ),
        (
            None,
            strings(&["a.rs", "b.rs"]),
            strings(&["--file", "a.rs", "--file", "b.rs"]),
        ),
        (
            Some(diff),
            strings(&["a.rs", "b.rs"]),
            strings(&[
                "--in-diff",
                "out/changes.diff",
                "--file",
                "a.rs",
                "--file",
                "b.rs",
            ]),
        ),
    ];

    for (diff, files, expected) in cases {
        let scope = Scope { diff, files };

        assert_eq!(scope.arguments(), expected, "{expected:?}");
    }
}

#[test]
fn job_count_stays_within_the_limit() {
    let (jobs, _) = job_counts(available_cores());

    assert!((1..=MAX_JOBS).contains(&jobs), "{jobs}");
}

#[test]
fn job_counts_keep_the_whole_run_within_the_cores() {
    let cases = [
        (1, 1, 1),
        (2, 2, 1),
        (4, 4, 1),
        (6, 4, 1),
        (8, 4, 2),
        (32, 4, 8),
        (64, 4, 16),
    ];

    for (cores, expected_jobs, expected_threads) in cases {
        let cores = NonZeroUsize::new(cores).expect("a positive core count");
        let (jobs, threads) = job_counts(cores);

        assert_eq!(jobs, expected_jobs, "{cores} cores");
        assert_eq!(threads, expected_threads, "{cores} cores");
    }
}

#[test]
fn mutants_command_caps_the_test_threads_of_each_job() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let run = root.join(RUNS_DIRECTORY).join("run-1");
    let scope = Scope {
        diff: None,
        files: strings(&["a.rs"]),
    };
    let cores = std::thread::available_parallelism().unwrap_or(NonZeroUsize::MIN);
    let (jobs, threads) = job_counts(cores);
    let command = Mutants {
        cargo: "cargo",
        root,
        run: &run,
        shard: None,
    }
    .command(&scope, 2048);
    let environment: Vec<(&OsStr, Option<&OsStr>)> = command.get_envs().collect();
    let arguments: Vec<&OsStr> = command.get_args().collect();
    let received_threads = environment
        .iter()
        .find(|(name, _)| *name == OsStr::new("NEXTEST_TEST_THREADS"))
        .and_then(|(_, value)| *value)
        .expect("NEXTEST_TEST_THREADS is set on the child");
    let received_jobs = arguments
        .windows(2)
        .find(|pair| pair[0] == OsStr::new("--jobs"))
        .map(|pair| pair[1])
        .expect("--jobs is passed to the child");

    assert_eq!(received_threads, OsStr::new(&threads.to_string()));
    assert_eq!(received_jobs, OsStr::new(&jobs.to_string()));

    let received_jobs: usize = received_jobs
        .to_str()
        .expect("--jobs is UTF-8")
        .parse()
        .expect("--jobs is a number");
    let received_threads: usize = received_threads
        .to_str()
        .expect("NEXTEST_TEST_THREADS is UTF-8")
        .parse()
        .expect("NEXTEST_TEST_THREADS is a number");

    assert!(
        received_jobs * received_threads <= cores.get(),
        "{received_jobs} jobs x {received_threads} threads on {} cores",
        cores.get()
    );
}

#[test]
fn mutants_command_forwards_the_shard() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let run = root.join(RUNS_DIRECTORY).join("run-1");
    let scope = Scope {
        diff: None,
        files: strings(&["a.rs"]),
    };
    let cases = [
        (None, None),
        (
            Some(Shard { index: 1, count: 4 }),
            Some("--shard 1/4 --sharding round-robin"),
        ),
    ];

    for (shard, expected) in cases {
        let command = Mutants {
            cargo: "cargo",
            root,
            run: &run,
            shard,
        }
        .command(&scope, 2048);
        let arguments: Vec<String> = command
            .get_args()
            .map(|argument| argument.to_string_lossy().into_owned())
            .collect();
        let arguments = arguments.join(" ");

        match expected {
            Some(expected) => assert!(arguments.contains(expected), "{arguments}"),
            None => assert!(!arguments.contains("--shard"), "{arguments}"),
        }
    }
}

#[test]
fn mutants_command_runs_the_tests_in_the_capped_profile() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let run = root.join(RUNS_DIRECTORY).join("run-1");
    let scope = Scope {
        diff: None,
        files: strings(&["a.rs"]),
    };
    let command = Mutants {
        cargo: "cargo",
        root,
        run: &run,
        shard: None,
    }
    .command(&scope, 2147483648);
    let environment: Vec<(String, String)> = command
        .get_envs()
        .map(|(name, value)| {
            (
                name.to_string_lossy().into_owned(),
                value.unwrap_or_default().to_string_lossy().into_owned(),
            )
        })
        .collect();
    let expected = [
        ("NEXTEST_PROFILE".to_string(), MUTATION_PROFILE.to_string()),
        (TEST_MEMORY_VARIABLE.to_string(), "2147483648".to_string()),
    ];

    for (name, value) in expected {
        assert!(
            environment.contains(&(name.clone(), value.clone())),
            "{name}: expected {value}, got {environment:?}"
        );
    }
}

#[test]
fn environment_prints_the_capped_profile_and_limit() {
    assert_eq!(
        environment_output(2147483648),
        "NEXTEST_PROFILE=mutation\nMUTATION_TEST_MEMORY_BYTES=2147483648\n"
    );
}

#[test]
fn environment_prints_the_machine_limit_and_succeeds() {
    let total = total_memory().expect("read the machine memory");
    let (jobs, _) = job_counts(available_cores());
    let expected = test_memory_limit(total, jobs);
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();

    let exit = environment(&[], &mut stdout, &mut stderr);

    assert_eq!(exit, ExitCode::SUCCESS);
    assert!(stderr.is_empty(), "{stderr:?}");
    assert_eq!(
        String::from_utf8(stdout).expect("the environment is UTF-8"),
        format!("NEXTEST_PROFILE=mutation\nMUTATION_TEST_MEMORY_BYTES={expected}\n")
    );
}

#[test]
fn run_dispatches_the_environment_command() {
    let folder = TempDir::new().expect("create a folder for the report");
    let total = total_memory().expect("read the machine memory");
    let (jobs, _) = job_counts(available_cores());
    let expected = test_memory_limit(total, jobs);
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();

    let exit = run_with_output(
        folder.path(),
        &strings(&["environment"]),
        &mut stdout,
        &mut stderr,
    );

    assert_eq!(
        String::from_utf8(stdout).expect("the environment is UTF-8"),
        format!("NEXTEST_PROFILE=mutation\nMUTATION_TEST_MEMORY_BYTES={expected}\n")
    );
    assert!(stderr.is_empty(), "{stderr:?}");
    assert_eq!(exit, ExitCode::SUCCESS);
}

#[test]
fn run_fails_when_the_report_cannot_be_written() {
    let fixture = Fixture::new();
    let mut stdout = RejectingWriter;
    let mut stderr = Vec::new();

    let exit = run_with_output(
        fixture.folder.path(),
        &strings(&["other"]),
        &mut stdout,
        &mut stderr,
    );

    let message = String::from_utf8(stderr).expect("the diagnostic is UTF-8");
    assert!(message.starts_with("stomme: "), "{message:?}");
    assert_eq!(exit, ExitCode::FAILURE);
}

#[test]
fn write_report_fails_when_the_report_cannot_be_written() {
    let mut stdout = RejectingWriter;
    let mut stderr = Vec::new();

    let exit = write_report("report", 0, &mut stdout, &mut stderr);

    let message = String::from_utf8(stderr).expect("the diagnostic is UTF-8");
    assert!(message.starts_with("stomme: "), "{message:?}");
    assert_eq!(exit, ExitCode::FAILURE);
}

#[test]
fn write_report_writes_the_report_and_keeps_the_exit_code() {
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();

    let exit = write_report("report", 0, &mut stdout, &mut stderr);

    assert!(stderr.is_empty(), "{stderr:?}");
    assert_eq!(
        String::from_utf8(stdout).expect("the report is UTF-8"),
        "report\n"
    );
    assert_eq!(exit, ExitCode::SUCCESS);
}

#[test]
fn environment_rejects_extra_arguments_without_stdout() {
    let mut stdout = Vec::new();
    let mut stderr = Vec::new();
    let exit = environment(&strings(&["extra"]), &mut stdout, &mut stderr);

    assert_eq!(exit, ExitCode::FAILURE);
    assert!(stdout.is_empty(), "{stdout:?}");
    assert!(!stderr.is_empty(), "the error goes to stderr");
}

#[test]
fn nextest_profile_runs_every_test_through_the_cap_script() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../.config/nextest.toml");
    let text = fs::read_to_string(&path).expect("read the nextest configuration");
    let config: toml_edit::DocumentMut = text.parse().expect("the nextest configuration parses");
    let experimental = config["experimental"].to_string();
    let wrapper = &config["scripts"]["wrapper"]["cap-test-memory"]["command"];
    let scripts = config["profile"][MUTATION_PROFILE]["scripts"]
        .as_array_of_tables()
        .expect("the profile lists its scripts as tables");
    let entries = scripts
        .iter()
        .map(|table| {
            (
                table["filter"].as_str().expect("the script lists a filter"),
                table["run-wrapper"]
                    .as_str()
                    .expect("the script lists a wrapper"),
            )
        })
        .collect::<Vec<_>>();

    assert!(experimental.contains("wrapper-scripts"), "{experimental}");
    assert_eq!(
        wrapper["command-line"].as_str(),
        Some("xtask/scripts/cap-test-memory.sh")
    );
    assert_eq!(wrapper["relative-to"].as_str(), Some("workspace-root"));
    assert_eq!(entries, vec![("all()", "cap-test-memory")]);
}

#[test]
fn cap_script_kills_a_child_of_a_test_that_passes_the_cap() {
    let fixture = Fixture::new();
    let marker = fixture.folder.path().join("survivor");
    let command = format!("sh -c 'sleep 1; touch {}' & wait", marker.display());
    let output = run_cap_script("1", &["sh", "-c", &command]);

    assert_eq!(output.status.code(), Some(143));

    std::thread::sleep(std::time::Duration::from_millis(1500));

    assert!(!marker.exists(), "a child of the test survived the cap");
}

#[test]
fn cap_script_kills_a_process_that_starts_during_the_grace_period() {
    let fixture = Fixture::new();
    let marker = fixture.folder.path().join("survivor");
    // The TERM trap starts a new process, so it provably starts after the first signal, and only
    // the second scan can find it. It touches the marker after the grace period ends.
    let command = format!(
        "trap 'sh -c \"sleep 2; touch {}\" >/dev/null 2>&1 &' TERM; while :; do sleep 0.05; done",
        marker.display()
    );
    let output = run_cap_script("1", &["sh", "-c", &command]);

    assert_eq!(output.status.code(), Some(137));

    std::thread::sleep(std::time::Duration::from_millis(2500));

    assert!(
        !marker.exists(),
        "a process started after the first signal survived"
    );
}

#[test]
fn cap_script_refuses_a_cap_that_is_not_a_byte_count() {
    for cap in ["0", "2G", "1 GiB"] {
        let output = run_cap_script(cap, &["sh", "-c", "exit 0"]);

        assert_eq!(output.status.code(), Some(1), "{cap}");
        assert!(
            String::from_utf8_lossy(&output.stderr).contains("must be a positive byte count"),
            "{cap}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
}

#[test]
fn cap_script_kills_a_test_that_passes_the_cap() {
    // The test ignores TERM, so only the escalation after the grace period ends it.
    let output = run_cap_script("1", &["sh", "-c", "trap '' TERM; sleep 30"]);

    assert_eq!(output.status.code(), Some(137));
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("passed 1 bytes"),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[test]
fn cap_script_keeps_the_exit_code_of_a_test_under_the_cap() {
    let output = run_cap_script("1099511627776", &["sh", "-c", "sleep 2; exit 3"]);

    assert_eq!(output.status.code(), Some(3));
}

#[test]
fn cap_script_refuses_to_run_without_a_cap() {
    let output = Command::new(cap_script())
        .args(["sh", "-c", "exit 0"])
        .env_remove(TEST_MEMORY_VARIABLE)
        .output()
        .expect("run the cap script");

    assert_eq!(output.status.code(), Some(1));
    assert!(
        String::from_utf8_lossy(&output.stderr).contains("MUTATION_TEST_MEMORY_BYTES is not set"),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

fn cap_script() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("scripts/cap-test-memory.sh")
}

fn run_cap_script(cap: &str, arguments: &[&str]) -> std::process::Output {
    Command::new(cap_script())
        .args(arguments)
        .env(TEST_MEMORY_VARIABLE, cap)
        .output()
        .expect("run the cap script")
}

#[test]
fn apply_cap_selects_whole_files_within_the_limit() {
    let cases = [
        (
            "exact fit",
            [2, 2, 1],
            Some(4),
            strings(&["a.rs", "b.rs"]),
            strings(&["c.rs"]),
        ),
        (
            "skip a large file",
            [2, 5, 1],
            Some(3),
            strings(&["a.rs", "c.rs"]),
            strings(&["b.rs"]),
        ),
        (
            "no cap",
            [2, 5, 1],
            None,
            strings(&["a.rs", "b.rs", "c.rs"]),
            vec![],
        ),
    ];

    for (name, counts, cap, selected, unmutated) in cases {
        let counts = BTreeMap::from([
            ("a.rs".to_string(), counts[0]),
            ("b.rs".to_string(), counts[1]),
            ("c.rs".to_string(), counts[2]),
        ]);

        assert_eq!(apply_cap(&counts, cap), (selected, unmutated), "{name}");
    }
}

#[test]
fn test_memory_limit_leaves_half_the_machine_for_the_build() {
    let gibibyte = 1024 * 1024 * 1024;
    let cases = [
        ("a 16 GB runner", 16 * gibibyte, 4, 2 * gibibyte),
        ("a 32 GB machine", 32 * gibibyte, 4, 4 * gibibyte),
        ("one job", 16 * gibibyte, 1, 8 * gibibyte),
        ("a small machine", 4 * gibibyte, 4, gibibyte / 2),
    ];

    for (name, total, jobs, expected) in cases {
        assert_eq!(test_memory_limit(total, jobs), expected, "{name}");
    }
}

#[test]
fn total_memory_reads_the_memtotal_line() {
    let contents = "MemTotal:       32624244 kB\nMemFree:         10188344 kB\n";

    assert_eq!(
        parse_total_memory(contents).expect("the total parses"),
        32624244 * 1024
    );
}

#[test]
fn total_memory_names_why_it_cannot_read_the_total() {
    let cases = [
        ("MemFree: 1 kB\n", MemoryError::MissingTotal),
        ("MemTotal: 32624244 MB\n", MemoryError::NotKilobytes),
        ("MemTotal: many kB\n", MemoryError::NotANumber),
    ];

    for (contents, expected) in cases {
        let error = parse_total_memory(contents).expect_err("the total is unreadable");

        assert_eq!(error, expected, "{contents:?}");
    }
}

#[test]
fn total_memory_reads_the_memory_size_of_the_kernel() {
    let cases = [
        (b"34359738368\n".as_slice(), Ok(34359738368)),
        (b" 1024 ".as_slice(), Ok(1024)),
        (b"many\n".as_slice(), Err(())),
        (b"\xff\n".as_slice(), Err(())),
    ];

    for (bytes, expected) in cases {
        assert_eq!(
            parse_memory_size(bytes).map_err(|_| ()),
            expected,
            "{bytes:?}"
        );
    }
}

#[test]
fn workspace_relative_path_normalizes_existing_files() {
    let fixture = Fixture::new();
    let root = fixture.folder.path();
    let expected = "src/a.rs";
    let absolute = root.join(expected);
    fs::create_dir(root.join("src")).expect("create the source folder");
    fs::write(&absolute, "").expect("write the nested source file");

    assert_eq!(
        workspace_relative_path(root, "./src/a.rs").expect("relative"),
        expected
    );
    assert_eq!(
        workspace_relative_path(root, &absolute.display().to_string()).expect("absolute"),
        expected
    );
    assert!(matches!(
        workspace_relative_path(root, "crates/missing.rs"),
        Err(PathError::Missing { path, .. }) if path == "crates/missing.rs"
    ));
    assert!(matches!(
        workspace_relative_path(root, "/"),
        Err(PathError::Outside { path }) if path == "/"
    ));
}
