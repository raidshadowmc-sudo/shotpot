//! Persisted user preferences and Windows PrintScreen ownership helper.

use std::sync::atomic::Ordering;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::AppState;

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub language: String,
    pub printscreen_enabled: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: "ru".into(),
            printscreen_enabled: false,
        }
    }
}

pub struct SettingsStore(pub Mutex<Settings>);

fn config_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("settings.json"))
}

pub fn load(app: &AppHandle) -> bool {
    let existing = config_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|raw| serde_json::from_str::<Settings>(&raw).ok());
    let first_run = existing.is_none();
    app.manage(SettingsStore(Mutex::new(existing.unwrap_or_default())));
    first_run
}

fn persist(app: &AppHandle, s: &Settings) -> Result<(), String> {
    let path = config_path(app).ok_or("config dir unavailable")?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

pub fn language(app: &AppHandle) -> String {
    app.state::<SettingsStore>().0.lock().unwrap().language.clone()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemState {
    platform: &'static str,
    printscreen_registered: bool,
    snipping_owns_printscreen: Option<bool>,
    shortcut_label: &'static str,
    fallback_label: String,
}

#[tauri::command]
pub fn get_settings(store: tauri::State<'_, SettingsStore>) -> Settings {
    store.0.lock().unwrap().clone()
}

#[tauri::command]
pub fn set_language(app: AppHandle, language: String) -> Result<Settings, String> {
    if language != "ru" && language != "en" {
        return Err("unsupported language".into());
    }
    let snapshot = {
        let store = app.state::<SettingsStore>();
        let mut s = store.0.lock().unwrap();
        s.language = language;
        s.clone()
    };
    persist(&app, &snapshot)?;
    crate::tray::refresh(&app);
    Ok(snapshot)
}

#[tauri::command]
pub fn get_system_state(app: AppHandle) -> SystemState {
    SystemState {
        platform: std::env::consts::OS,
        printscreen_registered: app
            .state::<AppState>()
            .printscreen_registered
            .load(Ordering::SeqCst),
        snipping_owns_printscreen: snipping::owns_printscreen(),
        shortcut_label: crate::shortcut::PRIMARY_LABEL,
        fallback_label: crate::shortcut::fallback_label(&app),
    }
}

#[tauri::command]
pub fn set_printscreen_enabled(app: AppHandle, enabled: bool) -> Result<SystemState, String> {
    snipping::set_owns_printscreen(!enabled)?;
    let snapshot = {
        let store = app.state::<SettingsStore>();
        let mut s = store.0.lock().unwrap();
        s.printscreen_enabled = enabled;
        s.clone()
    };
    persist(&app, &snapshot)?;
    crate::shortcut::register_all(&app);
    Ok(get_system_state(app))
}

#[cfg(windows)]
mod snipping {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE};
    use winreg::RegKey;

    const KEY: &str = r"Control Panel\Keyboard";
    const VALUE: &str = "PrintScreenKeyForSnippingEnabled";

    pub fn owns_printscreen() -> Option<bool> {
        let key = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(KEY, KEY_READ)
            .ok()?;
        Some(key.get_value::<u32, _>(VALUE).map(|v| v != 0).unwrap_or(true))
    }

    pub fn set_owns_printscreen(owns: bool) -> Result<(), String> {
        let key = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(KEY, KEY_SET_VALUE)
            .map_err(|e| e.to_string())?;
        key.set_value(VALUE, &(owns as u32)).map_err(|e| e.to_string())
    }
}

#[cfg(not(windows))]
mod snipping {
    pub fn owns_printscreen() -> Option<bool> {
        None
    }
    pub fn set_owns_printscreen(_owns: bool) -> Result<(), String> {
        Ok(())
    }
}
