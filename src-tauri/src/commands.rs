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
