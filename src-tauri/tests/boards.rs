use heron_lib::jira::JiraIssue;
use heron_lib::settings::{effective_boards, AuthMode, ProjectConfig};
use heron_lib::store::{Store, TaskFilter};
use std::collections::BTreeMap;

fn project(boards: usize) -> ProjectConfig {
    ProjectConfig {
        id: "abc".into(),
        name: "ABC".into(),
        base_url: "https://abc.atlassian.net".into(),
        auth: AuthMode::Cloud,
        email: Some("me@example.com".into()),
        jql: "project = ABC".into(),
        project_key: String::new(),
        repos: Vec::new(),
        mr_base_url: None,
        color: None,
        boards: (0..boards)
            .map(|i| heron_lib::settings::BoardConfig {
                id: format!("abc-b{i}"),
                name: format!("Доска {i}"),
                jql: format!("project = ABC AND sprint = {i}"),
                color: None,
                jira_board_id: Some(i as i64),
                jira_project: Some("ABC".into()),
            })
            .collect(),
        subprojects: Vec::new(),
    }
}

fn issue(key: &str) -> JiraIssue {
    JiraIssue {
        key: key.into(),
        project_key: key.split('-').next().unwrap_or_default().to_string(),
        summary: key.into(),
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
fn project_without_boards_gets_default_board() {
    let boards = effective_boards(&project(0));
    assert_eq!(boards.len(), 1);
    assert_eq!(boards[0].name, "Всё");
    assert_eq!(boards[0].id, "abc-all");
}

#[test]
fn configured_boards_are_kept_as_is() {
    let boards = effective_boards(&project(2));
    assert_eq!(boards.len(), 2);
    assert_eq!(boards[1].id, "abc-b1");
}

#[test]
fn board_counts_respect_mine_only() {
    let store = Store::open_in_memory().unwrap();
    store.upsert_task("abc", &issue("ABC-1"), true).unwrap();
    store.upsert_task("abc", &issue("ABC-2"), false).unwrap();
    store.set_task_boards("abc:ABC-1", &["abc-b0".into()]).unwrap();
    store.set_task_boards("abc:ABC-2", &["abc-b0".into()]).unwrap();
    let all = store.board_counts(false).unwrap();
    let mine = store.board_counts(true).unwrap();
    assert_eq!(all.iter().find(|(b, _)| b == "abc-b0").unwrap().1, 2);
    assert_eq!(mine.iter().find(|(b, _)| b == "abc-b0").unwrap().1, 1);
    assert!(!store.list_tasks(TaskFilter::default()).unwrap().is_empty());
}
