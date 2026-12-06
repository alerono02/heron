use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, PhysicalPosition};

const POPOVER: &str = "popover";
const WIDTH: f64 = 340.0;

fn toggle(app: &AppHandle, pos: PhysicalPosition<f64>) {
    let Some(win) = app.get_webview_window(POPOVER) else {
        return;
    };
    if win.is_visible().unwrap_or(false) {
        let _ = win.hide();
        return;
    }
    let x = (pos.x - WIDTH / 2.0).max(8.0);
    let _ = win.set_position(PhysicalPosition::new(x, pos.y + 6.0));
    let _ = win.show();
    let _ = win.set_focus();
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let quit = MenuItem::with_id(app, "quit", "Выйти из Heron", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&quit])?;

    let outline = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-outline.png"))?;
    TrayIconBuilder::new()
        .icon(outline)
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
                position,
                ..
            } = event
            {
                toggle(tray.app_handle(), position);
            }
        })
        .build(app)?;
    Ok(())
}
