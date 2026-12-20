# shotpot

Fast, lightweight, **100% offline** Windows screenshot beautifier, redactor, and annotator built with **Tauri 2 + Rust + TypeScript**.

- Zero telemetry, zero accounts, zero network calls
- Strict CSP (`default-src 'self'`), bundled `IBM Plex Sans` (Latin + Cyrillic)
- Compact `2.33 MiB` NSIS installer

## Features

- **Instant capture:** Global hotkey (`Ctrl+Shift+S`, with automatic fallback to `Alt+Shift+S` / `Ctrl+Alt+S` / `F9` + optional `PrintScreen` toggle), instant DWM transition disable to prevent window ghosting
- **Overlay magnifier loupe:** 11×11 pixel grid under cursor with live coordinates and `#HEX` readout (`C` copies color right from overlay)
- **Open anything:** Paste from clipboard (`Ctrl+V`), open image file, or drag & drop directly onto the canvas
- **Floating Spotlight (Focus):** Lifts selected region(s) with two-layer soft elevation shadow, optional dimming (`0%` to `88%`), lift scale (`100%` to `135%`), and customizable colored border (`0px` to `8px`)
- **Irreversible privacy redaction:** Multi-pass blur and pixelate mosaic baked directly on export
- **Annotations & ShareX-inspired tools:** Select/move/resize (`V`), arrow, rectangle, ellipse, freehand pen, auto-numbered step badges (`1, 2, 3`), inline text labels (`T`), `#HEX` eyedropper (`I`), undoable in-editor crop (`C`), and live Elements list
- **Framing & export:** 10 studio backgrounds + custom color picker + film grain, padding, corner radius, shadow, window chrome (`Dots / Dark / None`), aspect ratios (`Auto / 16:9 / 4:3 / 1:1`), offline watermark, per-slider `↺` reset buttons, `localStorage` persistence, retry-hardened clipboard copy (`Ctrl+C`), save PNG to `Pictures/shotpot/` (`Ctrl+S`), and **Pin to top** floating reference window (scroll wheel adjusts opacity)
- **Viewport controls:** Smooth zoom (`Ctrl+Wheel`, `Ctrl++`, `Ctrl+-`, `Ctrl+0`), pan (`Space + Drag`, Middle Mouse drag, `Wheel`, `Alt/Shift + Wheel`)
- **Bilingual UI:** Russian and English (`RU / EN` toggle) with layout-independent hotkeys (`ev.code`)

## Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+S` / `PrintScreen` | New region capture (global) |
| `C` (in overlay) | Copy `#HEX` color under cursor |
| `V` | Select / move / resize |
| `T` | Text label |
| `I` | Eyedropper (`#HEX`) |
| `C` (in editor) | Crop canvas (`Enter` applies, `Esc` cancels) |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / Redo (including crop) |
| `Del` / `Backspace` | Delete selected element |
| `Ctrl+V` / `Ctrl+C` / `Ctrl+S` | Paste / Copy / Save PNG |
| `Ctrl+Wheel` / `Ctrl+0` | Zoom / Reset view |
| `Space + Drag` / `Middle Drag` | Pan canvas |
| `Alt+Wheel` / `Shift+Wheel` | Horizontal pan |

## Build from source

Requirements: Node.js 22+, Rust 1.92+ (`stable-x86_64-pc-windows-msvc`), WebView2 runtime.

```powershell
npm install
npm run build
cd src-tauri && cargo test --lib && cd ..
npm run tauri build
```

Output installer: `src-tauri/target/release/bundle/nsis/shotpot_0.1.0_x64-setup.exe`.

## License

MIT
