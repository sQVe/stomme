//! `cargo xtask mutation`: runs cargo-mutants and prints Tau's mutation report on stdout.
//!
//! Exit codes follow Tau's contract: 0 for `pass`, `nothing`, or survivors in audit mode, 2 for
//! survivors in changed mode, and 1 for an error or any unmutated file. Everything except the
//! report goes to stderr, because Tau parses stdout as JSON.

use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io::{self, Write};
use std::num::NonZeroUsize;
use std::os::unix::ffi::OsStrExt as _;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};
use std::time::{Duration, SystemTime};

use anyhow::Context as _;
use serde_json::Value;
use thiserror::Error;

mod report;
mod request;
mod survivors;

use report::{ran_report, report_value};
use request::{Mode, Request, Shard, Target, parse_request};
use survivors::{Survivor, read_survivors};

struct Scope {
    diff: Option<PathBuf>,
    files: Vec<String>,
}

enum Outcome {
    Nothing,
    Ran {
        survivors: Vec<Survivor>,
        unmutated: Vec<String>,
    },
}

#[derive(Debug, Error)]
enum PathError {
    #[error("Could not find {path}")]
    Missing {
        path: String,
        source: std::io::Error,
    },
    #[error("Could not resolve {root}")]
    UnresolvedRoot {
        root: PathBuf,
        source: std::io::Error,
    },
    #[error("{path} is outside the workspace.")]
    Outside { path: String },
}

#[derive(Debug, PartialEq, Eq, Error)]
enum MemoryError {
    #[error("{MEMORY_INFO} has no MemTotal line.")]
    MissingTotal,
    #[error("MemTotal in {MEMORY_INFO} is not in kB.")]
    NotKilobytes,
    #[error("MemTotal in {MEMORY_INFO} is not a number.")]
    NotANumber,
}

const RUNS_DIRECTORY: &str = "target/mutants/runs";
const LOGS_DIRECTORY: &str = "target/mutants/logs";
const RUN_PREFIX: &str = "run-";
const MUTANTS_OUTPUT: &str = "mutants.out";
const DEBUG_LOG: &str = "debug.log";
// cargo-mutants builds each job's copy of the workspace under TMPDIR. `/tmp` is often a tmpfs held
// in memory, so the copies go to a folder on disk instead.
const TMP_DIRECTORY: &str = "tmp";
// A run is far shorter than a day: CI caps the shard jobs at 180 minutes, and local runs take
// minutes.
const MAX_AGE: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_JOBS: usize = 4;
const MEMORY_INFO: &str = "/proc/meminfo";
const KILOBYTE: u64 = 1024;
// Half of the machine's memory is left for cargo, rustc, and the rest of the machine, so several
// jobs cannot fill it with capped test processes.
const MEMORY_HEADROOM: u64 = 2;
const MUTATION_PROFILE: &str = "mutation";
const TEST_MEMORY_VARIABLE: &str = "MUTATION_TEST_MEMORY_BYTES";
// Without core.quotePath=false, git quotes every path with a byte above 0x7f. Git still quotes a
// path with a double quote, a backslash, or a control byte, so those paths are kept out of the
// diff.
const GIT_DIFF_ARGUMENTS: [&str; 3] = ["-c", "core.quotePath=false", "diff"];

impl Scope {
    fn arguments(&self) -> Vec<String> {
        let mut arguments = Vec::new();

        if let Some(diff) = &self.diff {
            arguments.push("--in-diff".to_string());
            arguments.push(diff.display().to_string());
        }

        for file in &self.files {
            arguments.push("--file".to_string());
            arguments.push(file.clone());
        }

        arguments
    }
}

fn workspace_relative_path(root: &Path, path: &str) -> Result<String, PathError> {
    let file = root
        .join(path)
        .canonicalize()
        .map_err(|source| PathError::Missing {
            path: path.to_string(),
            source,
        })?;

    let canonical_root = root
        .canonicalize()
        .map_err(|source| PathError::UnresolvedRoot {
            root: root.to_path_buf(),
            source,
        })?;

    let relative = file
        .strip_prefix(&canonical_root)
        .map_err(|_| PathError::Outside {
            path: path.to_string(),
        })?;

    let parts: Vec<String> = relative
        .components()
        .map(|part| part.as_os_str().to_string_lossy().into_owned())
        .collect();

    Ok(parts.join("/"))
}

fn write_diff(
    git: &str,
    root: &Path,
    output: &Path,
    base: &str,
    skipped: &[PathBuf],
    untracked: &[PathBuf],
) -> anyhow::Result<Option<PathBuf>> {
    let mut contents = tracked_diff(git, root, base, skipped)?;

    for path in untracked {
        contents.extend(untracked_diff(git, root, path)?);
    }

    if contents.is_empty() {
        return Ok(None);
    }

    let path = output.join("changes.diff");

    fs::write(&path, &contents).with_context(|| format!("Could not write {}", path.display()))?;

    Ok(Some(path))
}

fn tracked_diff(
    git: &str,
    root: &Path,
    base: &str,
    skipped: &[PathBuf],
) -> anyhow::Result<Vec<u8>> {
    let mut command = Command::new(git);

    // A rename is diffed as a delete plus an add, so a quoted old path cannot reach a header.
    command
        .args(GIT_DIFF_ARGUMENTS)
        .args(["--no-renames", "--no-ext-diff", base, "--", "*.rs"]);

    for path in skipped {
        let mut exclude = OsString::from(":(exclude,literal)");

        exclude.push(OsStr::from_bytes(path.as_os_str().as_bytes()));
        command.arg(exclude);
    }

    let diff = command
        .current_dir(root)
        .stderr(Stdio::inherit())
        .output()
        .context("Could not start git diff")?;

    if !diff.status.success() {
        anyhow::bail!("git diff {base} failed with {}.", diff.status);
    }

    Ok(diff.stdout)
}

fn untracked_diff(git: &str, root: &Path, path: &Path) -> anyhow::Result<Vec<u8>> {
    let diff = Command::new(git)
        .args(GIT_DIFF_ARGUMENTS)
        .args(["--no-ext-diff", "--no-index", "--", "/dev/null"])
        .arg(path)
        .current_dir(root)
        .stderr(Stdio::inherit())
        .output()
        .with_context(|| format!("Could not start git diff --no-index for {path:?}"))?;

    // `--no-index` exits 1 when the two paths differ and 0 when they are identical.
    match diff.status.code() {
        Some(0 | 1) => Ok(diff.stdout),
        _ => anyhow::bail!(
            "git diff --no-index for {path:?} failed with {}.",
            diff.status
        ),
    }
}

fn list_changed(git: &str, root: &Path, base: &str) -> anyhow::Result<Vec<PathBuf>> {
    // Without --no-renames, git lists only a rename's destination path, so the old path never
    // reaches the skip list.
    let listing = Command::new(git)
        .args(GIT_DIFF_ARGUMENTS)
        .args([
            "--name-only",
            "-z",
            "--no-renames",
            "--no-ext-diff",
            base,
            "--",
            "*.rs",
        ])
        .current_dir(root)
        .stderr(Stdio::inherit())
        .output()
        .context("Could not start git diff --name-only")?;

    if !listing.status.success() {
        anyhow::bail!(
            "git diff --name-only {base} failed with {}.",
            listing.status
        );
    }

    let paths = listing
        .stdout
        .split(|byte| *byte == 0)
        .filter(|path| !path.is_empty())
        .map(|path| PathBuf::from(OsStr::from_bytes(path)))
        .collect();

    Ok(paths)
}

fn list_untracked(git: &str, root: &Path) -> anyhow::Result<Vec<PathBuf>> {
    let listing = Command::new(git)
        .args(["ls-files", "--others", "--exclude-standard", "-z"])
        .current_dir(root)
        .stderr(Stdio::inherit())
        .output()
        .context("Could not start git ls-files")?;

    if !listing.status.success() {
        anyhow::bail!("git ls-files failed with {}.", listing.status);
    }

    let paths = listing
        .stdout
        .split(|byte| *byte == 0)
        .filter(|path| !path.is_empty())
        .map(|path| PathBuf::from(OsStr::from_bytes(path)))
        .collect();

    Ok(paths)
}

fn shard_arguments(shard: Option<Shard>) -> Vec<String> {
    let Some(shard) = shard else {
        return Vec::new();
    };

    let argument = format!("{}/{}", shard.index, shard.count);

    // Round-robin spreads each file's mutants over the shards, so one slow file does not lengthen
    // a single shard.
    vec![
        "--shard".to_string(),
        argument,
        "--sharding".to_string(),
        "round-robin".to_string(),
    ]
}

fn shard_has_mutants(
    cargo: &str,
    root: &Path,
    scope: &Scope,
    shard: Option<Shard>,
) -> anyhow::Result<bool> {
    let Some(shard) = shard else {
        return Ok(true);
    };

    let counts = count_mutants(cargo, root, scope, Some(shard))?;

    Ok(!counts.is_empty())
}

fn count_mutants(
    cargo: &str,
    root: &Path,
    scope: &Scope,
    shard: Option<Shard>,
) -> anyhow::Result<BTreeMap<String, usize>> {
    let listing = Command::new(cargo)
        .args(["mutants", "--workspace", "--list", "--json"])
        .args(scope.arguments())
        .args(shard_arguments(shard))
        .current_dir(root)
        .stderr(Stdio::inherit())
        .output()
        .context("Could not start cargo mutants")?;

    if !listing.status.success() {
        anyhow::bail!("cargo mutants --list failed with {}.", listing.status);
    }

    if listing.stdout.trim_ascii().is_empty() {
        return Ok(BTreeMap::new());
    }

    let mutants: Value = serde_json::from_slice(&listing.stdout)
        .with_context(|| "cargo mutants --list printed invalid JSON")?;

    let mutants = mutants
        .as_array()
        .ok_or_else(|| anyhow::anyhow!("cargo mutants --list did not print a JSON array."))?;

    let mut counts = BTreeMap::new();

    for mutant in mutants {
        let file = mutant["file"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("A listed mutant has no file."))?;

        *counts.entry(file.to_string()).or_insert(0) += 1;
    }

    Ok(counts)
}

fn apply_cap(
    counts: &BTreeMap<String, usize>,
    max_mutants: Option<usize>,
) -> (Vec<String>, Vec<String>) {
    let mut remaining = max_mutants.unwrap_or(usize::MAX);
    let mut selected = Vec::new();
    let mut unmutated = Vec::new();

    for (file, &count) in counts {
        if count <= remaining {
            remaining -= count;
            selected.push(file.clone());
        } else {
            unmutated.push(file.clone());
        }
    }

    (selected, unmutated)
}

fn test_memory_limit(total: u64, jobs: usize) -> u64 {
    total / MEMORY_HEADROOM / jobs as u64
}

fn machine_test_memory_limit() -> anyhow::Result<u64> {
    let (jobs, _) = job_counts(available_cores());

    Ok(test_memory_limit(total_memory()?, jobs))
}

fn test_environment(limit: u64) -> [(&'static str, String); 2] {
    [
        ("NEXTEST_PROFILE", MUTATION_PROFILE.to_string()),
        (TEST_MEMORY_VARIABLE, limit.to_string()),
    ]
}

fn environment_output(limit: u64) -> String {
    test_environment(limit)
        .into_iter()
        .map(|(name, value)| format!("{name}={value}\n"))
        .collect()
}

fn parse_total_memory(contents: &str) -> Result<u64, MemoryError> {
    let total = contents
        .lines()
        .find_map(|line| line.strip_prefix("MemTotal:"))
        .ok_or(MemoryError::MissingTotal)?;

    let kilobytes = total
        .trim()
        .strip_suffix("kB")
        .ok_or(MemoryError::NotKilobytes)?;

    let kilobytes: u64 = kilobytes
        .trim()
        .parse()
        .map_err(|_| MemoryError::NotANumber)?;

    Ok(kilobytes * KILOBYTE)
}

fn total_memory() -> anyhow::Result<u64> {
    let read_error = match fs::read_to_string(MEMORY_INFO) {
        Ok(contents) => return Ok(parse_total_memory(&contents)?),
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            return Err(error).with_context(|| format!("Could not read {MEMORY_INFO}"));
        }
        Err(error) => error,
    };

    // macOS keeps no /proc, so the kernel reports the memory size instead.
    let output = Command::new("sysctl")
        .args(["-n", "hw.memsize"])
        .output()
        .with_context(|| format!("Could not read {MEMORY_INFO} ({read_error}) or sysctl"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);

        anyhow::bail!(
            "Could not read {MEMORY_INFO} ({read_error}) and sysctl hw.memsize failed with {}: {}",
            output.status,
            stderr.trim()
        );
    }

    parse_memory_size(&output.stdout)
}

fn parse_memory_size(bytes: &[u8]) -> anyhow::Result<u64> {
    let text = std::str::from_utf8(bytes).context("hw.memsize is not UTF-8")?;

    text.trim().parse().context("hw.memsize is not a number")
}

fn available_cores() -> NonZeroUsize {
    std::thread::available_parallelism().unwrap_or(NonZeroUsize::MIN)
}

fn job_counts(cores: NonZeroUsize) -> (usize, usize) {
    let jobs = cores.get().min(MAX_JOBS);
    let threads = cores.get() / jobs;

    (jobs, threads)
}

fn is_old(modified: SystemTime, now: SystemTime, max_age: Duration) -> bool {
    match now.duration_since(modified) {
        Ok(age) => age > max_age,
        Err(_) => false,
    }
}

fn remove_entry(path: &Path) -> anyhow::Result<()> {
    let result = match path.is_dir() {
        true => fs::remove_dir_all(path),
        false => fs::remove_file(path),
    };

    match result {
        Ok(()) => Ok(()),
        Err(error) if is_missing(&error) => Ok(()),
        Err(error) => Err(error).with_context(|| format!("Could not remove {}", path.display())),
    }
}

fn remove_old(directory: &Path, now: SystemTime, max_age: Duration) -> anyhow::Result<()> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if is_missing(&error) => return Ok(()),
        Err(error) => {
            return Err(error).with_context(|| format!("Could not read {}", directory.display()));
        }
    };

    for entry in entries {
        let entry = entry.with_context(|| format!("Could not read {}", directory.display()))?;

        remove_if_old(entry, now, max_age)?;
    }

    Ok(())
}

fn remove_if_old(entry: fs::DirEntry, now: SystemTime, max_age: Duration) -> anyhow::Result<()> {
    let path = entry.path();
    let metadata = match entry.metadata() {
        Ok(metadata) => metadata,
        Err(error) if is_missing(&error) => return Ok(()),
        Err(error) => {
            return Err(error).with_context(|| format!("Could not read {}", path.display()));
        }
    };
    let modified = metadata
        .modified()
        .with_context(|| format!("Could not read the modification time of {}", path.display()))?;

    if is_old(modified, now, max_age) {
        remove_entry(&path)?;
    }

    Ok(())
}

fn is_missing(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::NotFound
}

fn copy_debug_log(source: &Path, destination: &Path) -> io::Result<()> {
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)?;
    }

    fs::copy(source, destination)?;

    Ok(())
}

fn write_message(writer: &mut impl Write, message: &str) {
    match writer.write_all(message.as_bytes()) {
        Ok(()) | Err(_) => {}
    }
}

fn write_diagnostic(message: &str) {
    write_message(&mut io::stderr().lock(), message);
}

type CopyFile = dyn Fn(&Path, &Path) -> io::Result<()>;
type RemoveFolder = dyn Fn(&Path) -> io::Result<()>;
type Diagnose = dyn Fn(&str);

struct Cleanup {
    copy: Box<CopyFile>,
    remove: Box<RemoveFolder>,
    diagnose: Box<Diagnose>,
}

fn production_cleanup() -> Cleanup {
    Cleanup {
        copy: Box::new(copy_debug_log),
        remove: Box::new(|path| fs::remove_dir_all(path)),
        diagnose: Box::new(write_diagnostic),
    }
}

struct RunFolder {
    path: PathBuf,
    root: PathBuf,
    cleanup: Cleanup,
}

impl RunFolder {
    fn create(root: &Path, cleanup: Cleanup) -> anyhow::Result<Self> {
        let runs = root.join(RUNS_DIRECTORY);
        let logs = root.join(LOGS_DIRECTORY);
        let now = SystemTime::now();

        fs::create_dir_all(&runs)
            .with_context(|| format!("Could not create {}", runs.display()))?;
        remove_old(&runs, now, MAX_AGE)?;

        let path = runs.join(format!("{RUN_PREFIX}{}", std::process::id()));

        remove_entry(&path)?;

        remove_old(&logs, now, MAX_AGE)?;

        let tmp = path.join(TMP_DIRECTORY);

        fs::create_dir_all(&tmp).with_context(|| format!("Could not create {}", tmp.display()))?;

        Ok(Self {
            path,
            root: root.to_path_buf(),
            cleanup,
        })
    }

    fn path(&self) -> &Path {
        &self.path
    }

    fn keep_debug_log(&self) {
        let source = self.path.join(MUTANTS_OUTPUT).join(DEBUG_LOG);

        if !source.exists() {
            return;
        }

        let name = self.path.file_name().expect("a run folder has a name");
        let destination = self
            .root
            .join(LOGS_DIRECTORY)
            .join(name)
            .with_extension("log");

        if let Err(error) = (self.cleanup.copy)(&source, &destination) {
            let message = format!(
                "stomme: could not copy {} to {}: {error}\n",
                source.display(),
                destination.display()
            );

            (self.cleanup.diagnose)(&message);
        }
    }
}

impl Drop for RunFolder {
    fn drop(&mut self) {
        self.keep_debug_log();

        if let Err(error) = (self.cleanup.remove)(&self.path) {
            let message = format!(
                "stomme: could not remove {}: {error}\n",
                self.path.display()
            );

            (self.cleanup.diagnose)(&message);
        }
    }
}

struct Mutants<'a> {
    cargo: &'a str,
    root: &'a Path,
    run: &'a Path,
    shard: Option<Shard>,
}

impl Mutants<'_> {
    fn command(&self, scope: &Scope, process_memory_limit: u64) -> Command {
        let (jobs, threads) = job_counts(available_cores());
        // Each job's nextest run defaults to one test process per core, so the jobs together would
        // start jobs times cores test processes. Cap the test threads so the jobs together keep to
        // the core count.
        let mut command = Command::new(self.cargo);

        command
            .env("TMPDIR", self.run.join(TMP_DIRECTORY))
            .env("NEXTEST_TEST_THREADS", threads.to_string())
            .envs(test_environment(process_memory_limit))
            .args(["mutants", "--workspace", "--no-shuffle", "--jobs"])
            .arg(jobs.to_string())
            .arg("--output")
            .arg(self.run);

        if let Some(shard) = self.shard {
            command.args(shard_arguments(Some(shard)));
        }

        command
            .args(scope.arguments())
            .current_dir(self.root)
            .stdout(std::io::stderr());

        command
    }

    fn run(&self, scope: &Scope) -> anyhow::Result<()> {
        let limit = machine_test_memory_limit()?;
        let status = self
            .command(scope, limit)
            .status()
            .context("Could not start cargo mutants")?;

        match status.code() {
            Some(0 | 2 | 3) => Ok(()),
            Some(4) => anyhow::bail!("The unmutated tree fails to build or pass its tests."),
            _ => anyhow::bail!("cargo mutants failed with {status}."),
        }
    }
}

fn mutate(
    root: &Path,
    request: &Request,
    cargo: &str,
    git: &str,
    cleanup: Cleanup,
) -> anyhow::Result<Outcome> {
    let run = RunFolder::create(root, cleanup)?;
    let output = run.path();

    let scope = match &request.target {
        Target::Changed { base } => {
            let changed = list_changed(git, root, base)?;
            let skipped = quoted_sources(changed, &*run.cleanup.diagnose);
            let untracked = list_untracked(git, root)?;
            let sources = rust_sources(untracked, &*run.cleanup.diagnose);
            let Some(diff) = write_diff(git, root, output, base, &skipped, &sources)? else {
                return Ok(Outcome::Nothing);
            };

            Scope {
                diff: Some(diff),
                files: Vec::new(),
            }
        }
        Target::Audit { files } => Scope {
            diff: None,
            files: files
                .iter()
                .map(|path| workspace_relative_path(root, path))
                .collect::<Result<Vec<_>, PathError>>()?,
        },
    };

    let counts = count_mutants(cargo, root, &scope, None)?;

    if counts.is_empty() {
        return Ok(Outcome::Nothing);
    }

    let (selected, unmutated) = apply_cap(&counts, request.max_mutants);

    if selected.is_empty() {
        return Ok(Outcome::Ran {
            survivors: Vec::new(),
            unmutated,
        });
    }

    let selected_scope = Scope {
        files: selected,
        ..scope
    };

    if !shard_has_mutants(cargo, root, &selected_scope, request.shard)? {
        return Ok(Outcome::Ran {
            survivors: Vec::new(),
            unmutated,
        });
    }

    let mutants = Mutants {
        cargo,
        root,
        run: output,
        shard: request.shard,
    };

    mutants.run(&selected_scope)?;

    let survivors = read_survivors(root, output)?;

    Ok(Outcome::Ran {
        survivors,
        unmutated,
    })
}

fn quoted_by_git(path: &Path) -> bool {
    path.as_os_str()
        .as_bytes()
        .iter()
        .any(|byte| byte.is_ascii_control() || *byte == b'"' || *byte == b'\\')
}

fn quoted_sources(paths: Vec<PathBuf>, diagnose: &Diagnose) -> Vec<PathBuf> {
    let mut quoted = Vec::new();

    for path in paths {
        if !quoted_by_git(&path) {
            continue;
        }

        diagnose(&format!(
            "stomme: skipping the changed Rust source {path:?}: git quotes its path in a diff header, and cargo mutants cannot read every quoted path\n"
        ));
        quoted.push(path);
    }

    quoted
}

fn rust_sources(paths: Vec<PathBuf>, diagnose: &Diagnose) -> Vec<PathBuf> {
    let mut sources = Vec::new();

    for path in paths {
        if path.extension() != Some(OsStr::new("rs")) {
            continue;
        }

        if path.to_str().is_none() {
            // A path that is not valid UTF-8 cannot name a crate module, so no mutant can exist
            // in it.
            diagnose(&format!(
                "stomme: skipping the untracked Rust source {path:?}: its path is not valid UTF-8\n"
            ));
            continue;
        }

        if quoted_by_git(&path) {
            diagnose(&format!(
                "stomme: skipping the untracked Rust source {path:?}: git quotes its path in a diff header, and cargo mutants cannot read every quoted path\n"
            ));
            continue;
        }

        sources.push(path);
    }

    sources
}

fn run_request(
    root: &Path,
    arguments: &[String],
    cargo: &str,
    git: &str,
    cleanup: Cleanup,
) -> anyhow::Result<(Mode, Outcome)> {
    let request = parse_request(arguments)?;

    let outcome = mutate(root, &request, cargo, git, cleanup)?;

    Ok((request.target.mode(), outcome))
}

fn report(root: &Path, arguments: &[String], cargo: &str, git: &str) -> (Value, u8) {
    report_with_cleanup(root, arguments, cargo, git, production_cleanup())
}

fn report_with_cleanup(
    root: &Path,
    arguments: &[String],
    cargo: &str,
    git: &str,
    cleanup: Cleanup,
) -> (Value, u8) {
    match run_request(root, arguments, cargo, git, cleanup) {
        Ok((_, Outcome::Nothing)) => (report_value("nothing", None, &[], &[]), 0),
        Ok((
            mode,
            Outcome::Ran {
                survivors,
                unmutated,
            },
        )) => ran_report(mode, &survivors, &unmutated),
        Err(error) => (
            report_value("error", Some(&format!("{error:#}")), &[], &[]),
            1,
        ),
    }
}

fn environment(arguments: &[String], stdout: &mut impl Write, stderr: &mut impl Write) -> ExitCode {
    if let Some(argument) = arguments.first() {
        write_message(
            stderr,
            &format!("stomme: mutation environment takes no arguments, got {argument}.\n"),
        );

        return ExitCode::FAILURE;
    }

    let limit = match machine_test_memory_limit() {
        Ok(limit) => limit,
        Err(error) => {
            write_message(stderr, &format!("stomme: {error:#}\n"));

            return ExitCode::FAILURE;
        }
    };
    let output = environment_output(limit);

    match stdout.write_all(output.as_bytes()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            write_message(
                stderr,
                &format!("stomme: could not write the environment: {error}\n"),
            );

            ExitCode::FAILURE
        }
    }
}

pub(crate) fn run(root: &Path, arguments: &[String]) -> ExitCode {
    let mut stdout = io::stdout().lock();
    let mut stderr = io::stderr().lock();

    run_with_output(root, arguments, &mut stdout, &mut stderr)
}

fn run_with_output(
    root: &Path,
    arguments: &[String],
    stdout: &mut impl Write,
    stderr: &mut impl Write,
) -> ExitCode {
    if arguments.first().map(String::as_str) == Some("environment") {
        return environment(&arguments[1..], stdout, stderr);
    }

    let (report, exit) = report(root, arguments, "cargo", "git");
    let report_text = report.to_string();

    write_report(&report_text, exit, stdout, stderr)
}

fn write_report(
    report: &str,
    exit: u8,
    stdout: &mut impl Write,
    stderr: &mut impl Write,
) -> ExitCode {
    match writeln!(stdout, "{report}") {
        Ok(()) => ExitCode::from(exit),
        Err(error) => {
            write_message(
                stderr,
                &format!("stomme: could not write the report: {error}\n"),
            );

            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests;
