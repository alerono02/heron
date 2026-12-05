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
}

fn entry(project_id: &str) -> std::result::Result<Entry, SecretError> {
    Entry::new(SERVICE, project_id).map_err(|e| SecretError::Backend(e.to_string()))
}

pub fn save_token(project_id: &str, token: &str) -> std::result::Result<(), SecretError> {
    entry(project_id)?
        .set_password(token)
        .map_err(|e| SecretError::Backend(e.to_string()))
}

pub fn load_token(project_id: &str) -> std::result::Result<String, SecretError> {
    match entry(project_id)?.get_password() {
        Ok(token) => Ok(token),
        Err(keyring::Error::NoEntry) => Err(SecretError::TokenMissing {
            project_id: project_id.to_string(),
        }),
        Err(e) => Err(SecretError::Backend(e.to_string())),
    }
}

pub fn delete_token(project_id: &str) -> std::result::Result<(), SecretError> {
    match entry(project_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(SecretError::Backend(e.to_string())),
    }
}
