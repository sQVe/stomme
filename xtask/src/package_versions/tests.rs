use std::cell::RefCell;
use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};

use super::*;
use crate::test_support::temporary_directory;
use crate::workspace_root;

const ROOT: &str = "/repository";
const STYLE: &str = "@sqve/stomme-ts-style";
const IMPORTS: &str = "@sqve/stomme-ts-imports";
const MUTATION: &str = "@sqve/mutation";
const STYLE_MANIFEST: &str = "packages/style/package.json";
const IMPORTS_MANIFEST: &str = "packages/imports/package.json";

#[derive(Clone, Default)]
struct Fake {
    pins: String,
    manifests: BTreeMap<PathBuf, String>,
}

thread_local! {
    static FAKE: RefCell<Fake> = RefCell::new(Fake::default());
}

fn install(fake: Fake) {
    FAKE.with(|installed| *installed.borrow_mut() = fake);
}

fn source() -> Source {
    Source {
        read: fake_read,
        manifests: fake_manifests,
    }
}

fn pin_table(pins: &[(&str, &str)]) -> String {
    pins.iter()
        .map(|(name, version)| format!("\"{name}\" = \"{version}\"\n"))
        .collect()
}

fn manifest(name: &str, version: &str) -> String {
    serde_json::json!({ "name": name, "version": version }).to_string()
}

fn fake(pins: &[(&str, &str)], manifests: &[(&str, &str, &str)]) -> Fake {
    let manifests = manifests
        .iter()
        .map(|(folder, name, version)| {
            let path = Path::new(ROOT)
                .join(PACKAGES_FOLDER)
                .join(folder)
                .join(MANIFEST_FILE);

            (path, manifest(name, version))
        })
        .collect();

    Fake {
        pins: pin_table(pins),
        manifests,
    }
}

fn fake_read(path: &Path) -> io::Result<String> {
    FAKE.with(|fake| {
        let fake = fake.borrow();
        let pin_file = Path::new(ROOT).join(PIN_FILE);
        let text = if path == pin_file {
            Some(fake.pins.clone())
        } else {
            fake.manifests.get(path).cloned()
        };

        text.ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "the fake has no such file"))
    })
}

fn fake_manifests(_root: &Path) -> io::Result<Vec<PathBuf>> {
    FAKE.with(|fake| Ok(fake.borrow().manifests.keys().cloned().collect()))
}

fn failures() -> Vec<String> {
    check_package_versions(&source(), Path::new(ROOT)).expect("run the check")
}

struct ExpectedFailure<'a> {
    path: &'a str,
    fragments: &'a [&'a str],
}

fn assert_failures(name: &str, failures: &[String], expected: &[ExpectedFailure]) {
    assert_eq!(failures.len(), expected.len(), "{name}: {failures:?}");

    for expected in expected {
        let matching: Vec<&String> = failures
            .iter()
            .filter(|failure| failure.contains(expected.path))
            .collect();

        assert_eq!(matching.len(), 1, "{name}: {}: {failures:?}", expected.path);

        for fragment in expected.fragments {
            assert!(
                matching[0].contains(*fragment),
                "{name}: {}: {failures:?}",
                expected.path
            );
        }
    }
}

#[test]
fn package_versions_decide_each_pin() {
    let cases: [(&str, Fake, &[ExpectedFailure]); 11] = [
        (
            "every pin agrees",
            fake(
                &[(STYLE, "1.0.0"), (IMPORTS, "0.2.13")],
                &[
                    ("style", STYLE, "1.0.0"),
                    ("imports", IMPORTS, "0.2.13"),
                    ("other", "@sqve/other", "9.9.9"),
                ],
            ),
            &[],
        ),
        (
            "a pin behind its unpublished package passes",
            fake(&[(STYLE, "1.0.0")], &[("style", STYLE, "2.0.0")]),
            &[],
        ),
        (
            "a pin behind by a two-digit part passes",
            fake(&[(STYLE, "1.9.0")], &[("style", STYLE, "1.10.0")]),
            &[],
        ),
        (
            "the style pin is ahead",
            fake(&[(STYLE, "1.10.0")], &[("style", STYLE, "1.9.0")]),
            &[ExpectedFailure {
                path: STYLE_MANIFEST,
                fragments: &[STYLE, "1.10.0", "1.9.0"],
            }],
        ),
        (
            "a pin that is not a plain version must match",
            fake(&[(STYLE, "1.0.0-beta.1")], &[("style", STYLE, "1.0.0")]),
            &[ExpectedFailure {
                path: STYLE_MANIFEST,
                fragments: &[STYLE, "1.0.0-beta.1", "1.0.0"],
            }],
        ),
        (
            "a pin with a leading zero must match",
            fake(&[(STYLE, "01.0.0")], &[("style", STYLE, "2.0.0")]),
            &[ExpectedFailure {
                path: STYLE_MANIFEST,
                fragments: &[STYLE, "01.0.0", "2.0.0"],
            }],
        ),
        (
            "a pin with a plus sign must match",
            fake(&[(STYLE, "1.+0.0")], &[("style", STYLE, "2.0.0")]),
            &[ExpectedFailure {
                path: STYLE_MANIFEST,
                fragments: &[STYLE, "1.+0.0", "2.0.0"],
            }],
        ),
        (
            "the imports pin is ahead",
            fake(&[(IMPORTS, "0.2.14")], &[("imports", IMPORTS, "0.2.13")]),
            &[ExpectedFailure {
                path: IMPORTS_MANIFEST,
                fragments: &[IMPORTS, "0.2.14", "0.2.13"],
            }],
        ),
        (
            "only the pin that is ahead is reported",
            fake(
                &[(STYLE, "1.0.0"), (IMPORTS, "0.2.14")],
                &[("style", STYLE, "1.0.0"), ("imports", IMPORTS, "0.2.13")],
            ),
            &[ExpectedFailure {
                path: IMPORTS_MANIFEST,
                fragments: &[IMPORTS, "0.2.14", "0.2.13"],
            }],
        ),
        (
            "one of two manifests with the same name is behind the pin",
            fake(
                &[(STYLE, "1.0.1")],
                &[("style", STYLE, "1.0.0"), ("style2", STYLE, "1.0.1")],
            ),
            &[ExpectedFailure {
                path: STYLE_MANIFEST,
                fragments: &[STYLE, "1.0.1", "1.0.0"],
            }],
        ),
        (
            "both manifests with the same name are behind the pin",
            fake(
                &[(STYLE, "1.0.2")],
                &[("style", STYLE, "1.0.0"), ("style2", STYLE, "1.0.1")],
            ),
            &[
                ExpectedFailure {
                    path: STYLE_MANIFEST,
                    fragments: &[STYLE, "1.0.2", "1.0.0"],
                },
                ExpectedFailure {
                    path: "packages/style2/package.json",
                    fragments: &[STYLE, "1.0.2", "1.0.1"],
                },
            ],
        ),
    ];

    for (name, fake, expected) in cases {
        install(fake);

        let failures = failures();

        assert_failures(name, &failures, expected);
    }
}

#[test]
fn package_versions_name_the_style_disagreement() {
    install(fake(&[(STYLE, "1.0.0")], &[("style", STYLE, "0.4.0")]));

    let failures = failures();

    assert_eq!(failures.len(), 1, "{failures:?}");
    let message = &failures[0];
    assert!(message.contains(STYLE), "{message}");
    assert!(message.contains("0.4.0"), "{message}");
    assert!(message.contains("1.0.0"), "{message}");
    assert!(message.contains(STYLE_MANIFEST), "{message}");
}

#[test]
fn package_versions_name_the_imports_disagreement() {
    install(fake(
        &[(IMPORTS, "0.2.13")],
        &[("imports", IMPORTS, "0.2.12")],
    ));

    let failures = failures();

    assert_eq!(failures.len(), 1, "{failures:?}");
    let message = &failures[0];
    assert!(message.contains(IMPORTS), "{message}");
    assert!(message.contains("0.2.12"), "{message}");
    assert!(message.contains("0.2.13"), "{message}");
    assert!(message.contains(IMPORTS_MANIFEST), "{message}");
}

#[test]
fn package_versions_skip_a_pin_without_a_local_manifest() {
    install(fake(
        &[(MUTATION, "0.2.0"), (STYLE, "1.0.0")],
        &[("style", STYLE, "1.0.0")],
    ));

    assert_eq!(failures(), Vec::<String>::new());
}

#[test]
fn package_versions_match_the_real_repository() {
    let failures = check_package_versions(&repository_source(), &workspace_root())
        .expect("read the repository package versions");

    assert_eq!(failures, Vec::<String>::new());
}

#[test]
fn manifest_paths_skip_entries_without_a_manifest() {
    let root = temporary_directory();
    let packages = root.path().join(PACKAGES_FOLDER);
    let style = packages.join("style");
    let notes = packages.join("notes");
    std::fs::create_dir_all(&style).expect("create the style folder");
    std::fs::create_dir_all(&notes).expect("create the notes folder");
    std::fs::write(style.join(MANIFEST_FILE), manifest(STYLE, "1.0.0"))
        .expect("write the style manifest");
    std::fs::write(packages.join("README.md"), "# packages").expect("write a plain file");

    let paths = manifest_paths(root.path()).expect("list the manifests");

    assert_eq!(paths, [style.join(MANIFEST_FILE)]);
}
