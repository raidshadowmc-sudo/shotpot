//! shotpot core backend.
//!
//! Offline flow: global shortcut -> xcap monitor capture under cursor ->
//! raw RGBA IPC to `overlay` -> crop -> `editor` -> clipboard / PNG file.

mod settings;
mod shortcut;
mod tray;

use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent};

#[cfg(target_os = "windows")]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(
        hwnd: isize,
        attribute: u32,
        value: *const core::ffi::c_void,
        value_size: u32,
    ) -> i32;
    fn DwmFlush() -> i32;
}

const DWMWA_TRANSITIONS_FORCEDISABLED: u32 = 3;

fn disable_window_transitions(win: &WebviewWindow) {
    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = win.hwnd() {
        let disabled: u32 = 1;
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd.0 as isize,
                DWMWA_TRANSITIONS_FORCEDISABLED,
                (&disabled as *const u32).cast(),
                core::mem::size_of::<u32>() as u32,
            );
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = win;
}

fn flush_compositor() {
    #[cfg(target_os = "windows")]
    unsafe {
        let _ = DwmFlush();
    }
}

pub fn log_line(app: &AppHandle, msg: &str) {
    if let Ok(dir) = app.path().app_config_dir() {
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("shotpot.log"))
        {
            let _ = writeln!(f, "{msg}");
        }
    }
}

pub struct Shot {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

impl Shot {
    /// Wire format: width u32 LE + height u32 LE + raw RGBA8 pixels.
    fn to_wire(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(8 + self.rgba.len());
        out.extend_from_slice(&self.width.to_le_bytes());
        out.extend_from_slice(&self.height.to_le_bytes());
        out.extend_from_slice(&self.rgba);
        out
    }

    fn crop(&self, x: u32, y: u32, w: u32, h: u32) -> Shot {
        let x = x.min(self.width.saturating_sub(1));
        let y = y.min(self.height.saturating_sub(1));
        let w = w.clamp(1, self.width - x);
        let h = h.clamp(1, self.height - y);
        let stride = self.width as usize * 4;
        let row = w as usize * 4;
        let mut rgba = Vec::with_capacity(row * h as usize);
        for r in y..y + h {
            let start = r as usize * stride + x as usize * 4;
            rgba.extend_from_slice(&self.rgba[start..start + row]);
        }
        Shot { width: w, height: h, rgba }
    }
}

#[derive(Default)]
pub struct AppState {
    pub capture: Mutex<Option<Shot>>,
    pub crop: Mutex<Option<Shot>>,
    pub pinned: Mutex<Option<Shot>>,
    pub busy: AtomicBool,
    pub busy_since: Mutex<Option<Instant>>,
    pub editor_pending: AtomicBool,
    pub printscreen_registered: AtomicBool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CaptureMeta {
    width: u32,
    height: u32,
}

pub fn start_capture(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.busy.swap(true, Ordering::SeqCst) {
        let overlay = app.get_webview_window("overlay");
        if overlay.as_ref().and_then(|o| o.is_visible().ok()).unwrap_or(false) {
            if let Some(o) = overlay {
                let _ = o.set_focus();
            }
            return;
        }
        let stale = state
            .busy_since
            .lock()
            .unwrap()
            .is_some_and(|t| t.elapsed() > Duration::from_secs(3));
        if !stale {
            return;
        }
        if let Some(o) = overlay {
            let _ = o.hide();
        }
    }
    *state.busy_since.lock().unwrap() = Some(Instant::now());
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(err) = capture_under_cursor(&app) {
            eprintln!("shotpot: capture error: {err}");
            app.state::<AppState>().busy.store(false, Ordering::SeqCst);
        }
    });
}

fn capture_under_cursor(app: &AppHandle) -> Result<(), String> {
    if let Some(editor) = app.get_webview_window("editor") {
        if editor.is_visible().unwrap_or(false) {
            disable_window_transitions(&editor);
            let _ = editor.hide();
            flush_compositor();
            // Extra settle buffer so Windows DWM fully clears the hidden window frame.
            for _ in 0..8 {
                if !editor.is_visible().unwrap_or(false) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            std::thread::sleep(Duration::from_millis(260));
            flush_compositor();
        }
    }

    let cursor = app.cursor_position().unwrap_or(PhysicalPosition::new(0.0, 0.0));
    let monitor = xcap::Monitor::from_point(cursor.x as i32, cursor.y as i32)
        .or_else(|_| {
            xcap::Monitor::all()
                .map_err(|e| e.to_string())?
                .into_iter()
                .find(|m| m.is_primary().unwrap_or(false))
                .ok_or_else(|| "no monitor found".to_string())
        })
        .map_err(|e| e.to_string())?;

    let image = monitor.capture_image().map_err(|e| e.to_string())?;
    let (width, height) = (image.width(), image.height());
    let mx = monitor.x().map_err(|e| e.to_string())?;
    let my = monitor.y().map_err(|e| e.to_string())?;

    *app.state::<AppState>().capture.lock().unwrap() = Some(Shot {
        width,
        height,
        rgba: image.into_raw(),
    });

    let overlay = app.get_webview_window("overlay").ok_or("overlay missing")?;
    disable_window_transitions(&overlay);
    overlay.set_position(PhysicalPosition::new(mx, my)).map_err(|e| e.to_string())?;
    overlay.set_size(PhysicalSize::new(width, height)).map_err(|e| e.to_string())?;
    overlay.emit("overlay:capture", CaptureMeta { width, height }).map_err(|e| e.to_string())?;
    log_line(app, &format!("capture ready: {width}x{height} at ({mx},{my})"));
    Ok(())
}

pub fn show_editor(app: &AppHandle) {
    if let Some(editor) = app.get_webview_window("editor") {
        let _ = editor.unminimize();
        let _ = editor.show();
        let _ = editor.set_focus();
    }
}

fn raw_body(request: &Request<'_>) -> Result<Vec<u8>, String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        _ => Err("expected raw binary body".into()),
    }
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<&'a str, String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("missing header {name}"))
}

// ── Overlay commands ──────────────────────────────────────────────────────────

#[tauri::command]
fn get_capture(state: tauri::State<'_, AppState>) -> Result<Response, String> {
    let guard = state.capture.lock().unwrap();
    let shot = guard.as_ref().ok_or("no active capture")?;
    Ok(Response::new(shot.to_wire()))
}

#[tauri::command]
fn capture_pending(state: tauri::State<'_, AppState>) -> bool {
    state.busy.load(Ordering::SeqCst) && state.capture.lock().unwrap().is_some()
}

#[tauri::command]
fn overlay_ready(app: AppHandle) {
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.show();
        let _ = overlay.set_always_on_top(true);
        let _ = overlay.set_focus();
    }
}

#[tauri::command]
fn commit_selection(app: AppHandle, x: u32, y: u32, width: u32, height: u32) -> Result<(), String> {
    let state = app.state::<AppState>();
    let crop = {
        let guard = state.capture.lock().unwrap();
        let shot = guard.as_ref().ok_or("no active capture")?;
        shot.crop(x, y, width, height)
    };
    let meta = CaptureMeta { width: crop.width, height: crop.height };
    *state.crop.lock().unwrap() = Some(crop);
    *state.capture.lock().unwrap() = None;
    state.editor_pending.store(true, Ordering::SeqCst);
    let _ = app.emit_to("editor", "editor:capture", meta);
    show_editor(&app);
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.hide();
    }
    show_editor(&app);
    state.busy.store(false, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
fn cancel_capture(app: AppHandle) {
    let state = app.state::<AppState>();
    *state.capture.lock().unwrap() = None;
    state.busy.store(false, Ordering::SeqCst);
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.hide();
    }
}

// ── Editor commands ───────────────────────────────────────────────────────────

#[tauri::command]
fn take_editor_pending(state: tauri::State<'_, AppState>) -> bool {
    state.editor_pending.swap(false, Ordering::SeqCst)
}

#[tauri::command]
fn get_crop(state: tauri::State<'_, AppState>) -> Result<Response, String> {
    let guard = state.crop.lock().unwrap();
    let shot = guard.as_ref().ok_or("no crop")?;
    Ok(Response::new(shot.to_wire()))
}

#[tauri::command]
fn request_capture(app: AppHandle) {
    start_capture(&app);
}

#[tauri::command]
async fn copy_image(request: Request<'_>) -> Result<(), String> {
    let width: usize = header(&request, "x-width")?.parse().map_err(|_| "invalid width")?;
    let height: usize = header(&request, "x-height")?.parse().map_err(|_| "invalid height")?;
    let bytes = raw_body(&request)?;
    if bytes.len() != width * height * 4 {
        return Err("image byte length mismatch".into());
    }
    tauri::async_runtime::spawn_blocking(move || write_clipboard_image(width, height, bytes))
        .await
        .map_err(|e| e.to_string())?
}

fn write_clipboard_image(width: usize, height: usize, bytes: Vec<u8>) -> Result<(), String> {
    let mut last = String::new();
    for attempt in 1..=12u32 {
        let res = arboard::Clipboard::new().and_then(|mut cb| {
            cb.set_image(arboard::ImageData {
                width,
                height,
                bytes: std::borrow::Cow::Borrowed(&bytes),
            })
        });
        match res {
            Ok(()) => return Ok(()),
            Err(arboard::Error::ConversionFailure) => return Err("clipboard conversion failure".into()),
            Err(err) => {
                last = err.to_string();
                std::thread::sleep(Duration::from_millis(25 * u64::from(attempt)));
            }
        }
    }
    Err(format!("clipboard busy: {last}"))
}

#[tauri::command]
fn save_png(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let name = header(&request, "x-filename")?;
    if name.contains(['/', '\\', ':']) || !name.ends_with(".png") {
        return Err("invalid filename".into());
    }
    let bytes = raw_body(&request)?;
    let dir = app.path().picture_dir().map_err(|e| e.to_string())?.join("shotpot");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(name);
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn get_pinned(state: tauri::State<'_, AppState>) -> Result<Response, String> {
    let guard = state.pinned.lock().unwrap();
    let shot = guard.as_ref().ok_or("no pinned image")?;
    Ok(Response::new(shot.to_wire()))
}

#[tauri::command]
fn pin_image(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let width: u32 = header(&request, "x-width")?.parse().map_err(|_| "invalid width")?;
    let height: u32 = header(&request, "x-height")?.parse().map_err(|_| "invalid height")?;
    let bytes = raw_body(&request)?;
    if bytes.len() != (width as usize) * (height as usize) * 4 {
        return Err("image byte length mismatch".into());
    }
    *app.state::<AppState>().pinned.lock().unwrap() = Some(Shot {
        width,
        height,
        rgba: bytes,
    });
    if let Some(pin) = app.get_webview_window("pin") {
        disable_window_transitions(&pin);
        let max_w = 720.0_f64;
        let max_h = 520.0_f64;
        let scale = (max_w / width as f64).min(max_h / height as f64).min(1.0);
        let tw = ((width as f64 * scale).round() as u32).max(160);
        let th = ((height as f64 * scale).round() as u32).max(120);
        let _ = pin.set_size(PhysicalSize::new(tw, th));
        let _ = pin.show();
        let _ = pin.set_always_on_top(true);
        let _ = pin.set_focus();
        let _ = app.emit_to("pin", "pin:refresh", ());
    }
    Ok(())
}

#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let res = std::process::Command::new("explorer")
        .arg(format!("/select,{path}"))
        .spawn();
    #[cfg(target_os = "macos")]
    let res = std::process::Command::new("open").args(["-R", &path]).spawn();
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let res = std::process::Command::new("xdg-open")
        .arg(std::path::Path::new(&path).parent().unwrap_or(std::path::Path::new(".")))
        .spawn();
    res.map(|_| ()).map_err(|e| e.to_string())
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::Shot;

    fn sample() -> Shot {
        let mut rgba = Vec::new();
        for y in 0..3u8 {
            for x in 0..4u8 {
                rgba.extend_from_slice(&[x, y, 10, 255]);
            }
        }
        Shot { width: 4, height: 3, rgba }
    }

    #[test]
    fn crop_extracts_exact_subrect() {
        let c = sample().crop(1, 1, 2, 2);
        assert_eq!((c.width, c.height), (2, 2));
        assert_eq!(c.rgba, vec![1, 1, 10, 255, 2, 1, 10, 255, 1, 2, 10, 255, 2, 2, 10, 255]);
    }

    #[test]
    fn crop_clamps_to_bounds() {
        let c = sample().crop(3, 2, 99, 99);
        assert_eq!((c.width, c.height), (1, 1));
    }

    #[test]
    fn wire_encodes_dimensions_header() {
        let w = sample().to_wire();
        assert_eq!(&w[0..4], &4u32.to_le_bytes());
        assert_eq!(&w[4..8], &3u32.to_le_bytes());
        assert_eq!(w.len(), 8 + 4 * 3 * 4);
    }
}

// ── Entry ─────────────────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_editor(app);
        }))
        .plugin(shortcut::plugin())
        .manage(AppState::default())
        .manage(shortcut::ShortcutStateStore::default())
        .invoke_handler(tauri::generate_handler![
            get_capture,
            capture_pending,
            overlay_ready,
            commit_selection,
            cancel_capture,
            get_crop,
            take_editor_pending,
            request_capture,
            copy_image,
            save_png,
            pin_image,
            get_pinned,
            reveal_path,
            settings::get_settings,
            settings::set_language,
            settings::get_system_state,
            settings::set_printscreen_enabled,
        ])
        .setup(|app| {
            let first_run = settings::load(app.handle());
            log_line(app.handle(), "shotpot starting");
            if let Some(editor) = app.get_webview_window("editor") {
                disable_window_transitions(&editor);
            }
            if let Some(overlay) = app.get_webview_window("overlay") {
                disable_window_transitions(&overlay);
            }
            shortcut::register_all(app.handle());
            tray::build(app.handle())?;
            if first_run {
                show_editor(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "editor" || window.label() == "pin" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("shotpot failed to start");
}
