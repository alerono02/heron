use keyring::Entry;
use std::path::PathBuf;

const SERVICE: &str = "heron-jira";

/// Токены храним в приватном файле 0600. Keychain на неподписанной сборке
/// после каждого `cargo build` считает бинарник чужим и может заблокировать
/// sync на диалоге разрешения. Из Keychain мигрируем один раз, с таймаутом.
fn dev_file(project_id: &str, suffix: &str) -> Option<PathBuf> {
    let dir = dirs::data_dir()?.join("Heron").join("secrets");
    let _ = std::fs::create_dir_all(&dir);
    Some(dir.join(format!("{project_id}{suffix}.tok")))
}

fn keychain_password(
    service: &str,
    project_id: &str,
    timeout: std::time::Duration,
) -> std::result::Result<Option<String>, SecretError> {
    let service = service.to_string();
    let project_id = project_id.to_string();
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let result = Entry::new(&service, &project_id)
            .map_err(map_err)
            .and_then(|entry| match entry.get_password() {
                Ok(token) => Ok(Some(token)),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(e) => Err(map_err(e)),
            });
        let _ = tx.send(result);
    });
    match rx.recv_timeout(timeout) {
        Ok(result) => result,
        Err(_) => Err(SecretError::Backend(
            "Keychain не ответил за 5 секунд — введи токен в настройках".into(),
        )),
    }
}

fn write_private(path: &PathBuf, value: &str) -> std::result::Result<(), SecretError> {
    std::fs::write(path, value).map_err(|e| SecretError::Backend(e.to_string()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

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
    if let Some(path) = dev_file(project_id, "") {
        return write_private(&path, token);
    }
    entry(project_id)?.set_password(token).map_err(map_err)
}

pub fn load_token(project_id: &str) -> std::result::Result<String, SecretError> {
    if let Some(path) = dev_file(project_id, "") {
        if let Ok(text) = std::fs::read_to_string(&path) {
            return Ok(text.trim().to_string());
        }
        // одноразовая миграция из Keychain, без бесконечного ожидания диалога
        match keychain_password(SERVICE, project_id, std::time::Duration::from_secs(5)) {
            Ok(Some(token)) => {
                let _ = write_private(&path, &token);
                Ok(token)
            }
            Ok(None) => Err(SecretError::TokenMissing {
                project_id: project_id.to_string(),
            }),
            Err(e) => Err(e),
        }
    } else {
        Err(SecretError::TokenMissing {
            project_id: project_id.to_string(),
        })
    }
}

pub fn delete_token(project_id: &str) -> std::result::Result<(), SecretError> {
    if let Some(path) = dev_file(project_id, "") {
        let _ = std::fs::remove_file(path);
        return Ok(());
    }
    match entry(project_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(map_err(e)),
    }
}

pub fn save_gitlab_token(project_id: &str, token: &str) -> std::result::Result<(), SecretError> {
    if let Some(path) = dev_file(project_id, "-gitlab") {
        return write_private(&path, token);
    }
    Entry::new(&format!("{SERVICE}-gitlab"), project_id)
        .map_err(map_err)?
        .set_password(token)
        .map_err(map_err)
}

pub fn load_gitlab_token(project_id: &str) -> Option<String> {
    if let Some(path) = dev_file(project_id, "-gitlab") {
        if let Ok(text) = std::fs::read_to_string(path) {
            return Some(text.trim().to_string());
        }
        let service = format!("{SERVICE}-gitlab");
        if let Ok(Some(token)) =
            keychain_password(&service, project_id, std::time::Duration::from_secs(5))
        {
            if let Some(path) = dev_file(project_id, "-gitlab") {
                let _ = write_private(&path, &token);
            }
            return Some(token);
        }
    }
    None
}

pub fn delete_gitlab_token(project_id: &str) -> std::result::Result<(), SecretError> {
    if let Some(path) = dev_file(project_id, "-gitlab") {
        let _ = std::fs::remove_file(path);
        return Ok(());
    }
    match Entry::new(&format!("{SERVICE}-gitlab"), project_id)
        .map_err(map_err)?
        .delete_credential()
    {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(map_err(e)),
    }
}
