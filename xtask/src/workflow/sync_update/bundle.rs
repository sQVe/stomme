use std::fs;
use std::path::{Path, PathBuf};
use std::process::Output;

use super::*;
use crate::test_support::{temporary_directory, write_executable};

#[test]
fn sync_update_reads_only_the_bundle_entry_from_the_artifact() {
    let directory = temporary_directory();
    let root = directory.path();
    let (remote, base, tip, _) = bundle_repository(root);
    let work = root.join("work");
    let bundle = root.join("one.bundle");

    bundle_range(&work, &bundle, &format!("{base}..refs/heads/tip"));

    let contents = fs::read(&bundle).expect("read the bundle");
    let archive = zip_stored(&[
        ("sync.bundle", contents.as_slice()),
        (
            ".git/config",
            b"[user]\n\tname = branch-controlled\n".as_slice(),
        ),
    ]);
    let artifact = root.join("artifact.zip");

    fs::write(&artifact, &archive).expect("write the artifact");

    let bin = fake_gh(root);
    let config = write_git_config(root, &remote);
    let steps = job_steps(SYNC_UPDATE, "push");
    let fetch = workflow_step(&steps, "Fetch the sync artifact");
    let check = workflow_step(&steps, "Check the sync bundle");
    let runner_temp = root.join("runner-temp");

    fs::create_dir(&runner_temp).expect("create the runner temp folder");

    let fetch_output = root.join("fetch-output");

    fs::write(&fetch_output, "").expect("create the step output file");

    let fetched = run_script(
        fetch,
        root,
        &bin,
        &config,
        &[
            ("GH_TOKEN", "token"),
            ("REPOSITORY", "test/repo"),
            ("ARTIFACT_ID", "7"),
            ("RUNNER_TEMP", path_text(&runner_temp)),
            ("FAKE_ARTIFACT", path_text(&artifact)),
            ("GITHUB_OUTPUT", path_text(&fetch_output)),
        ],
    );

    assert_eq!(
        fetched.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&fetched.stderr)
    );

    let written = fs::read_to_string(&fetch_output).expect("read the fetch output");
    let work_directory = written
        .trim()
        .strip_prefix("directory=")
        .expect("the fetch step reports its directory");
    let names: Vec<String> = fs::read_dir(work_directory)
        .expect("list the work directory")
        .map(|entry| {
            entry
                .expect("read an entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();

    assert_eq!(names, ["sync-artifact.zip"]);

    let check_output = root.join("check-output");

    fs::write(&check_output, "").expect("create the step output file");

    let checked = run_script(
        check,
        root,
        &bin,
        &config,
        &[
            ("WORK", work_directory),
            ("GITHUB_TOKEN", "token"),
            ("REPOSITORY", "test/repo"),
            ("EXPECTED_SHA", &base),
            ("EXPECTED_COMMIT", &tip),
            ("GITHUB_OUTPUT", path_text(&check_output)),
        ],
    );

    assert_eq!(
        checked.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&checked.stdout)
    );
    assert_eq!(
        fs::read_to_string(&check_output).expect("read the check output"),
        format!("tip={tip}\n")
    );

    let git_config = fs::read_to_string(Path::new(work_directory).join(".git/config"))
        .expect("read the repository config");

    assert!(!git_config.contains("branch-controlled"), "{git_config}");
}

#[test]
fn sync_update_refuses_an_artifact_without_a_bundle_entry() {
    let directory = temporary_directory();
    let root = directory.path();
    let bin = fake_gh(root);
    let config = write_git_config(root, &root.join("remote.git"));
    let step = workflow_step(&job_steps(SYNC_UPDATE, "push"), "Check the sync bundle");
    let cases = [
        (
            "a missing entry",
            zip_stored(&[("other.txt", b"x".as_slice())]),
        ),
        (
            "a directory entry",
            zip_stored(&[("sync.bundle/", b"".as_slice())]),
        ),
    ];

    for (name, archive) in cases {
        let case = temporary_directory();
        let output = case.path().join("output");

        fs::write(case.path().join("sync-artifact.zip"), &archive).expect("write the artifact");
        fs::write(&output, "").expect("create the step output file");

        let result = run_script(
            step,
            case.path(),
            &bin,
            &config,
            &[
                ("WORK", path_text(case.path())),
                ("GITHUB_TOKEN", "token"),
                ("REPOSITORY", "test/repo"),
                ("EXPECTED_SHA", "0000000000000000000000000000000000000000"),
                (
                    "EXPECTED_COMMIT",
                    "0000000000000000000000000000000000000000",
                ),
                ("GITHUB_OUTPUT", path_text(&output)),
            ],
        );

        assert_eq!(
            result.status.code(),
            Some(1),
            "{name}: {}",
            String::from_utf8_lossy(&result.stdout)
        );
        assert!(
            String::from_utf8_lossy(&result.stdout).contains("sync artifact"),
            "{name}: {}",
            String::from_utf8_lossy(&result.stdout)
        );
    }
}

#[test]
fn sync_update_rejects_a_bundle_that_does_not_match_the_sync() {
    let directory = temporary_directory();
    let root = directory.path();
    let (remote, base, tip, tip2) = bundle_repository(root);
    let work = root.join("work");
    let bin = fake_gh(root);
    let config = write_git_config(root, &remote);
    let step = workflow_step(&job_steps(SYNC_UPDATE, "push"), "Check the sync bundle");
    let one = root.join("one.bundle");
    let two = root.join("two.bundle");

    bundle_range(&work, &one, &format!("{base}..refs/heads/tip"));
    bundle_range(&work, &two, &format!("{base}..refs/heads/tip2"));

    let (matching, written) = run_bundle_check(step, &bin, &config, &one, &base, &tip);

    assert_eq!(
        matching.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&matching.stderr)
    );
    assert_eq!(written, format!("tip={tip}\n"));

    let (mismatch, _) = run_bundle_check(step, &bin, &config, &one, &base, &base);

    assert_eq!(mismatch.status.code(), Some(1));
    assert!(
        String::from_utf8_lossy(&mismatch.stdout)
            .contains("The sync bundle tip is not the commit the sync job reported."),
        "{}",
        String::from_utf8_lossy(&mismatch.stdout)
    );

    let (two_commits, _) = run_bundle_check(step, &bin, &config, &two, &base, &tip2);

    assert_eq!(two_commits.status.code(), Some(1));
    assert!(
        String::from_utf8_lossy(&two_commits.stdout)
            .contains("exactly one commit above the expected commit"),
        "{}",
        String::from_utf8_lossy(&two_commits.stdout)
    );

    let parent_root = temporary_directory();
    let (parent_remote, parent_base, parent_tip) = sibling_bundle_repository(parent_root.path());
    let parent_work = parent_root.path().join("work");
    let parent_bundle = parent_root.path().join("parent.bundle");

    bundle_range(
        &parent_work,
        &parent_bundle,
        &format!("{parent_base}..refs/heads/tip"),
    );

    let parent_bin = fake_gh(parent_root.path());
    let parent_config = write_git_config(parent_root.path(), &parent_remote);
    let (wrong_parent, _) = run_bundle_check(
        step,
        &parent_bin,
        &parent_config,
        &parent_bundle,
        &parent_base,
        &parent_tip,
    );

    assert_eq!(wrong_parent.status.code(), Some(1));
    assert!(
        String::from_utf8_lossy(&wrong_parent.stdout).contains("only parent"),
        "{}",
        String::from_utf8_lossy(&wrong_parent.stdout)
    );
}

#[test]
fn sync_update_push_reports_success_and_a_lease_rejection() {
    let directory = temporary_directory();
    let root = directory.path();
    let (remote, base, tip, tip2) = bundle_repository(root);
    let work = root.join("work");
    let bin = fake_gh(root);
    let config = write_git_config(root, &remote);
    let step = workflow_step(&job_steps(SYNC_UPDATE, "push"), "Push the sync");
    let environment = [
        ("WORK", path_text(&work)),
        ("GH_TOKEN", "token"),
        ("APP_SLUG", "stomme"),
        ("REPOSITORY", "test/repo"),
        ("EXPECTED_SHA", base.as_str()),
        ("TIP", tip.as_str()),
    ];

    let first = run_script(step, &work, &bin, &config, &environment);

    assert_eq!(
        first.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&first.stderr)
    );

    let remote_path = path_text(&remote);
    let pushed = git(
        root,
        &["-C", remote_path, "rev-parse", "refs/heads/renovate/stomme"],
    );

    assert_ne!(pushed, base);
    assert_ne!(pushed, tip);
    assert_eq!(
        git(
            root,
            &["-C", remote_path, "rev-parse", &format!("{pushed}^")]
        ),
        base
    );
    assert_eq!(
        git(
            root,
            &["-C", remote_path, "log", "-1", "--format=%ae", &pushed]
        ),
        "42+stomme[bot]@users.noreply.github.com"
    );
    assert_eq!(
        git(
            root,
            &["-C", remote_path, "log", "-1", "--format=%s", &pushed]
        ),
        "chore: sync stomme files"
    );

    git(
        &work,
        &[
            "push",
            "--quiet",
            "--force",
            remote_path,
            &format!("{tip2}:refs/heads/renovate/stomme"),
        ],
    );

    let second = run_script(step, &work, &bin, &config, &environment);

    assert_eq!(
        second.status.code(),
        Some(1),
        "{}",
        String::from_utf8_lossy(&second.stderr)
    );
    assert!(
        String::from_utf8_lossy(&second.stderr)
            .contains("push conflict on renovate/stomme; the branch moved, so nothing was pushed")
    );
    assert_eq!(
        git(
            root,
            &["-C", remote_path, "rev-parse", "refs/heads/renovate/stomme"]
        ),
        tip2,
        "the rejected push left the branch alone"
    );
}

fn git(directory: &Path, arguments: &[&str]) -> String {
    let output = isolated_command("git", directory)
        .args(arguments)
        .env("GIT_AUTHOR_NAME", "stomme test")
        .env("GIT_AUTHOR_EMAIL", "test@example.com")
        .env("GIT_COMMITTER_NAME", "stomme test")
        .env("GIT_COMMITTER_EMAIL", "test@example.com")
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .expect("run git");

    assert!(
        output.status.success(),
        "git {arguments:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    String::from_utf8(output.stdout)
        .expect("git prints UTF-8")
        .trim_end()
        .to_string()
}

fn path_text(path: &Path) -> &str {
    path.to_str().expect("the path is UTF-8")
}

fn create_commit(
    directory: &Path,
    file: &str,
    contents: &str,
    message: &str,
    parent: Option<&str>,
) -> String {
    write_file(directory, file, contents);
    git(directory, &["add", "--", file]);

    let tree = git(directory, &["write-tree"]);
    let mut arguments = vec!["commit-tree", tree.as_str(), "-m", message];

    if let Some(parent) = parent {
        arguments.push("-p");
        arguments.push(parent);
    }

    let commit = git(directory, &arguments);
    git(directory, &["update-ref", "HEAD", &commit]);

    commit
}

fn bare_remote(root: &Path) -> PathBuf {
    let remote = root.join("remote.git");

    git(root, &["init", "--quiet", "--bare", path_text(&remote)]);
    git(
        root,
        &[
            "-C",
            path_text(&remote),
            "config",
            "uploadpack.allowAnySHA1InWant",
            "true",
        ],
    );

    remote
}

fn work_repository(root: &Path) -> PathBuf {
    let work = root.join("work");

    fs::create_dir(&work).expect("create the work folder");
    git(&work, &["init", "--quiet", "."]);

    work
}

fn bundle_repository(root: &Path) -> (PathBuf, String, String, String) {
    let remote = bare_remote(root);
    let work = work_repository(root);
    let base = create_commit(&work, "file.txt", "base\n", "base", None);

    git(
        &work,
        &[
            "push",
            "--quiet",
            path_text(&remote),
            "HEAD:refs/heads/renovate/stomme",
        ],
    );

    let tip = create_commit(
        &work,
        "file.txt",
        "base\ntip\n",
        "chore: sync stomme files",
        Some(&base),
    );
    let tip2 = create_commit(
        &work,
        "file.txt",
        "base\ntip\ntip2\n",
        "chore: sync stomme files",
        Some(&tip),
    );

    git(&work, &["update-ref", "refs/heads/tip", &tip]);
    git(&work, &["update-ref", "refs/heads/tip2", &tip2]);

    (remote, base, tip, tip2)
}

fn sibling_bundle_repository(root: &Path) -> (PathBuf, String, String) {
    let remote = bare_remote(root);
    let work = work_repository(root);
    let ancestor = create_commit(&work, "file.txt", "ancestor\n", "ancestor", None);
    let base = create_commit(
        &work,
        "file.txt",
        "ancestor\nbase\n",
        "base",
        Some(&ancestor),
    );

    git(
        &work,
        &[
            "push",
            "--quiet",
            path_text(&remote),
            "HEAD:refs/heads/renovate/stomme",
        ],
    );

    let tip = create_commit(
        &work,
        "file.txt",
        "ancestor\ntip\n",
        "chore: sync stomme files",
        Some(&ancestor),
    );

    git(&work, &["update-ref", "refs/heads/tip", &tip]);

    (remote, base, tip)
}

fn bundle_range(work: &Path, destination: &Path, range: &str) {
    git(work, &["bundle", "create", path_text(destination), range]);
}

fn fake_gh(root: &Path) -> PathBuf {
    let bin = root.join("bin");
    let gh = bin.join("gh");

    fs::create_dir_all(&bin).expect("create the fake bin folder");
    write_executable(
        &gh,
        "#!/bin/sh\ncase \"$2\" in\n  /users/*) printf '42\\n' ;;\n  *) cat \"$FAKE_ARTIFACT\" ;;\nesac\n",
    );

    bin
}

fn zip_stored(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut archive = Vec::new();
    let mut directory = Vec::new();

    for (name, contents) in entries {
        let name = name.as_bytes();
        let size = u32::try_from(contents.len()).expect("the entry fits a ZIP");
        let offset = u32::try_from(archive.len()).expect("the archive fits a ZIP");
        let name_length = u16::try_from(name.len()).expect("the name fits a ZIP");
        let crc = crc32(contents);

        archive.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        archive.extend_from_slice(&20u16.to_le_bytes());
        archive.extend_from_slice(&0u16.to_le_bytes());
        archive.extend_from_slice(&0u16.to_le_bytes());
        archive.extend_from_slice(&0u16.to_le_bytes());
        archive.extend_from_slice(&0u16.to_le_bytes());
        archive.extend_from_slice(&crc.to_le_bytes());
        archive.extend_from_slice(&size.to_le_bytes());
        archive.extend_from_slice(&size.to_le_bytes());
        archive.extend_from_slice(&name_length.to_le_bytes());
        archive.extend_from_slice(&0u16.to_le_bytes());
        archive.extend_from_slice(name);
        archive.extend_from_slice(contents);

        directory.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        directory.extend_from_slice(&20u16.to_le_bytes());
        directory.extend_from_slice(&20u16.to_le_bytes());
        directory.extend_from_slice(&0u16.to_le_bytes());
        directory.extend_from_slice(&0u16.to_le_bytes());
        directory.extend_from_slice(&0u16.to_le_bytes());
        directory.extend_from_slice(&0u16.to_le_bytes());
        directory.extend_from_slice(&crc.to_le_bytes());
        directory.extend_from_slice(&size.to_le_bytes());
        directory.extend_from_slice(&size.to_le_bytes());
        directory.extend_from_slice(&name_length.to_le_bytes());
        directory.extend_from_slice(&0u16.to_le_bytes());
        directory.extend_from_slice(&0u16.to_le_bytes());
        directory.extend_from_slice(&0u16.to_le_bytes());
        directory.extend_from_slice(&0u16.to_le_bytes());
        directory.extend_from_slice(&0u32.to_le_bytes());
        directory.extend_from_slice(&offset.to_le_bytes());
        directory.extend_from_slice(name);
    }

    let directory_offset = u32::try_from(archive.len()).expect("the archive fits a ZIP");
    let directory_size = u32::try_from(directory.len()).expect("the directory fits a ZIP");
    let count = u16::try_from(entries.len()).expect("the entries fit a ZIP");

    archive.extend_from_slice(&directory);
    archive.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    archive.extend_from_slice(&0u16.to_le_bytes());
    archive.extend_from_slice(&0u16.to_le_bytes());
    archive.extend_from_slice(&count.to_le_bytes());
    archive.extend_from_slice(&count.to_le_bytes());
    archive.extend_from_slice(&directory_size.to_le_bytes());
    archive.extend_from_slice(&directory_offset.to_le_bytes());
    archive.extend_from_slice(&0u16.to_le_bytes());

    archive
}

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;

    for byte in bytes {
        crc ^= u32::from(*byte);

        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();

            crc = (crc >> 1) ^ (0xedb8_8320 & mask);
        }
    }

    !crc
}

fn write_git_config(directory: &Path, remote: &Path) -> PathBuf {
    let config = directory.join("gitconfig");

    fs::write(
        &config,
        format!(
            "[url \"file://{}\"]\n\tinsteadOf = https://github.com/test/repo.git\n",
            remote.display()
        ),
    )
    .expect("write the git config");

    config
}

fn run_script(
    step: &str,
    directory: &Path,
    bin: &Path,
    config: &Path,
    environment: &[(&str, &str)],
) -> Output {
    let path = format!(
        "{}:{}",
        bin.display(),
        std::env::var("PATH").expect("PATH is set")
    );

    isolated_command("bash", directory)
        .arg("-e")
        .arg("-c")
        .arg(step_script(step))
        .env("PATH", path)
        .env("GIT_CONFIG_GLOBAL", config)
        .env("GIT_TERMINAL_PROMPT", "0")
        .envs(environment.iter().copied())
        .output()
        .expect("run the workflow step")
}

fn run_bundle_check(
    step: &str,
    bin: &Path,
    config: &Path,
    bundle: &Path,
    expected_sha: &str,
    expected_commit: &str,
) -> (Output, String) {
    let directory = temporary_directory();
    let output = directory.path().join("output");
    let contents = fs::read(bundle).expect("read the bundle");
    let archive = zip_stored(&[("sync.bundle", contents.as_slice())]);

    fs::write(&output, "").expect("create the step output file");
    fs::write(directory.path().join("sync-artifact.zip"), archive).expect("write the artifact");

    let result = run_script(
        step,
        directory.path(),
        bin,
        config,
        &[
            ("WORK", path_text(directory.path())),
            ("GITHUB_TOKEN", "token"),
            ("REPOSITORY", "test/repo"),
            ("EXPECTED_SHA", expected_sha),
            ("EXPECTED_COMMIT", expected_commit),
            ("GITHUB_OUTPUT", path_text(&output)),
        ],
    );
    let written = fs::read_to_string(&output).expect("read the step output");

    (result, written)
}
