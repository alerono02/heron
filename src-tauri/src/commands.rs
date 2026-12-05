use crate::jira::{BoardRef, JiraClient};
use crate::store::{Store, TaskDetail, TaskFilter, TaskRow};
use crate::sync::{sync_many, Job, SyncReport, ISSUE_FIELDS};
use std::path::PathBuf;
use crate::secrets;
use crate::settings::{ProjectConfig, Settings};

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[tauri::command]
pub fn settings_get() -> Result<Settings, String> {
    Settings::load().map_err(err)
}

#[tauri::command]
pub fn settings_save(settings: Settings) -> Result<(), String> {
    settings.save().map_err(err)
}

#[tauri::command]
pub fn token_set(project_id: String, token: String) -> Result<(), String> {
    if token.trim().is_empty() {
        return Err("Токен пустой".into());
    }
    secrets::save_token(&project_id, token.trim()).map_err(err)
}

#[tauri::command]
pub fn token_clear(project_id: String) -> Result<(), String> {
    secrets::delete_token(&project_id).map_err(err)
}

#[tauri::command]
pub fn token_present(project_id: String) -> bool {
    secrets::load_token(&project_id).is_ok()
}

#[tauri::command]
pub fn project_validate(project: ProjectConfig) -> Result<(), String> {
    project.validate().map_err(err)
}

#[tauri::command]
pub async fn jira_test_connection(project_id: String) -> Result<String, String> {
    let settings = Settings::load().map_err(err)?;
    let project = settings
        .projects
        .iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| format!("Проект [{project_id}] не найден в настройках"))?;
    let token = secrets::load_token(&project_id).map_err(err)?;
    let client = JiraClient::new(project, token);
    match client.myself().await {
        Ok(name) => Ok(format!("Подключено как {name}")),
        Err(e) => Err(e.to_string()),
    }
}

pub fn db_path() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("Heron")
        .join("heron.db")
}

fn open_store() -> Result<Store, String> {
    Store::open(&db_path()).map_err(err)
}

/// Палитра для автоподбора цвета досок — та же, что в интерфейсе.
const BOARD_COLORS: [&str; 7] = [
    "#6fc2bd", "#7c9cff", "#c39bf0", "#e08cb0", "#6fd39a", "#8fa3b8", "#b8b8c4",
];

fn slug(raw: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for ch in raw.chars().flat_map(char::to_lowercase) {
        if ch.is_alphanumeric() {
            out.push(ch);
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    out.trim_matches('-').to_string()
}

#[tauri::command]
pub async fn sync_now() -> Result<Vec<SyncReport>, String> {
    let mut settings = Settings::load().map_err(err)?;
    let mut boards_changed = false;
    let mut jobs = Vec::new();
    let mut board_map: Vec<(String, Vec<(String, String)>, bool)> = Vec::new();
    for project in &mut settings.projects {
        let token = match secrets::load_token(&project.id) {
            Ok(t) => t,
            Err(e) => {
                jobs.push(Job {
                    project_id: project.id.clone(),
                    me: String::new(),
                    result: Err(e.to_string()),
                });
                continue;
            }
        };
        let client = JiraClient::new(project, token);
        // Доски не настроены руками — забираем их из Jira один раз и сохраняем,
        // иначе все задачи висят в одной синтетической доске.
        if project.boards.is_empty() {
            if let Ok(found) = client.boards(&project.id).await {
                if !found.is_empty() {
                    project.boards = found
                        .into_iter()
                        .enumerate()
                        .map(|(k, b)| crate::settings::BoardConfig {
                            id: format!("{}-{}", project.id, slug(&b.name)),
                            name: b.name,
                            jql: b.jql,
                            color: Some(BOARD_COLORS[k % BOARD_COLORS.len()].to_string()),
                            jira_board_id: Some(b.id),
                            jira_project: b.project_key.or_else(|| Some(project.id.clone())),
                        })
                        .collect();
                    boards_changed = true;
                }
            }
        }
        let me = client.myself().await.unwrap_or_default();
        let result = client
            .search(&crate::settings::effective_jql(project), ISSUE_FIELDS)
            .await
            .map_err(|e| e.to_string());

        // Один JQL может вернуть задачи нескольких проектов Jira (PLAVNO, OIL, PH).
        // Доски у каждого свои — забираем недостающие по ключу проекта.
        let mut project_keys: Vec<String> = Vec::new();
        if let Ok(issues) = &result {
            for issue in issues {
                if !project_keys.contains(&issue.project_key) {
                    project_keys.push(issue.project_key.clone());
                }
            }
        }
        for key in project_keys {
            let known = project
                .boards
                .iter()
                .any(|b| b.jira_project.as_deref() == Some(key.as_str()));
            if known {
                continue;
            }
            if let Ok(found) = client.boards(&key).await {
                for b in found {
                    let n = project.boards.len();
                    project.boards.push(crate::settings::BoardConfig {
                        id: format!("{key}-{}", slug(&b.name)),
                        name: b.name,
                        jql: b.jql,
                        color: Some(BOARD_COLORS[n % BOARD_COLORS.len()].to_string()),
                        jira_board_id: Some(b.id),
                        jira_project: b.project_key.or_else(|| Some(key.clone())),
                    });
                    boards_changed = true;
                }
            }
        }

        let mut per_board: Vec<(String, String)> = Vec::new();
        // если хоть одна доска не ответила, чистить membership нельзя
        let mut boards_ok = true;
        for board in crate::settings::effective_boards(project) {
            if let Some(jira_id) = board.jira_board_id {
                match client.board_keys(jira_id).await {
                    Ok(keys) => {
                        for key in keys {
                            per_board.push((board.id.clone(), key));
                        }
                        continue;
                    }
                    Err(_) => boards_ok = false,
                }
            }
            match client.search(&board.jql, &["summary"]).await {
                Ok(issues) => {
                    for issue in issues {
                        per_board.push((board.id.clone(), issue.key));
                    }
                }
                Err(_) => boards_ok = false,
            }
        }
        board_map.push((project.id.clone(), per_board, boards_ok));
        jobs.push(Job {
            project_id: project.id.clone(),
            me,
            result,
        });
    }
    if boards_changed {
        let _ = settings.save();
    }
    let reports = {
        let store = open_store()?;
        sync_many(&store, jobs)
    };

    // доски: одна задача может быть в нескольких, поэтому сначала собираем
    {
        let store = open_store()?;
        for (project_id, pairs, boards_ok) in &board_map {
            let mut by_task: std::collections::BTreeMap<String, Vec<String>> = Default::default();
            for (board_id, key) in pairs {
                by_task
                    .entry(format!("{project_id}:{key}"))
                    .or_default()
                    .push(board_id.clone());
            }
            let keep: Vec<String> = by_task.keys().cloned().collect();
            for (task_id, boards) in &by_task {
                let _ = store.set_task_boards(task_id, boards);
            }
            if *boards_ok {
                let _ = store.clear_boards_for_missing(project_id, &keep);
            }
        }
        let configured: Vec<String> = settings
            .projects
            .iter()
            .flat_map(|p| crate::settings::effective_boards(p))
            .map(|b| b.id)
            .collect();
        let _ = store.prune_board_links(&configured);
    }

    // связи с кодом: сначала сеть и git без базы, потом запись
    for project in &settings.projects {
        if project.repos.is_empty() {
            continue;
        }
        let keys: Vec<String> = open_store()?
            .list_tasks(TaskFilter {
                project: Some(project.id.clone()),
                ..Default::default()
            })
            .unwrap_or_default()
            .into_iter()
            .map(|r| r.key)
            .collect();
        let provider = match (&project.mr_base_url, secrets::load_gitlab_token(&project.id)) {
            (Some(base), Some(token)) => Some(crate::git::mr::MrProvider::GitLab {
                base_url: base.clone(),
                token,
            }),
            _ => None,
        };
        let collected =
            crate::sync::collect_for_repos(&keys, &project.repos, provider.as_ref()).await;
        let store = open_store()?;
        crate::sync::apply_links(&store, &project.id, &collected);
    }

    Ok(reports)
}

#[tauri::command]
pub fn tasks_list(filter: TaskFilter) -> Result<Vec<TaskRow>, String> {
    open_store()?.list_tasks(filter).map_err(err)
}

#[tauri::command]
pub fn task_get(task_id: String) -> Result<Option<TaskDetail>, String> {
    open_store()?.get_task(&task_id).map_err(err)
}

fn project_for_task(task_id: &str) -> Result<crate::settings::ProjectConfig, String> {
    let project_id = task_id.split(':').next().unwrap_or_default().to_string();
    let settings = Settings::load().map_err(err)?;
    settings
        .projects
        .into_iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| format!("Проект [{project_id}] не найден"))
}

#[tauri::command]
pub async fn task_transitions(task_id: String) -> Result<Vec<crate::jira::Transition>, String> {
    let project = project_for_task(&task_id)?;
    let token = secrets::load_token(&project.id).map_err(err)?;
    let key = task_id.split(':').nth(1).unwrap_or_default().to_string();
    let client = JiraClient::new(&project, token);
    client.transitions(&key).await.map_err(err)
}

#[tauri::command]
pub async fn task_transition(task_id: String, transition_id: String) -> Result<(), String> {
    let project = project_for_task(&task_id)?;
    let token = secrets::load_token(&project.id).map_err(err)?;
    let key = task_id.split(':').nth(1).unwrap_or_default().to_string();
    let client = JiraClient::new(&project, token);
    client
        .transition(&key, &transition_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn comment_draft_get(task_id: String) -> Result<Option<String>, String> {
    open_store()?.get_draft(&task_id).map_err(err)
}

#[tauri::command]
pub fn comment_draft_save(task_id: String, text: String) -> Result<(), String> {
    open_store()?.save_draft(&task_id, &text).map_err(err)
}

#[tauri::command]
pub async fn comment_send(task_id: String, text: String) -> Result<(), String> {
    let project = project_for_task(&task_id)?;
    let token = secrets::load_token(&project.id).map_err(err)?;
    let key = task_id.split(':').nth(1).unwrap_or_default().to_string();
    let client = JiraClient::new(&project, token);
    crate::comments::send(&client, &key, &text).await?;
    open_store()?.clear_draft(&task_id).map_err(err)
}

#[tauri::command]
pub fn digest_get(mine_only: bool) -> Result<Vec<crate::digest::DigestItem>, String> {
    let store = open_store()?;
    crate::digest::build_digest(
        &store,
        TaskFilter {
            mine_only,
            ..Default::default()
        },
        &crate::digest::now_iso(),
    )
    .map_err(err)
}

#[derive(serde::Serialize)]
pub struct BoardInfo {
    pub id: String,
    pub name: String,
    pub count: usize,
    pub color: Option<String>,
    pub jira_project: Option<String>,
}

#[tauri::command]
pub fn boards_get(project_id: String, mine_only: bool) -> Result<Vec<BoardInfo>, String> {
    let settings = Settings::load().map_err(err)?;
    let project = settings
        .projects
        .iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| format!("Проект [{project_id}] не найден"))?;
    let counts = open_store()?.board_counts(mine_only).map_err(err)?;
    Ok(crate::settings::effective_boards(project)
        .into_iter()
        .map(|b| BoardInfo {
            count: counts.iter().find(|(id, _)| id == &b.id).map(|(_, c)| *c).unwrap_or(0),
            id: b.id,
            name: b.name,
            color: b.color,
            jira_project: b.jira_project,
        })
        .collect())
}

#[tauri::command]
pub async fn boards_discover(project_id: String) -> Result<Vec<BoardRef>, String> {
    let settings = Settings::load().map_err(err)?;
    let project = settings
        .projects
        .iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| format!("Проект [{project_id}] не найден"))?;
    let token = crate::secrets::load_token(&project.id).map_err(|e| e.to_string())?;
    let client = JiraClient::new(project, token);
    // id подключения может не совпадать с ключом проекта Jira — тогда идём
    // по проектам, которые уже известны по доскам.
    let mut keys: Vec<String> = vec![project.id.clone()];
    for b in &project.boards {
        if let Some(k) = &b.jira_project {
            if !keys.contains(k) {
                keys.push(k.clone());
            }
        }
    }
    let mut out = Vec::new();
    for key in keys {
        if let Ok(found) = client.boards(&key).await {
            out.extend(found);
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn tasks_review() -> Result<Vec<TaskRow>, String> {
    open_store()?.review_tasks().map_err(err)
}

#[tauri::command]
pub fn open_main_window(app: tauri::AppHandle) {
    if let Some(w) = tauri::Manager::get_webview_window(&app, "main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}
