//! System tray menu (localized RU/EN).

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;

const TRAY_ID: &str = "shotpot-tray";
const ID_CAPTURE: &str = "capture";
const ID_OPEN: &str = "open";
const ID_QUIT: &str = "quit";

fn labels(lang: &str) -> (&'static str, &'static str, &'static str) {
    if lang == "en" {
        ("New capture", "Open editor", "Quit")
    } else {
        ("Новый снимок", "Открыть редактор", "Выход")
    }
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let lang = crate::settings::language(app);
    let (l_cap, l_open, l_quit) = labels(&lang);
    let m_cap = MenuItem::with_id(app, ID_CAPTURE, l_cap, true, None::<&str>)?;
    let m_open = MenuItem::with_id(app, ID_OPEN, l_open, true, None::<&str>)?;
    let m_quit = MenuItem::with_id(app, ID_QUIT, l_quit, true, None::<&str>)?;
    Menu::with_items(app, &[&m_cap, &m_open, &m_quit])
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_menu(app)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("shotpot")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            ID_CAPTURE => crate::start_capture(app),
            ID_OPEN => crate::show_editor(app),
            ID_QUIT => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                crate::show_editor(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

pub fn refresh(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_menu(app) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}
