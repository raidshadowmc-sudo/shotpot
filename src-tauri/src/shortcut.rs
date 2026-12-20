//! Global capture shortcuts with automatic fallback and file logging.

use std::sync::atomic::Ordering;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::AppState;

pub const PRIMARY_LABEL: &str = "PrintScreen";

pub struct ShortcutStateStore {
    pub active_fallback: Mutex<String>,
}

impl Default for ShortcutStateStore {
    fn default() -> Self {
        Self {
            active_fallback: Mutex::new("Ctrl+Shift+S".into()),
        }
    }
}

pub fn plugin() -> tauri::plugin::TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state == ShortcutState::Pressed {
                crate::log_line(app, &format!("shortcut pressed: {shortcut}"));
                crate::start_capture(app);
            }
        })
        .build()
}

pub fn fallback_label(app: &AppHandle) -> String {
    app.state::<ShortcutStateStore>()
        .active_fallback
        .lock()
        .unwrap()
        .clone()
}

pub fn register_all(app: &AppHandle) {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let candidates: &[(&str, Shortcut)] = &[
        ("Ctrl+Shift+S", Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyS)),
        ("Alt+Shift+S", Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyS)),
        ("Ctrl+Alt+S", Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyS)),
        ("F9", Shortcut::new(None, Code::F9)),
    ];

    let mut chosen = String::from("none");
    for (label, sc) in candidates {
        match gs.register(*sc) {
            Ok(()) => {
                crate::log_line(app, &format!("registered fallback shortcut: {label}"));
                chosen = (*label).to_string();
                break;
            }
            Err(err) => {
                crate::log_line(app, &format!("failed to register {label}: {err}"));
            }
        }
    }
    *app.state::<ShortcutStateStore>().active_fallback.lock().unwrap() = chosen;

    let prtsc = Shortcut::new(None, Code::PrintScreen);
    match gs.register(prtsc) {
        Ok(()) => {
            crate::log_line(app, "registered PrintScreen");
            app.state::<AppState>().printscreen_registered.store(true, Ordering::SeqCst);
        }
        Err(err) => {
            crate::log_line(app, &format!("failed to register PrintScreen: {err}"));
            app.state::<AppState>().printscreen_registered.store(false, Ordering::SeqCst);
        }
    }
}
