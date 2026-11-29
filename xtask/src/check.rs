use std::ffi::OsStr;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, ExitStatus};

use thiserror::Error;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Group {
    Tidy,
    Build,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Program {
    OnPath(&'static str),
    MisePin(MisePin),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct MisePin {
    binary: &'static str,
    tool: &'static str,
    setup: &'static [&'static str],
}

impl MisePin {
    fn install_commands(self) -> String {
        let mut commands = vec![String::from("  mise trust")];

        for tool in self.setup {
            commands.push(format!("  mise install {tool}"));
        }

        commands.push(format!("  mise install {}", self.tool));
        commands.join("\n")
    }
}

#[derive(Debug, Error)]
enum MisePinError {
    #[error(
        "Could not start mise to find the {binary} that mise.toml pins ({tool}): {source}.\nInstall mise, then install the pin in the repository root:\n{install}",
        binary = .pin.binary,
        tool = .pin.tool,
        install = .pin.install_commands()
    )]
    NotStarted { pin: MisePin, source: io::Error },
    #[error(
        "Could not find the {binary} that mise.toml pins ({tool}): `mise which {binary}` failed with {status}.\n{stderr}\nInstall the pin in the repository root:\n{install}",
        binary = .pin.binary,
        tool = .pin.tool,
        install = .pin.install_commands()
    )]
    Failed {
        pin: MisePin,
        status: ExitStatus,
        stderr: String,
    },
    #[error(
        "Could not find the {binary} that mise.toml pins ({tool}): `mise which {binary}` printed {stdout:?}, not an absolute path.",
        binary = .pin.binary,
        tool = .pin.tool
    )]
    NoPath { pin: MisePin, stdout: String },
}

struct Step {
    name: &'static str,
    group: Group,
    program: Program,
    arguments: &'static [&'static str],
    environment: &'static [(&'static str, &'static str)],
}

const DENY_WARNINGS: (&str, &str) = ("CARGO_BUILD_WARNINGS", "deny");

const STEPS: &[Step] = &[
    Step {
        name: "rustfmt",
        group: Group::Tidy,
        program: Program::OnPath("cargo"),
        arguments: &["fmt", "--all", "--check"],
        environment: &[],
    },
    Step {
        name: "typos",
        group: Group::Tidy,
        program: Program::OnPath("typos"),
        arguments: &[],
        environment: &[],
    },
    Step {
        name: "taplo",
        group: Group::Tidy,
        program: Program::OnPath("taplo"),
        arguments: &["fmt", "--check"],
        environment: &[("RUST_LOG", "warn")],
    },
    Step {
        name: "actionlint",
        group: Group::Tidy,
        program: Program::MisePin(MisePin {
            binary: "actionlint",
            tool: "go:github.com/rhysd/actionlint/cmd/actionlint",
            setup: &["go"],
        }),
        arguments: &[],
        environment: &[],
    },
    Step {
        name: "cargo-deny",
        group: Group::Tidy,
        program: Program::OnPath("cargo"),
        arguments: &["deny", "--locked", "check"],
        environment: &[],
    },
    Step {
        name: "cargo-shear",
        group: Group::Tidy,
        program: Program::OnPath("cargo"),
        arguments: &["shear", "--locked", "--deny-warnings"],
        environment: &[],
    },
    Step {
        name: "clippy",
        group: Group::Build,
        program: Program::OnPath("cargo"),
        arguments: &["clippy", "--workspace", "--all-targets", "--locked"],
        environment: &[DENY_WARNINGS],
    },
    Step {
        name: "nextest",
        group: Group::Build,
        program: Program::OnPath("cargo"),
        arguments: &["nextest", "run", "--workspace", "--locked"],
        environment: &[DENY_WARNINGS],
    },
    Step {
        name: "rustdoc",
        group: Group::Build,
        program: Program::OnPath("cargo"),
        arguments: &["doc", "--workspace", "--no-deps", "--locked"],
        environment: &[DENY_WARNINGS, ("RUSTDOCFLAGS", "-D warnings")],
    },
    Step {
        name: "stomme",
        group: Group::Build,
        program: Program::OnPath("cargo"),
        arguments: &["run", "--locked", "--quiet", "-p", "stomme", "--", "check"],
        environment: &[DENY_WARNINGS],
    },
    Step {
        name: "ts-typecheck",
        group: Group::Build,
        program: Program::OnPath("pnpm"),
        arguments: &["-r", "run", "typecheck"],
        environment: &[],
    },
    Step {
        name: "ts-style",
        group: Group::Build,
        program: Program::OnPath("pnpm"),
        arguments: &["-r", "run", "style:check"],
        environment: &[],
    },
    Step {
        name: "ts-format",
        group: Group::Build,
        program: Program::OnPath("pnpm"),
        arguments: &["-r", "run", "format:check"],
        environment: &[],
    },
    Step {
        name: "ts-build",
        group: Group::Build,
        program: Program::OnPath("pnpm"),
        arguments: &["-r", "run", "build"],
        environment: &[],
    },
    Step {
        name: "ts-test",
        group: Group::Build,
        program: Program::OnPath("pnpm"),
        arguments: &["-r", "run", "test"],
        environment: &[],
    },
    Step {
        name: "ocr-smoke",
        group: Group::Build,
        program: Program::OnPath("cargo"),
        arguments: &[
            "run",
            "--locked",
            "--quiet",
            "-p",
            "xtask",
            "--",
            "ocr-smoke",
        ],
        environment: &[DENY_WARNINGS],
    },
];

#[derive(Debug, Error, PartialEq, Eq)]
#[error("Unknown check arguments: {}. Use tidy, build, or none.", arguments.join(" "))]
struct UnknownArguments {
    arguments: Vec<String>,
}

fn parse_groups(arguments: &[String]) -> Result<Vec<Group>, UnknownArguments> {
    match arguments {
        [] => Ok(vec![Group::Tidy, Group::Build]),
        [group] if group == "tidy" => Ok(vec![Group::Tidy]),
        [group] if group == "build" => Ok(vec![Group::Build]),
        _ => Err(UnknownArguments {
            arguments: arguments.to_vec(),
        }),
    }
}

fn resolve_mise_pin(root: &Path, mise: &OsStr, pin: MisePin) -> Result<PathBuf, MisePinError> {
    let output = Command::new(mise)
        .arg("which")
        .arg(pin.binary)
        .current_dir(root)
        .output();

    let output = match output {
        Ok(output) => output,
        Err(source) => return Err(MisePinError::NotStarted { pin, source }),
    };

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(MisePinError::Failed {
            pin,
            status: output.status,
            stderr,
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let printed = stdout.trim();
    let path = Path::new(printed);

    if printed.is_empty() || !path.is_absolute() {
        return Err(MisePinError::NoPath {
            pin,
            stdout: printed.to_string(),
        });
    }

    Ok(path.to_path_buf())
}

#[expect(
    clippy::print_stderr,
    reason = "check progress and failures are the command's output"
)]
fn run_step(root: &Path, step: &Step, mise: &OsStr) -> bool {
    eprintln!("==> {}", step.name);

    let program = match step.program {
        Program::OnPath(name) => PathBuf::from(name),
        Program::MisePin(pin) => match resolve_mise_pin(root, mise, pin) {
            Ok(path) => path,
            Err(error) => {
                eprintln!("{error}");
                return false;
            }
        },
    };

    let status = Command::new(&program)
        .args(step.arguments)
        .envs(step.environment.iter().copied())
        .current_dir(root)
        .status();

    match status {
        Ok(status) => status.success(),
        Err(error) => {
            eprintln!("Could not start {}: {error}", program.display());
            false
        }
    }
}

fn failed_steps<'a>(
    root: &Path,
    steps: &'a [Step],
    groups: &[Group],
    mise: &OsStr,
) -> Vec<&'a str> {
    let mut failed = Vec::new();

    for step in steps {
        if !groups.contains(&step.group) {
            continue;
        }

        if !run_step(root, step, mise) {
            failed.push(step.name);
        }
    }

    failed
}

#[expect(
    clippy::print_stderr,
    reason = "check progress and failures are the command's output"
)]
fn check_steps(root: &Path, steps: &[Step], groups: &[Group]) -> ExitCode {
    let failed = failed_steps(root, steps, groups, OsStr::new("mise"));

    if failed.is_empty() {
        eprintln!("All checks passed.");
        return ExitCode::SUCCESS;
    }

    eprintln!("Failed checks: {}", failed.join(", "));
    ExitCode::FAILURE
}

#[expect(
    clippy::print_stderr,
    reason = "check progress and failures are the command's output"
)]
pub(crate) fn run(root: &Path, arguments: &[String]) -> ExitCode {
    let groups = match parse_groups(arguments) {
        Ok(groups) => groups,
        Err(error) => {
            eprintln!("{error}");
            return ExitCode::FAILURE;
        }
    };

    check_steps(root, STEPS, &groups)
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::os::unix::process::ExitStatusExt as _;

    use super::*;
    use crate::test_support::{strings, temporary_directory, write_executable};

    fn shell_step(name: &'static str, arguments: &'static [&'static str]) -> Step {
        Step {
            name,
            group: Group::Tidy,
            program: Program::OnPath("/bin/sh"),
            arguments,
            environment: &[],
        }
    }

    fn actionlint_pin() -> MisePin {
        MisePin {
            binary: "actionlint",
            tool: "go:github.com/rhysd/actionlint/cmd/actionlint",
            setup: &["go"],
        }
    }

    fn actionlint_step() -> &'static Step {
        STEPS
            .iter()
            .find(|step| step.name == "actionlint")
            .expect("the check has an actionlint step")
    }

    fn names(group: Group) -> Vec<&'static str> {
        STEPS
            .iter()
            .filter(|step| step.group == group)
            .map(|step| step.name)
            .collect()
    }

    #[derive(Clone, Copy, Debug)]
    enum Resolution {
        Failed { stderr: &'static str },
        NoPath { stdout: &'static str },
        NotStarted,
    }

    #[test]
    fn steps_group_every_check() {
        assert_eq!(
            names(Group::Tidy),
            [
                "rustfmt",
                "typos",
                "taplo",
                "actionlint",
                "cargo-deny",
                "cargo-shear"
            ]
        );
        assert_eq!(
            names(Group::Build),
            [
                "clippy",
                "nextest",
                "rustdoc",
                "stomme",
                "ts-typecheck",
                "ts-style",
                "ts-format",
                "ts-build",
                "ts-test",
                "ocr-smoke"
            ]
        );
    }

    #[test]
    fn steps_lock_cargo_and_deny_build_warnings() {
        for step in STEPS {
            let Program::OnPath(program) = step.program else {
                continue;
            };

            if program == "cargo" && step.name != "rustfmt" {
                assert!(
                    step.arguments.contains(&"--locked"),
                    "{} is locked",
                    step.name
                );
            }

            if program == "cargo" && step.group == Group::Build {
                assert!(
                    step.environment.contains(&DENY_WARNINGS),
                    "{} denies warnings",
                    step.name
                );
            }

            if step.name == "rustdoc" {
                assert!(step.environment.contains(&("RUSTDOCFLAGS", "-D warnings")));
            }
        }
    }

    #[test]
    fn actionlint_step_runs_the_mise_pinned_actionlint() {
        let step = actionlint_step();

        assert_eq!(step.group, Group::Tidy);
        assert_eq!(step.program, Program::MisePin(actionlint_pin()));
        assert!(step.arguments.is_empty());
    }

    #[test]
    fn actionlint_step_runs_actionlint_without_arguments() {
        assert!(actionlint_step().arguments.is_empty());
    }

    #[test]
    fn actionlint_pin_matches_mise_toml() {
        let Program::MisePin(pin) = actionlint_step().program else {
            panic!("the actionlint step uses the mise pin");
        };

        let path = crate::workspace_root().join("mise.toml");
        let text = fs::read_to_string(&path).expect("read mise.toml");
        let document: toml_edit::DocumentMut = text.parse().expect("mise.toml parses");
        let tools = document["tools"].as_table().expect("mise.toml has tools");

        assert!(tools.contains_key(pin.tool), "{} is pinned", pin.tool);

        for tool in pin.setup {
            assert!(tools.contains_key(tool), "{tool} is pinned");
        }
    }

    #[test]
    fn parse_groups_selects_groups() {
        let cases = [
            (vec![], vec![Group::Tidy, Group::Build]),
            (strings(&["tidy"]), vec![Group::Tidy]),
            (strings(&["build"]), vec![Group::Build]),
        ];

        for (arguments, expected) in cases {
            assert_eq!(parse_groups(&arguments), Ok(expected), "{arguments:?}");
        }
    }

    #[test]
    fn parse_groups_rejects_unknown_arguments() {
        for arguments in [strings(&["lint"]), strings(&["tidy", "build"])] {
            assert_eq!(
                parse_groups(&arguments),
                Err(UnknownArguments {
                    arguments: arguments.clone()
                }),
                "{arguments:?}"
            );
        }
    }

    #[test]
    fn run_fails_on_unknown_arguments() {
        let root = temporary_directory();

        assert_eq!(run(root.path(), &strings(&["lint"])), ExitCode::FAILURE);
    }

    #[test]
    fn check_steps_fails_when_a_step_fails_and_runs_later_steps() {
        let root = temporary_directory();
        let steps = [
            shell_step("fails", &["-c", "exit 7"]),
            shell_step("later", &["-c", "touch later"]),
        ];

        assert_eq!(
            check_steps(root.path(), &steps, &[Group::Tidy]),
            ExitCode::FAILURE
        );
        assert!(root.path().join("later").exists());
    }

    #[test]
    fn run_step_fails_when_its_program_exits_non_zero() {
        let root = temporary_directory();

        assert!(run_step(
            root.path(),
            &shell_step("passes", &["-c", "exit 0"]),
            OsStr::new("mise")
        ));
        assert!(!run_step(
            root.path(),
            &shell_step("fails", &["-c", "exit 7"]),
            OsStr::new("mise")
        ));
    }

    #[test]
    fn run_step_fails_when_its_program_does_not_exist() {
        let root = temporary_directory();
        let step = Step {
            program: Program::OnPath("/nonexistent/stomme-missing-program"),
            ..shell_step("missing", &[])
        };

        assert!(!run_step(root.path(), &step, OsStr::new("mise")));
    }

    #[test]
    fn run_step_runs_in_the_root_with_its_environment() {
        let root = temporary_directory();
        let step = Step {
            environment: &[("STOMME_CHECK_VALUE", "expected")],
            ..shell_step(
                "environment",
                &[
                    "-c",
                    r#"test -f marker && test "$STOMME_CHECK_VALUE" = expected"#,
                ],
            )
        };

        fs::write(root.path().join("marker"), "").expect("write the marker");

        assert!(run_step(root.path(), &step, OsStr::new("mise")));
    }

    #[test]
    fn run_step_runs_the_binary_mise_resolves_instead_of_the_path_one() {
        let root = temporary_directory();
        let old = root.path().join("old");
        let pinned = root.path().join("pinned");
        fs::create_dir(&old).expect("create the old folder");
        fs::create_dir(&pinned).expect("create the pinned folder");
        write_executable(&old.join("actionlint"), "#!/bin/sh\ntouch ran-old\n");
        write_executable(&pinned.join("actionlint"), "#!/bin/sh\ntouch ran-pinned\n");

        let resolved = pinned.join("actionlint");
        let mise = root.path().join("mise");
        let mise_script = format!(
            "#!/bin/sh\nprintf '%s\\n' \"$@\" > mise-call\npwd >> mise-call\nprintf '%s\\n' '{}'\n",
            resolved.display()
        );
        write_executable(&mise, &mise_script);

        let path_value = format!(
            "{}:{}",
            old.display(),
            std::env::var("PATH").unwrap_or_default()
        );
        let path: &'static str = Box::leak(path_value.into_boxed_str());
        let environment: &'static [(&'static str, &'static str)] =
            Box::leak(vec![("PATH", path)].into_boxed_slice());
        let step = Step {
            name: "actionlint",
            group: Group::Tidy,
            program: Program::MisePin(actionlint_pin()),
            arguments: &[],
            environment,
        };

        assert!(run_step(root.path(), &step, mise.as_os_str()));

        assert!(root.path().join("ran-pinned").exists());
        assert!(!root.path().join("ran-old").exists());

        let call = fs::read_to_string(root.path().join("mise-call")).expect("read the mise call");
        let mut lines = call.lines();
        assert_eq!(lines.next(), Some("which"), "{call}");
        assert_eq!(lines.next(), Some("actionlint"), "{call}");
        let recorded = lines.next().expect("mise records its cwd");
        assert_eq!(
            fs::canonicalize(recorded).expect("the recorded cwd exists"),
            fs::canonicalize(root.path()).expect("the root exists"),
            "{call}"
        );
    }

    #[test]
    fn run_step_fails_without_running_actionlint_when_mise_cannot_resolve_the_pin() {
        let root = temporary_directory();
        let pinned = root.path().join("pinned");
        fs::create_dir(&pinned).expect("create the pinned folder");
        let resolved = pinned.join("actionlint");
        write_executable(&resolved, "#!/bin/sh\ntouch ran-pinned\n");

        let mise = root.path().join("mise");
        let mise_script = format!(
            "#!/bin/sh\nprintf '%s\\n' '{}'\nexit 1\n",
            resolved.display()
        );
        write_executable(&mise, &mise_script);

        let step = Step {
            name: "actionlint",
            group: Group::Tidy,
            program: Program::MisePin(actionlint_pin()),
            arguments: &[],
            environment: &[],
        };

        assert!(!run_step(root.path(), &step, mise.as_os_str()));
        assert!(!root.path().join("ran-pinned").exists());
    }

    #[test]
    fn resolve_mise_pin_reports_each_failure() {
        let cases = [
            (
                "fails",
                "mise",
                Some("#!/bin/sh\necho not active >&2\nexit 1\n"),
                Resolution::Failed {
                    stderr: "not active",
                },
            ),
            (
                "prints nothing",
                "mise",
                Some("#!/bin/sh\nexit 0\n"),
                Resolution::NoPath { stdout: "" },
            ),
            (
                "prints a relative path",
                "mise",
                Some("#!/bin/sh\necho actionlint\n"),
                Resolution::NoPath {
                    stdout: "actionlint",
                },
            ),
            (
                "does not start",
                "missing-mise",
                None,
                Resolution::NotStarted,
            ),
        ];

        for (name, executable, script, expected) in cases {
            let root = temporary_directory();
            let mise = root.path().join(executable);

            if let Some(script) = script {
                write_executable(&mise, script);
            }

            let error = resolve_mise_pin(root.path(), mise.as_os_str(), actionlint_pin())
                .expect_err("the pin does not resolve");

            match expected {
                Resolution::Failed { stderr } => assert!(
                    matches!(&error, MisePinError::Failed { pin, status, stderr: actual } if *pin == actionlint_pin() && status.code() == Some(1) && actual.as_str() == stderr),
                    "{name}: {error:?}"
                ),
                Resolution::NoPath { stdout } => assert!(
                    matches!(&error, MisePinError::NoPath { pin, stdout: actual } if *pin == actionlint_pin() && actual.as_str() == stdout),
                    "{name}: {error:?}"
                ),
                Resolution::NotStarted => assert!(
                    matches!(&error, MisePinError::NotStarted { pin, .. } if *pin == actionlint_pin()),
                    "{name}: {error:?}"
                ),
            }
        }
    }

    #[test]
    fn mise_pin_error_names_the_pin_and_the_install_commands() {
        let error = MisePinError::Failed {
            pin: actionlint_pin(),
            status: ExitStatus::from_raw(256),
            stderr: String::from("not active"),
        };

        let expected = "\
Could not find the actionlint that mise.toml pins (go:github.com/rhysd/actionlint/cmd/actionlint): `mise which actionlint` failed with exit status: 1.
not active
Install the pin in the repository root:
  mise trust
  mise install go
  mise install go:github.com/rhysd/actionlint/cmd/actionlint";

        assert_eq!(error.to_string(), expected);
    }

    #[test]
    fn failed_steps_runs_every_selected_step_after_a_failure() {
        let root = temporary_directory();
        let steps = [
            shell_step("fails", &["-c", "exit 1"]),
            shell_step("later", &["-c", "touch later"]),
            Step {
                group: Group::Build,
                ..shell_step("build", &["-c", "touch build"])
            },
        ];

        let failed = failed_steps(root.path(), &steps, &[Group::Tidy], OsStr::new("mise"));

        assert_eq!(failed, ["fails"]);
        assert!(root.path().join("later").exists());
        assert!(!root.path().join("build").exists());
    }
}
