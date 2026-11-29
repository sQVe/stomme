use super::walk::{LOOKUP_BUDGET, LookupFacts, MAX_DEPTH, Walk};
use super::{DepthLimit, Meaning, Place, Resolver, Visibility};
use crate::check::Problem;
use crate::check::modules::check_file::check_file;
use crate::check::modules::tests::{assert_problem, deep_alias_chain, problems};
use crate::check::modules::use_paths::Namespace;
use crate::check::modules::{Edition, Module, owner_module, read_modules, read_sources};
use crate::check::source_files::{self, SourceFile, Tree};
use crate::check::test_support::project;
use crate::config::{self, Installation};
use crate::layer::{self, Language};
use crate::rule::Rule;
use std::collections::BTreeSet;
use tempfile::TempDir;

const ATTENTION: &str = "ticket:src/fact/attention.rs";
const ALIAS_ENTRY: &str = "pub mod attention;\npub use self::attention as renamed;\n";
const RENAMED_HELPER: &str = "use crate::fact::renamed::helper;\n";
const RENAMED: &str = "use crate::fact::renamed;\n";
const ALTERNATE_HELPER: &str = "use crate::fact::alternate::helper;\n";
const FUNCTION_AND_MODULE: &str = "pub mod attention;\npub use self::attention as renamed;\npub use self::attention::helper as renamed;\n";
const FUNCTION_THEN_MODULE: &str = "pub mod attention;\npub use self::attention::helper as renamed;\npub use self::attention as renamed;\n";
const ALIAS_CHAIN_TABLE: &str = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";

struct Case {
    name: &'static str,
    fact_entry: &'static str,
    extra_files: &'static [(&'static str, &'static str)],
    extra_rows: &'static str,
    ticket: &'static str,
    keys: &'static [&'static str],
}

fn case(
    name: &'static str,
    fact_entry: &'static str,
    ticket: &'static str,
    keys: &'static [&'static str],
) -> Case {
    Case {
        name,
        fact_entry,
        extra_files: &[],
        extra_rows: "",
        ticket,
        keys,
    }
}

#[test]
fn module_alias_use_reports_the_private_file_it_reaches() {
    let root = alias_project(ALIAS_ENTRY, &[], "", RENAMED_HELPER);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModulePrivateFile,
        ATTENTION,
        "module alias",
    );
}

#[test]
fn module_alias_cases_decide_the_reached_private_file() {
    let cases = [
        case(
            "bare target",
            "pub mod attention;\npub use attention as renamed;\n",
            RENAMED_HELPER,
            &[ATTENTION],
        ),
        case(
            "super target",
            "pub mod attention;\npub use super::fact::attention as renamed;\n",
            RENAMED_HELPER,
            &[ATTENTION],
        ),
        case(
            "crate target",
            "pub mod attention;\npub use crate::fact::attention as renamed;\n",
            RENAMED_HELPER,
            &[ATTENTION],
        ),
        case(
            "grouped self target",
            "pub mod attention;\npub use self::{attention as renamed};\n",
            RENAMED_HELPER,
            &[ATTENTION],
        ),
        case(
            "grouped crate target with a sibling",
            "pub mod attention;\npub mod score;\npub use crate::fact::{score, attention as renamed};\n",
            RENAMED_HELPER,
            &[ATTENTION],
        ),
        case(
            "self inside a group",
            "pub mod attention;\npub use self::attention::{self as renamed};\n",
            RENAMED_HELPER,
            &[ATTENTION],
        ),
        case(
            "terminal path to a module alias",
            ALIAS_ENTRY,
            RENAMED,
            &[ATTENTION],
        ),
        case(
            "chain",
            "pub mod attention;\npub use self::attention as renamed;\npub use self::renamed as alternate;\n",
            ALTERNATE_HELPER,
            &[ATTENTION],
        ),
        case(
            "chain declared before its target",
            "pub mod attention;\npub use self::renamed as alternate;\npub use self::attention as renamed;\n",
            ALTERNATE_HELPER,
            &[ATTENTION],
        ),
        case(
            "self alias of the module",
            "pub mod attention;\npub use crate::fact as renamed;\n",
            "use crate::fact::renamed::renamed::attention::helper;\n",
            &[ATTENTION],
        ),
        case(
            "module then function, terminal",
            FUNCTION_AND_MODULE,
            RENAMED,
            &[],
        ),
        case(
            "function then module, terminal",
            FUNCTION_THEN_MODULE,
            RENAMED,
            &[],
        ),
        case(
            "module then function, deeper path",
            FUNCTION_AND_MODULE,
            RENAMED_HELPER,
            &[ATTENTION],
        ),
        case(
            "function then module, deeper path",
            FUNCTION_THEN_MODULE,
            RENAMED_HELPER,
            &[ATTENTION],
        ),
        case(
            "both meanings through a chain, terminal",
            "pub mod attention;\npub use self::attention as renamed;\npub use self::attention::helper as renamed;\npub use self::renamed as alternate;\n",
            "use crate::fact::alternate;\n",
            &[],
        ),
        case(
            "both meanings through a chain, deeper path",
            "pub mod attention;\npub use self::attention as renamed;\npub use self::attention::helper as renamed;\npub use self::renamed as alternate;\n",
            ALTERNATE_HELPER,
            &[ATTENTION],
        ),
        Case {
            extra_files: &[("src/fact/inner/deep.rs", "pub fn helper() {}\n")],
            ..case(
                "alias to an inline module, then a private file",
                "mod inner {\n    pub mod deep;\n}\npub use self::inner as renamed;\n",
                "use crate::fact::renamed::deep::helper;\n",
                &["ticket:src/fact/inner/deep.rs"],
            )
        },
        case(
            "alias declared inside an inline module",
            "pub mod attention;\npub mod inner {\n    pub use super::attention as renamed;\n}\n",
            "use crate::fact::inner::renamed::helper;\n",
            &[ATTENTION],
        ),
        case(
            "item re-exported through an alias",
            "pub mod attention;\npub use self::attention as renamed;\npub use self::renamed::helper as public_helper;\n",
            "use crate::fact::public_helper;\n",
            &[],
        ),
        case(
            "leading colon target",
            "pub mod attention;\npub use ::std::mem as renamed;\n",
            "use crate::fact::renamed::drop;\n",
            &[],
        ),
        case(
            "bare external target",
            "pub mod attention;\npub use serde::de as renamed;\n",
            RENAMED_HELPER,
            &[],
        ),
        case(
            "grouped leading colon target",
            "pub mod attention;\npub use ::std::{mem as renamed};\n",
            "use crate::fact::renamed::drop;\n",
            &[],
        ),
        case(
            "export inside a macro call",
            "pub mod attention;\ndiscard!(pub use ::std::mem::drop as attention;);\n",
            "use crate::fact::attention;\n",
            &[ATTENTION],
        ),
        Case {
            extra_rows: "\n[modules.attention]\nentry = \"src/fact/attention.rs\"\n",
            ..case(
                "alias into a deeper row",
                "pub mod attention;\npub use attention as renamed;\n",
                RENAMED_HELPER,
                &[],
            )
        },
    ];

    for case in cases {
        let root = alias_project(
            case.fact_entry,
            case.extra_files,
            case.extra_rows,
            case.ticket,
        );
        let problems = problems(root.path());

        assert_keys(&problems, case.keys, case.name);
    }
}

const PRIVATE_INNER: &str = "mod attention;\npub use attention::inner as renamed;\n";
const INLINE_INNER: &str = "pub mod inner { pub fn helper() {} }\n";
const NESTED_INLINE: &str = "pub mod outer { pub mod inner { pub fn helper() {} } }\n";

#[test]
fn module_alias_into_a_private_file_inline_module_reports_the_file() {
    let root = alias_project(
        PRIVATE_INNER,
        &[("src/fact/attention.rs", INLINE_INNER)],
        "",
        RENAMED_HELPER,
    );

    let problems = problems(root.path());

    assert_keys(&problems, &[ATTENTION], "alias to an inline module");
}

#[test]
fn module_aliases_into_private_file_inline_modules_decide_the_reached_file() {
    let cases = [
        Case {
            extra_files: &[("src/fact/attention.rs", INLINE_INNER)],
            ..case(
                "N1 inline module in a private file",
                PRIVATE_INNER,
                RENAMED_HELPER,
                &[ATTENTION],
            )
        },
        Case {
            extra_files: &[("src/fact/attention.rs", NESTED_INLINE)],
            ..case(
                "N2 two-level inline nesting",
                "mod attention;\npub use attention::outer::inner as renamed;\n",
                RENAMED_HELPER,
                &[ATTENTION],
            )
        },
        Case {
            extra_files: &[("src/fact/attention.rs", NESTED_INLINE)],
            ..case(
                "N3 alias to the outer inline module",
                "mod attention;\npub use attention::outer as renamed;\n",
                "use crate::fact::renamed::inner::helper;\n",
                &[ATTENTION],
            )
        },
        Case {
            extra_files: &[
                ("src/fact/attention.rs", "pub mod inner { pub mod deep; }\n"),
                ("src/fact/attention/inner/deep.rs", "pub fn helper() {}\n"),
            ],
            ..case(
                "N4 file module inside an inline module",
                PRIVATE_INNER,
                "use crate::fact::renamed::deep::helper;\n",
                &["ticket:src/fact/attention/inner/deep.rs"],
            )
        },
        Case {
            extra_files: &[(
                "src/fact/attention.rs",
                "pub mod inner { pub use super::super::score as deeper; }\n",
            )],
            ..case(
                "N5 pub use inside the inline module is not followed",
                "mod attention;\nmod score;\npub use attention::inner as renamed;\n",
                "use crate::fact::renamed::deeper::rank;\n",
                &[ATTENTION],
            )
        },
        Case {
            extra_files: &[("src/fact/attention.rs", "pub fn inner() {}\n")],
            ..case(
                "N6 item with the inline name, terminal",
                PRIVATE_INNER,
                RENAMED,
                &[],
            )
        },
        Case {
            extra_files: &[("src/fact/attention.rs", INLINE_INNER)],
            ..case(
                "N7 inline module, terminal use of the alias",
                PRIVATE_INNER,
                RENAMED,
                &[ATTENTION],
            )
        },
    ];

    assert_cases(cases);
}

const MODE_ENTRY: &str = "mod attention;\npub use attention::Mode;\n";
const MODE_FILE: &str = "pub enum Mode { A, B }\n";
const CONFIG_ENTRY: &str = "mod attention;\npub use attention::Config;\n";
const CONFIG_FILE: &str =
    "pub struct Config;\nimpl Config { pub fn default() -> Self { Config } }\n";
const INNER_MODE_ENTRY: &str = "mod attention;\npub use attention::inner::Mode;\n";
const INNER_MODE_FILE: &str = "pub mod inner { pub enum Mode { A, B } }\n";
const NESTED_ENTRY: &str = "mod attention;\npub use attention::outer::inner as renamed;\n";

#[test]
fn a_re_exported_enum_variant_path_is_not_a_private_file_use() {
    let root = alias_project(
        MODE_ENTRY,
        &[("src/fact/attention.rs", MODE_FILE)],
        "",
        "use crate::fact::Mode::A;\n",
    );

    let problems = problems(root.path());

    assert_keys(&problems, &[], "variant path through a re-exported enum");
}

#[test]
fn re_exported_items_and_inline_modules_of_private_files_decide_the_reached_file() {
    let cases = [
        Case {
            extra_files: &[("src/fact/attention.rs", MODE_FILE)],
            ..case(
                "V1 re-exported enum, variant path",
                MODE_ENTRY,
                "use crate::fact::Mode::A;\n",
                &[],
            )
        },
        Case {
            extra_files: &[("src/fact/attention.rs", MODE_FILE)],
            ..case(
                "V2 re-exported enum, renamed",
                MODE_ENTRY,
                "use crate::fact::Mode as M;\n",
                &[],
            )
        },
        Case {
            extra_files: &[("src/fact/attention.rs", MODE_FILE)],
            ..case(
                "V3 re-exported enum, group",
                MODE_ENTRY,
                "use crate::fact::Mode::{A, B};\n",
                &[],
            )
        },
        Case {
            extra_files: &[("src/fact/attention.rs", CONFIG_FILE)],
            ..case(
                "V4 re-exported struct, associated item",
                CONFIG_ENTRY,
                "use crate::fact::Config::default;\n",
                &[],
            )
        },
        Case {
            extra_files: &[("src/fact/attention.rs", INNER_MODE_FILE)],
            ..case(
                "V5 enum inside an inline module",
                INNER_MODE_ENTRY,
                "use crate::fact::Mode::A;\n",
                &[],
            )
        },
        Case {
            extra_files: &[("src/fact/attention.rs", NESTED_INLINE)],
            ..case(
                "V6 two-level inline module, terminal use",
                NESTED_ENTRY,
                RENAMED,
                &[ATTENTION],
            )
        },
    ];

    assert_cases(cases);
}

#[test]
fn reexport_from_a_private_file_keeps_the_item_file_as_the_result() {
    let files = [
        (
            "src/config/models.rs",
            "pub mod internal;\npub use internal::X;\n",
        ),
        ("src/config/models/internal.rs", "pub struct X;\n"),
        ("src/config/models/X.rs", "pub struct X;\n"),
    ];
    let root = nested_reexport_project(&[], &files, "use crate::config::models::X;\n");

    let problems = problems(root.path());

    assert_reexport(
        &problems,
        Some("ticket:src/config/models/X.rs"),
        "N8 private-file result kept",
    );
}

#[test]
fn alias_cycles_terminate_without_a_problem() {
    let cases = [
        (
            "two-name cycle",
            "pub mod attention;\npub use self::first as second;\npub use self::second as first;\n",
            "use crate::fact::first::helper;\n",
        ),
        (
            "self-cycle",
            "pub mod attention;\npub use self::looped;\n",
            "use crate::fact::looped::helper;\n",
        ),
    ];

    for (name, fact_entry, ticket) in cases {
        let root = alias_project(fact_entry, &[], "", ticket);
        let problems = problems(root.path());

        assert_keys(&problems, &[], name);
    }
}

#[test]
fn cfg_selected_module_and_alias_of_one_name_report_both_files() {
    let fact_entry = "pub mod attention;\n#[cfg(feature = \"split\")]\npub mod renamed;\n#[cfg(not(feature = \"split\"))]\npub use self::attention as renamed;\n";
    let root = alias_project(
        fact_entry,
        &[("src/fact/renamed.rs", "pub fn helper() {}\n")],
        "",
        RENAMED,
    );

    let problems = problems(root.path());

    assert_keys(
        &problems,
        &[ATTENTION, "ticket:src/fact/renamed.rs"],
        "cfg selected module and alias",
    );
}

const CFG_INNER_ALIAS: &str = "use crate::fact::inner::renamed::helper;\n";

const CFG_ALIAS_FIRST: &str = "pub mod attention;\n#[cfg(a)]\npub mod inner { pub use super::attention as renamed; }\n#[cfg(not(a))]\npub mod inner { pub fn other() {} }\n";

#[test]
fn cfg_selected_inline_modules_of_one_name_merge_their_exports() {
    let root = alias_project(CFG_ALIAS_FIRST, &[], "", CFG_INNER_ALIAS);

    let problems = problems(root.path());

    assert_keys(&problems, &[ATTENTION], "B1 alias in the first branch");
}

#[test]
fn cfg_selected_inline_modules_of_one_name_decide_the_reached_private_file() {
    assert_cases([
        case(
            "B1 alias in the first branch",
            CFG_ALIAS_FIRST,
            CFG_INNER_ALIAS,
            &[ATTENTION],
        ),
        case(
            "B2 alias in the last branch",
            "pub mod attention;\n#[cfg(not(a))]\npub mod inner { pub fn other() {} }\n#[cfg(a)]\npub mod inner { pub use super::attention as renamed; }\n",
            CFG_INNER_ALIAS,
            &[ATTENTION],
        ),
        case(
            "B3 nested inline module in the first branch",
            "pub mod attention;\n#[cfg(a)]\npub mod inner { pub mod nested { pub use super::super::attention as renamed; } }\n#[cfg(not(a))]\npub mod inner {}\n",
            "use crate::fact::inner::nested::renamed::helper;\n",
            &[ATTENTION],
        ),
        case(
            "B4 different aliases of one name",
            "pub mod attention;\npub mod score;\n#[cfg(a)]\npub mod inner { pub use super::attention as renamed; }\n#[cfg(not(a))]\npub mod inner { pub use super::score as renamed; }\n",
            CFG_INNER_ALIAS,
            &[ATTENTION, "ticket:src/fact/score.rs"],
        ),
    ]);
}

#[test]
fn item_with_its_file_name_reexported_by_the_entry_is_not_a_private_file() {
    let root = alias_project(
        "mod attention;\npub use attention::attention;\n",
        &[],
        "",
        "use crate::fact::attention;\n",
    );

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn entry_reexports_decide_whether_the_child_file_is_private() {
    let cases = [
        (
            "reexported function",
            "mod attention;\npub use attention::helper;\n",
            "use crate::fact::helper;\n",
            None,
        ),
        (
            "reexported type",
            "mod attention;\npub use attention::Attention;\n",
            "use crate::fact::Attention;\n",
            None,
        ),
        (
            "path into the file behind a reexport",
            "mod attention;\npub use attention::attention;\n",
            "use crate::fact::attention::helper;\n",
            Some("ticket:src/fact/attention.rs"),
        ),
        (
            "glob reexport",
            "mod attention;\npub use attention::*;\n",
            "use crate::fact::attention;\n",
            Some("ticket:src/fact/attention.rs"),
        ),
        (
            "module reexport",
            "mod attention;\npub use attention;\n",
            "use crate::fact::attention;\n",
            Some("ticket:src/fact/attention.rs"),
        ),
        (
            "self module reexport",
            "mod attention;\npub use self::attention;\n",
            "use crate::fact::attention;\n",
            Some("ticket:src/fact/attention.rs"),
        ),
        (
            "crate visible reexport",
            "mod attention;\npub(crate) use attention::attention;\n",
            "use crate::fact::attention;\n",
            None,
        ),
        (
            "renamed reexport",
            "mod attention;\nmod score;\npub use score::rank as attention;\n",
            "use crate::fact::attention;\n",
            None,
        ),
        (
            "reexport inside an inline module",
            "mod attention;\nmod inner {\n    pub use super::attention::attention;\n}\n",
            "use crate::fact::attention;\n",
            Some("ticket:src/fact/attention.rs"),
        ),
        (
            "private use",
            "mod attention;\nuse attention::attention;\n",
            "use crate::fact::attention;\n",
            Some("ticket:src/fact/attention.rs"),
        ),
        (
            "super reexport of an item",
            "mod attention;\npub use super::fact::attention::attention;\n",
            "use crate::fact::attention;\n",
            None,
        ),
        (
            "leading colon reexport",
            "mod attention;\npub use ::std::mem::drop as attention;\n",
            "use crate::fact::attention;\n",
            None,
        ),
        (
            "grouped leading colon reexport",
            "mod attention;\npub use ::std::mem::{drop as attention};\n",
            "use crate::fact::attention;\n",
            None,
        ),
        (
            "external path mirrored by a local file",
            "mod attention;\npub use ::std::mem::drop as renamed;\n",
            "use crate::fact::renamed;\n",
            None,
        ),
        (
            "external crate named like the child file",
            "mod attention;\npub use ::attention;\n",
            "use crate::fact::attention;\n",
            None,
        ),
        (
            "item reexported under an alias through a module name",
            "mod attention;\npub use self::attention as renamed;\npub use self::renamed::helper as public_helper;\n",
            "use crate::fact::public_helper;\n",
            None,
        ),
        (
            "super module reexport",
            "mod attention;\npub use super::fact::attention;\n",
            "use crate::fact::attention;\n",
            Some("ticket:src/fact/attention.rs"),
        ),
        (
            "crate module reexport",
            "mod attention;\npub use crate::fact::attention;\n",
            "use crate::fact::attention;\n",
            Some("ticket:src/fact/attention.rs"),
        ),
        (
            "reexport of a deeper name",
            "mod attention;\npub use attention::attention;\npub use attention::helper;\n",
            "use crate::fact::attention::helper;\n",
            Some("ticket:src/fact/attention.rs"),
        ),
    ];

    for (case, entry, ticket, key) in cases {
        let root = alias_project(entry, &[], "", ticket);
        let problems = problems(root.path());

        assert_reexport(&problems, key, case);
    }
}

#[test]
fn nested_reexports_decide_whether_the_child_file_is_private() {
    let cases = [
        (
            "reexport from a public file",
            &["src/config/models.rs"][..],
            &[
                (
                    "src/config/models.rs",
                    "pub mod internal;\npub use internal::X;\n",
                ),
                ("src/config/models/internal.rs", "pub struct X;\n"),
                ("src/config/models/X.rs", "pub struct X;\n"),
            ][..],
            "use crate::config::models::X;\n",
            None,
        ),
        (
            "reexport from a private file",
            &[][..],
            &[
                (
                    "src/config/models.rs",
                    "pub mod internal;\npub use internal::X;\n",
                ),
                ("src/config/models/internal.rs", "pub struct X;\n"),
                ("src/config/models/X.rs", "pub struct X;\n"),
            ][..],
            "use crate::config::models::X;\n",
            Some("ticket:src/config/models/X.rs"),
        ),
        (
            "reexport in a non-exporting file",
            &[][..],
            &[
                (
                    "src/config/models.rs",
                    "pub mod internal;\npub use internal::X;\n",
                ),
                ("src/config/models/internal.rs", "pub struct X;\n"),
            ][..],
            "use crate::config::models::internal::X;\n",
            Some("ticket:src/config/models/internal.rs"),
        ),
        (
            "super module reexport from a public file",
            &["src/config/models.rs"][..],
            &[
                (
                    "src/config/models.rs",
                    "pub mod internal;\npub use super::models::internal;\n",
                ),
                ("src/config/models/internal.rs", "pub struct X;\n"),
            ][..],
            "use crate::config::models::internal;\n",
            Some("ticket:src/config/models/internal.rs"),
        ),
    ];

    for (case, public, files, ticket, key) in cases {
        let root = nested_reexport_project(public, files, ticket);
        let problems = problems(root.path());

        assert_reexport(&problems, key, case);
    }
}

fn assert_reexport(problems: &[Problem], key: Option<&str>, case: &str) {
    match key {
        Some(key) => assert_problem(
            problems,
            "src/ticket.rs",
            Rule::ModulePrivateFile,
            key,
            case,
        ),
        None => assert!(problems.is_empty(), "{case}: {problems:?}"),
    }
}

fn nested_reexport_project(
    public: &[&str],
    files: &[(&str, &str)],
    ticket: &str,
) -> tempfile::TempDir {
    let public_row = if public.is_empty() {
        String::new()
    } else {
        let paths: Vec<String> = public.iter().map(|path| format!("\"{path}\"")).collect();

        format!("public = [{}]\n", paths.join(", "))
    };
    let table = format!(
        "[modules.config]\nentry = \"src/config.rs\"\n{public_row}\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n"
    );
    let mut project_files: Vec<(&str, &str)> = vec![("src/config.rs", "pub mod models;\n")];
    project_files.extend(files.iter().copied());
    project_files.push(("src/ticket.rs", ticket));

    project(&project_files, &table)
}

#[test]
fn a_long_chain_of_bare_aliases_resolves_without_repeating_work() {
    let links = 26;
    let mut fact_entry = "pub mod attention;\npub use attention as a1;\n".to_string();

    for link in 2..=links {
        fact_entry.push_str(&format!("pub use a{} as a{link};\n", link - 1));
    }

    let ticket = format!("use crate::fact::a{links}::helper;\n");
    let root = alias_project(&fact_entry, &[], "", &ticket);

    let problems = problems(root.path());

    assert_keys(&problems, &[ATTENTION], "bare chain");
}

#[test]
fn super_past_the_crate_root_reaches_no_file() {
    let root = alias_project(
        "pub mod attention;\npub use super::super::attention as renamed;\n",
        &[],
        "",
        RENAMED_HELPER,
    );

    let problems = problems(root.path());

    assert_keys(&problems, &[], "super past the crate root");
}

#[test]
fn an_alias_to_another_row_is_not_walked_from_the_entry() {
    let root = alias_project(
        "pub use crate::other::attention as renamed;\n",
        &[("src/other.rs", "pub fn attention() {}\n")],
        "\n[modules.other]\nentry = \"src/other.rs\"\n",
        RENAMED_HELPER,
    );

    let problems = problems(root.path());

    let found: Vec<_> = problems
        .iter()
        .map(|problem| (problem.path.as_str(), problem.rule, problem.key.as_deref()))
        .collect();

    assert_eq!(
        found,
        [("src/fact.rs", Rule::ModuleImports, Some("fact:other"))],
        "alias to another row"
    );
}

const CRATE_ROOT_ALIAS: &str = "pub(crate) use crate as renamed;\nmod attention;\n";
const CRATE_ROOT_ALIAS_HELPER: &str = "use crate::fact::renamed::fact::attention::helper;\n";

#[test]
fn crate_root_alias_use_reports_the_private_file_it_reaches() {
    let root = alias_project(CRATE_ROOT_ALIAS, &[], "", CRATE_ROOT_ALIAS_HELPER);

    let problems = problems(root.path());

    assert_keys(&problems, &[ATTENTION], "crate root alias");
}

#[test]
fn crate_root_and_parent_alias_cases_decide_the_reached_private_file() {
    assert_cases([
        case(
            "super alias",
            "pub use super as up;\nmod attention;\n",
            "use crate::fact::up::fact::attention::helper;\n",
            &[ATTENTION],
        ),
        case(
            "super::super from an inline module",
            "mod attention;\npub mod inner { pub use super::super as up; }\n",
            "use crate::fact::inner::up::fact::attention::helper;\n",
            &["fact:crate", ATTENTION],
        ),
        case(
            "twice around",
            CRATE_ROOT_ALIAS,
            "use crate::fact::renamed::fact::renamed::fact::attention::helper;\n",
            &[ATTENTION],
        ),
        case(
            "bare target through the alias",
            "pub(crate) use crate as root;\nmod attention;\npub use root::fact::attention as renamed;\n",
            "use crate::fact::renamed::helper;\n",
            &[ATTENTION],
        ),
        case(
            "leaves the row",
            CRATE_ROOT_ALIAS,
            "use crate::fact::renamed::other::helper;\n",
            &[],
        ),
        case(
            "terminal alias",
            CRATE_ROOT_ALIAS,
            "use crate::fact::renamed;\n",
            &[],
        ),
        Case {
            extra_rows: "\n[modules.attention]\nentry = \"src/fact/attention.rs\"\n",
            ..case(
                "into a deeper row",
                CRATE_ROOT_ALIAS,
                CRATE_ROOT_ALIAS_HELPER,
                &[],
            )
        },
    ]);
}

#[test]
fn an_alias_to_a_shorter_path_outside_a_nested_row_is_not_an_ancestor() {
    let files = [
        ("src/fact/attention.rs", "pub mod inner;\n"),
        (
            "src/fact/attention/inner.rs",
            "mod secret;\npub use crate::other as secret;\n",
        ),
        ("src/fact/attention/inner/secret.rs", "pub fn helper() {}\n"),
        (
            "src/ticket.rs",
            "use crate::fact::attention::inner::secret;\n",
        ),
    ];
    let table = "[modules.attention]\nentry = \"src/fact/attention.rs\"\npublic = [\"src/fact/attention/inner.rs\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"attention\"]\n";
    let root = project(&files, table);

    let private_files: Vec<_> = problems(root.path())
        .into_iter()
        .filter(|problem| problem.rule == Rule::ModulePrivateFile)
        .collect();

    assert_keys(&private_files, &[], "alias to a path outside the row");
}

#[test]
fn fan_in_alias_chains_resolve_without_exponential_work() {
    let mut fan_in =
        "pub mod attention;\npub use self::attention as a0;\npub use self::attention as b0;\n"
            .to_string();

    for level in 1..=64 {
        let previous = level - 1;
        fan_in.push_str(&format!(
            "pub use self::b{previous} as a{level};\npub use self::b{previous} as b{level};\npub use self::a{previous} as b{level};\n"
        ));
    }

    let closed = format!("{fan_in}pub use self::b64 as b0;\n");
    let self_cycles: String = (1..=64)
        .map(|level| {
            format!("pub use self::a{level} as a{level};\npub use self::b{level} as b{level};\n")
        })
        .collect();
    let looped = format!("{fan_in}{self_cycles}");
    let cases = [
        ("fan-in chain", fan_in, vec![ATTENTION]),
        ("fan-in chain closed into a cycle", closed, Vec::new()),
        (
            "fan-in chain with a self-cycle per level",
            looped,
            vec![ATTENTION],
        ),
    ];

    for (name, fact_entry, keys) in cases {
        let ticket = "use crate::fact::b64::helper;\n";
        let problems = problems_within_timeout(name, fact_entry, &[], ticket);

        assert_keys(&problems, &keys, name);
    }
}

#[test]
fn a_use_after_an_exhausted_use_resolves_as_if_it_ran_alone() {
    let levels = 16;
    let mut fact_entry = "pub mod attention;\n".to_string();

    for prefix in ["x", "y"] {
        fact_entry.push_str(&format!(
            "pub use ::std::mem as {prefix}a0;\npub use ::std::mem as {prefix}b0;\n"
        ));

        for level in 1..=levels {
            let previous = level - 1;
            fact_entry.push_str(&format!(
                "pub use self::{prefix}b{previous} as {prefix}a{level};\npub use self::{prefix}b{previous} as {prefix}b{level};\npub use self::{prefix}a{previous} as {prefix}b{level};\n"
            ));
        }

        fact_entry.push_str(&format!("pub use self::{prefix}b{levels} as {prefix}b0;\n"));
    }

    fact_entry.push_str(&format!(
        "pub use self::xb{levels} as top;\npub use self::late as top;\npub use self::yb{levels} as late;\npub use self::attention as late;\n"
    ));

    let exhausting = "use crate::fact::top::helper;\n";
    let second = "use crate::fact::late::helper;\n";
    let cases = [
        ("exhausting use alone", exhausting.to_string(), Vec::new()),
        ("second use alone", second.to_string(), vec![ATTENTION]),
        (
            "second use after the exhausting use",
            format!("{exhausting}{second}"),
            vec![ATTENTION],
        ),
    ];

    for (name, ticket, keys) in cases {
        let root = alias_project(&fact_entry, &[], "", &ticket);
        let problems = problems(root.path());

        assert_keys(&problems, &keys, name);
    }
}

const INNER: &str = "ticket:src/fact/attention/inner.rs";
const INNER_FILES: &[(&str, &str)] = &[
    ("src/fact/attention.rs", "pub mod inner;\n"),
    ("src/fact/attention/inner.rs", "pub fn helper() {}\n"),
];
const GLOB_ENTRY: &str = "mod attention;\npub use attention::*;\n";
const INNER_HELPER: &str = "use crate::fact::inner::helper;\n";

#[test]
fn glob_reexport_use_reports_the_private_file_it_reaches() {
    let root = alias_project(GLOB_ENTRY, INNER_FILES, "", INNER_HELPER);

    let problems = problems(root.path());

    assert_keys(&problems, &[INNER], "glob reexport");
}

#[test]
fn a_restricted_glob_does_not_reach_the_private_file() {
    let cases = [
        ("pub(self)", "pub(self) use attention::*;\n", false),
        (
            "pub(in crate::fact)",
            "pub(in crate::fact) use attention::*;\n",
            false,
        ),
        ("pub", "pub use attention::*;\n", true),
    ];

    for (name, glob, reaches) in cases {
        let fact_entry = format!("mod attention;\n{glob}");
        let root = alias_project(&fact_entry, INNER_FILES, "", INNER_HELPER);
        let problems = problems(root.path());

        if reaches {
            assert_keys(&problems, &[INNER], name);
        } else {
            assert_keys(&problems, &[], name);
        }
    }
}

#[test]
fn glob_reexport_cases_decide_the_reached_private_file() {
    assert_cases([
        Case {
            extra_files: &[("src/fact/attention.rs", "pub fn attention() {}\n")],
            ..case(
                "E1 name bound only by an export of the glob target",
                "mod attention;\nmod hub { pub use super::attention as inner; }\npub use hub::*;\n",
                INNER_HELPER,
                &[ATTENTION],
            )
        },
        Case {
            extra_files: INNER_FILES,
            ..case(
                "G2 terminal glob name",
                GLOB_ENTRY,
                "use crate::fact::inner;\n",
                &[INNER],
            )
        },
        Case {
            extra_files: &[
                ("src/fact/attention.rs", "mod inner;\n"),
                ("src/fact/attention/inner.rs", "pub fn helper() {}\n"),
            ],
            ..case("G3 private mod", GLOB_ENTRY, INNER_HELPER, &[])
        },
        Case {
            extra_files: &[
                ("src/fact/attention.rs", "pub(crate) mod inner;\n"),
                ("src/fact/attention/inner.rs", "pub fn helper() {}\n"),
            ],
            ..case("G4 pub(crate) mod", GLOB_ENTRY, INNER_HELPER, &[INNER])
        },
        Case {
            extra_files: &[(
                "src/fact/attention.rs",
                "pub mod inner { pub fn helper() {} }\n",
            )],
            ..case(
                "G5 public inline module",
                GLOB_ENTRY,
                INNER_HELPER,
                &[ATTENTION],
            )
        },
        Case {
            extra_files: &[(
                "src/fact/attention.rs",
                "mod inner { pub fn helper() {} }\n",
            )],
            ..case("G6 private inline module", GLOB_ENTRY, INNER_HELPER, &[])
        },
        Case {
            extra_files: INNER_FILES,
            ..case(
                "G7 explicit export shadows the glob",
                "mod attention;\npub mod score;\npub use attention::*;\npub use self::score as inner;\n",
                INNER_HELPER,
                &["ticket:src/fact/score.rs"],
            )
        },
        Case {
            extra_files: INNER_FILES,
            ..case(
                "G8 explicit export declared first",
                "mod attention;\npub mod score;\npub use self::score as inner;\npub use attention::*;\n",
                INNER_HELPER,
                &["ticket:src/fact/score.rs"],
            )
        },
        Case {
            extra_files: &[
                ("src/fact/attention.rs", "pub mod inner;\n"),
                ("src/fact/attention/inner.rs", "pub fn helper() {}\n"),
                ("src/fact/inner.rs", "pub fn helper() {}\n"),
            ],
            ..case(
                "G9 child file shadows the glob",
                "mod attention;\npub mod inner;\npub use attention::*;\n",
                INNER_HELPER,
                &["ticket:src/fact/inner.rs"],
            )
        },
        Case {
            extra_files: INNER_FILES,
            ..case(
                "G10 entry inline module shadows the glob",
                "mod attention;\npub use attention::*;\npub mod inner { pub fn helper() {} }\n",
                INNER_HELPER,
                &[],
            )
        },
        Case {
            extra_files: INNER_FILES,
            ..case(
                "G11 glob of a glob",
                "mod attention;\npub mod outer { pub use super::attention::*; }\npub use outer::*;\n",
                INNER_HELPER,
                &[INNER],
            )
        },
        Case {
            extra_files: INNER_FILES,
            ..case(
                "G12 glob inside a group",
                "mod attention;\npub mod score;\npub use self::{score, attention::*};\n",
                INNER_HELPER,
                &[INNER],
            )
        },
        case(
            "G13 external glob",
            "pub use ::std::*;\n",
            INNER_HELPER,
            &[],
        ),
        case(
            "G14 unknown bare glob",
            "pub use serde::*;\n",
            INNER_HELPER,
            &[],
        ),
        case(
            "G15 glob over the crate root",
            "mod attention;\npub use crate::*;\n",
            "use crate::fact::fact::attention::helper;\n",
            &["fact:*", ATTENTION],
        ),
        Case {
            extra_files: &[
                ("src/fact/attention.rs", "mod hidden;\npub use hidden::*;\n"),
                ("src/fact/attention/hidden.rs", "pub mod inner;\n"),
                ("src/fact/attention/hidden/inner.rs", "pub fn helper() {}\n"),
            ],
            ..case(
                "G16 glob in a private file",
                GLOB_ENTRY,
                INNER_HELPER,
                &["ticket:src/fact/attention/hidden/inner.rs"],
            )
        },
        Case {
            extra_files: INNER_FILES,
            ..case(
                "G17 glob over an inline module's parent",
                "mod attention;\npub use attention::*;\npub mod first { pub use super::*; }\n",
                "use crate::fact::first::inner::helper;\n",
                &[INNER],
            )
        },
    ]);
}

#[test]
fn same_name_inline_modules_merge_their_globs_and_public_modules() {
    assert_cases([
        Case {
            extra_files: INNER_FILES,
            ..case(
                "M1 glob in the last of two inline modules",
                "mod attention;\n#[cfg(not(a))]\npub mod first {}\n#[cfg(a)]\npub mod first { pub use super::attention::*; }\n",
                "use crate::fact::first::inner::helper;\n",
                &[INNER],
            )
        },
        Case {
            extra_files: &[(
                "src/fact/attention.rs",
                "#[cfg(not(a))]\npub mod outer {}\n#[cfg(a)]\npub mod outer { pub mod inner { pub fn helper() {} } }\n",
            )],
            ..case(
                "M2 pub mod in the last of two inline modules",
                "mod attention;\npub use attention::outer::*;\n",
                INNER_HELPER,
                &[ATTENTION],
            )
        },
    ]);
}

#[test]
fn glob_reexport_cycles_terminate() {
    let first_second = "pub mod first { pub use super::second::*; }\npub mod second { pub use super::first::*; }\n";
    let cases = [
        (
            "Y1 two modules glob each other",
            first_second,
            &[][..],
            "use crate::fact::first::helper;\n",
            Vec::new(),
        ),
        (
            "Y2 other direction",
            first_second,
            &[][..],
            "use crate::fact::second::helper;\n",
            Vec::new(),
        ),
        (
            "Y3 cycle that also binds",
            "mod attention;\npub mod first { pub use super::second::*; pub use super::attention::*; }\npub mod second { pub use super::first::*; }\n",
            INNER_FILES,
            "use crate::fact::second::inner::helper;\n",
            vec![INNER],
        ),
        (
            "Y5 cycle that binds, repeated uses",
            "mod attention;\npub mod first { pub use super::second::*; pub use super::attention::*; }\npub mod second { pub use super::first::*; }\n",
            INNER_FILES,
            "use crate::fact::second::inner::helper;\nuse crate::fact::first::inner::helper as again;\nuse crate::fact::second::inner;\n",
            vec![INNER],
        ),
        (
            "Y4 self glob",
            "pub use self::*;\n",
            &[][..],
            INNER_HELPER,
            Vec::new(),
        ),
    ];

    for (name, fact_entry, extra_files, ticket, keys) in cases {
        let problems = problems_within_timeout(name, fact_entry.to_string(), extra_files, ticket);

        assert_keys(&problems, &keys, name);
    }
}

#[test]
fn a_lookup_after_a_self_cut_lookup_reports_the_keys_it_reports_alone() {
    let files = [
        ("src/fact.rs", "pub mod x;\n"),
        ("src/fact/b.rs", "pub use super::c::*;\n"),
        (
            "src/fact/c.rs",
            "pub use super::*;\npub use super::b::x as x;\n",
        ),
        ("src/fact/d.rs", "pub use super::b::x as x;\n"),
        ("src/fact/x.rs", "pub fn helper() {}\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.other]\nentry = \"src/other.rs\"\nimports = [\"fact\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";
    let first = "use crate::fact::d::x;\n";
    let second = "use crate::fact::b::x;\n";
    let expected = [(
        Rule::ModulePrivateFile,
        Some("ticket:src/fact/x.rs".to_string()),
    )];

    assert_eq!(
        keys_of(&files, table, first, second),
        expected,
        "the second lookup after the self-cut lookup"
    );
    assert_eq!(
        keys_of(&files, table, "", second),
        expected,
        "the second lookup alone"
    );
}

#[test]
fn a_re_export_chain_deeper_than_the_depth_limit_returns_the_limit() {
    let links = 10_000;
    let ticket = format!("use crate::fact::a{links}::helper;\n");
    let extra_files = [
        ("src/fact/attention.rs", "pub fn helper() {}\n"),
        ("src/ticket.rs", ticket.as_str()),
    ];
    let fixture = fixture(&deep_alias_chain(links), &extra_files, ALIAS_CHAIN_TABLE);
    let resolver = fixture.resolver();
    let resolved = vec![
        "fact".to_string(),
        format!("a{links}"),
        "helper".to_string(),
    ];

    let error = resolver
        .reached_files(
            fixture.module("fact"),
            &["ticket".to_string()],
            &resolved,
            Namespace::Type,
        )
        .expect_err("the depth limit error");

    assert!(matches!(error, DepthLimit { limit: 256 }));
}

#[test]
fn a_self_cut_that_returned_a_module_is_not_cached() {
    let files = [
        (
            "src/fact.rs",
            "pub use b::*;\npub use c::*;\npub use c::x as x;\n",
        ),
        ("src/fact/b.rs", "pub use super::*;\n"),
        ("src/fact/c.rs", "pub use super::b::*;\n"),
        ("src/fact/x.rs", "pub fn helper() {}\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.other]\nentry = \"src/other.rs\"\nimports = [\"fact\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";
    let first = "use crate::fact::x;\n";
    let second = "use crate::fact::b::x;\n";
    let expected = [(
        Rule::ModulePrivateFile,
        Some("ticket:src/fact/b.rs".to_string()),
    )];

    assert_eq!(
        keys_of(&files, table, first, second),
        expected,
        "the second lookup after the self-cut lookup"
    );
    assert_eq!(
        keys_of(&files, table, "", second),
        expected,
        "the second lookup alone"
    );
}

fn keys_of(
    files: &[(&str, &str)],
    table: &str,
    other: &str,
    ticket: &str,
) -> Vec<(Rule, Option<String>)> {
    let mut all: Vec<(&str, &str)> = files.to_vec();
    all.push(("src/other.rs", other));
    all.push(("src/ticket.rs", ticket));
    let root = project(&all, table);

    problems(root.path())
        .into_iter()
        .filter(|problem| problem.path == "src/ticket.rs")
        .map(|problem| (problem.rule, problem.key))
        .collect()
}

#[test]
fn fan_in_glob_chains_resolve_without_exponential_work() {
    let mut fan_in = "mod attention;\npub mod m0 { pub use super::attention::*; }\npub mod n0 { pub use super::attention::*; }\n".to_string();

    for level in 1..=64 {
        let previous = level - 1;

        for prefix in ["m", "n"] {
            fan_in.push_str(&format!(
                "pub mod {prefix}{level} {{ pub use super::m{previous}::*; pub use super::n{previous}::*; }}\n"
            ));
        }
    }

    let closed = fan_in.replace(
        "pub mod m0 { pub use super::attention::*; }",
        "pub mod m0 { pub use super::attention::*; pub use super::m64::*; }",
    );
    let cases = [
        ("P3 fan-in", fan_in, vec![INNER]),
        ("P4 closed into a cycle", closed, Vec::new()),
    ];

    for (name, fact_entry, keys) in cases {
        let ticket = "use crate::fact::m64::inner::helper;\n";
        let problems = problems_within_timeout(name, fact_entry, INNER_FILES, ticket);

        assert_keys(&problems, &keys, name);
    }
}

#[test]
fn globs_of_modules_that_bind_nothing_do_not_spend_the_lookup_budget() {
    let mut fact_entry = "mod attention;\nmod empty;\npub use attention::*;\n".to_string();

    for _ in 0..6_000 {
        fact_entry.push_str("pub use empty::*;\n");
    }

    let files: &'static [(&'static str, &'static str)] = &[
        ("src/fact/attention.rs", "pub mod inner;\n"),
        ("src/fact/attention/inner.rs", "pub fn helper() {}\n"),
        ("src/fact/empty.rs", "fn private() {}\n"),
    ];
    let name = "bound-nothing globs";
    let problems = problems_within_timeout(name, fact_entry, files, INNER_HELPER);

    assert_keys(&problems, &[INNER], name);
}

const GLOB_CHAIN_FILES: &[(&str, &str)] = &[
    ("src/fact/mid.rs", "mod attention;\npub use attention::*;\n"),
    ("src/fact/mid/attention.rs", "pub mod inner;\n"),
    ("src/fact/mid/attention/inner.rs", "pub fn helper() {}\n"),
];

#[test]
fn a_glob_in_a_private_file_reports_the_private_file_it_reaches() {
    let root = alias_project(
        "mod mid;\npub use mid::*;\n",
        GLOB_CHAIN_FILES,
        "",
        INNER_HELPER,
    );

    let problems = problems(root.path());

    assert_keys(
        &problems,
        &["ticket:src/fact/mid/attention/inner.rs"],
        "glob in a private file",
    );
}

#[test]
fn a_crate_root_glob_in_the_entry_file_reports_the_private_file_it_reaches() {
    let root = alias_project(
        "pub use super::*;\nmod attention;\n",
        &[("src/fact/attention.rs", "pub fn helper() {}\n")],
        "",
        "use crate::fact::fact::attention::helper;\n",
    );

    let problems = problems(root.path());
    let found: Vec<_> = problems
        .iter()
        .map(|problem| (problem.path.as_str(), problem.rule, problem.key.as_deref()))
        .collect();

    assert_eq!(
        found,
        [
            ("src/fact.rs", Rule::CrateRootPath, Some("fact:*")),
            ("src/ticket.rs", Rule::ModulePrivateFile, Some(ATTENTION)),
        ],
        "crate root glob"
    );
}

#[test]
fn a_value_export_does_not_hide_a_glob_module_of_the_same_name() {
    let root = alias_project(
        "pub use funcs::thing;\npub use modules::*;\nmod funcs;\nmod modules;\n",
        &[
            ("src/fact/funcs.rs", "pub fn thing() {}\n"),
            ("src/fact/modules.rs", "pub mod thing;\n"),
            ("src/fact/modules/thing.rs", "pub fn helper() {}\n"),
        ],
        "",
        "use crate::fact::thing::helper;\n",
    );

    let problems = problems(root.path());

    assert_keys(
        &problems,
        &["ticket:src/fact/modules/thing.rs"],
        "value export and glob module",
    );
}

#[test]
fn an_unresolved_export_hides_the_glob_module_of_the_same_name() {
    let root = alias_project(
        "pub use serde::de as thing;\npub use modules::*;\nmod modules;\n",
        &[
            ("src/fact/modules.rs", "pub mod thing;\n"),
            ("src/fact/modules/thing.rs", "pub fn helper() {}\n"),
        ],
        "",
        "use crate::fact::thing::helper;\n",
    );

    let problems = problems(root.path());

    assert_eq!(problems, Vec::<Problem>::new(), "unresolved export");
}

#[test]
fn a_private_files_export_hides_its_own_glob_module() {
    let files = [
        ("src/fact.rs", "mod hidden;\npub use hidden::*;\n"),
        (
            "src/fact/hidden.rs",
            "pub use alias as x;\npub use globber::*;\n",
        ),
        ("src/fact/hidden/alias.rs", "pub fn helper() {}\n"),
        ("src/fact/hidden/globber.rs", "pub mod x;\n"),
        ("src/fact/hidden/globber/x.rs", "pub fn helper() {}\n"),
        ("src/ticket.rs", "use crate::fact::x::helper;\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\npublic = [\"src/fact/hidden/alias.rs\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_eq!(problems, Vec::<Problem>::new(), "private file export");
}

#[test]
fn a_private_files_value_export_does_not_hide_its_glob_module() {
    let files = [
        ("src/fact.rs", "mod hidden;\npub use hidden::*;\n"),
        (
            "src/fact/hidden.rs",
            "pub use funcs::thing as x;\npub use globber::*;\n",
        ),
        ("src/fact/hidden/funcs.rs", "pub fn thing() {}\n"),
        ("src/fact/hidden/globber.rs", "pub mod x;\n"),
        ("src/fact/hidden/globber/x.rs", "pub fn helper() {}\n"),
        ("src/ticket.rs", "use crate::fact::x::helper;\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_keys(
        &problems,
        &["ticket:src/fact/hidden/globber/x.rs"],
        "private file value export",
    );
}

fn problems_within_timeout(
    name: &str,
    fact_entry: String,
    extra_files: &'static [(&'static str, &'static str)],
    ticket: &'static str,
) -> Vec<Problem> {
    let (sender, receiver) = std::sync::mpsc::channel();

    std::thread::spawn(move || {
        let root = alias_project(&fact_entry, extra_files, "", ticket);

        sender.send(problems(root.path())).ok();
    });

    receiver
        .recv_timeout(std::time::Duration::from_secs(10))
        .unwrap_or_else(|_| panic!("{name}: the check did not finish in 10 seconds"))
}

fn assert_cases<const COUNT: usize>(cases: [Case; COUNT]) {
    let mut mismatches = Vec::new();

    for case in cases {
        let root = alias_project(
            case.fact_entry,
            case.extra_files,
            case.extra_rows,
            case.ticket,
        );
        let found: Vec<_> = problems(root.path())
            .into_iter()
            .map(|problem| problem.key)
            .collect();
        let expected: Vec<_> = case.keys.iter().map(|key| Some(key.to_string())).collect();

        if found != expected {
            mismatches.push(format!("{}: found {found:?}", case.name));
        }
    }

    assert!(mismatches.is_empty(), "{mismatches:#?}");
}

fn assert_keys(problems: &[Problem], keys: &[&str], name: &str) {
    let found: Vec<_> = problems
        .iter()
        .map(|problem| (problem.path.as_str(), problem.rule, problem.key.as_deref()))
        .collect();
    let expected: Vec<_> = keys
        .iter()
        .map(|key| ("src/ticket.rs", Rule::ModulePrivateFile, Some(*key)))
        .collect();

    assert_eq!(found, expected, "{name}");
}

fn alias_project(
    fact_entry: &str,
    extra_files: &[(&str, &str)],
    extra_rows: &str,
    ticket: &str,
) -> tempfile::TempDir {
    let mut files = vec![
        ("src/fact.rs", fact_entry),
        (
            "src/fact/attention.rs",
            "pub fn attention() {}\npub fn helper() {}\npub struct Attention;\n",
        ),
        ("src/fact/helper.rs", "pub fn helper() {}\n"),
        ("src/fact/Attention.rs", "pub struct Attention;\n"),
        ("src/fact/score.rs", "pub fn rank() {}\n"),
        ("src/fact/public_helper.rs", "pub fn helper() {}\n"),
        ("src/fact/std/mem/drop.rs", "pub fn drop() {}\n"),
        ("src/ticket.rs", ticket),
    ];
    files.extend(extra_files.iter().copied());
    let table = format!(
        "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n{extra_rows}"
    );

    project(&files, &table)
}

#[test]
fn a_use_alias_prefixes_a_later_path() {
    let files = [
        ("src/config.rs", "pub mod parse;\n"),
        ("src/config/parse.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "use crate::config as cfg;\ncfg::parse::read();\n",
        ),
    ];
    let cases = [
        (
            "without the nested import",
            "imports = [\"config\"]",
            Some("ticket:config.parse"),
        ),
        (
            "with the nested import",
            "imports = [\"config\", \"config.parse\"]",
            None,
        ),
    ];

    for (name, imports, key) in cases {
        let table = format!(
            "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.\"config.parse\"]\nentry = \"src/config/parse.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n{imports}\n"
        );
        let root = project(&files, &table);
        let problems = problems(root.path());

        match key {
            Some(key) => assert_problem(&problems, "src/ticket.rs", Rule::ModuleImports, key, name),
            None => assert!(problems.is_empty(), "{name}: {problems:?}"),
        }
    }
}

#[test]
fn a_crate_alias_prefixes_a_later_use() {
    let files = [
        (
            "src/ticket.rs",
            "use crate as root;\nuse root::store::read;\n",
        ),
        ("src/store.rs", ""),
    ];
    let table = "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.store]\nentry = \"src/store.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:store",
        "crate alias",
    );
    assert!(problems[0].message.contains("line 2"), "{problems:?}");
}

#[test]
fn a_parent_alias_in_a_nested_file_reaches_the_nested_row() {
    let files = [
        ("src/a.rs", "mod b;\n"),
        (
            "src/a/b.rs",
            "use super as parent;\nparent::other::read();\n",
        ),
        ("src/a/other.rs", "pub fn read() {}\n"),
    ];
    let table =
        "[modules.a]\nentry = \"src/a.rs\"\n\n[modules.\"a.other\"]\nentry = \"src/a/other.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/a/b.rs",
        Rule::ModuleImports,
        "a:a.other",
        "parent alias",
    );
    assert!(problems[0].message.contains("line 2"), "{problems:?}");
}

#[test]
fn a_value_path_does_not_reach_the_module_of_the_same_name() {
    let files = [
        ("src/config.rs", "mod parse;\npub fn parse() {}\n"),
        ("src/config/parse.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    crate::config::parse();\n}\n",
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_use_path_reaches_the_module_of_the_same_name() {
    let files = [
        ("src/config.rs", "mod parse;\npub fn parse() {}\n"),
        ("src/config/parse.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use crate::config::parse;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModulePrivateFile,
        "ticket:src/config/parse.rs",
        "use path to the module",
    );
}

#[test]
fn a_restricted_use_does_not_bind_through_a_public_glob() {
    let cases = [
        ("pub(self)", "pub(self) use self::hidden as api;", &[][..]),
        (
            "pub(crate)",
            "pub(crate) use self::hidden as api;",
            &["ticket:src/fact/hidden.rs"][..],
        ),
        (
            "bare pub",
            "pub use self::hidden as api;",
            &["ticket:src/fact/hidden.rs"][..],
        ),
    ];

    for (name, binding, keys) in cases {
        let fact_entry = format!("mod hidden;\n{binding}\npub mod hub {{ pub use super::*; }}\n");
        let root = alias_project(
            &fact_entry,
            &[("src/fact/hidden.rs", "pub fn read() {}\n")],
            "",
            "use crate::fact::hub::api::read;\n",
        );
        let problems = problems(root.path());

        assert_keys(&problems, keys, name);
    }
}

#[test]
fn a_public_glob_does_not_reach_a_restricted_export_of_a_public_module() {
    let files = [
        (
            "src/fact.rs",
            "mod hidden;\npub(self) use self::hidden as api;\npub mod api;\npub mod hub { pub use super::*; }\n",
        ),
        ("src/fact/hidden.rs", "pub fn read() {}\n"),
        ("src/fact/api.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use crate::fact::hub::api::read;\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\npublic = [\"src/fact/api.rs\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_pub_self_use_does_not_reach_the_private_file() {
    let files = [
        (
            "src/config.rs",
            "mod hidden;\npub(self) use self::hidden as api;\n",
        ),
        ("src/config/hidden.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use crate::config::api::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\npublic = [\"src/config.rs\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn an_alias_declared_after_its_use_is_checked() {
    let files = [
        (
            "src/ticket.rs",
            "fn a() {\n    root::config::read();\n}\nuse crate as root;\n",
        ),
        ("src/config.rs", "pub fn read() {}\n"),
    ];
    let table = "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.config]\nentry = \"src/config.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config",
        "forward alias",
    );
    assert!(problems[0].message.contains("line 2"), "{problems:?}");
}

#[test]
fn a_function_local_use_does_not_bind_outside_its_function() {
    let files = [
        (
            "src/ticket.rs",
            "fn a() {\n    use crate as root;\n    root::config();\n}\nfn b() {\n    root::config::read();\n}\n",
        ),
        ("src/config.rs", "pub fn read() {}\n"),
    ];
    let table = "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.config]\nentry = \"src/config.rs\"\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn an_alias_is_not_restarted_in_the_middle_of_a_path() {
    let files = [
        (
            "src/ticket.rs",
            "mod local {\n    pub mod root {\n        pub fn config() {}\n    }\n}\nuse crate as root;\nfn f() {\n    local::root::config();\n}\n",
        ),
        ("src/config.rs", "pub fn read() {}\n"),
    ];
    let table = "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.config]\nentry = \"src/config.rs\"\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn self_rooted_aliases_reach_the_nested_row() {
    let files = [
        ("src/ticket/config.rs", "pub mod read;\n"),
        ("src/ticket/config/read.rs", ""),
    ];
    let cases = [
        (
            "self module alias",
            "use self::config as cfg;\nuse cfg::read;\n",
        ),
        (
            "self root alias",
            "use self as here;\nuse here::config::read;\n",
        ),
    ];
    let table = "[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"ticket.config\"]\n\n[modules.\"ticket.config\"]\nentry = \"src/ticket/config.rs\"\npublic = [\"src/ticket/config.rs\"]\n\n[modules.\"ticket.config.read\"]\nentry = \"src/ticket/config/read.rs\"\n";

    for (name, ticket) in cases {
        let mut project_files = files.to_vec();
        project_files.push(("src/ticket.rs", ticket));
        let root = project(&project_files, table);
        let problems = problems(root.path());

        assert_problem(
            &problems,
            "src/ticket.rs",
            Rule::ModuleImports,
            "ticket:ticket.config.read",
            name,
        );
        assert!(
            problems[0].message.contains("line 2"),
            "{name}: {problems:?}"
        );
    }
}

#[test]
fn pub_super_use_at_the_crate_root_is_crate_visible() {
    let files = [
        (
            "src/config.rs",
            "pub(crate) mod hidden;\npub(super) use self::hidden as api;\n",
        ),
        ("src/config/hidden.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use crate::config::api::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModulePrivateFile,
        "ticket:src/config/hidden.rs",
        "pub(super) export",
    );
}

#[test]
fn a_pub_super_use_below_the_crate_root_does_not_reach_the_private_file() {
    let files = [
        ("src/config.rs", "pub mod parse;\n"),
        (
            "src/config/parse.rs",
            "mod hidden;\npub(super) use self::hidden as api;\n",
        ),
        ("src/config/parse/hidden.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use crate::config::parse::api::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.\"config.parse\"]\nentry = \"src/config/parse.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\", \"config.parse\"]\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_pub_super_use_in_a_crate_root_inline_module_reaches_the_private_file() {
    let files = [
        (
            "src/lib.rs",
            "mod inner {\n    mod hidden;\n    pub(super) use self::hidden as api;\n}\n",
        ),
        ("src/lib/inner/hidden.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use crate::lib::inner::api::read;\n"),
    ];
    let table = "[modules.root]\nentry = \"src/lib.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"root\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModulePrivateFile,
        "ticket:src/lib/inner/hidden.rs",
        "pub(super) in a crate root inline module",
    );
}

#[test]
fn a_pub_super_use_in_a_crate_root_child_inline_module_stays_restricted() {
    let files = [
        (
            "src/config.rs",
            "mod inner {\n    mod hidden;\n    pub(super) use self::hidden as api;\n}\n",
        ),
        ("src/config/inner/hidden.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "use crate::config::inner::api::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_leading_colon_expression_resolves_in_edition_2015() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"edition-2015\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/config.rs", "pub fn read() {}\n"),
        ("src/ticket.rs", "fn f() {\n    ::config::read();\n}\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config",
        "leading colon expression",
    );
    assert!(problems[0].message.contains("line 2"), "{problems:?}");
}

#[test]
fn cfg_branches_merge_value_items() {
    let files = [
        (
            "src/config.rs",
            "#[cfg(not(a))]\npub mod inner { pub mod parse; }\n#[cfg(a)]\npub mod inner { pub fn parse() {} }\n",
        ),
        ("src/config/inner/parse.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    crate::config::inner::parse();\n}\n",
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_value_call_without_a_value_item_uses_the_row() {
    let files = [
        ("src/config.rs", "mod parse;\n"),
        ("src/config/parse.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    crate::config::parse();\n}\n",
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.\"config.parse\"]\nentry = \"src/config/parse.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config.parse",
        "no value item",
    );
}

#[test]
fn a_value_call_at_a_row_uses_the_parent_row() {
    let files = [
        ("src/config.rs", "mod parse;\npub fn parse() {}\n"),
        ("src/config/parse.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    crate::config::parse();\n}\n",
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.\"config.parse\"]\nentry = \"src/config/parse.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_type_after_a_single_colon_is_checked() {
    let files = [
        (
            "src/ticket.rs",
            "fn f() {\n    let _: crate::config::Ty;\n}\n",
        ),
        ("src/config.rs", "pub struct Ty;\n"),
    ];
    let table = "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.config]\nentry = \"src/config.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config",
        "type after a single colon",
    );
    assert!(problems[0].message.contains("line 2"), "{problems:?}");
}

#[test]
fn a_parent_alias_does_not_bind_inside_a_child_module() {
    let files = [
        (
            "src/ticket.rs",
            "use crate as root;\nmod outer {\n    mod root {\n        pub fn config() {}\n    }\n    fn f() {\n        root::config();\n    }\n}\n",
        ),
        ("src/config.rs", "pub fn read() {}\n"),
    ];
    let table = "[modules.ticket]\nentry = \"src/ticket.rs\"\n\n[modules.config]\nentry = \"src/config.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());
    assert_eq!(problems, Vec::<Problem>::new(), "{problems:?}");
}

#[test]
fn a_value_call_under_an_unlisted_parent_uses_the_owner_row() {
    let files = [
        ("src/config.rs", "pub mod inner { pub fn parse() {} }\n"),
        ("src/config/inner/parse.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    crate::config::inner::parse();\n}\n",
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.\"config.inner.parse\"]\nentry = \"src/config/inner/parse.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_leading_colon_after_return_resolves_in_edition_2015() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"edition-2015\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/config.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    return ::config::read();\n}\n",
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
        "leading colon after return",
    );
    assert!(problems[0].message.contains("line 2"), "{problems:?}");
}

#[test]
fn a_comparison_before_a_leading_colon_is_checked() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"edition-2015\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/config.rs", "pub fn read() -> i32 { 0 }\n"),
        ("src/ticket.rs", "fn f() {\n    0 > ::config::read();\n}\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModuleImports,
        "ticket:config",
        "comparison before a leading colon",
    );
    assert!(problems[0].message.contains("line 2"), "{problems:?}");
}

#[test]
fn a_qualified_type_path_is_not_a_leading_colon() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"edition-2015\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/item.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    <Type as Trait>::item::read();\n}\n",
        ),
    ];
    let table =
        "[modules.item]\nentry = \"src/item.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    assert_eq!(problems(root.path()), Vec::<Problem>::new());
}

#[test]
fn a_pub_self_use_reaches_the_private_file_from_a_child() {
    let files = [
        (
            "src/config.rs",
            "mod hidden;\npub(self) use self::hidden as api;\npub mod ticket;\n",
        ),
        ("src/config/hidden.rs", "pub fn read() {}\n"),
        ("src/config/ticket.rs", "use super::api::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\npublic = [\"src/config.rs\"]\n\n[modules.ticket]\nentry = \"src/config/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/config/ticket.rs",
        Rule::ModulePrivateFile,
        "ticket:src/config/hidden.rs",
        "pub(self) child",
    );
}

#[test]
fn an_alias_into_a_deeper_row_keeps_its_self_target() {
    let files = [
        (
            "src/fact.rs",
            "pub mod attention;\npub use self::attention as renamed;\n",
        ),
        (
            "src/fact/attention.rs",
            "pub fn attention() {}\npub fn helper() {}\n",
        ),
        ("src/ticket.rs", "use crate::fact::renamed::helper;\n"),
    ];
    let cases = [
        ("without the fact import", "", Some("fact:attention")),
        ("with the fact import", "imports = [\"attention\"]\n", None),
    ];

    for (name, fact_imports, key) in cases {
        let table = format!(
            "[modules.fact]\nentry = \"src/fact.rs\"\n{fact_imports}\n[modules.attention]\nentry = \"src/fact/attention.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n"
        );
        let root = project(&files, &table);
        let problems = problems(root.path());

        match key {
            Some(key) => assert_problem(&problems, "src/fact.rs", Rule::ModuleImports, key, name),
            None => assert!(problems.is_empty(), "{name}: {problems:?}"),
        }
    }
}

#[test]
fn bindings_hold_the_checked_file_and_its_inline_scopes_only() {
    let files = [
        (
            "src/config.rs",
            "use crate::config::parse as top;\n\
             mod inner {\n\
                 use crate::config::parse as nested;\n\
                 mod deep { use crate::config::parse as deep_nested; }\n\
             }\n",
        ),
        (
            "src/config/parse.rs",
            "use crate::config as submodule;\npub fn read() {}\n",
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n";
    let root = project(&files, table);
    let Installation::Valid(selection) = config::read(
        root.path(),
        layer::catalog(),
        &config::FileRead::filesystem(),
    ) else {
        panic!("expected a valid installation");
    };
    let (modules, _) = read_modules(root.path(), &selection.modules).expect("read the modules");
    let src_folders = modules
        .iter()
        .map(|module| module.src_folder.clone())
        .collect();
    let tree = source_files::walk(root.path(), Language::Rust).expect("walk the project");
    let sources = read_sources(&tree, &modules, &src_folders).expect("read the sources");
    let resolver = Resolver::new(&tree, &modules, &sources);
    let config = modules
        .iter()
        .find(|module| module.name == "config")
        .expect("the config row");

    let bindings = resolver.bindings(config, &["config".to_string()]);

    let names = |inline_path: &[&str]| -> Vec<String> {
        let path: Vec<String> = inline_path.iter().map(|part| part.to_string()).collect();
        bindings[&path].keys().cloned().collect()
    };

    assert_eq!(
        bindings.keys().cloned().collect::<Vec<Vec<String>>>(),
        [
            Vec::<String>::new(),
            vec!["inner".to_string()],
            vec!["inner".to_string(), "deep".to_string()],
        ]
    );
    assert_eq!(names(&[]), ["top".to_string()]);
    assert_eq!(names(&["inner"]), ["nested".to_string()]);
    assert_eq!(names(&["inner", "deep"]), ["deep_nested".to_string()]);
}

#[test]
fn a_same_block_comparison_keeps_a_leading_colon_path_in_edition_2015() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"compare\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/config.rs", ""),
        (
            "src/ticket.rs",
            "fn f(a: u8, b: u8, c: u8) {\n    if a < b && c > ::config::LIMIT {\n    }\n}\n",
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());
    let found: Vec<_> = problems
        .iter()
        .map(|problem| (problem.path.as_str(), problem.rule, problem.key.as_deref()))
        .collect();

    assert_eq!(
        found,
        [("src/ticket.rs", Rule::ModuleImports, Some("ticket:config"),)],
        "same-block comparison"
    );
}

#[test]
fn edition_2015_absolute_alias_cases_decide_the_crate_root_path() {
    let cases = [
        (
            "external target",
            "use ::std as std_alias;\nstd_alias::mem();\n",
            None,
        ),
        (
            "local target",
            "use ::config as cfg;\ncfg::LIMIT;\n",
            Some("ticket:config"),
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";

    for (name, ticket, key) in cases {
        let files = [
            (
                "Cargo.toml",
                "[package]\nname = \"alias\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
            ),
            ("src/config.rs", ""),
            ("src/ticket.rs", ticket),
        ];
        let root = project(&files, table);
        let problems = problems(root.path());

        match key {
            Some(key) => assert_problem(&problems, "src/ticket.rs", Rule::ModuleImports, key, name),
            None => assert!(problems.is_empty(), "{name}: {problems:?}"),
        }
    }
}

#[test]
fn an_unrooted_edition_2015_alias_reaches_the_private_file() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"alias\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/config.rs", "mod hidden;\n"),
        ("src/config/hidden.rs", "pub fn read() {}\n"),
        (
            "src/ticket.rs",
            "use config as cfg;\ncfg::hidden::read();\n",
        ),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/ticket.rs",
        Rule::ModulePrivateFile,
        "ticket:src/config/hidden.rs",
        "unrooted 2015 alias",
    );
}

#[test]
fn a_restricted_glob_resolves_inside_the_declaring_module() {
    let files = [
        (
            "src/config.rs",
            "mod hidden;\npub(self) use self::hidden::*;\npub mod ticket;\n",
        ),
        ("src/config/hidden.rs", "pub mod inner;\n"),
        ("src/config/hidden/inner.rs", "pub fn read() {}\n"),
        ("src/config/ticket.rs", "use super::inner::read;\n"),
    ];
    let table = "[modules.config]\nentry = \"src/config.rs\"\npublic = [\"src/config.rs\"]\n\n[modules.ticket]\nentry = \"src/config/ticket.rs\"\nimports = [\"config\"]\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert_problem(
        &problems,
        "src/config/ticket.rs",
        Rule::ModulePrivateFile,
        "ticket:src/config/hidden/inner.rs",
        "restricted glob in the declaring module",
    );
}

#[test]
fn a_double_reference_generic_is_not_a_leading_colon_path() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"generic\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/bar.rs", "pub fn bar() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    let _ = Foo<&&u8>::bar();\n}\n",
        ),
    ];
    let table =
        "[modules.bar]\nentry = \"src/bar.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert!(
        problems.is_empty(),
        "double reference generic: {problems:?}"
    );
}

#[test]
fn a_type_argument_opener_keeps_a_generic_close_from_a_leading_colon() {
    let files = [
        (
            "Cargo.toml",
            "[package]\nname = \"generic\"\nversion = \"0.1.0\"\nedition = \"2015\"\n",
        ),
        ("src/bar.rs", "pub fn bar() {}\n"),
        (
            "src/ticket.rs",
            "fn f() {\n    let _ = Foo<Item = &&u8>::bar();\n    let _ = Foo<fn() -> &&u8>::bar();\n}\n",
        ),
    ];
    let table =
        "[modules.bar]\nentry = \"src/bar.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\n";
    let root = project(&files, table);

    let problems = problems(root.path());

    assert!(problems.is_empty(), "type argument opener: {problems:?}");
}

#[test]
fn memo_answers_do_not_depend_on_which_use_paths_ran_before_them() {
    let fixed = [
        ticket_graph(),
        lookup_after_self_cut_graph(),
        self_cut_module_graph(),
    ];
    let random: Vec<Graph> = (0..500).map(generated_graph).collect();
    let mut failures = Vec::new();
    let mut failed_seeds = Vec::new();

    for graph in fixed.iter().chain(&random) {
        if let Err(failure) = check_graph(graph) {
            if let Some(seed) = graph.seed {
                failed_seeds.push(seed);
            }

            failures.push(failure);
        }
    }

    let shown = failures.len().min(10);
    let details = failures[..shown].join("\n\n");
    let summary = format!(
        "{} graphs failed ({} random seeds: {:?}); showing {shown}:\n\n{details}",
        failures.len(),
        failed_seeds.len(),
        failed_seeds,
    );

    assert!(failures.is_empty(), "{summary}");
}

#[test]
fn a_memo_hit_does_not_hide_the_depth_limit() {
    with_alias_chain(300, |resolver, fact| {
        let caller = ["ticket".to_string()];

        resolver
            .reached_files(fact, &caller, &alias_path(150), Namespace::Type)
            .expect("the shallow call stays under the depth limit");
        let error = resolver
            .reached_files(fact, &caller, &alias_path(300), Namespace::Type)
            .expect_err("the deep call reports the depth limit");

        assert!(matches!(error, DepthLimit { limit: 256 }));
    });
}

#[test]
fn a_memo_hit_exactly_at_the_depth_limit_does_not_fail() {
    with_alias_chain(300, |resolver, fact| {
        let caller = ["ticket".to_string()];

        resolver
            .reached_files(fact, &caller, &alias_path(128), Namespace::Type)
            .expect("warm the memo");
        resolver
            .reached_files(fact, &caller, &alias_path(255), Namespace::Type)
            .expect("a hit exactly at the depth limit");
        let error = resolver
            .reached_files(fact, &caller, &alias_path(256), Namespace::Type)
            .expect_err("one frame past the depth limit");

        assert!(matches!(error, DepthLimit { limit: 256 }));
    });
}

#[test]
fn a_memo_hit_inside_one_walk_raises_the_depth_limit() {
    let caller = ["fact".to_string()];
    let resolved = ["fact".to_string(), "x".to_string(), "again".to_string()];
    // The fixture adds three frames beyond the link count: x, tail, and again.
    let at_limit = MAX_DEPTH - 3;
    let past_limit = MAX_DEPTH - 2;

    with_deep_alias_chain(at_limit, |resolver, fact| {
        resolver
            .reached_files(fact, &caller, &resolved, Namespace::Type)
            .expect("a memo hit exactly at the depth limit");
    });

    with_deep_alias_chain(past_limit, |resolver, fact| {
        let error = resolver
            .reached_files(fact, &caller, &resolved, Namespace::Type)
            .expect_err("a memo hit one frame past the depth limit");

        assert!(matches!(error, DepthLimit { limit: MAX_DEPTH }));
    });
}

#[test]
fn a_starved_walk_does_not_take_a_deep_memo_hit() {
    let caller = ["fact".to_string()];
    let resolved = ["fact".to_string(), "x".to_string(), "again".to_string()];
    // The chain spends one unit per link plus x and tail, and the terminal lookup spends one
    // more, so this budget runs out at the cheap export below. One unit more lets the walk pass
    // that export, so it reaches the depth limit instead of running out.
    let budget = MAX_DEPTH + 1;
    let tail = "pub use crate::fact::cheap as again;\npub use crate::fact::x as again;\n";
    let fixture = deep_alias_chain_fixture(MAX_DEPTH - 2, tail);
    let resolver = fixture.resolver_with_budget(budget);
    let fact = fixture.module("fact");
    let reached = resolver
        .reached_files(fact, &caller, &resolved, Namespace::Type)
        .expect("a starved walk reports nothing instead of the depth limit");

    assert!(reached.is_empty(), "the starved walk reaches no file");

    let deeper = fixture.resolver_with_budget(budget + 1);
    let error = deeper
        .reached_files(fact, &caller, &resolved, Namespace::Type)
        .expect_err("a walk one unit deeper reports the depth limit");

    assert!(matches!(error, DepthLimit { limit: MAX_DEPTH }));
}

#[test]
fn a_use_reports_the_same_keys_whether_or_not_another_use_reached_the_budget() {
    let fixture = budget_fixture();
    let mut resolved_alone = false;
    let mut starved_alone = false;

    for budget in 1..=80 {
        let alone = fixture.resolver_with_budget(budget);
        let alone_keys = fixture.keys_in_file(&alone, "src/ticket.rs");
        let warmed = fixture.resolver_with_budget(budget);
        fixture.keys_in_file(&warmed, "src/other.rs");
        let warmed_keys = fixture.keys_in_file(&warmed, "src/ticket.rs");

        assert_eq!(alone_keys, warmed_keys, "budget {budget}");
        resolved_alone |= !alone_keys.is_empty();
        starved_alone |= alone_keys.is_empty();
    }

    assert!(resolved_alone, "no swept budget reports the key alone");
    assert!(starved_alone, "no swept budget reports nothing alone");
}

#[test]
fn a_use_reports_its_key_at_the_default_budget() {
    let fixture = budget_fixture();
    let resolver = fixture.resolver();
    let keys = fixture.keys_in_file(&resolver, "src/ticket.rs");
    let expected = vec![(
        "src/ticket.rs".to_string(),
        Some("ticket:src/fact/attention/tail.rs".to_string()),
    )];

    assert_eq!(keys, expected, "the graph resolves when affordable");
}

#[test]
fn a_starved_use_reports_nothing_while_another_use_resolves() {
    let fixture = budget_fixture();
    let mut starved = None;

    for budget in 1..=80 {
        let alone = fixture.resolver_with_budget(budget);
        let alone_keys = fixture.keys_in_file(&alone, "src/ticket.rs");
        let warmed = fixture.resolver_with_budget(budget);
        let warming_keys = fixture.keys_in_file(&warmed, "src/other.rs");

        if alone_keys.is_empty() && !warming_keys.is_empty() {
            starved = Some(budget);
            break;
        }
    }

    let budget = starved.expect("a budget starves one use while the other resolves");
    let alone = fixture.resolver_with_budget(budget);
    let ticket_keys = fixture.keys_in_file(&alone, "src/ticket.rs");
    let warmed = fixture.resolver_with_budget(budget);
    let warming_keys = fixture.keys_in_file(&warmed, "src/other.rs");
    let expected = vec![(
        "src/other.rs".to_string(),
        Some("other:src/fact/attention/tail.rs".to_string()),
    )];

    assert_eq!(ticket_keys, Vec::new(), "budget {budget}");
    assert_eq!(warming_keys, expected, "budget {budget}");
}

const HUB_KEY: &str = "ticket:src/fact/hub/middle/actual/x.rs";
// Each glob line is three lookup calls, and the fixture's calls in total exceed LOOKUP_BUDGET.
// The memo answers the repeats, so the walk only exhausts when it charges every call.
const OVER_BUDGET_GLOBS: usize = LOOKUP_BUDGET / 3 + 1;

#[test]
fn a_graph_over_the_lookup_budget_reports_the_same_private_file_key() {
    let small = hub_glob_fixture(3);
    let small_resolver = small.resolver();
    let small_keys = small.keys_in_file(&small_resolver, "src/ticket.rs");
    let large = hub_glob_fixture(OVER_BUDGET_GLOBS);
    let large_resolver = large.resolver();
    let large_keys = large.keys_in_file(&large_resolver, "src/ticket.rs");
    let expected = vec![("src/ticket.rs".to_string(), Some(HUB_KEY.to_string()))];

    assert_eq!(small_keys, expected, "the smaller graph");
    assert_eq!(large_keys, expected, "the graph over the budget");
}

#[test]
fn the_lookup_budget_still_starves_a_graph_of_the_same_shape() {
    let fixture = hub_glob_fixture(OVER_BUDGET_GLOBS);
    let starved = fixture.resolver_with_budget(4);
    let keys = fixture.keys_in_file(&starved, "src/ticket.rs");

    assert_eq!(keys, Vec::new(), "budget 4");
}

fn hub_glob_fixture(globs: usize) -> Fixture {
    let mut hub_entry = "pub mod middle;\n".to_string();

    for _ in 0..globs {
        hub_entry.push_str("pub use self::middle::actual::*;\n");
    }

    let extra_files = [
        ("src/fact/hub.rs", hub_entry.as_str()),
        ("src/fact/hub/middle.rs", "pub use super::*;\n"),
        ("src/fact/hub/middle/actual.rs", "pub mod x;\n"),
        ("src/fact/hub/middle/actual/x.rs", "pub fn helper() {}\n"),
        ("src/ticket.rs", "use crate::fact::hub::middle::x;\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";

    fixture("pub mod hub;\n", &extra_files, table)
}

fn alias_path(link: usize) -> [String; 3] {
    ["fact".to_string(), format!("a{link}"), "helper".to_string()]
}

fn with_alias_chain<F>(links: usize, check: F)
where
    F: FnOnce(&Resolver, &Module),
{
    let extra_files = [
        ("src/fact/attention.rs", "pub fn helper() {}\n"),
        ("src/ticket.rs", ""),
    ];
    let fixture = fixture(&deep_alias_chain(links), &extra_files, ALIAS_CHAIN_TABLE);
    let resolver = fixture.resolver();

    check(&resolver, fixture.module("fact"));
}

fn with_deep_alias_chain<F>(links: usize, check: F)
where
    F: FnOnce(&Resolver, &Module),
{
    let tail = "pub use crate::fact::x as again;\npub fn helper() {}\n";
    let fixture = deep_alias_chain_fixture(links, tail);
    let resolver = fixture.resolver();

    check(&resolver, fixture.module("fact"));
}

fn deep_alias_chain_fixture(links: usize, tail: &str) -> Fixture {
    let mut fact_entry = "pub mod tail;\n".to_string();
    fact_entry.push_str(&format!("pub use self::tail as c{links};\n"));

    for link in (1..links).rev() {
        fact_entry.push_str(&format!("pub use self::c{} as c{link};\n", link + 1));
    }

    fact_entry.push_str("pub use self::c1 as x;\n");

    let extra_files = [
        ("src/fact/tail.rs", tail),
        ("src/ticket.rs", "use crate::fact::x::again;\n"),
    ];

    fixture(&fact_entry, &extra_files, ALIAS_CHAIN_TABLE)
}

fn budget_fixture() -> Fixture {
    let mut fact_entry = "pub mod attention;\n".to_string();
    let mut attention_entry = "pub mod tail;\n".to_string();

    for link in 1..=24 {
        let source = if link == 1 {
            "attention".to_string()
        } else {
            format!("a{}", link - 1)
        };
        fact_entry.push_str(&format!("pub use {source} as a{link};\n"));
    }

    for link in 1..=24 {
        let source = if link == 1 {
            "self::tail".to_string()
        } else {
            format!("self::b{}", link - 1)
        };
        attention_entry.push_str(&format!("pub use {source} as b{link};\n"));
    }

    let extra_files = [
        ("src/fact/attention.rs", attention_entry.as_str()),
        ("src/fact/attention/tail.rs", "pub fn helper() {}\n"),
        ("src/other.rs", "use crate::fact::attention::b24;\n"),
        ("src/ticket.rs", "use crate::fact::a24::b24;\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\npublic = [\"src/fact/attention.rs\"]\n\n[modules.other]\nentry = \"src/other.rs\"\nimports = [\"fact\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";

    fixture(&fact_entry, &extra_files, table)
}

struct Fixture {
    _root: TempDir,
    tree: Tree,
    modules: Vec<Module>,
    sources: Vec<(usize, String)>,
}

impl Fixture {
    fn resolver(&self) -> Resolver<'_> {
        Resolver::new(&self.tree, &self.modules, &self.borrowed_sources())
    }

    fn resolver_with_budget(&self, budget: usize) -> Resolver<'_> {
        self.resolver().with_lookup_budget(budget)
    }

    fn module(&self, name: &str) -> &Module {
        self.modules
            .iter()
            .find(|module| module.name == name)
            .expect("the module row")
    }

    fn keys_in_file(&self, resolver: &Resolver, path: &str) -> Vec<(String, Option<String>)> {
        keys_in_file(resolver, &self.modules, &self.borrowed_sources(), path)
    }

    fn borrowed_sources(&self) -> Vec<(&SourceFile, String)> {
        self.sources
            .iter()
            .map(|(index, source)| (&self.tree.files[*index], source.clone()))
            .collect()
    }
}

fn fixture(fact_entry: &str, extra_files: &[(&str, &str)], table: &str) -> Fixture {
    let mut files: Vec<(&str, &str)> = vec![("src/fact.rs", fact_entry)];
    files.extend_from_slice(extra_files);
    let root = project(&files, table);
    let Installation::Valid(selection) = config::read(
        root.path(),
        layer::catalog(),
        &config::FileRead::filesystem(),
    ) else {
        panic!("expected a valid installation");
    };
    let (modules, _) = read_modules(root.path(), &selection.modules).expect("read the modules");
    let src_folders = modules
        .iter()
        .map(|module| module.src_folder.clone())
        .collect();
    let tree = source_files::walk(root.path(), Language::Rust).expect("walk the project");
    let sources = read_sources(&tree, &modules, &src_folders)
        .expect("read the sources")
        .into_iter()
        .map(|(file, source)| {
            let index = tree
                .files
                .iter()
                .position(|candidate| candidate.path == file.path)
                .expect("the source file comes from the tree");

            (index, source)
        })
        .collect();

    Fixture {
        _root: root,
        tree,
        modules,
        sources,
    }
}

struct Graph {
    name: String,
    seed: Option<u64>,
    files: Vec<(String, String)>,
    table: String,
    use_files: Vec<String>,
}

impl Graph {
    fn sources(&self) -> String {
        let mut text = String::new();

        for (path, source) in &self.files {
            text.push_str(&format!("--- {path}\n{source}"));
        }

        text.push_str(&format!("--- stomme.toml rows\n{}\n", self.table));

        text
    }
}

fn check_graph(graph: &Graph) -> Result<(), String> {
    let files: Vec<(&str, &str)> = graph
        .files
        .iter()
        .map(|(path, source)| (path.as_str(), source.as_str()))
        .collect();
    let root = project(&files, &graph.table);
    let Installation::Valid(selection) = config::read(
        root.path(),
        layer::catalog(),
        &config::FileRead::filesystem(),
    ) else {
        return Err(format!("{}: expected a valid installation", graph.name));
    };
    let (modules, _) = read_modules(root.path(), &selection.modules)
        .unwrap_or_else(|error| panic!("{}: {error}", graph.name));
    let src_folders = modules
        .iter()
        .map(|module| module.src_folder.clone())
        .collect();
    let tree = source_files::walk(root.path(), Language::Rust).expect("walk the project");
    let sources = read_sources(&tree, &modules, &src_folders).expect("read the sources");
    let alone = keys_per_file(&graph.use_files, |path| {
        let resolver = Resolver::new(&tree, &modules, &sources);
        keys_in_file(&resolver, &modules, &sources, path)
    });
    let shared = Resolver::new(&tree, &modules, &sources);
    let forward = keys_per_file(&graph.use_files, |path| {
        keys_in_file(&shared, &modules, &sources, path)
    });
    let shared = Resolver::new(&tree, &modules, &sources);
    let reverse = keys_per_file(graph.use_files.iter().rev(), |path| {
        keys_in_file(&shared, &modules, &sources, path)
    });

    for path in &graph.use_files {
        let expected = &alone[path];
        let forward_found = &forward[path];
        let reverse_found = &reverse[path];
        let forward_differs = expected != forward_found;
        let reverse_differs = expected != reverse_found;

        if forward_differs || reverse_differs {
            let runs = match (forward_differs, reverse_differs) {
                (true, true) => "forward and reverse",
                (true, false) => "forward",
                (false, true) => "reverse",
                (false, false) => unreachable!("a differing run exists"),
            };
            let seed = graph
                .seed
                .map_or("fixed".to_string(), |seed| seed.to_string());

            return Err(format!(
                "{} (seed {seed}): {path}: the {runs} run differs from alone\n  alone: {expected:?}\n  forward: {forward_found:?}\n  reverse: {reverse_found:?}\n{}",
                graph.name,
                graph.sources(),
            ));
        }
    }

    Ok(())
}

fn keys_per_file<'a, F>(
    paths: impl IntoIterator<Item = &'a String>,
    mut keys: F,
) -> std::collections::BTreeMap<String, Vec<(String, Option<String>)>>
where
    F: FnMut(&str) -> Vec<(String, Option<String>)>,
{
    paths
        .into_iter()
        .map(|path| (path.clone(), keys(path)))
        .collect()
}

fn keys_in_file(
    resolver: &Resolver,
    modules: &[Module],
    sources: &[(&SourceFile, String)],
    path: &str,
) -> Vec<(String, Option<String>)> {
    let (file, source) = sources
        .iter()
        .find(|(file, _)| file.path == path)
        .unwrap_or_else(|| panic!("{path} is a source file"));
    let owner = owner_module(modules, path).unwrap_or_else(|| panic!("{path} has an owner module"));

    check_file(resolver, owner, file, source, false)
        .expect("check the use file")
        .into_iter()
        .filter(|problem| problem.rule == Rule::ModulePrivateFile)
        .map(|problem| (problem.path, problem.key))
        .collect()
}

fn ticket_graph() -> Graph {
    let files = [
        ("src/fact.rs", "pub use c::x as x;\npub use c::*;\n"),
        ("src/fact/b.rs", "pub use super::*;\npub mod x;\n"),
        ("src/fact/c.rs", "pub use super::*;\npub use super::b::*;\n"),
        ("src/fact/d.rs", "pub use super::b::x as y;\n"),
        ("src/fact/b/x.rs", "pub fn helper() {}\n"),
        ("src/app.rs", ""),
        ("src/app/u1.rs", "use crate::fact::x;\n"),
        ("src/app/u2.rs", "use crate::fact::b::x;\n"),
        ("src/app/u3.rs", "use crate::fact::c::x;\n"),
        ("src/app/u4.rs", "use crate::fact::d::x;\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.app]\nentry = \"src/app.rs\"\nimports = [\"fact\"]\n";

    Graph {
        name: "ticket graph".to_string(),
        seed: None,
        files: to_owned_files(&files),
        table: table.to_string(),
        use_files: vec![
            "src/app/u1.rs".to_string(),
            "src/app/u2.rs".to_string(),
            "src/app/u3.rs".to_string(),
            "src/app/u4.rs".to_string(),
        ],
    }
}

fn lookup_after_self_cut_graph() -> Graph {
    let files = [
        ("src/fact.rs", "pub mod x;\n"),
        ("src/fact/b.rs", "pub use super::c::*;\n"),
        (
            "src/fact/c.rs",
            "pub use super::*;\npub use super::b::x as x;\n",
        ),
        ("src/fact/d.rs", "pub use super::b::x as x;\n"),
        ("src/fact/x.rs", "pub fn helper() {}\n"),
        ("src/other.rs", "use crate::fact::d::x;\n"),
        ("src/ticket.rs", "use crate::fact::b::x;\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.other]\nentry = \"src/other.rs\"\nimports = [\"fact\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";

    Graph {
        name: "lookup after a self-cut lookup".to_string(),
        seed: None,
        files: to_owned_files(&files),
        table: table.to_string(),
        use_files: vec!["src/other.rs".to_string(), "src/ticket.rs".to_string()],
    }
}

fn self_cut_module_graph() -> Graph {
    let files = [
        (
            "src/fact.rs",
            "pub use b::*;\npub use c::*;\npub use c::x as x;\n",
        ),
        ("src/fact/b.rs", "pub use super::*;\n"),
        ("src/fact/c.rs", "pub use super::b::*;\n"),
        ("src/fact/x.rs", "pub fn helper() {}\n"),
        ("src/other.rs", "use crate::fact::x;\n"),
        ("src/ticket.rs", "use crate::fact::b::x;\n"),
    ];
    let table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.other]\nentry = \"src/other.rs\"\nimports = [\"fact\"]\n\n[modules.ticket]\nentry = \"src/ticket.rs\"\nimports = [\"fact\"]\n";

    Graph {
        name: "a self-cut that returned a module".to_string(),
        seed: None,
        files: to_owned_files(&files),
        table: table.to_string(),
        use_files: vec!["src/other.rs".to_string(), "src/ticket.rs".to_string()],
    }
}

fn to_owned_files(files: &[(&str, &str)]) -> Vec<(String, String)> {
    files
        .iter()
        .map(|(path, source)| (path.to_string(), source.to_string()))
        .collect()
}

const CHILD_NAMES: [&str; 4] = ["b", "c", "d", "e"];

fn generated_graph(seed: u64) -> Graph {
    let mut random = fastrand::Rng::with_seed(seed);
    let mut names = CHILD_NAMES;

    random.shuffle(&mut names);

    let child_count = random.usize(2..=4);
    let children = names[..child_count].to_vec();
    let mut files = Vec::new();
    let mut leaves = std::collections::BTreeSet::new();

    for (index, name) in std::iter::once("fact")
        .chain(children.iter().copied())
        .enumerate()
    {
        let is_entry = index == 0;
        let path = if is_entry {
            "src/fact.rs".to_string()
        } else {
            format!("src/fact/{name}.rs")
        };
        let source = generated_source(&mut random, name, &children, is_entry, &mut leaves);

        files.push((path, source));
    }

    for leaf in leaves {
        files.push((leaf, "pub fn helper() {}\n".to_string()));
    }

    let mut table = "[modules.fact]\nentry = \"src/fact.rs\"\n\n[modules.app]\nentry = \"src/app.rs\"\nimports = [\"fact\"]\n".to_string();

    if random.usize(0..5) == 0 {
        let deeper = random.choice(&children).expect("a child name");

        table.push_str(&format!(
            "\n[modules.\"fact.{deeper}\"]\nentry = \"src/fact/{deeper}.rs\"\n"
        ));
    }

    files.push(("src/app.rs".to_string(), String::new()));

    let generated = generated_use_files(&mut random, &children);
    let use_files: Vec<String> = generated.iter().map(|(path, _)| path.clone()).collect();

    files.extend(generated);

    Graph {
        name: format!("generated graph {seed}"),
        seed: Some(seed),
        files,
        table,
        use_files,
    }
}

fn generated_source(
    random: &mut fastrand::Rng,
    name: &str,
    children: &[&str],
    is_entry: bool,
    leaves: &mut std::collections::BTreeSet<String>,
) -> String {
    let count = random.usize(1..=4);
    let mut lines: Vec<String> = Vec::new();
    let mut attempts = 0;

    while lines.len() < count && attempts < 20 {
        attempts += 1;

        let line = generated_line(random, name, children, is_entry);

        if line.declares_x {
            let leaf = if is_entry {
                "src/fact/x.rs".to_string()
            } else {
                format!("src/fact/{name}/x.rs")
            };

            leaves.insert(leaf);
        }

        if !lines.contains(&line.text) {
            lines.push(line.text);
        }
    }

    let mut source = String::new();

    for line in lines {
        source.push_str(&line);
        source.push('\n');
    }

    source
}

struct GeneratedLine {
    text: String,
    declares_x: bool,
}

fn generated_line(
    random: &mut fastrand::Rng,
    name: &str,
    children: &[&str],
    is_entry: bool,
) -> GeneratedLine {
    let mut choices: Vec<(u32, String)> = Vec::new();

    if is_entry {
        for child in children {
            choices.push((18, format!("pub use {child}::*;")));
            choices.push((12, format!("mod {child};")));
            choices.push((20, format!("pub use {child}::x as x;")));
            choices.push((16, format!("pub use {child}::x as y;")));
            choices.push((6, format!("pub use self::{child}::x as x;")));
            choices.push((4, format!("pub(crate) use {child}::*;")));
        }

        choices.push((8, "pub use super::*;".to_string()));
    } else {
        choices.push((30, "pub use super::*;".to_string()));
        choices.push((20, "pub use super::x as x;".to_string()));
        choices.push((16, "pub use super::x as y;".to_string()));

        for sibling in children.iter().filter(|sibling| **sibling != name) {
            choices.push((24, format!("pub use super::{sibling}::*;")));
            choices.push((20, format!("pub use super::{sibling}::x as x;")));
            choices.push((16, format!("pub use super::{sibling}::x as y;")));
            choices.push((4, format!("pub(crate) use super::{sibling}::*;")));
        }
    }

    choices.push((8, "pub mod x;".to_string()));
    choices.push((8, "pub fn x() {}".to_string()));

    let text = weighted_choice(random, &choices);
    let declares_x = text == "pub mod x;";

    GeneratedLine { text, declares_x }
}

fn weighted_choice(random: &mut fastrand::Rng, choices: &[(u32, String)]) -> String {
    let total: u32 = choices.iter().map(|(weight, _)| weight).sum();
    let mut pick = random.u32(0..total);

    for (weight, text) in choices {
        if pick < *weight {
            return text.clone();
        }

        pick -= weight;
    }

    unreachable!("a weighted choice has a positive total")
}

fn generated_use_files(random: &mut fastrand::Rng, children: &[&str]) -> Vec<(String, String)> {
    let count = random.usize(2..=5);
    let mut files = Vec::new();
    let mut used = std::collections::BTreeSet::new();
    let mut attempts = 0;

    while files.len() < count && attempts < 40 {
        attempts += 1;

        let child = *random.choice(children).expect("a child name");
        let shape = random.usize(0..4);
        let path = match shape {
            0 => format!("crate::fact::{child}::x"),
            1 => format!("crate::fact::{child}::x::helper"),
            2 => format!("crate::fact::{child}::y"),
            _ => "crate::fact::x".to_string(),
        };

        if !used.insert(path.clone()) {
            continue;
        }

        let value_call = shape == 0 && random.usize(0..5) == 0;
        let source = if value_call {
            format!("fn call() {{\n    {path}();\n}}\n")
        } else {
            format!("use {path};\n")
        };
        let file_path = format!("src/app/u{}.rs", files.len() + 1);

        files.push((file_path, source));
    }

    files
}

#[test]
fn memo_hit_is_rejected_while_its_touched_pair_is_open() {
    let module = walk_module();
    let mut walk = Walk::new(&module, 10);
    let place = walk_place();
    let pair = (place.path.clone(), "attention".to_string());
    let key = (
        place,
        "attention".to_string(),
        Visibility::All,
        Namespace::Type,
    );
    let meanings = BTreeSet::from([Meaning::Item]);
    let facts = LookupFacts {
        touched: BTreeSet::from([pair.clone()]),
        height: 1,
    };

    let open = walk.enter(pair);
    walk.remember(key.clone(), meanings.clone(), facts);

    assert_eq!(walk.remembered(&key), None);

    walk.leave(open, false);

    assert_eq!(walk.remembered(&key), Some(meanings));
}

#[test]
fn memo_hit_raises_the_enclosing_lookup_height() {
    let module = walk_module();
    let mut walk = Walk::new(&module, 10);
    let place = walk_place();
    let outer = walk.enter((place.path.clone(), "outer".to_string()));
    let inner = walk.enter((place.path.clone(), "inner".to_string()));
    let key = (place, "inner".to_string(), Visibility::All, Namespace::Type);
    let meanings = BTreeSet::from([Meaning::Item]);
    let facts = LookupFacts {
        touched: BTreeSet::new(),
        height: 3,
    };

    walk.remember(key.clone(), meanings.clone(), facts);

    assert_eq!(walk.remembered(&key), Some(meanings));

    let inner_facts = walk
        .leave(inner, false)
        .expect("an inner lookup without a cut is cacheable");
    let outer_facts = walk
        .leave(outer, false)
        .expect("an outer lookup without a cut is cacheable");

    assert_eq!(inner_facts.height, 4);
    assert_eq!(outer_facts.height, 5);
}

fn walk_module() -> Module {
    Module {
        name: "fact".to_string(),
        entry: "src/fact.rs".to_string(),
        path: vec!["fact".to_string()],
        src_folder: "src".to_string(),
        owner_folder: "src".to_string(),
        public: BTreeSet::new(),
        imports: BTreeSet::new(),
        edition: Edition::Other,
    }
}

fn walk_place() -> Place {
    Place {
        path: vec!["fact".to_string()],
        folder: "src".to_string(),
        file: None,
    }
}
