import { listen } from "@tauri-apps/api/event";
import { cancelCapture, capturePending, commitSelection, getCapture, getSettings, overlayReady } from "../lib/ipc";
import { COPY } from "../lib/i18n";

const canvas = document.getElementById("overlay-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const hintEl = document.getElementById("overlay-hint") as HTMLDivElement;

let imgCanvas: HTMLCanvasElement | null = null;
let imgCtx: CanvasRenderingContext2D | null = null;
let imgW = 0;
let imgH = 0;
let dragging = false;
let sx = 0;
let sy = 0;
let cx = 0;
let cy = 0;
let lastHex = "#000000";

function sampleHex(px: number, py: number): string {
  if (!imgCtx) return "#000000";
  const x = Math.max(0, Math.min(imgW - 1, Math.round(px)));
  const y = Math.max(0, Math.min(imgH - 1, Math.round(py)));
  const d = imgCtx.getImageData(x, y, 1, 1).data;
  return `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

function drawLoupe(): void {
  if (!imgCanvas || !imgCtx) return;
  const dpi = Math.max(1, canvas.width / Math.max(1, window.innerWidth));
  const cells = 11; // odd so center pixel is exact
  const half = Math.floor(cells / 2);
  const cellPx = Math.round(9 * dpi);
  const gridSize = cells * cellPx;
  const footerH = Math.round(38 * dpi);
  const pad = Math.round(18 * dpi);

  let lx = cx + pad;
  let ly = cy + pad;
  if (lx + gridSize + 8 > canvas.width) lx = cx - pad - gridSize;
  if (ly + gridSize + footerH + 8 > canvas.height) ly = cy - pad - gridSize - footerH;
  lx = Math.max(6, lx);
  ly = Math.max(6, ly);

  const px = Math.max(0, Math.min(imgW - 1, Math.round(cx)));
  const py = Math.max(0, Math.min(imgH - 1, Math.round(cy)));
  lastHex = sampleHex(px, py);

  ctx.save();
  // Floating card shadow & frame
  ctx.shadowColor = "rgba(0,0,0,0.65)";
  ctx.shadowBlur = 18 * dpi;
  ctx.fillStyle = "rgba(14, 14, 16, 0.96)";
  ctx.fillRect(lx - 2, ly - 2, gridSize + 4, gridSize + footerH + 4);
  ctx.shadowColor = "transparent";

  // Crisp magnified pixel grid
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(imgCanvas, px - half, py - half, cells, cells, lx, ly, gridSize, gridSize);

  // Subtle pixel gridlines
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = Math.max(0.75, 0.75 * dpi);
  for (let i = 1; i < cells; i++) {
    ctx.beginPath();
    ctx.moveTo(lx + i * cellPx, ly);
    ctx.lineTo(lx + i * cellPx, ly + gridSize);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(lx, ly + i * cellPx);
    ctx.lineTo(lx + gridSize, ly + i * cellPx);
    ctx.stroke();
  }

  // Highlighted center pixel crosshair box
  const midX = lx + half * cellPx;
  const midY = ly + half * cellPx;
  ctx.strokeStyle = "#fafafa";
  ctx.lineWidth = Math.max(1.5, 1.5 * dpi);
  ctx.strokeRect(midX, midY, cellPx, cellPx);

  // Outer crisp border
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = Math.max(1, dpi);
  ctx.strokeRect(lx - 1, ly - 1, gridSize + 2, gridSize + footerH + 2);

  // Footer: color swatch + HEX + coords
  const fy = ly + gridSize;
  const sw = Math.round(12 * dpi);
  ctx.fillStyle = lastHex;
  ctx.fillRect(lx + 7 * dpi, fy + 8 * dpi, sw, sw);
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.strokeRect(lx + 7 * dpi, fy + 8 * dpi, sw, sw);

  ctx.fillStyle = "#fafafa";
  ctx.font = `600 ${Math.round(11 * dpi)}px "IBM Plex Sans", "Segoe UI", sans-serif`;
  ctx.fillText(lastHex, lx + 24 * dpi, fy + 18 * dpi);

  ctx.fillStyle = "#a1a1aa";
  ctx.font = `500 ${Math.round(10 * dpi)}px "IBM Plex Sans", "Segoe UI", sans-serif`;
  ctx.fillText(`${px}, ${py}`, lx + 7 * dpi, fy + 31 * dpi);
  ctx.restore();
}

function draw(): void {
  if (!imgCanvas) return;
  const cw = canvas.width;
  const ch = canvas.height;
  ctx.drawImage(imgCanvas, 0, 0, cw, ch);
  ctx.fillStyle = "rgba(8, 8, 12, 0.54)";
  ctx.fillRect(0, 0, cw, ch);

  if (dragging) {
    const x = Math.min(sx, cx);
    const y = Math.min(sy, cy);
    const w = Math.abs(cx - sx);
    const h = Math.abs(cy - sy);
    if (w > 1 && h > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.drawImage(imgCanvas, 0, 0, cw, ch);
      ctx.restore();

      ctx.strokeStyle = "#fafafa";
      ctx.lineWidth = Math.max(1.5, cw / window.innerWidth);
      ctx.strokeRect(x, y, w, h);

      // Dimensions badge
      const scaleX = imgW / cw;
      const scaleY = imgH / ch;
      const label = `${Math.round(w * scaleX)} × ${Math.round(h * scaleY)}`;
      ctx.font = `600 ${Math.round(12 * (cw / window.innerWidth))}px "IBM Plex Sans", "Segoe UI", sans-serif`;
      const tw = ctx.measureText(label).width;
      const bx = Math.min(cw - tw - 18, Math.max(8, x));
      const by = y > 32 ? y - 26 : y + 8;
      ctx.fillStyle = "rgba(12, 12, 14, 0.92)";
      ctx.fillRect(bx, by, tw + 14, 22);
      ctx.fillStyle = "#fafafa";
      ctx.fillText(label, bx + 7, by + 15);
    }
  } else {
    // Subtle optical crosshair
    ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, ch);
    ctx.moveTo(0, cy);
    ctx.lineTo(cw, cy);
    ctx.stroke();
    drawLoupe();
  }
}

function toCanvasCoords(ev: MouseEvent): [number, number] {
  const rect = canvas.getBoundingClientRect();
  return [
    ((ev.clientX - rect.left) / rect.width) * canvas.width,
    ((ev.clientY - rect.top) / rect.height) * canvas.height,
  ];
}

async function loadCapture(): Promise<void> {
  try {
    const settings = await getSettings();
    hintEl.textContent =
      settings.language === "ru"
        ? "Выдели область · C скопировать HEX · Esc отмена"
        : `${COPY.en.overlayHint} · C copy HEX`;
  } catch {
    // ignore
  }
  const shot = await getCapture();
  imgW = shot.width;
  imgH = shot.height;
  canvas.width = shot.width;
  canvas.height = shot.height;
  imgCanvas = document.createElement("canvas");
  imgCanvas.width = shot.width;
  imgCanvas.height = shot.height;
  imgCtx = imgCanvas.getContext("2d", { willReadFrequently: true })!;
  imgCtx.putImageData(new ImageData(shot.rgba, shot.width, shot.height), 0, 0);
  dragging = false;
  cx = shot.width / 2;
  cy = shot.height / 2;
  draw();
  await overlayReady();
}

canvas.addEventListener("mousedown", (ev) => {
  if (ev.button !== 0 || !imgCanvas) return;
  [sx, sy] = toCanvasCoords(ev);
  cx = sx;
  cy = sy;
  dragging = true;
  draw();
});

window.addEventListener("mousemove", (ev) => {
  if (!imgCanvas) return;
  [cx, cy] = toCanvasCoords(ev);
  draw();
});

window.addEventListener("mouseup", async (ev) => {
  if (!dragging || ev.button !== 0 || !imgCanvas) return;
  dragging = false;
  const x = Math.round(Math.min(sx, cx));
  const y = Math.round(Math.min(sy, cy));
  const w = Math.round(Math.abs(cx - sx));
  const h = Math.round(Math.abs(cy - sy));
  if (w < 6 || h < 6) {
    draw();
    return;
  }
  await commitSelection(x, y, w, h);
});

window.addEventListener("keydown", async (ev) => {
  if (ev.key === "Escape") {
    dragging = false;
    await cancelCapture();
  } else if (ev.code === "KeyC" && !dragging) {
    void navigator.clipboard.writeText(lastHex).catch(() => {});
  }
});

window.addEventListener("contextmenu", async (ev) => {
  ev.preventDefault();
  dragging = false;
  await cancelCapture();
});

listen("overlay:capture", () => {
  void loadCapture();
});

void capturePending().then((pending) => {
  if (pending) void loadCapture();
});
