use keyring::Entry;

const SERVICE: &str = "heron-jira";

#[derive(Debug, thiserror::Error)]
pub enum SecretError {
    #[error(
        "Токен для проекта {project_id} не найден в Keychain. Откройте Настройки → Проект и вставьте токен."
    )]
    TokenMissing { project_id: String },
    #[error("Keychain недоступен: {0}")]
    Backend(String),
    #[error(
        "Keychain не пустил процесс: {0}. Если Heron запущен из песочницы, из CI или из фонового агента — открой его из Finder или Терминала: только тогда система даёт доступ к связке."
    )]
    Denied(String),
}

fn entry(project_id: &str) -> std::result::Result<Entry, SecretError> {
    Entry::new(SERVICE, project_id).map_err(map_err)
}

fn map_err(e: keyring::Error) -> SecretError {
    let text = e.to_string();
    if text.contains("Operation not permitted") || text.contains("UNIX[") || text.contains("denied") {
        SecretError::Denied(text)
    } else {
        SecretError::Backend(text)
    }
}

pub fn save_token(project_id: &str, token: &str) -> std::result::Result<(), SecretError> {
    entry(project_id)?
        .set_password(token)
        .map_err(map_err)
}

pub fn load_token(project_id: &str) -> std::result::Result<String, SecretError> {
    match entry(project_id)?.get_password() {
        Ok(token) => Ok(token),
        Err(keyring::Error::NoEntry) => Err(SecretError::TokenMissing {
            project_id: project_id.to_string(),
        }),
        Err(e) => Err(map_err(e)),
    }
}

pub fn delete_token(project_id: &str) -> std::result::Result<(), SecretError> {
    match entry(project_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(map_err(e)),
    }
}

pub fn save_gitlab_token(project_id: &str, token: &str) -> std::result::Result<(), SecretError> {
    Entry::new(&format!("{SERVICE}-gitlab"), project_id)
        .map_err(map_err)?
        .set_password(token)
        .map_err(map_err)
}

pub fn load_gitlab_token(project_id: &str) -> Option<String> {
    Entry::new(&format!("{SERVICE}-gitlab"), project_id)
        .ok()?
        .get_password()
        .ok()
}
