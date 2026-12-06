use heron_lib::digest::{build_digest, DigestKind};
use heron_lib::jira::JiraIssue;
use heron_lib::store::{LinkRow, Store, TaskFilter};
use std::collections::BTreeMap;

fn issue(key: &str, updated: &str, due: Option<&str>) -> JiraIssue {
    let mut fields = BTreeMap::new();
    if let Some(d) = due {
        fields.insert("duedate".to_string(), d.to_string());
    }
    JiraIssue {
        key: key.into(),
        project_key: key.split('-').next().unwrap_or_default().to_string(),
        summary: format!("Задача {key}"),
        status: "In Progress".into(),
        status_category: "progress".into(),
        issue_type: None,
        description: String::new(),
        description_blocks: Vec::new(),
        updated: updated.into(),
        assignee: Some("Александр Рыбаков".into()),
        reporter: None,
        epic_key: None,
        epic_summary: None,
        epic_color: None,
        fields,
        field_names: BTreeMap::new(),
        comments: Vec::new(),
    }
}

#[test]
fn overdue_goes_first() {
    let store = Store::open_in_memory().unwrap();
    store
        .upsert_task("abc", &issue("ABC-1", "2026-12-05T09:00:00.000+0300", Some("2026-12-01")), true)
        .unwrap();
    store
        .upsert_task("abc", &issue("ABC-2", "2026-12-05T09:00:00.000+0300", Some("2027-01-20")), true)
        .unwrap();
    let items = build_digest(&store, TaskFilter::default(), "2026-12-05T10:00:00").unwrap();
    assert_eq!(items[0].kind, DigestKind::DueOverdue);
    assert_eq!(items[0].key, "ABC-1");
    assert_eq!(items[0].text, "просрочен на 4 дн.");
    // далёкий срок не попадает в «сроки»
    assert!(!items
        .iter()
        .any(|i| i.key == "ABC-2" && matches!(i.kind, DigestKind::DueSoon | DigestKind::DueOverdue)));
}

#[test]
fn due_within_three_days_is_reported() {
    let store = Store::open_in_memory().unwrap();
    store
        .upsert_task("abc", &issue("ABC-3", "2026-12-05T09:00:00.000+0300", Some("2026-12-05")), true)
        .unwrap();
    store
        .upsert_task("abc", &issue("ABC-4", "2026-12-05T09:00:00.000+0300", Some("2026-12-07")), true)
        .unwrap();
    store
        .upsert_task("abc", &issue("ABC-5", "2026-12-05T09:00:00.000+0300", Some("2026-12-20")), true)
        .unwrap();
    let items = build_digest(&store, TaskFilter::default(), "2026-12-05T10:00:00").unwrap();
    let text = |key: &str| {
        items
            .iter()
            .find(|i| i.key == key && matches!(i.kind, DigestKind::DueSoon | DigestKind::DueOverdue))
            .map(|i| i.text.clone())
    };
    assert_eq!(text("ABC-3").as_deref(), Some("срок сегодня"));
    assert_eq!(text("ABC-4").as_deref(), Some("срок через 2 дн."));
    assert_eq!(text("ABC-5"), None);
}

#[test]
fn done_tasks_with_overdue_dates_are_skipped() {
    let store = Store::open_in_memory().unwrap();
    let mut task = issue("ABC-6", "2026-12-05T09:00:00.000+0300", Some("2026-11-01"));
    task.status = "Done".into();
    task.status_category = "done".into();
    store.upsert_task("abc", &task, true).unwrap();
    let items = build_digest(&store, TaskFilter::default(), "2026-12-05T10:00:00").unwrap();
    assert!(items.is_empty());
}

#[test]
fn mr_waits_after_due_items() {
    let store = Store::open_in_memory().unwrap();
    store
        .upsert_task("abc", &issue("ABC-7", "2026-12-05T09:00:00.000+0300", Some("2026-12-02")), true)
        .unwrap();
    store
        .upsert_task("abc", &issue("ABC-8", "2026-12-05T09:00:00.000+0300", None), true)
        .unwrap();
    store
        .replace_links(
            "abc:ABC-8",
            &[LinkRow {
                kind: "mr".into(),
                reference: "!220 develop".into(),
                title: Some("opened".into()),
                updated_at: None,
                repository: None,
                insertions: None,
                deletions: None,
            }],
        )
        .unwrap();
    let items = build_digest(&store, TaskFilter::default(), "2026-12-05T10:00:00").unwrap();
    assert_eq!(items[0].kind, DigestKind::DueOverdue);
    assert!(items.iter().any(|i| i.kind == DigestKind::MrOpened));
    assert!(items.len() <= 5);
}

#[test]
fn empty_store_yields_no_items() {
    let store = Store::open_in_memory().unwrap();
    assert!(build_digest(&store, TaskFilter::default(), "2026-12-05T10:00:00").unwrap().is_empty());
}
