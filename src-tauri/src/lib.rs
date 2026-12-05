use tauri::menu::{Menu, MenuItem};
use tauri::Manager;

pub mod commands;
pub mod comments;
pub mod digest;
pub mod git;
pub mod jira;
pub mod secrets;
pub mod settings;
pub mod store;
pub mod sync;

use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::settings_get,
            commands::settings_save,
            commands::token_set,
            commands::token_clear,
            commands::token_present,
            commands::project_validate,
            commands::jira_test_connection,
            commands::sync_now,
            commands::tasks_list,
            commands::task_get,
            commands::digest_get,
            commands::boards_get,
            commands::tasks_review,
            commands::task_transitions,
            commands::task_transition,
            commands::comment_draft_get,
            commands::comment_draft_save,
            commands::comment_send
        ])
        .setup(|app| {
            let quit = MenuItem::with_id(app, "quit", "Выйти из Heron", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&quit])?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .icon_as_template(true)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    if event.id() == "quit" {
                        app.exit(0);
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
