use super::*;

#[test]
fn release_workflow_starts_only_on_v_tags() {
    let directory = crate::workspace_root().join(".github/workflows");

    assert_eq!(release_tag_problems(&directory), Vec::<String>::new());
}

#[test]
fn release_tag_guard_reads_a_yaml_workflow() {
    let directory = release_workflows(&[("extra.yaml", "on: push\n")]);
    let problems = release_tag_problems(directory.path());

    assert_eq!(
        problems,
        [format!(
            "extra.yaml can start on a tag push matching '{ANY_TAG}'"
        )]
    );
}

#[test]
fn release_tag_guard_reports_a_leftover_release_workflow() {
    let directory = release_workflows(&[("release.yml", "on:\n  pull_request:\n")]);
    let problems = release_tag_problems(directory.path());

    assert_eq!(
        problems,
        ["release.yml still exists; the Release workflow is v-release.yml"]
    );
}

#[test]
fn tag_push_patterns_reads_each_trigger_form() {
    let cases: [(&str, &str, Vec<&str>); 20] = [
        (
            "a block list",
            "on:\n  push:\n    tags:\n      - 'v1.0.0'\n",
            vec!["v1.0.0"],
        ),
        (
            "a block list at the key's indentation",
            "on:\n  push:\n    tags:\n    - 'v1.0.0'\n",
            vec!["v1.0.0"],
        ),
        (
            "an inline list",
            "on:\n  push:\n    tags: ['v1.0.0', \"v2.0.0\"]\n",
            vec!["v1.0.0", "v2.0.0"],
        ),
        (
            "a single tag value",
            "on:\n  push:\n    tags: v1.0.0\n",
            vec!["v1.0.0"],
        ),
        ("a single-line push", "on: push\n", vec![ANY_TAG]),
        (
            "a commented single-line push",
            "on: push # why\n",
            vec![ANY_TAG],
        ),
        ("a quoted single-line push", "on: 'push'\n", vec![ANY_TAG]),
        (
            "a flow list of events with a push",
            "on: [push, pull_request]\n",
            vec![ANY_TAG],
        ),
        (
            "a flow list of events without a push",
            "on: [pull_request]\n",
            Vec::new(),
        ),
        (
            "a scalar event that is not a push",
            "on: workflow_dispatch\n",
            Vec::new(),
        ),
        ("a push without a filter", "on:\n  push:\n", vec![ANY_TAG]),
        (
            "blank lines and comments",
            "on:\n\n  # why\n  push:\n    # why\n    tags:\n\n      - 'v1.0.0' # why\n",
            vec!["v1.0.0"],
        ),
        ("another event", "on:\n  pull_request:\n", Vec::new()),
        (
            "a branch filter",
            "on:\n  push:\n    branches: [main]\n",
            Vec::new(),
        ),
        (
            "a deeper branch filter",
            "on:\n  push:\n      branches: [main]\n",
            Vec::new(),
        ),
        (
            "a branch exclusion without a tag filter",
            "on:\n  push:\n    branches-ignore: [main]\n",
            Vec::new(),
        ),
        (
            "a path filter alone",
            "on:\n  push:\n    paths: ['src/**']\n",
            vec![ANY_TAG],
        ),
        (
            "a tag exclusion",
            "on:\n  push:\n    tags-ignore: ['v*']\n",
            vec![ANY_TAG],
        ),
        (
            "a deeper tag list",
            "on:\n  push:\n      tags:\n          - 'v1.0.0'\n",
            vec!["v1.0.0"],
        ),
        (
            "a flow mapping of filters",
            "on:\n  push: {tags: ['v1.0.0', 'v2.0.0']}\n",
            vec!["v1.0.0", "v2.0.0"],
        ),
    ];

    for (name, workflow, expected) in cases {
        let patterns = tag_push_patterns(workflow).expect("the guard reads the trigger form");
        let actual: Vec<&str> = patterns.iter().map(String::as_str).collect();

        assert_eq!(actual, expected, "{name}");
    }
}

#[test]
fn tag_push_patterns_reports_a_trigger_it_cannot_read() {
    let cases = [
        (
            "a flow mapping of events",
            "on: {push: {tags: ['v1.0.0']}}\n",
            TriggerError::Unreadable("on: {push: {tags: ['v1.0.0']}}".to_string()),
        ),
        (
            "an event block sequence",
            "on:\n  - push\n",
            TriggerError::Unreadable("- push".to_string()),
        ),
        (
            "a nested filter mapping",
            "on:\n  push:\n    tags:\n      v1: x\n",
            TriggerError::Unreadable("v1: x".to_string()),
        ),
        (
            "an unknown push filter",
            "on:\n  push:\n    labels: [x]\n",
            TriggerError::Unreadable("labels: [x]".to_string()),
        ),
        (
            "a malformed tag list",
            "on:\n  push:\n    tags: ['v1.0.0'\n",
            TriggerError::Unreadable("tags: ['v1.0.0'".to_string()),
        ),
        ("no trigger", "name: Release\n", TriggerError::NoTrigger),
    ];

    for (name, workflow, expected) in cases {
        let scan = tag_push_patterns(workflow);

        assert_eq!(scan, Err(expected), "{name}");
    }
}
