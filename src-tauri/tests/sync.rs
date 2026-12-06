use heron_lib::jira::JiraIssue;
use heron_lib::store::{Store, TaskFilter};
use heron_lib::sync::{Job, sync_many};
use std::collections::BTreeMap;

fn issue(key: &str) -> JiraIssue {
    JiraIssue {
        key: key.into(),
        project_key: key.split('-').next().unwrap_or_default().to_string(),
        summary: format!("Задача {key}"),
        status: "To Do".into(),
        status_category: "todo".into(),
        issue_type: None,
        issue_type: None,
        description: String::new(),
        description_blocks: Vec::new(),
        updated: "2026-12-05T10:00:00.000+0300".into(),
        assignee: Some("Александр Рыбаков".into()),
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
fn one_failing_project_does_not_stop_the_others() {
    let store = Store::open_in_memory().unwrap();
    let jobs = vec![
        Job {
            project_id: "abc".into(),
            me: "Александр Рыбаков".into(),
            result: Err("Jira ответила 401".to_string()),
        },
        Job {
            project_id: "proj".into(),
            me: "Александр Рыбаков".into(),
            result: Ok(vec![issue("PROJ-1")]),
        },
    ];
    let reports = sync_many(&store, jobs);
    assert_eq!(reports.len(), 2);
    assert!(reports[0].error.is_some());
    assert!(reports[1].error.is_none());
    assert_eq!(store.list_tasks(TaskFilter::default()).unwrap().len(), 1);
}
