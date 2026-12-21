<div align="center">
  <h1>shotpot</h1>
  <p>A small, offline screenshot editor for Windows. Capture a region, hide private details, mark what matters, and copy a clean image in seconds.</p>
  <p>
    <a href="https://github.com/raidshadowmc-sudo/shotpot/releases/latest">Download v0.1.1</a>
    &middot;
    <a href="#features">Features</a>
    &middot;
    <a href="#shortcuts">Shortcuts</a>
    &middot;
    <a href="#build-from-source">Build</a>
  </p>
</div>

<p align="center">
  <img src="docs/hero.gif" alt="shotpot editor framing a screenshot, applying Spotlight focus, blur redaction, and an arrow annotation" width="880" />
</p>

## Why shotpot

Most screenshot tools either send images to a server or hide basic edits behind subscriptions. shotpot runs locally on your computer with no accounts, no cloud uploads, and no background telemetry. The installer is 2.33 MiB, and the interface switches between English and Russian in one click.

## Features

### Capture and highlight

Press `Ctrl+Shift+S` (or enable `PrintScreen` in the top bar) to select any area on screen. While you aim, an 11x11 pixel loupe shows coordinates and the exact `#HEX` color under the cursor. Press `C` right inside the overlay to copy that color.

Inside the editor, Spotlight lets you draw attention to a single card or button. It lifts the selected area with a soft shadow and subtle zoom, and you can adjust background dimming, scale, and border thickness independently.

<p align="center">
  <img src="docs/capture-focus.gif" alt="Region capture overlay with 11x11 pixel loupe and Spotlight focus lift" width="800" />
</p>

### Hide private data and annotate

Standard blur and pixelation tools calculate output pixels from the hidden text underneath, which allows neural networks and tools like Depix to recover passwords, keys, and emails.

shotpot handles both Blur and Pixelate differently. Neither tool ever reads a single pixel inside a redacted box or within a 2px safety margin around its border. Adjacent or overlapping redactions are also masked out so one box can never sample pixels from another. Instead, shotpot smoothly interpolates the outer background border (using a median-filtered Coons patch) and synthesizes frosted decoy texture or mosaic tiles from a random cryptographic seed (`crypto.getRandomValues`). Because zero bits of the hidden area enter the output, there is nothing left for AI models or deconvolution tools to reverse.

For quick guides and bug reports, shotpot includes arrows, rectangles, ellipses, freehand drawing, auto-numbered step badges (`1`, `2`, `3`), inline text labels, an eyedropper, and cropping. Cropping is part of your undo history, so `Ctrl+Z` restores the full canvas if you change your mind.

<p align="center">
  <img src="docs/redact-annotate.gif" alt="Blur and pixelate redaction, arrow, step badges, text label, crop, and undo" width="800" />
</p>

### Style frames and pin on top

Pick from ten backgrounds, choose a solid custom color, or export with transparency. Sliders control padding, corner radius, shadow strength, and optional film grain. You can switch between window bar styles (`Dots`, `Dark`, or `None`), set aspect ratio presets (`Auto`, `16:9`, `4:3`, `1:1`), and add a subtle text watermark. Every slider has its own reset button, and your preferences are saved automatically.

When you need to compare a screenshot against another window, click `Pin` in the top bar. It opens a borderless floating copy that stays on top of everything. Scroll the mouse wheel over the pinned image to adjust its opacity from 35% to 100%, and double-click, right-click, or press `Esc` to close it.

<p align="center">
  <img src="docs/pin-style.gif" alt="Switching frame backgrounds, adjusting padding and corners, enabling watermark, and pinning the image on top" width="800" />
</p>

## Download and install

Grab the latest Windows installer from the [Releases page](https://github.com/raidshadowmc-sudo/shotpot/releases/latest):

- File: `shotpot_0.1.1_x64-setup.exe` (Windows 10/11 x64)
- Saved PNG files go to `Pictures/shotpot` by default
- If `Ctrl+Shift+S` is already taken by another app, shotpot automatically falls back to `Alt+Shift+S`, `Ctrl+Alt+S`, or `F9`

You can also paste any image from the clipboard (`Ctrl+V`), open a file from disk, or drag and drop an image directly onto the canvas.

## Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+S` | Capture a screen region (global) |
| `PrintScreen` | Capture a region when enabled in the top bar |
| `C` (in overlay) | Copy `#HEX` color under cursor |
| `V` | Select, move, and resize elements |
| `T` | Add a text label |
| `I` | Pick a `#HEX` color from the image |
| `C` (in editor) | Crop (`Enter` to apply, `Esc` to cancel) |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / Redo (including crop) |
| `Delete` / `Backspace` | Remove the selected element |
| `Ctrl+V` / `Ctrl+C` / `Ctrl+S` | Paste / Copy image / Save PNG |
| `Ctrl+Wheel` / `Ctrl+0` | Zoom in or out / Reset zoom |
| `Space + Drag` / `Middle Drag` | Pan around the canvas |
| `Alt+Wheel` / `Shift+Wheel` | Scroll horizontally |

All editor shortcuts are bound by physical key position, so they work the same on English and Russian keyboard layouts.

## Privacy

- Zero-leak redaction: Blur and Pixelate never read hidden pixels, verified by automated bit-for-bit tests (`npm run test:redact`)
- No network requests, accounts, analytics, or crash uploads
- Strict Content Security Policy (`default-src 'self'`)
- `IBM Plex Sans` (Latin and Cyrillic) is bundled inside the app
- Window transitions are disabled during capture so shotpot does not appear inside your screenshot

## Build from source

Requirements: Node.js 22+, Rust 1.92+ (`stable-x86_64-pc-windows-msvc`), and the Microsoft WebView2 runtime.

```powershell
npm install
npm run test:redact
npm run build
cd src-tauri
cargo test --lib
cd ..
npm run tauri build
```

The built NSIS installer will appear at `src-tauri/target/release/bundle/nsis/shotpot_0.1.1_x64-setup.exe`.

## License

MIT. See [LICENSE](LICENSE) for details.
