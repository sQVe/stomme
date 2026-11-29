use std::path::Path;

use super::*;
use crate::check::test_support::project;
use crate::config::{self, Installation};
use crate::layer;
use tempfile::TempDir;

pub(super) fn problems(root: &Path) -> Vec<Problem> {
    check_result(root).expect("check the project")
}

fn check_result(root: &Path) -> anyhow::Result<Vec<Problem>> {
    let Installation::Valid(selection) =
        config::read(root, layer::catalog(), &config::FileRead::filesystem())
    else {
        panic!("expected a valid installation");
    };

    check(root, &selection.modules)
}

pub(super) fn assert_problem(problems: &[Problem], path: &str, rule: Rule, key: &str, case: &str) {
    assert_eq!(problems.len(), 1, "{case}: {problems:?}");
    assert_eq!(problems[0].path, path, "{case}");
    assert_eq!(problems[0].rule, rule, "{case}");
    assert_eq!(problems[0].key.as_deref(), Some(key), "{case}");
}

#[test]
fn forbidden_use_is_reported() {
    let root = project(
        &[
            ("src/ticket.rs", "\nuse crate::store::read;\n"),
            ("src/store.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:store",
        "forbidden use",
    );
    assert!(problems[0].message.contains("line 2"), "{problems:?}");
    assert!(problems[0].message.contains("`ticket`"), "{problems:?}");
    assert!(problems[0].message.contains("`store`"), "{problems:?}");
}

#[test]
fn a_non_canonical_entry_reports_the_same_violation() {
    for entry in ["src/ticket.rs", "./src/ticket.rs", "src//ticket.rs"] {
        let root = project(
            &[
                ("src/ticket.rs", "\nuse crate::store::read;\n"),
                ("src/store.rs", ""),
            ],
            &format!(
                "[modules.ticket]\nentry = \"{entry}\"\n\n[modules.store]\nentry = \"src/store.rs\"\n"
            ),
        );

        let problems = problems(root.path());

        assert_problem(
            &problems,
            "src/ticket.rs",
            Rule::ModuleImports,
            "ticket:store",
            entry,
        );
    }
}

#[test]
fn unlisted_module_is_reported() {
    let root = project(
        &[("src/ticket.rs", ""), ("src/cache.rs", "")],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n",
    );

    let problems = problems(root.path());

    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(problems[0].path, "src/cache.rs");
    assert_eq!(problems[0].rule, Rule::ModuleListed);
    assert_eq!(problems[0].key, None);
}

#[test]
fn allowed_use_is_not_reported() {
    let root = project(
        &[
            ("src/ticket.rs", "use crate::ticket::Id;\n"),
            ("src/fact.rs", "use crate::ticket::Ticket;\n"),
            (
                "src/store.rs",
                "use crate::{fact, ticket::{Ticket, sync}};\n",
            ),
            ("src/sync.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.fact]\nentry = \"src/fact.rs\"\nimports = [\"ticket\"]\n\n[modules.store]\nentry = \"src/store.rs\"\nimports = [\"ticket\", \"fact\", \"sync\"]\n\n[modules.sync]\nentry = \"src/sync.rs\"\nimports = [\"ticket\", \"fact\"]\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn crate_root_item_and_glob_are_reported() {
    let root = project(
        &[
            ("src/ticket.rs", "use crate::Error;\nuse crate::*;\n"),
            ("src/fact.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.fact]\nentry = \"src/fact.rs\"\n",
    );

    let problems = problems(root.path());

    assert_eq!(problems.len(), 2, "{problems:?}");
    assert_eq!(problems[0].rule, Rule::CrateRootPath);
    assert_eq!(problems[0].key.as_deref(), Some("ticket:Error"));
    assert_eq!(problems[1].rule, Rule::CrateRootPath);
    assert_eq!(problems[1].key.as_deref(), Some("ticket:*"));
}

#[test]
fn comments_and_strings_are_ignored() {
    let root = project(
        &[(
            "src/ticket.rs",
            "// use crate::store::read;\n/* crate::store */\nconst A: &str = \"crate::store::read\";\n",
        )],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn group_use_reports_the_forbidden_module() {
    let root = project(
        &[
            ("src/fact.rs", "use crate::{store, ticket::Ticket};\n"),
            ("src/ticket.rs", ""),
            ("src/store.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.fact]\nentry = \"src/fact.rs\"\nimports = [\"ticket\"]\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/fact.rs",
        Rule::ModuleImports,
        "fact:store",
        "group use",
    );
}

#[test]
fn file_in_an_owner_folder_is_checked_as_part_of_the_module() {
    let root = project(
        &[
            ("src/ticket.rs", "mod ticket_parse;\n"),
            ("src/ticket/ticket_parse.rs", "use crate::store::read;\n"),
            ("src/store.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket/ticket_parse.rs",
        Rule::ModuleImports,
        "ticket:store",
        "owner folder file",
    );
}

#[test]
fn lib_rs_is_not_checked() {
    let root = project(
        &[
            (
                "src/lib.rs",
                "mod store;\nmod ticket;\nuse crate::store::read;\n",
            ),
            ("src/store.rs", ""),
            ("src/ticket.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn super_path_that_leaves_the_module_is_checked() {
    let root = project(
        &[
            ("src/ticket.rs", "mod ticket_parse;\n"),
            (
                "src/ticket/ticket_parse.rs",
                "use super::super::store::read;\n",
            ),
            ("src/store.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket/ticket_parse.rs",
        Rule::ModuleImports,
        "ticket:store",
        "super path",
    );
}

#[test]
fn super_path_past_the_crate_root_is_ignored() {
    let root = project(
        &[
            ("src/ticket.rs", "mod ticket_parse;\n"),
            (
                "src/ticket/ticket_parse.rs",
                "use super::super::super::store::read;\n",
            ),
            ("src/store.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_bin_file_owned_by_a_module_is_not_checked() {
    let root = project(
        &[
            ("src/bin/tool.rs", "use crate::store::read;\n"),
            ("src/store.rs", ""),
        ],
        "[modules.tool]\nentry = \"src/bin/tool.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn an_unreadable_bin_file_owned_by_a_module_does_not_stop_the_check() {
    let root = project(
        &[
            ("src/bin.rs", ""),
            ("src/store.rs", ""),
            ("src/ticket.rs", "use crate::store::read;\n"),
        ],
        "[modules.bin]\nentry = \"src/bin.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n",
    );
    std::fs::create_dir_all(root.path().join("src/bin")).expect("create the bin folder");
    std::fs::write(root.path().join("src/bin/tool.rs"), [0xff, 0xfe, 0xfd])
        .expect("write a non-UTF-8 file");

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:store",
        "problem from another row",
    );
}

#[test]
fn an_unreadable_file_no_module_owns_stops_the_check_and_names_the_file() {
    let root = project(
        &[("src/store.rs", "")],
        "[modules.store]\nentry = \"src/store.rs\"\n",
    );
    std::fs::write(root.path().join("src/stray.rs"), [0xff, 0xfe, 0xfd])
        .expect("write a non-UTF-8 file");
    let Installation::Valid(selection) = config::read(
        root.path(),
        layer::catalog(),
        &config::FileRead::filesystem(),
    ) else {
        panic!("expected a valid installation");
    };

    let error = check(root.path(), &selection.modules).expect_err("an unreadable file");

    assert_eq!(error.to_string(), "Could not read src/stray.rs");
}

#[test]
fn a_crate_root_file_owned_by_a_module_is_not_checked() {
    let root = project(
        &[
            ("src/lib.rs", "use crate::store::read;\n"),
            ("src/store.rs", ""),
        ],
        "[modules.root]\nentry = \"src/lib.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_bin_file_that_belongs_to_no_module_is_not_listed() {
    let root = project(
        &[("src/bin/tool.rs", "fn main() {}\n"), ("src/ticket.rs", "")],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_folder_without_its_file_is_not_a_crate_root_path() {
    let root = project(
        &[
            ("src/ticket.rs", "use crate::x::y;\n"),
            ("src/x/mod.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.x]\nentry = \"src/x/mod.rs\"\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:x",
        "folder without its file",
    );
}

#[test]
fn super_path_inside_an_inline_test_module_stays_in_the_module() {
    let root = project(
        &[("src/ticket.rs", "mod tests {\n    use super::*;\n}\n")],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn use_past_an_entry_file_reports_the_private_file() {
    let root = project(
        &[
            ("src/config.rs", "pub mod parse;\n"),
            ("src/config/parse.rs", "pub fn read() {}\n"),
            ("src/ticket.rs", "use crate::config::parse::read;\n"),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModulePrivateFile,
        "ticket:src/config/parse.rs",
        "private file",
    );
}

#[test]
fn use_past_an_entry_file_passes_when_the_file_is_public() {
    let root = project(
        &[
            ("src/config.rs", "pub mod parse;\n"),
            ("src/config/parse.rs", "pub fn read() {}\n"),
            ("src/ticket.rs", "use crate::config::parse::read;\n"),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\npublic = [\"src/config/parse.rs\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_public_file_with_a_dot_prefix_is_public() {
    let root = project(
        &[
            ("src/config.rs", "pub mod parse;\n"),
            ("src/config/parse.rs", "pub fn read() {}\n"),
            ("src/ticket.rs", "use crate::config::parse::read;\n"),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\npublic = [\"./src/config/parse.rs\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_self_alias_of_the_crate_root_is_reported_as_the_crate_root() {
    let root = project(
        &[
            ("src/ticket.rs", "use crate::{self as root, store};\n"),
            ("src/store.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"store\"]\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::CrateRootPath,
        "ticket:crate",
        "crate root alias",
    );
    assert!(
        problems[0].message.contains("uses the crate root itself"),
        "{problems:?}"
    );
}

#[test]
fn a_module_path_matches_only_modules_in_the_same_crate() {
    let root = project(
        &[
            ("crates/a/src/ticket.rs", "use crate::store::read;\n"),
            ("crates/b/src/store.rs", ""),
        ],
        "[modules.a_ticket]\nentry = \"crates/a/src/ticket.rs\"\n\n[modules.b_store]\nentry = \"crates/b/src/store.rs\"\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "crates/a/src/ticket.rs",
        Rule::CrateRootPath,
        "a_ticket:store",
        "another crate",
    );
}

#[test]
fn a_public_file_does_not_open_its_descendants() {
    let root = project(
        &[
            ("src/config.rs", "pub mod models;\n"),
            ("src/config/models.rs", "pub mod internal;\n"),
            ("src/config/models/internal.rs", "pub struct X;\n"),
            ("src/ticket.rs", "use crate::config::models::internal::X;\n"),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\npublic = [\"src/config/models.rs\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModulePrivateFile,
        "ticket:src/config/models/internal.rs",
        "public parent file",
    );
    assert!(
        problems[0]
            .message
            .contains("src/config/models/internal.rs"),
        "{problems:?}"
    );
}

#[test]
fn a_deeper_public_file_can_be_used() {
    let root = project(
        &[
            ("src/config.rs", "pub mod models;\n"),
            ("src/config/models.rs", "pub mod internal;\n"),
            ("src/config/models/internal.rs", "pub struct X;\n"),
            ("src/ticket.rs", "use crate::config::models::internal::X;\n"),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\npublic = [\"src/config/models/internal.rs\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn items_of_a_public_file_are_allowed() {
    let root = project(
        &[
            ("src/config.rs", "pub mod models;\n"),
            ("src/config/models.rs", "pub struct Model;\n"),
            ("src/ticket.rs", "use crate::config::models::Model;\n"),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\npublic = [\"src/config/models.rs\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_private_file_use_from_a_test_file_is_allowed() {
    let root = project(
        &[
            ("src/config.rs", "pub mod parse;\n"),
            ("src/config/parse.rs", "pub fn read() {}\n"),
            ("src/store.rs", "#[cfg(test)]\nmod tests;\n"),
            ("src/store/tests.rs", "use crate::config::parse::read;\n"),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\nimports = [\"config\"]\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_private_file_use_from_an_inline_test_module_is_allowed() {
    let root = project(
        &[
            ("src/config.rs", "pub mod parse;\n"),
            ("src/config/parse.rs", "pub fn read() {}\n"),
            (
                "src/store.rs",
                "#[cfg(test)]\nmod tests {\n    use crate::config::parse::read;\n}\n",
            ),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\nimports = [\"config\"]\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_private_file_use_from_production_code_is_reported() {
    let root = project(
        &[
            ("src/config.rs", "pub mod parse;\n"),
            ("src/config/parse.rs", "pub fn read() {}\n"),
            ("src/store.rs", "use crate::config::parse::read;\n"),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\nimports = [\"config\"]\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/store.rs",
        Rule::ModulePrivateFile,
        "store:src/config/parse.rs",
        "production private file",
    );
}

#[test]
fn a_test_file_still_reports_an_unlisted_module() {
    let root = project(
        &[
            ("src/config.rs", "pub mod parse;\n"),
            ("src/config/parse.rs", "pub fn read() {}\n"),
            ("src/store.rs", "#[cfg(test)]\nmod tests;\n"),
            ("src/store/tests.rs", "use crate::config::parse::read;\n"),
        ],
        "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n",
    );

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/store/tests.rs",
        Rule::ModuleImports,
        "store:config",
        "test file unlisted module",
    );
}

#[test]
fn violations_follow_module_file_and_line_order_one_per_line() {
    let root = project(
        &[
            ("src/ticket/b_parse.rs", "use crate::github::Client;\n"),
            ("src/ticket/a_parse.rs", "use crate::sync::push;\n"),
            (
                "src/ticket.rs",
                "fn a() {\n    crate::sync::a(crate::sync::b);\n}\nuse crate::store::read;\n",
            ),
            ("src/cache.rs", ""),
            ("src/store.rs", ""),
            ("src/sync.rs", ""),
            ("src/github.rs", ""),
        ],
        "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n\n[modules.sync]\nentry = \"src/sync.rs\"\n\n[modules.github]\nentry = \"src/github.rs\"\n",
    );

    let problems = problems(root.path());
    let actual: Vec<(&str, Rule, Option<&str>, Option<&str>)> = problems
        .iter()
        .map(|problem| {
            let line = problem
                .message
                .split(':')
                .next()
                .filter(|start| start.starts_with("line "));

            (
                problem.path.as_str(),
                problem.rule,
                problem.key.as_deref(),
                line,
            )
        })
        .collect();

    assert_eq!(
        actual,
        [
            ("src/cache.rs", Rule::ModuleListed, None, None),
            (
                "src/ticket.rs",
                Rule::ModuleImports,
                Some("ticket:sync"),
                Some("line 2"),
            ),
            (
                "src/ticket.rs",
                Rule::ModuleImports,
                Some("ticket:store"),
                Some("line 4"),
            ),
            (
                "src/ticket/a_parse.rs",
                Rule::ModuleImports,
                Some("ticket:sync"),
                Some("line 1"),
            ),
            (
                "src/ticket/b_parse.rs",
                Rule::ModuleImports,
                Some("ticket:github"),
                Some("line 1"),
            ),
        ]
    );
}

#[test]
fn an_inherited_edition_is_read_from_the_workspace() {
    let cases = [
        ("inherited 2015", "edition.workspace = true", "2015", true),
        ("inherited 2018", "edition.workspace = true", "2018", false),
        ("not inherited", "edition.workspace = false", "2015", false),
    ];
    let table = "[modules.config]\nentry = \"crates/a/src/config.rs\"\n\n[modules.ticket]\nentry = \"crates/a/src/ticket.rs\"\n";

    for (name, member_edition, workspace_edition, expected) in cases {
        let workspace = format!(
            "[workspace]\nmembers = [\"crates/a\"]\n\n[workspace.package]\nedition = \"{workspace_edition}\"\n"
        );
        let member = format!("[package]\nname = \"a\"\nversion = \"0.1.0\"\n{member_edition}\n");
        let files = [
            ("Cargo.toml", workspace.as_str()),
            ("crates/a/Cargo.toml", member.as_str()),
            ("crates/a/src/config.rs", "pub fn read() {}\n"),
            ("crates/a/src/ticket.rs", "use ::config::read;\n"),
        ];
        let root = project(&files, table);
        let problems = problems(root.path());

        if expected {
            assert_problem(
                &problems,
                "crates/a/src/ticket.rs",
                Rule::ModuleImports,
                "ticket:config",
                name,
            );
        } else {
            assert!(problems.is_empty(), "{name}: {problems:?}");
        }
    }
}

#[test]
fn each_package_keeps_its_own_edition() {
    let files = [
        (
            "crates/a/Cargo.toml",
            "[package]\nname = \"a\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("crates/a/src/config.rs", "pub fn read() {}\n"),
        ("crates/a/src/ticket.rs", "use ::config::read;\n"),
        (
            "crates/b/Cargo.toml",
            "[package]\nname = \"b\"\nversion = \"0.1.0\"\nedition = \"2018\"\n",
        ),
        ("crates/b/src/config.rs", "pub fn read() {}\n"),
        ("crates/b/src/ticket.rs", "use ::config::read;\n"),
    ];
    let table = "[modules.a_config]\nentry = \"crates/a/src/config.rs\"\n\n[modules.a_ticket]\nentry = \"crates/a/src/ticket.rs\"\n\n[modules.b_config]\nentry = \"crates/b/src/config.rs\"\n\n[modules.b_ticket]\nentry = \"crates/b/src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "crates/a/src/ticket.rs",
        Rule::ModuleImports,
        "a_ticket:a_config",
        "per-package editions",
    );
}

#[test]
fn a_package_without_an_edition_is_edition_2015() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"default-edition\"\nversion = \"0.1.0\"\n",
        ),
        ("src/config.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use ::config::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config",
        "default edition",
    );
}

#[test]
fn a_manifest_with_package_and_workspace_package_selects_the_edition() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"own\"\nversion = \"0.1.0\"\nedition.workspace = true\n\n[workspace.package]\nedition = \"2015\"\n",
        ),
        ("src/config.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use ::config::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config",
        "own manifest workspace package",
    );
}

#[test]
fn an_explicit_package_workspace_selects_its_edition() {
    let files = [
        (
            "crates/Cargo.toml",
            "[workspace]\n\n[workspace.package]\nedition = \"2018\"\n",
        ),
        (
            "crates/ws/Cargo.toml",
            "[workspace]\nmembers = []\n\n[workspace.package]\nedition = \"2015\"\n",
        ),
        (
            "crates/a/Cargo.toml",
            "[package]\nname = \"a\"\nversion = \"0.1.0\"\nedition.workspace = true\nworkspace = \"../ws\"\n",
        ),
        ("crates/a/src/config.rs", "pub fn read() {}\n"),
        ("crates/a/src/ticket.rs", "use ::config::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"crates/a/src/config.rs\"\n\n[modules.ticket]\nentry = \"crates/a/src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "crates/a/src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config",
        "explicit package workspace",
    );
}

#[test]
fn an_escaping_package_workspace_leaves_the_edition_unknown() {
    let files = [
        (
            "crates/Cargo.toml",
            "[workspace]\n\n[workspace.package]\nedition = \"2015\"\n",
        ),
        (
            "crates/a/Cargo.toml",
            "[package]\nname = \"a\"\nversion = \"0.1.0\"\nedition.workspace = true\nworkspace = \"../../../outside\"\n",
        ),
        ("crates/a/src/config.rs", "pub fn read() {}\n"),
        ("crates/a/src/ticket.rs", "use ::config::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"crates/a/src/config.rs\"\n\n[modules.ticket]\nentry = \"crates/a/src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_eq!(problems, Vec::<Problem>::new());
}

#[test]
fn a_missing_package_workspace_leaves_the_edition_unknown() {
    let cases = [
        ("declared missing", "workspace = \"../missing\"\n", false),
        ("no workspace key", "", true),
    ];
    let table = "[modules.config]\nentry = \"crates/a/src/config.rs\"\n\n[modules.ticket]\nentry = \"crates/a/src/ticket.rs\"\n";

    for (name, workspace, walks_to_ancestor) in cases {
        let member = format!(
            "[package]\nname = \"a\"\nversion = \"0.1.0\"\nedition.workspace = true\n{workspace}"
        );
        let files = [
            (
                "crates/Cargo.toml",
                "[workspace]\n\n[workspace.package]\nedition = \"2015\"\n",
            ),
            ("crates/a/Cargo.toml", member.as_str()),
            ("crates/a/src/config.rs", "pub fn read() {}\n"),
            ("crates/a/src/ticket.rs", "use ::config::read;\n"),
        ];
        let root = project(&files, table);
        let problems = problems(root.path());

        if walks_to_ancestor {
            assert_problem(
                &problems,
                "crates/a/src/ticket.rs",
                Rule::ModuleImports,
                "ticket:config",
                name,
            );
        } else {
            assert!(problems.is_empty(), "{name}: {problems:?}");
        }
    }
}

#[test]
fn a_package_workspace_without_a_workspace_section_leaves_the_edition_unknown() {
    let files = [
        (
            "crates/Cargo.toml",
            "[workspace]\n\n[workspace.package]\nedition = \"2015\"\n",
        ),
        (
            "crates/ws/Cargo.toml",
            "[package]\nname = \"ws\"\nversion = \"0.1.0\"\n",
        ),
        (
            "crates/a/Cargo.toml",
            "[package]\nname = \"a\"\nversion = \"0.1.0\"\nedition.workspace = true\nworkspace = \"../ws\"\n",
        ),
        ("crates/a/src/config.rs", "pub fn read() {}\n"),
        ("crates/a/src/ticket.rs", "use ::config::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"crates/a/src/config.rs\"\n\n[modules.ticket]\nentry = \"crates/a/src/ticket.rs\"\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_malformed_explicit_workspace_manifest_leaves_the_edition_unknown() {
    let files = [
        ("crates/ws/Cargo.toml", "[workspace\nmembers = []\n"),
        (
            "crates/a/Cargo.toml",
            "[package]\nname = \"a\"\nversion = \"0.1.0\"\nedition.workspace = true\nworkspace = \"../ws\"\n",
        ),
        ("crates/a/src/config.rs", "pub fn read() {}\n"),
        ("crates/a/src/ticket.rs", "use ::config::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"crates/a/src/config.rs\"\n\n[modules.ticket]\nentry = \"crates/a/src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(problems[0].path, "crates/ws/Cargo.toml");
    assert_eq!(problems[0].rule, Rule::RustConfigFile);
}

#[test]
fn a_malformed_ancestor_manifest_leaves_the_inherited_edition_unknown() {
    let files = [
        ("crates/Cargo.toml", "[workspace\nmembers = []\n"),
        (
            "crates/a/Cargo.toml",
            "[package]\nname = \"a\"\nversion = \"0.1.0\"\nedition.workspace = true\n",
        ),
        ("crates/a/src/config.rs", "pub fn read() {}\n"),
        ("crates/a/src/ticket.rs", "use ::config::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"crates/a/src/config.rs\"\n\n[modules.ticket]\nentry = \"crates/a/src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(problems[0].path, "crates/Cargo.toml");
    assert_eq!(problems[0].rule, Rule::RustConfigFile);
}

#[test]
fn edition_2015_resolves_a_leading_colon_inside_the_crate() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"edition-2015\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/config.rs", "pub mod parse;\n"),
        ("src/config/parse.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use ::config::parse::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config",
        "edition 2015",
    );
}

#[test]
fn edition_2015_leading_colon_is_external_without_a_local_module() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"edition-2015\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/config.rs", "pub mod parse;\n"),
        ("src/config/parse.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "use ::std::mem;\nuse ::config::parse::read;\n",
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config",
        "leading colon external",
    );
}

#[test]
fn edition_2015_unrooted_use_is_crate_relative() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"edition-2015\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/config.rs", "pub mod Hidden;\n"),
        ("src/config/Hidden.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use std::mem;\nuse config::Hidden;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModulePrivateFile,
        "ticket:src/config/Hidden.rs",
        "unrooted edition 2015 use",
    );
}

#[test]
fn a_value_path_through_a_public_glob_binds_the_value_item() {
    let files = [
        (
            "src/fact.rs",
            "pub fn api() {}\npub mod api;\npub mod hub { pub use super::*; }\n",
        ),
        ("src/fact/api.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    crate::fact::hub::api();\n}\n",
        ),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_leading_colon_stays_external_without_edition_2015() {
    let cases: [(&str, Option<&str>); 3] = [
        ("missing manifest", None),
        (
            "edition 2018",
            Some("[package]\nname = \"x\"\nversion = \"0.1.0\"\nedition = \"2018\"\n"),
        ),
        (
            "inherited edition",
            Some("[package]\nname = \"x\"\nversion = \"0.1.0\"\nedition.workspace = true\n"),
        ),
    ];

    for (name, manifest) in cases {
        let mut files: Vec<(&str, &str)> = vec![
            ("src/config.rs", "pub mod parse;\n"),
            ("src/config/parse.rs", "pub fn read() {}\n"),
            ("src/ticket.rs", "use ::config::parse::read;\n"),
        ];

        if let Some(manifest) = manifest {
            files.push(("Cargo.toml", manifest));
        }

        let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
        let root = project(&files, table);
        let problems = problems(root.path());

        assert!(problems.is_empty(), "{name}: {problems:?}");
    }
}

#[test]
fn an_explicit_package_workspace_without_an_edition_does_not_walk_to_an_ancestor() {
    let files = [
        (
            "crates/Cargo.toml",
            "[workspace]\n\n[workspace.package]\nedition = \"2015\"\n",
        ),
        ("crates/ws/Cargo.toml", "[workspace]\nmembers = []\n"),
        (
            "crates/a/Cargo.toml",
            "[package]\nname = \"a\"\nversion = \"0.1.0\"\nedition.workspace = true\nworkspace = \"../ws\"\n",
        ),
        ("crates/a/src/config.rs", "pub fn read() {}\n"),
        ("crates/a/src/ticket.rs", "use ::config::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"crates/a/src/config.rs\"\n\n[modules.ticket]\nentry = \"crates/a/src/ticket.rs\"\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_malformed_member_manifest_reports_a_config_problem() {
    let files = [
        ("crates/a/Cargo.toml", "[package\nname = \"a\"\n"),
        ("crates/a/src/ticket.rs", ""),
    ];
    let table = "[modules.ticket]\nentry = \"crates/a/src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(problems[0].path, "crates/a/Cargo.toml");
    assert_eq!(problems[0].rule, Rule::RustConfigFile);
}

#[test]
fn a_type_annotation_before_a_leading_colon_reports_no_crate_root_path() {
    let files = [(
        "src/ticket.rs",
        "use super as parent;\nfn f(parent: ::std::sync::Arc<u8>) {}\n",
    )];
    let table = "[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

pub(super) fn deep_alias_chain(links: usize) -> String {
    let mut entry = "pub mod attention;\npub use attention as a1;\n".to_string();

    for link in 2..=links {
        entry.push_str(&format!("pub use a{} as a{link};\n", link - 1));
    }

    entry
}

fn inline_glob_chain(links: usize, last: &str) -> String {
    let mut entry = "pub use m1::*;\n".to_string();

    for link in 1..links {
        entry.push_str(&format!(
            "pub mod m{link} {{ pub use super::m{}::*; }}\n",
            link + 1
        ));
    }

    entry.push_str(&format!("pub mod m{links} {{ {last} }}\n"));

    entry
}

fn depth_project(entry: &str, extra_files: &[(&str, &str)], ticket: &str) -> TempDir {
    let mut files: Vec<(&str, &str)> = vec![("src/fact.rs", entry)];
    files.extend_from_slice(extra_files);
    files.push(("src/ticket.rs", ticket));
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";

    project(&files, table)
}

fn assert_depth_error(error: anyhow::Error) {
    let chain = format!("{error:#}");
    let limit = error.downcast_ref::<super::resolution::DepthLimit>();

    assert_eq!(
        limit.map(|depth_limit| depth_limit.limit),
        Some(super::resolution::MAX_DEPTH),
        "{chain}"
    );
    assert!(chain.contains("src/ticket.rs"), "{chain}");
}

#[test]
fn a_re_export_chain_deeper_than_the_depth_limit_fails_the_check() {
    let links = 10_000;
    let entry = deep_alias_chain(links);
    let ticket = format!("use crate::fact::a{links}::helper;\n");
    let root = depth_project(
        &entry,
        &[("src/fact/attention.rs", "pub fn helper() {}\n")],
        &ticket,
    );

    let error = check_result(root.path()).expect_err("the depth limit fails the check");

    assert_depth_error(error);
}

#[test]
fn a_cut_at_the_depth_limit_does_not_fail_the_check() {
    let entry = inline_glob_chain(255, "pub use super::*;");
    let root = depth_project(&entry, &[], "use crate::fact::x;\n");

    let result = check_result(root.path());

    assert!(result.is_ok(), "{result:?}");
}

#[test]
fn a_memo_hit_at_the_depth_limit_does_not_fail_the_check() {
    let entry = format!(
        "{}pub use actual::x as warm;\n",
        inline_glob_chain(254, "pub use super::actual::*;")
    );
    let root = depth_project(
        &entry,
        &[
            ("src/fact/actual.rs", "pub mod x;\n"),
            ("src/fact/actual/x.rs", "pub fn helper() {}\n"),
        ],
        "use crate::fact::actual::x;\nuse crate::fact::warm;\nuse crate::fact::x;\n",
    );

    let result = check_result(root.path());

    assert!(result.is_ok(), "{result:?}");
}

#[test]
fn a_memo_hit_one_frame_past_the_depth_limit_fails_the_check() {
    let entry = format!(
        "{}pub use actual::x as warm;\n",
        inline_glob_chain(255, "pub use super::actual::*;")
    );
    let root = depth_project(
        &entry,
        &[
            ("src/fact/actual.rs", "pub mod x;\n"),
            ("src/fact/actual/x.rs", "pub fn helper() {}\n"),
        ],
        "use crate::fact::actual::x;\nuse crate::fact::warm;\nuse crate::fact::x;\n",
    );

    let error = check_result(root.path()).expect_err("the depth limit fails the check");

    assert_depth_error(error);
}

#[test]
fn a_lookup_that_opens_the_frame_after_the_depth_limit_fails_the_check() {
    let entry = inline_glob_chain(255, "pub use super::actual::*;");
    let root = depth_project(
        &entry,
        &[
            ("src/fact/actual.rs", "pub mod x;\n"),
            ("src/fact/actual/x.rs", "pub fn helper() {}\n"),
        ],
        "use crate::fact::x;\n",
    );

    let error = check_result(root.path()).expect_err("the depth limit fails the check");

    assert_depth_error(error);
}
