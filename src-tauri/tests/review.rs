use heron_lib::jira::JiraIssue;
use heron_lib::store::{LinkRow, Store};
use std::collections::BTreeMap;

fn issue(key: &str, mine: bool) -> JiraIssue {
    JiraIssue {
        key: key.into(),
        project_key: key.split('-').next().unwrap_or_default().to_string(),
        summary: key.into(),
        status: "In Progress".into(),
        status_category: "progress".into(),
        issue_type: None,
        description: String::new(),
        description_blocks: Vec::new(),
        updated: "2026-12-05T10:00:00.000+0300".into(),
        assignee: None,
        reporter: None,
        epic_key: None,
        epic_summary: None,
        epic_color: None,
        fields: BTreeMap::new(),
        field_names: BTreeMap::new(),
        comments: Vec::new(),
    }
}

#[test]
fn review_lists_only_foreign_tasks_with_mr() {
    let store = Store::open_in_memory().unwrap();
    store.upsert_task("abc", &issue("ABC-455", false), false).unwrap();
    store.upsert_task("abc", &issue("ABC-456", false), false).unwrap();
    store.upsert_task("abc", &issue("ABC-457", true), true).unwrap();
    store
        .replace_links("abc:ABC-455", &[LinkRow { kind: "mr".into(), reference: "!218 develop".into(), title: None, updated_at: None, repository: None, insertions: None, deletions: None }])
        .unwrap();
    store
        .replace_links("abc:ABC-457", &[LinkRow { kind: "mr".into(), reference: "!219 develop".into(), title: None, updated_at: None, repository: None, insertions: None, deletions: None }])
        .unwrap();
    let rows = store.review_tasks().unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].key, "ABC-455");
    assert_eq!(rows[0].mr_num.as_deref(), Some("!218"));
}
