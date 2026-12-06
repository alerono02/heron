use base64::Engine;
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
    settings.save().map_err(err)?;
    // Код проекта должен применяться сразу, не дожидаясь синхронизации.
    for project in &settings.projects {
        let key = project.project_key.trim().to_uppercase();
        if key.is_empty() {
            continue;
        }
        if let Ok(store) = open_store() {
            let _ = store.prune_other_jira_projects(&project.id, &key);
        }
    }
    Ok(())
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
pub fn gitlab_token_set(project_id: String, token: String) -> Result<(), String> {
    if token.trim().is_empty() {
        return Err("Токен GitLab пустой".into());
    }
    secrets::save_gitlab_token(&project_id, token.trim()).map_err(err)
}

#[tauri::command]
pub fn gitlab_token_clear(project_id: String) -> Result<(), String> {
    secrets::delete_gitlab_token(&project_id).map_err(err)
}

#[tauri::command]
pub fn gitlab_token_present(project_id: String) -> bool {
    secrets::load_gitlab_token(&project_id).is_some()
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
    crate::progress::start();
    let result = sync_all().await;
    match &result {
        Ok(reports) if reports.iter().any(|r| r.error.is_some()) => {
            let error = reports
                .iter()
                .find_map(|r| r.error.clone())
                .unwrap_or_else(|| "Синхронизация завершилась с ошибкой".into());
            crate::progress::fail(error);
        }
        Ok(reports) => crate::progress::finish(
            format!(
                "Обновлено {} из {} задач",
                reports.iter().map(|r| r.updated).sum::<usize>(),
                reports.iter().map(|r| r.fetched).sum::<usize>()
            ),
            reports.iter().map(|r| r.updated).sum::<usize>() as u32,
            reports.iter().map(|r| r.fetched).sum::<usize>() as u32,
        ),
        Err(e) => crate::progress::fail(e.clone()),
    }
    result
}

#[tauri::command]
pub fn sync_progress() -> crate::progress::SyncProgress {
    crate::progress::snapshot()
}

async fn sync_all() -> Result<Vec<SyncReport>, String> {
    let mut settings = Settings::load().map_err(err)?;
    let mut jobs = Vec::new();
    let mut fetched: std::collections::HashMap<String, Vec<String>> =
        std::collections::HashMap::new();
    let mut jira_error: Option<String> = None;
    let project_count = settings.projects.len() as u32;
    crate::progress::step("tokens", "Читаю токены", 0, project_count);
    for project in &settings.projects {
        let key = project.project_key.trim().to_uppercase();
        if !key.is_empty() {
            if let Ok(store) = open_store() {
                let _ = store.prune_other_jira_projects(&project.id, &key);
            }
        }
    }
    for (index, project) in settings.projects.iter_mut().enumerate() {
        crate::progress::step(
            "tokens",
            format!("Читаю токен: {}", project.name),
            index as u32,
            project_count,
        );
        let token = match secrets::load_token(&project.id) {
            Ok(t) => t,
            Err(e) => {
                crate::progress::mark_failed("tokens", e.to_string());
                jobs.push(Job {
                    project_id: project.id.clone(),
                    me: String::new(),
                    result: Err(e.to_string()),
                });
                continue;
            }
        };
        crate::progress::step(
            "jira",
            format!("Запрос: {}", project.name),
            index as u32,
            project_count,
        );
        let client = JiraClient::new(project, token);
        let me = tokio::time::timeout(
            std::time::Duration::from_secs(12),
            client.myself(),
        )
        .await
        .ok()
        .and_then(|r| r.ok())
        .unwrap_or_default();
        let jql = crate::settings::effective_jql(project);
        let result = match tokio::time::timeout(
            std::time::Duration::from_secs(45),
            client.search(&jql, ISSUE_FIELDS),
        )
        .await
        {
            Ok(r) => r.map_err(|e| e.to_string()),
            Err(_) => Err("Jira не ответила за 45 секунд".into()),
        };
        if let Ok(issues) = &result {
            fetched.insert(
                project.id.clone(),
                issues.iter().map(|issue| issue.key.clone()).collect(),
            );
        } else if let Err(e) = &result {
            if jira_error.is_none() {
                jira_error = Some(e.clone());
            }
        }

        jobs.push(Job {
            project_id: project.id.clone(),
            me,
            result,
        });
    }
    if let Some(error) = jira_error {
        crate::progress::mark_failed("jira", error);
    }
    crate::progress::step("db", "Сохраняю задачи и комментарии", 0, 0);
    let reports = {
        let store = open_store()?;
        sync_many(&store, jobs)
    };

    // Если задан код проекта, убираем из базы задачи других проектов.
    for project in &settings.projects {
        if project.project_key.trim().is_empty() {
            continue;
        }
        if let Some(keys) = fetched.get(&project.id) {
            let store = open_store()?;
            store.prune_tasks(&project.id, keys).map_err(err)?;
        }
    }

    // связи с кодом: сначала сеть и git без базы, потом запись
    for (index, project) in settings.projects.iter().enumerate() {
        if project.repos.is_empty() {
            continue;
        }
        crate::progress::step(
            "git",
            format!("Поиск кода: {}", project.name),
            index as u32,
            project_count,
        );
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

#[derive(serde::Serialize)]
pub struct AttachmentView {
    pub filename: String,
    pub mime_type: String,
    pub size: u64,
    pub data_url: Option<String>,
}

#[tauri::command]
pub async fn task_attachments(task_id: String) -> Result<Vec<AttachmentView>, String> {
    let store = open_store()?;
    let detail = store
        .get_task(&task_id)
        .map_err(err)?
        .ok_or_else(|| "Задача не найдена".to_string())?;
    let settings = Settings::load().map_err(err)?;
    let project = settings
        .projects
        .iter()
        .find(|p| p.id == detail.row.project_id)
        .ok_or_else(|| "Проект не найден в настройках".to_string())?;
    let token = secrets::load_token(&project.id).map_err(err)?;
    let client = JiraClient::new(project, token);
    let attachments = client
        .attachments(&detail.row.key)
        .await
        .map_err(err)?;
    let mut budget = 20 * 1024 * 1024usize;
    let mut out = Vec::new();
    for attachment in attachments.into_iter().take(20) {
        let mut data_url = None;
        if attachment.mime_type.starts_with("image/")
            && attachment.size as usize <= 15 * 1024 * 1024
            && budget > 0
        {
            if let Ok(bytes) = client.attachment_bytes(&attachment.content).await {
                if bytes.len() <= budget {
                    budget -= bytes.len();
                    data_url = Some(format!(
                        "data:{};base64,{}",
                        attachment.mime_type,
                        base64::engine::general_purpose::STANDARD.encode(bytes)
                    ));
                }
            }
        }
        out.push(AttachmentView {
            filename: attachment.filename,
            mime_type: attachment.mime_type,
            size: attachment.size,
            data_url,
        });
    }
    Ok(out)
}

#[tauri::command]
pub async fn task_attachment_open(task_id: String, filename: String) -> Result<String, String> {
    let store = open_store()?;
    let detail = store
        .get_task(&task_id)
        .map_err(err)?
        .ok_or_else(|| "Задача не найдена".to_string())?;
    let settings = Settings::load().map_err(err)?;
    let project = settings
        .projects
        .iter()
        .find(|p| p.id == detail.row.project_id)
        .ok_or_else(|| "Проект не найден в настройках".to_string())?;
    let token = secrets::load_token(&project.id).map_err(err)?;
    let client = JiraClient::new(project, token);
    let attachments = client
        .attachments(&detail.row.key)
        .await
        .map_err(err)?;
    let attachment = attachments
        .into_iter()
        .find(|file| file.filename == filename)
        .ok_or_else(|| "Вложение не найдено".to_string())?;
    let bytes = client
        .attachment_bytes(&attachment.content)
        .await
        .map_err(err)?;
    let safe_name = PathBuf::from(&attachment.filename)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("attachment")
        .replace('/', "_")
        .replace('\\', "_")
        .replace(':', "_");
    let dir = std::env::temp_dir()
        .join("heron-attachments")
        .join(&detail.row.key);
    std::fs::create_dir_all(&dir).map_err(err)?;
    let path = dir.join(safe_name);
    std::fs::write(&path, bytes).map_err(err)?;
    #[cfg(target_os = "macos")]
    std::process::Command::new("open")
        .arg(&path)
        .spawn()
        .map_err(err)?;
    #[cfg(target_os = "windows")]
    std::process::Command::new("cmd")
        .args(["/C", "start", "", &path.to_string_lossy()])
        .spawn()
        .map_err(err)?;
    #[cfg(all(unix, not(target_os = "macos")))]
    std::process::Command::new("xdg-open")
        .arg(&path)
        .spawn()
        .map_err(err)?;
    Ok(path.display().to_string())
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
