use heron_lib::digest::{build_digest, DigestKind};
use heron_lib::jira::JiraIssue;
use heron_lib::store::{LinkRow, Store, TaskFilter};
use std::collections::BTreeMap;

fn issue(key: &str, updated: &str) -> JiraIssue {
    JiraIssue {
        key: key.into(),
        summary: format!("Задача {key}"),
        status: "In Progress".into(),
        status_category: "progress".into(),
        description: String::new(),
        updated: updated.into(),
        assignee: Some("Александр Рыбаков".into()),
        reporter: None,
        epic_key: None,
        epic_summary: None,
        fields: BTreeMap::new(),
        field_names: BTreeMap::new(),
        comments: Vec::new(),
    }
}

fn seeded() -> Store {
    let store = Store::open_in_memory().unwrap();
    store.upsert_task("abc", &issue("ABC-1", "2026-12-05T09:00:00.000+0300"), true).unwrap();
    store.upsert_task("abc", &issue("ABC-2", "2026-11-28T09:00:00.000+0300"), true).unwrap();
    store
        .replace_links("abc:ABC-1", &[LinkRow { kind: "mr".into(), reference: "!220 develop".into(), title: Some("opened".into()), updated_at: None }])
        .unwrap();
    store
}

#[test]
fn digest_reports_mr_and_stale_before_status() {
    let store = seeded();
    let items = build_digest(&store, TaskFilter::default(), "2026-12-05T10:00:00").unwrap();
    assert_eq!(items[0].kind, DigestKind::MrOpened);
    assert!(items.iter().any(|i| i.kind == DigestKind::Stale));
    assert!(items.len() <= 5);
}

#[test]
fn empty_store_yields_no_items() {
    let store = Store::open_in_memory().unwrap();
    assert!(build_digest(&store, TaskFilter::default(), "2026-12-05T10:00:00").unwrap().is_empty());
}

#[test]
fn stale_threshold_is_five_days() {
    let store = Store::open_in_memory().unwrap();
    store.upsert_task("abc", &issue("ABC-3", "2026-12-01T10:00:00.000+0300"), true).unwrap(); // 4 дня
    let items = build_digest(&store, TaskFilter::default(), "2026-12-05T10:00:00").unwrap();
    assert!(!items.iter().any(|i| i.key == "ABC-3" && i.kind == DigestKind::Stale));
}
