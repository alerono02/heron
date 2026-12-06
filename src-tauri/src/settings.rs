use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AuthMode {
    #[serde(rename = "cloud")]
    Cloud,
    #[serde(rename = "dc")]
    DataCenter,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RepoConfig {
    pub path: PathBuf,
    #[serde(default = "default_integration_branch")]
    pub integration_branch: String,
}

fn default_integration_branch() -> String {
    "develop".to_string()
}

/// Как показывать доску (проект Jira) в сайдбаре: имя и цвет можно переопределить.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SubprojectConfig {
    pub key: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BoardConfig {
    pub id: String,
    pub name: String,
    pub jql: String,
    #[serde(default)]
    pub color: Option<String>,
    /// id доски в Jira Agile — по нему состав берётся из самой доски,
    /// а не из JQL.
    #[serde(default)]
    pub jira_board_id: Option<i64>,
    /// Проект Jira, которому принадлежит доска.
    #[serde(default)]
    pub jira_project: Option<String>,
}

/// Доски проекта. Проект без настроенных досок живёт в одной синтетической —
/// иначе сайдбар и матрица остались бы без строк.
pub fn effective_boards(project: &ProjectConfig) -> Vec<BoardConfig> {
    if project.boards.is_empty() {
        return vec![BoardConfig {
            id: format!("{}-all", project.id),
            name: "Всё".to_string(),
            jql: effective_jql(project),
            color: None,
            jira_board_id: None,
            jira_project: Some(project.id.clone()),
        }];
    }
    project.boards.clone()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProjectConfig {
    pub id: String,
    pub name: String,
    pub base_url: String,
    pub auth: AuthMode,
    #[serde(default)]
    pub email: Option<String>,
    pub jql: String,
    /// Код проекта Jira (PLAVNO, OIL, PH) — ограничивает синхронизацию им.
    #[serde(default)]
    pub project_key: String,
    #[serde(default)]
    pub repos: Vec<RepoConfig>,
    /// База GitLab для поиска MR, например https://git.company.dev
    #[serde(default)]
    pub mr_base_url: Option<String>,
    #[serde(default)]
    pub boards: Vec<BoardConfig>,
    /// Подписи и цвета досок (проектов Jira) внутри компании.
    #[serde(default)]
    pub subprojects: Vec<SubprojectConfig>,
    #[serde(default)]
    pub color: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum SettingsError {
    #[error("Адрес Jira должен начинаться с https:// — сейчас [{0}]")]
    NotHttps(String),
    #[error("Для Jira Cloud нужен email — без него basic auth не соберётся")]
    EmailRequired,
    #[error("Проект с id [{0}] уже есть")]
    DuplicateId(String),
    #[error("Не удалось прочитать настройки: {0}")]
    Io(String),
    #[error("Настройки повреждены: {0}")]
    Parse(String),
}

pub type Result<T> = std::result::Result<T, SettingsError>;

impl ProjectConfig {
    pub fn validate(&self) -> Result<()> {
        if !self.base_url.starts_with("https://") {
            return Err(SettingsError::NotHttps(self.base_url.clone()));
        }
        if self.auth == AuthMode::Cloud {
            match self.email.as_deref() {
                Some(e) if e.contains('@') => {}
                _ => return Err(SettingsError::EmailRequired),
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default)]
    pub projects: Vec<ProjectConfig>,
}

impl Settings {
    pub fn validate(&self) -> Result<()> {
        let mut seen = std::collections::HashSet::new();
        for p in &self.projects {
            p.validate()?;
            if !seen.insert(p.id.clone()) {
                return Err(SettingsError::DuplicateId(p.id.clone()));
            }
        }
        Ok(())
    }

    pub fn path() -> PathBuf {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Heron")
            .join("settings.json")
    }

    pub fn load() -> Result<Settings> {
        let path = Self::path();
        if !path.exists() {
            return Ok(Settings::default());
        }
        let raw = std::fs::read_to_string(&path).map_err(|e| SettingsError::Io(e.to_string()))?;
        serde_json::from_str(&raw).map_err(|e| SettingsError::Parse(e.to_string()))
    }

    pub fn save(&self) -> Result<()> {
        self.validate()?;
        let path = Self::path();
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| SettingsError::Io(e.to_string()))?;
        }
        let json = serde_json::to_string_pretty(self).map_err(|e| SettingsError::Parse(e.to_string()))?;
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, json).map_err(|e| SettingsError::Io(e.to_string()))?;
        std::fs::rename(&tmp, &path).map_err(|e| SettingsError::Io(e.to_string()))?;
        restrict_permissions(&path);
        Ok(())
    }
}

#[cfg(unix)]
fn restrict_permissions(path: &std::path::Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn restrict_permissions(_path: &std::path::Path) {}

/// Пустой JQL — это не ошибка: значит «все задачи проектов, покрытых досками».
/// Доски ещё не подтянуты — тогда хотя бы свои задачи, иначе Jira не примет запрос.
pub fn effective_jql(project: &ProjectConfig) -> String {
    let project_key = project.project_key.trim().to_uppercase();
    if !project_key.is_empty() {
        return format!("project = \"{project_key}\" ORDER BY updated DESC");
    }
    if !project.jql.trim().is_empty() {
        return project.jql.clone();
    }
    let mut keys: Vec<String> = Vec::new();
    for board in &project.boards {
        if let Some(key) = &board.jira_project {
            if !keys.contains(key) {
                keys.push(key.clone());
            }
        }
    }
    if keys.is_empty() {
        return "assignee = currentUser() ORDER BY updated DESC".to_string();
    }
    let list = keys
        .iter()
        .map(|k| format!("\"{k}\""))
        .collect::<Vec<_>>()
        .join(", ");
    format!("project in ({list}) ORDER BY updated DESC")
}
