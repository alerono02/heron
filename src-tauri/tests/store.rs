use heron_lib::jira::{Block, Comment, JiraIssue, Span};
use heron_lib::store::{LinkRow, Store, TaskFilter};
use std::collections::BTreeMap;

fn issue(key: &str, status: &str, category: &str) -> JiraIssue {
    JiraIssue {
        key: key.into(),
        project_key: key.split('-').next().unwrap_or_default().to_string(),
        summary: format!("Задача {key}"),
        status: status.into(),
        status_category: category.into(),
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
fn same_key_in_two_projects_is_two_tasks() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue("ABC-1", "To Do", "todo"), true).unwrap();
    s.upsert_task("proj", &issue("ABC-1", "To Do", "todo"), true).unwrap();
    assert_eq!(s.list_tasks(TaskFilter::default()).unwrap().len(), 2);
}

#[test]
fn upsert_updates_status_in_place() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue("ABC-1", "To Do", "todo"), true).unwrap();
    s.upsert_task("abc", &issue("ABC-1", "Done", "done"), true).unwrap();
    let rows = s.list_tasks(TaskFilter::default()).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].status, "Done");
    assert_eq!(rows[0].id, "abc:ABC-1");
}

#[test]
fn mine_only_excludes_foreign_tasks() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue("ABC-1", "To Do", "todo"), true).unwrap();
    s.upsert_task("abc", &issue("ABC-2", "To Do", "todo"), false).unwrap();
    let filter = TaskFilter {
        mine_only: true,
        ..Default::default()
    };
    let rows = s.list_tasks(filter).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].key, "ABC-1");
}

#[test]
fn search_filters_by_key_and_title() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue("ABC-1", "To Do", "todo"), true).unwrap();
    s.upsert_task("abc", &issue("ABC-2", "To Do", "todo"), true).unwrap();
    let filter = TaskFilter {
        query: Some("ABC-2".into()),
        ..Default::default()
    };
    assert_eq!(s.list_tasks(filter).unwrap().len(), 1);
}

#[test]
fn custom_fields_keep_jira_names_and_values() {
    let s = Store::open_in_memory().unwrap();
    let mut task = issue("ABC-7", "To Do", "todo");
    task.fields.insert("customfield_10016".into(), "5".into());
    task.fields.insert("customfield_10101".into(), "Payments".into());
    task.field_names.insert("customfield_10016".into(), "Story Points".into());
    task.field_names.insert("customfield_10101".into(), "Команда".into());
    s.upsert_task("abc", &task, true).unwrap();

    let detail = s.get_task("abc:ABC-7").unwrap().unwrap();
    let got: Vec<(String, String, String)> = detail.fields;
    assert!(got.contains(&(
        "customfield_10016".into(),
        "Story Points".into(),
        "5".into()
    )));
    assert!(got.contains(&("customfield_10101".into(), "Команда".into(), "Payments".into())));
}

#[test]
fn tasks_remember_their_boards() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("plavno", &issue("PLAVNO-1", "To Do", "todo"), true).unwrap();
    s.upsert_task("plavno", &issue("PLAVNO-2", "To Do", "todo"), true).unwrap();
    s.set_task_boards("plavno:PLAVNO-1", &["plavno-ph".into(), "plavno-oil".into()])
        .unwrap();
    let rows = s.list_tasks(TaskFilter::default()).unwrap();
    let one = rows.iter().find(|r| r.key == "PLAVNO-1").unwrap();
    let two = rows.iter().find(|r| r.key == "PLAVNO-2").unwrap();
    let mut got = one.boards.clone();
    got.sort();
    assert_eq!(got, vec!["plavno-oil".to_string(), "plavno-ph".to_string()]);
    assert!(two.boards.is_empty());
}

#[test]
fn due_date_falls_back_to_named_custom_field() {
    let s = Store::open_in_memory().unwrap();
    let mut task = issue("OIL-10", "To Do", "todo");
    task.fields.insert("customfield_10200".into(), "2026-12-09".into());
    task.field_names
        .insert("customfield_10200".into(), "Дата решения".into());
    s.upsert_task("oil", &task, true).unwrap();
    let rows = s.list_tasks(TaskFilter::default()).unwrap();
    assert_eq!(rows[0].due.as_deref(), Some("2026-12-09"));
}

#[test]
fn tasks_split_by_jira_project_even_on_one_connection() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("plavno", &issue("PLAVNO-1", "To Do", "todo"), true).unwrap();
    s.upsert_task("plavno", &issue("OIL-10", "To Do", "todo"), true).unwrap();
    s.upsert_task("plavno", &issue("PH-3", "To Do", "todo"), true).unwrap();

    let all = s.list_tasks(TaskFilter::default()).unwrap();
    assert_eq!(all.len(), 3);

    // зонтик-подключение отдаёт все три проекта
    let conn = s
        .list_tasks(TaskFilter {
            project: Some("plavno".into()),
            ..TaskFilter::default()
        })
        .unwrap();
    assert_eq!(conn.len(), 3);

    let oil = s
        .list_tasks(TaskFilter {
            jira_project: Some("OIL".into()),
            ..TaskFilter::default()
        })
        .unwrap();
    assert_eq!(oil.len(), 1);
    assert_eq!(oil[0].key, "OIL-10");
    assert_eq!(oil[0].jira_project, "OIL");
}

#[test]
fn boards_of_missing_tasks_are_cleared() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("plavno", &issue("PLAVNO-1", "To Do", "todo"), true).unwrap();
    s.upsert_task("plavno", &issue("PLAVNO-2", "To Do", "todo"), true).unwrap();
    s.set_task_boards("plavno:PLAVNO-1", &["plavno-dev".into()]).unwrap();
    s.set_task_boards("plavno:PLAVNO-2", &["plavno-dev".into()]).unwrap();

    s.clear_boards_for_missing("plavno", &["plavno:PLAVNO-1".into()])
        .unwrap();
    let rows = s.list_tasks(TaskFilter::default()).unwrap();
    let one = rows.iter().find(|r| r.key == "PLAVNO-1").unwrap();
    let two = rows.iter().find(|r| r.key == "PLAVNO-2").unwrap();
    assert_eq!(one.boards, vec!["plavno-dev".to_string()]);
    assert!(two.boards.is_empty());
}

#[test]
fn description_blocks_survive_store_roundtrip() {
    let s = Store::open_in_memory().unwrap();
    let mut task = issue("ABC-9", "In Progress", "progress");
    task.description = "Контекст\n\nТекст".into();
    task.description_blocks = vec![
        Block::Heading {
            level: 3,
            spans: vec![Span {
                text: "Контекст".into(),
                marks: Vec::new(),
                href: None,
            }],
        },
        Block::Paragraph {
            spans: vec![Span {
                text: "Текст".into(),
                marks: vec!["strong".into()],
                href: None,
            }],
        },
        Block::List {
            ordered: true,
            items: vec![
                heron_lib::jira::ListItem {
                    blocks: vec![Block::Paragraph {
                        spans: vec![Span {
                            text: "шаг".into(),
                            marks: Vec::new(),
                            href: None,
                        }],
                    }],
                },
            ],
        },
    ];
    s.upsert_task("abc", &task, true).unwrap();

    let detail = s.get_task("abc:ABC-9").unwrap().unwrap();
    assert_eq!(detail.description, "Контекст\n\nТекст");
    assert_eq!(detail.description_blocks.len(), 3);
    assert!(matches!(
        detail.description_blocks[0],
        Block::Heading { level: 3, .. }
    ));
    assert!(matches!(
        detail.description_blocks[2],
        Block::List { ordered: true, .. }
    ));
}

#[test]
fn old_plain_description_is_split_into_blocks_on_read() {
    let s = Store::open_in_memory().unwrap();
    let mut task = issue("ABC-10", "To Do", "todo");
    task.description = "Первый абзац.\n\nВторой абзац.".into();
    task.description_blocks = Vec::new();
    s.upsert_task("abc", &task, true).unwrap();

    let detail = s.get_task("abc:ABC-10").unwrap().unwrap();
    assert_eq!(detail.description_blocks.len(), 2);
    assert!(matches!(
        detail.description_blocks[0],
        Block::Paragraph { .. }
    ));
}

#[test]
fn old_wiki_description_is_reparsed_on_read() {
    let s = Store::open_in_memory().unwrap();
    let raw = "h2. Контекст\n\nЧасть эпика [QR-Меню|https://jira.example/browse/ABC-1].";
    let mut task = issue("ABC-11", "To Do", "todo");
    task.description = raw.into();
    // Так выглядели записи, сохранённые до появления wiki-парсера.
    task.description_blocks = vec![Block::Paragraph {
        spans: vec![Span {
            text: raw.into(),
            marks: Vec::new(),
            href: None,
        }],
    }];
    s.upsert_task("abc", &task, true).unwrap();

    let detail = s.get_task("abc:ABC-11").unwrap().unwrap();
    assert!(matches!(
        detail.description_blocks.first(),
        Some(Block::Heading { level: 2, .. })
    ));
    let Block::Paragraph { spans } = &detail.description_blocks[1] else {
        panic!("ожидался абзац: {:?}", detail.description_blocks);
    };
    let link = spans.iter().find(|s| s.text == "QR-Меню").expect("wiki link");
    assert_eq!(link.href.as_deref(), Some("https://jira.example/browse/ABC-1"));
}

#[test]
fn task_row_counts_commits_by_key() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue("ABC-11", "In Progress", "progress"), true).unwrap();
    s.replace_links(
        "abc:ABC-11",
        &[
            LinkRow {
                kind: "branch".into(),
                reference: "feature/ABC-11".into(),
                title: None,
                updated_at: None,
                repository: None,
                insertions: None,
                deletions: None,
            },
            LinkRow {
                kind: "commit".into(),
                reference: "sha1".into(),
                title: Some("fix: one".into()),
                updated_at: Some("2026-12-05T10:00:00.000+0300".into()),
                repository: Some("web".into()),
                insertions: Some(10),
                deletions: Some(2),
            },
            LinkRow {
                kind: "commit".into(),
                reference: "sha2".into(),
                title: Some("test: two".into()),
                updated_at: Some("2026-12-04T10:00:00.000+0300".into()),
                repository: Some("api".into()),
                insertions: Some(3),
                deletions: Some(1),
            },
        ],
    )
    .unwrap();

    let rows = s.list_tasks(TaskFilter::default()).unwrap();
    assert!(rows[0].has_branch);
    assert_eq!(rows[0].commit_count, 2);
}

#[test]
fn links_to_removed_boards_are_pruned() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("plavno", &issue("PLAVNO-1", "To Do", "todo"), true).unwrap();
    s.set_task_boards("plavno:PLAVNO-1", &["plavno-dev".into(), "old-board".into()])
        .unwrap();
    s.prune_board_links(&["plavno-dev".into()]).unwrap();
    let rows = s.list_tasks(TaskFilter::default()).unwrap();
    assert_eq!(rows[0].boards, vec!["plavno-dev".to_string()]);
}

#[test]
fn comment_blocks_survive_store_roundtrip() {
    let s = Store::open_in_memory().unwrap();
    let mut task = issue("ABC-12", "In Progress", "progress");
    task.comments = vec![Comment {
        id: "1".into(),
        author: "Марина".into(),
        body: "Проверь *важно*".into(),
        blocks: vec![Block::Paragraph {
            spans: vec![
                Span {
                    text: "Проверь ".into(),
                    marks: Vec::new(),
                    href: None,
                },
                Span {
                    text: "важно".into(),
                    marks: vec!["strong".into()],
                    href: None,
                },
            ],
        }],
        created: "2026-12-04T12:00:00.000+0300".into(),
    }];
    s.upsert_task("abc", &task, true).unwrap();

    let detail = s.get_task("abc:ABC-12").unwrap().unwrap();
    let event = detail
        .events
        .iter()
        .find(|e| e.kind == "comment")
        .expect("comment event");
    assert_eq!(event.blocks.len(), 1);
    assert!(matches!(event.blocks[0], Block::Paragraph { .. }));
}

#[test]
fn hidden_done_tasks_are_filtered() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue("ABC-13", "Done", "done"), true).unwrap();
    s.upsert_task("abc", &issue("ABC-14", "To Do", "todo"), true).unwrap();

    let active = s
        .list_tasks(TaskFilter {
            include_done: Some(false),
            ..TaskFilter::default()
        })
        .unwrap();
    assert_eq!(active.len(), 1);
    assert_eq!(active[0].key, "ABC-14");

    let all = s
        .list_tasks(TaskFilter {
            include_done: Some(true),
            ..TaskFilter::default()
        })
        .unwrap();
    assert_eq!(all.len(), 2);
}

#[test]
fn prune_removes_tasks_outside_project_code() {
    let s = Store::open_in_memory().unwrap();
    s.upsert_task("abc", &issue("ABC-1", "To Do", "todo"), true).unwrap();
    s.upsert_task("abc", &issue("ABC-2", "To Do", "todo"), true).unwrap();
    s.prune_tasks("abc", &["ABC-1".to_string()]).unwrap();
    let rows = s.list_tasks(TaskFilter::default()).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].key, "ABC-1");
}

#[test]
fn prune_other_jira_projects_keeps_only_code() {
    let s = Store::open_in_memory().unwrap();
    let mut plavno = issue("PLAVNO-1", "To Do", "todo");
    plavno.project_key = "PLAVNO".into();
    let mut ph = issue("PH-1", "To Do", "todo");
    ph.project_key = "PH".into();
    s.upsert_task("plavno", &plavno, true).unwrap();
    s.upsert_task("plavno", &ph, true).unwrap();
    s.prune_other_jira_projects("plavno", "PLAVNO").unwrap();
    let rows = s.list_tasks(TaskFilter::default()).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].key, "PLAVNO-1");
}
