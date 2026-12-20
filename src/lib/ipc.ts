import { invoke } from "@tauri-apps/api/core";

export interface RawShot {
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

export interface Settings {
  language: "ru" | "en";
  printscreenEnabled: boolean;
}

export interface SystemState {
  platform: string;
  printscreenRegistered: boolean;
  snippingOwnsPrintscreen: boolean | null;
  shortcutLabel: string;
  fallbackLabel: string;
}

export function decodeWire(buffer: ArrayBuffer): RawShot {
  const view = new DataView(buffer);
  const width = view.getUint32(0, true);
  const height = view.getUint32(4, true);
  const copy = new Uint8ClampedArray(buffer.slice(8));
  return { width, height, rgba: copy };
}

export async function getCapture(): Promise<RawShot> {
  const buf = await invoke<ArrayBuffer>("get_capture");
  return decodeWire(buf);
}

export async function capturePending(): Promise<boolean> {
  return invoke<boolean>("capture_pending");
}

export async function getCrop(): Promise<RawShot> {
  const buf = await invoke<ArrayBuffer>("get_crop");
  return decodeWire(buf);
}

export async function overlayReady(): Promise<void> {
  await invoke("overlay_ready");
}

export async function commitSelection(x: number, y: number, width: number, height: number): Promise<void> {
  await invoke("commit_selection", { x, y, width, height });
}

export async function cancelCapture(): Promise<void> {
  await invoke("cancel_capture");
}

export async function takeEditorPending(): Promise<boolean> {
  return invoke<boolean>("take_editor_pending");
}

export async function requestCapture(): Promise<void> {
  await invoke("request_capture");
}

export async function copyImage(width: number, height: number, rgba: Uint8ClampedArray): Promise<void> {
  const body = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  await invoke("copy_image", body, {
    headers: {
      "x-width": String(width),
      "x-height": String(height),
    },
  });
}

export async function pinImage(width: number, height: number, rgba: Uint8ClampedArray): Promise<void> {
  const body = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  await invoke("pin_image", body, {
    headers: {
      "x-width": String(width),
      "x-height": String(height),
    },
  });
}

export async function getPinned(): Promise<RawShot> {
  const buf = await invoke<ArrayBuffer>("get_pinned");
  return decodeWire(buf);
}

export async function savePng(filename: string, bytes: Uint8Array): Promise<string> {
  return invoke<string>("save_png", bytes, {
    headers: { "x-filename": filename },
  });
}

export async function revealPath(path: string): Promise<void> {
  await invoke("reveal_path", { path });
}

export async function getSettings(): Promise<Settings> {
  return invoke<Settings>("get_settings");
}

export async function setLanguage(language: "ru" | "en"): Promise<Settings> {
  return invoke<Settings>("set_language", { language });
}

export async function getSystemState(): Promise<SystemState> {
  return invoke<SystemState>("get_system_state");
}

export async function setPrintscreenEnabled(enabled: boolean): Promise<SystemState> {
  return invoke<SystemState>("set_printscreen_enabled", { enabled });
}
