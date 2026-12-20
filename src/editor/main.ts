import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  copyImage,
  getCrop,
  getSettings,
  getSystemState,
  pinImage,
  requestCapture,
  revealPath,
  savePng,
  setLanguage,
  setPrintscreenEnabled,
  takeEditorPending,
} from "../lib/ipc";
import { COPY, type Lang } from "../lib/i18n";
import { BG_PRESETS, STROKE_COLORS } from "../lib/presets";

type Tool = "select" | "spotlight" | "blur" | "pixel" | "arrow" | "rect" | "ellipse" | "pen" | "step" | "text" | "eyedrop" | "crop";
type WmPos = "tl" | "tr" | "bl" | "br";
type Chrome = "none" | "dots" | "dark";
type Ratio = "auto" | "16:9" | "4:3" | "1:1";
type Handle = "move" | "nw" | "ne" | "sw" | "se" | "p1" | "p2";

interface Point {
  x: number;
  y: number;
}

interface Annotation {
  tool: Exclude<Tool, "select" | "eyedrop" | "crop">;
  color: string;
  size: number;
  borderWidth?: number;
  text?: string;
  stepNum?: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  points?: Point[];
}

interface HistoryEntry {
  annotations: Annotation[];
  source?: HTMLCanvasElement;
}

interface DragOp {
  index: number;
  handle: Handle;
  startX: number;
  startY: number;
  orig: Annotation;
  snapshot: Annotation[];
  moved: boolean;
}

const ICONS: Record<string, string> = {
  select: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 3l14 9-6.5 1.5L10 20 5 3z"/></svg>`,
  spotlight: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="3" stroke-opacity="0.4"/><rect x="7" y="8" width="10" height="8" rx="2" fill="currentColor" fill-opacity="0.22"/></svg>`,
  blur: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/><circle cx="12" cy="12" r="4" fill="currentColor" fill-opacity="0.35"/></svg>`,
  pixel: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="5" height="5" rx="1"/><rect x="10" y="4" width="5" height="5" rx="1" opacity="0.5"/><rect x="16" y="4" width="4" height="5" rx="1"/><rect x="4" y="10" width="5" height="5" rx="1" opacity="0.5"/><rect x="10" y="10" width="5" height="5" rx="1"/><rect x="16" y="10" width="4" height="5" rx="1" opacity="0.6"/><rect x="4" y="16" width="5" height="4" rx="1"/><rect x="10" y="16" width="5" height="4" rx="1" opacity="0.4"/><rect x="16" y="16" width="4" height="4" rx="1"/></svg>`,
  arrow: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="19" x2="19" y2="5"/><polyline points="10 5 19 5 19 14"/></svg>`,
  rect: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="5" width="16" height="14" rx="2.5"/></svg>`,
  ellipse: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="12" rx="9" ry="7"/></svg>`,
  pen: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
  step: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M10.5 9.5 12 8v8" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 16h4" stroke-linecap="round"/></svg>`,
  text: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5h16v2"/><path d="M12 5v14"/><path d="M9 19h6"/></svg>`,
  eyedrop: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg>`,
  crop: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>`,
  undo: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>`,
  redo: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/></svg>`,
  del: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
  clear: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M9 6V4h6v2"/></svg>`,
};

// DOM references
const canvas = document.getElementById("preview-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const stage = document.getElementById("stage") as HTMLElement;
const emptyState = document.getElementById("empty-state") as HTMLElement;
const fileInput = document.getElementById("file-input") as HTMLInputElement;
const toast = document.getElementById("toast") as HTMLElement;
const toastText = document.getElementById("toast-text") as HTMLElement;
const toastAction = document.getElementById("toast-action") as HTMLButtonElement;

const DEFAULTS = {
  padding: 56,
  radius: 16,
  shadow: 55,
  strength: 14,
  dimPercent: 0,
  zoomPercent: 106,
  spotBorder: 2,
  chrome: "dots" as Chrome,
  ratio: "auto" as Ratio,
  useGrain: true,
};

// State
let lang: Lang = "ru";
let sourceCanvas: HTMLCanvasElement | null = null;
let grainCanvas: HTMLCanvasElement | null = null;
let activeTool: Tool = "spotlight";
let activeColor = STROKE_COLORS[0];
let activeBg = BG_PRESETS[0].id;
let solidColor = "#1e2438";
let useGrain = DEFAULTS.useGrain;
let padding = DEFAULTS.padding;
let radius = DEFAULTS.radius;
let shadow = DEFAULTS.shadow;
let strength = DEFAULTS.strength;
let dimPercent = DEFAULTS.dimPercent;
let zoomPercent = DEFAULTS.zoomPercent;
let spotBorder = DEFAULTS.spotBorder;
let chrome: Chrome = DEFAULTS.chrome;
let ratio: Ratio = DEFAULTS.ratio;
let wmEnabled = false;
let wmText = "@shotpot";
let wmOpacity = 45;
let wmPos: WmPos = "br";
let cropRect: { x1: number; y1: number; x2: number; y2: number } | null = null;
let cropDragging = false;
let annotations: Annotation[] = [];
let undoStack: HistoryEntry[] = [];
let redoStack: HistoryEntry[] = [];
let selectedIndex = -1;
let draft: Annotation | null = null;
let dragOp: DragOp | null = null;
let drawRect = { x: 0, y: 0, w: 0, h: 0 };
let prtscEnabled = false;
let toastTimer: number | undefined;
let viewZoom = 1;
let panX = 0;
let panY = 0;
let spaceDown = false;
let panDrag: { startX: number; startY: number; origX: number; origY: number } | null = null;

const inlineTextInput = document.getElementById("inline-text-input") as HTMLInputElement;
const PREFS_KEY = "shotpot:prefs:v1";

function savePrefs(): void {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        activeBg,
        solidColor,
        useGrain,
        padding,
        radius,
        shadow,
        strength,
        dimPercent,
        zoomPercent,
        spotBorder,
        chrome,
        ratio,
        activeColor,
        wmEnabled,
        wmText,
        wmOpacity,
        wmPos,
      }),
    );
  } catch {
    // ignore storage errors
  }
}

function loadPrefs(): void {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return;
    const p = JSON.parse(raw) as Partial<Record<string, unknown>>;
    if (typeof p.activeBg === "string" && BG_PRESETS.some((b) => b.id === p.activeBg)) activeBg = p.activeBg;
    if (typeof p.solidColor === "string") solidColor = p.solidColor;
    if (typeof p.useGrain === "boolean") useGrain = p.useGrain;
    if (typeof p.padding === "number") padding = p.padding;
    if (typeof p.radius === "number") radius = p.radius;
    if (typeof p.shadow === "number") shadow = p.shadow;
    if (typeof p.strength === "number") strength = p.strength;
    if (typeof p.dimPercent === "number") dimPercent = p.dimPercent;
    if (typeof p.zoomPercent === "number") zoomPercent = p.zoomPercent;
    if (typeof p.spotBorder === "number") spotBorder = p.spotBorder;
    if (p.chrome === "none" || p.chrome === "dots" || p.chrome === "dark") chrome = p.chrome;
    if (p.ratio === "auto" || p.ratio === "16:9" || p.ratio === "4:3" || p.ratio === "1:1") ratio = p.ratio;
    if (typeof p.activeColor === "string") activeColor = p.activeColor;
    if (typeof p.wmEnabled === "boolean") wmEnabled = p.wmEnabled;
    if (typeof p.wmText === "string") wmText = p.wmText;
    if (typeof p.wmOpacity === "number") wmOpacity = p.wmOpacity;
    if (p.wmPos === "tl" || p.wmPos === "tr" || p.wmPos === "bl" || p.wmPos === "br") wmPos = p.wmPos;
  } catch {
    // ignore corrupt prefs
  }
}

let pendingTextPoint: Point | null = null;

function clampPan(): void {
  const sRect = stage.getBoundingClientRect();
  const maxX = Math.max(240, (sRect.width * viewZoom) * 0.65);
  const maxY = Math.max(180, (sRect.height * viewZoom) * 0.65);
  panX = Math.max(-maxX, Math.min(maxX, panX));
  panY = Math.max(-maxY, Math.min(maxY, panY));
}

function applyViewTransform(): void {
  clampPan();
  canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${viewZoom})`;
  $("zoom-reset").textContent = `${Math.round(viewZoom * 100)}%`;
}

function setViewZoom(next: number, clientX?: number, clientY?: number): void {
  const clamped = Math.max(0.25, Math.min(4, Math.round(next * 100) / 100));
  if (clientX !== undefined && clientY !== undefined && Math.abs(clamped - viewZoom) > 1e-4) {
    // Use true content-box center of .viewport (accounts for right inspector padding!)
    const sRect = stage.getBoundingClientRect();
    const cs = getComputedStyle(stage);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const padT = parseFloat(cs.paddingTop) || 0;
    const padB = parseFloat(cs.paddingBottom) || 0;
    const cx = sRect.left + padL + (sRect.width - padL - padR) / 2;
    const cy = sRect.top + padT + (sRect.height - padT - padB) / 2;
    const relX = clientX - cx - panX;
    const relY = clientY - cy - panY;
    const factor = clamped / viewZoom;
    panX -= relX * (factor - 1);
    panY -= relY * (factor - 1);
  }
  viewZoom = clamped;
  applyViewTransform();
}

function resetView(): void {
  viewZoom = 1;
  panX = 0;
  panY = 0;
  applyViewTransform();
}

function $(id: string): HTMLElement {
  return document.getElementById(id)!;
}

function cloneList(list: Annotation[]): Annotation[] {
  return list.map((a) => ({
    ...a,
    points: a.points ? a.points.map((p) => ({ ...p })) : undefined,
  }));
}

function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  c.getContext("2d")!.drawImage(src, 0, 0);
  return c;
}

function pushUndo(snapshot?: Annotation[], sourceSnapshot?: HTMLCanvasElement): void {
  undoStack.push({
    annotations: cloneList(snapshot ?? annotations),
    source: sourceSnapshot ? cloneCanvas(sourceSnapshot) : undefined,
  });
  if (undoStack.length > 60) undoStack.shift();
  redoStack = [];
}

function boxOf(a: Annotation): { x: number; y: number; w: number; h: number } {
  if (a.tool === "step") {
    const r = Math.max(14, a.size * 1.15);
    return { x: a.x1 - r, y: a.y1 - r, w: r * 2, h: r * 2 };
  }
  if (a.tool === "text") {
    const fs = Math.max(16, a.size * 1.7);
    const estW = Math.max(fs, (a.text?.length ?? 4) * fs * 0.58);
    return { x: a.x1, y: a.y1 - fs, w: estW, h: fs * 1.25 };
  }
  if (a.tool === "pen" && a.points && a.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of a.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: minX, y: minY, w: Math.max(8, maxX - minX), h: Math.max(8, maxY - minY) };
  }
  const x = Math.min(a.x1, a.x2);
  const y = Math.min(a.y1, a.y2);
  return { x, y, w: Math.abs(a.x2 - a.x1), h: Math.abs(a.y2 - a.y1) };
}

function showToast(message: string, actionLabel?: string, onAction?: () => void): void {
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);
  toastText.textContent = message;
  if (actionLabel && onAction) {
    toastAction.textContent = actionLabel;
    toastAction.hidden = false;
    toastAction.onclick = () => {
      onAction();
      toast.hidden = true;
    };
  } else {
    toastAction.hidden = true;
    toastAction.onclick = null;
  }
  toast.hidden = false;
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, actionLabel ? 5000 : 2200);
}

function setActiveTab(tab: "frame" | "tool"): void {
  document.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  $("panel-frame").hidden = tab !== "frame";
  $("panel-tool").hidden = tab !== "tool";
}

function renderLayers(): void {
  const wrap = $("layers-list");
  $("layer-count").textContent = String(annotations.length);
  wrap.innerHTML = "";
  if (annotations.length === 0) {
    const empty = document.createElement("div");
    empty.className = "layers-empty";
    empty.textContent = COPY[lang].layersEmpty;
    wrap.appendChild(empty);
    return;
  }
  const names: Record<Exclude<Tool, "select" | "eyedrop" | "crop">, string> =
    lang === "ru"
      ? { spotlight: "Фокус", blur: "Блюр", pixel: "Пиксели", arrow: "Стрелка", rect: "Рамка", ellipse: "Овал", pen: "Карандаш", step: "Шаг", text: "Текст" }
      : { spotlight: "Focus", blur: "Blur", pixel: "Pixel", arrow: "Arrow", rect: "Rect", ellipse: "Ellipse", pen: "Pen", step: "Step", text: "Text" };
  annotations.forEach((a, idx) => {
    const row = document.createElement("div");
    row.className = "layer-item" + (idx === selectedIndex ? " active" : "");
    const meta = document.createElement("span");
    meta.className = "layer-meta";
    const dot = document.createElement("span");
    dot.className = "layer-dot";
    dot.style.background = a.tool === "blur" || a.tool === "pixel" ? "#a1a1aa" : a.color;
    const lbl = document.createElement("span");
    lbl.textContent = a.tool === "step" ? `${names.step} ${a.stepNum ?? idx + 1}` : a.tool === "text" ? `"${(a.text ?? "").slice(0, 14)}"` : `${names[a.tool]} #${idx + 1}`;
    meta.append(dot, lbl);
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "layer-rm";
    rm.innerHTML = `<svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg>`;
    rm.onclick = (ev) => {
      ev.stopPropagation();
      pushUndo();
      annotations.splice(idx, 1);
      if (selectedIndex === idx) selectedIndex = -1;
      else if (selectedIndex > idx) selectedIndex--;
      render();
    };
    row.onclick = () => {
      selectedIndex = idx;
      activeTool = "select";
      document.querySelectorAll<HTMLButtonElement>(".dock-btn[data-tool]").forEach((b) => {
        b.classList.toggle("active", b.dataset.tool === "select");
      });
      canvas.style.cursor = "default";
      render();
    };
    row.append(meta, rm);
    wrap.appendChild(row);
  });
}

function setActiveTool(next: Tool): void {
  activeTool = next;
  document.querySelectorAll<HTMLButtonElement>(".dock-btn[data-tool]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tool === next);
  });
  canvas.style.cursor = next === "select" ? "default" : "crosshair";
  if (next !== "select" && sourceCanvas) {
    setActiveTab("tool");
  }
  render();
}

function applyLocale(): void {
  const t = COPY[lang];
  $("btn-lang").textContent = lang.toUpperCase();
  $("btn-new").textContent = t.newShot;
  $("btn-paste").textContent = t.paste;
  $("btn-open").textContent = t.open;
  $("btn-copy").textContent = t.copy;
  $("btn-pin").textContent = t.pin;
  $("btn-save").textContent = t.save;
  $("btn-prtsc").textContent = prtscEnabled ? t.prtscOn : t.prtscOff;
  $("btn-prtsc").classList.toggle("is-on", prtscEnabled);
  $("empty-title").textContent = t.emptyTitle;
  $("empty-sub").textContent = t.emptySub;
  $("empty-capture").textContent = t.emptyCapture;
  $("empty-paste").textContent = t.paste;
  $("empty-open").textContent = t.open;
  $("tab-frame").textContent = t.tabFrame;
  $("tab-tool").textContent = t.tabTool;
  $("lbl-color").textContent = t.color;
  $("lbl-tool-params").textContent = t.toolParams;
  $("lbl-layers").textContent = t.layers;
  $("lbl-backgrounds").textContent = t.backgrounds;
  $("lbl-solid").textContent = t.solid;
  $("lbl-grain").textContent = t.grain;
  $("lbl-frame").textContent = t.frame;
  // Replace fuzzy font glyph with crisp optical reset SVG
  const resetSvg = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9L2.5 5.7"/><path d="M2.5 2.5v3.2h3.2"/></svg>`;
  $("btn-reset-frame").innerHTML = resetSvg;
  $("btn-reset-frame").title = t.resetFrame;
  document.querySelectorAll<HTMLButtonElement>(".slider-reset").forEach((b) => {
    b.innerHTML = resetSvg;
  });
  $("lbl-padding").textContent = t.padding;
  $("lbl-radius").textContent = t.radius;
  $("lbl-shadow").textContent = t.shadow;
  $("lbl-strength").textContent = t.strength;
  $("lbl-dim").textContent = t.dim;
  $("lbl-zoom").textContent = t.zoom;
  $("lbl-spot-border").textContent = t.spotBorder;
  $("lbl-chrome").textContent = t.chrome;
  $("chr-none").textContent = t.chromeNone;
  $("chr-dots").textContent = t.chromeDots;
  $("chr-dark").textContent = t.chromeDark;
  $("lbl-ratio").textContent = t.ratio;
  $("lbl-wm").textContent = t.wm;
  $("lbl-wm-on").textContent = t.wmOn;
  $("lbl-wm-opacity").textContent = t.wmOpacity;
  $("offline-label").textContent = t.offline;

  document.querySelectorAll<HTMLButtonElement>(".dock-btn[data-tool]").forEach((el) => {
    const key = el.dataset.tool as Tool;
    el.title = t.tools[key];
  });
  $("btn-undo").title = t.tools.undo;
  $("btn-redo").title = t.tools.redo;
  $("btn-del").title = t.tools.del;
  $("btn-clear").title = t.tools.clear;
  renderLayers();
}

function buildGrainPattern(): HTMLCanvasElement {
  if (grainCanvas) return grainCanvas;
  const g = document.createElement("canvas");
  g.width = 128;
  g.height = 128;
  const gctx = g.getContext("2d")!;
  const img = gctx.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 14;
  }
  gctx.putImageData(img, 0, 0);
  grainCanvas = g;
  return g;
}

function roundedRectPath(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

function computeCanvasSize(srcW: number, srcH: number): { cw: number; ch: number; barH: number; rx: number; ry: number } {
  const barH = chrome === "none" ? 0 : 34;
  const contentW = srcW + padding * 2;
  const contentH = srcH + barH + padding * 2;
  let cw = contentW;
  let ch = contentH;
  if (ratio !== "auto") {
    const [rw, rh] = ratio.split(":").map(Number);
    const target = rw / rh;
    if (cw / ch < target) {
      cw = Math.round(ch * target);
    } else {
      ch = Math.round(cw / target);
    }
  }
  const rx = Math.round((cw - srcW) / 2);
  const ry = Math.round((ch - (srcH + barH)) / 2) + barH;
  return { cw, ch, barH, rx, ry };
}

function drawRedactedSource(target: HTMLCanvasElement, src: HTMLCanvasElement, list: Annotation[]): void {
  target.width = src.width;
  target.height = src.height;
  const tctx = target.getContext("2d")!;
  tctx.drawImage(src, 0, 0);

  for (const a of list) {
    if (a.tool !== "blur" && a.tool !== "pixel") continue;
    const x = Math.max(0, Math.round(Math.min(a.x1, a.x2)));
    const y = Math.max(0, Math.round(Math.min(a.y1, a.y2)));
    const w = Math.min(src.width - x, Math.round(Math.abs(a.x2 - a.x1)));
    const h = Math.min(src.height - y, Math.round(Math.abs(a.y2 - a.y1)));
    if (w < 2 || h < 2) continue;

    if (a.tool === "blur") {
      const factor = Math.max(2, Math.round(a.size * 0.9));
      const sw = Math.max(1, Math.round(w / factor));
      const sh = Math.max(1, Math.round(h / factor));
      const tmp = document.createElement("canvas");
      tmp.width = sw;
      tmp.height = sh;
      const tmpCtx = tmp.getContext("2d")!;
      tmpCtx.imageSmoothingEnabled = true;
      tmpCtx.drawImage(target, x, y, w, h, 0, 0, sw, sh);
      tctx.save();
      tctx.beginPath();
      tctx.rect(x, y, w, h);
      tctx.clip();
      tctx.imageSmoothingEnabled = true;
      tctx.filter = `blur(${Math.max(2, Math.round(a.size * 0.5))}px)`;
      tctx.drawImage(tmp, 0, 0, sw, sh, x, y, w, h);
      tctx.filter = "none";
      tctx.restore();
    } else {
      const block = Math.max(4, Math.round(a.size * 1.1));
      const sw = Math.max(1, Math.ceil(w / block));
      const sh = Math.max(1, Math.ceil(h / block));
      const tmp = document.createElement("canvas");
      tmp.width = sw;
      tmp.height = sh;
      const tmpCtx = tmp.getContext("2d")!;
      tmpCtx.drawImage(target, x, y, w, h, 0, 0, sw, sh);
      tctx.save();
      tctx.imageSmoothingEnabled = false;
      tctx.drawImage(tmp, 0, 0, sw, sh, x, y, w, h);
      tctx.restore();
    }
  }
}

function drawSpotlights(
  tctx: CanvasRenderingContext2D,
  redacted: HTMLCanvasElement,
  rx: number,
  ry: number,
  list: Annotation[],
): void {
  const spots = list.filter((a) => a.tool === "spotlight" && Math.abs(a.x2 - a.x1) > 4 && Math.abs(a.y2 - a.y1) > 4);
  if (spots.length === 0) return;

  // Optional dimming only when dimPercent > 0 (default 0% keeps the shot crisp and bright!)
  if (dimPercent > 0) {
    tctx.save();
    tctx.fillStyle = `rgba(6, 8, 16, ${dimPercent / 100})`;
    tctx.fillRect(rx, ry, redacted.width, redacted.height);
    tctx.restore();
  }

  const scale = zoomPercent / 100;

  for (const a of spots) {
    const b = boxOf(a);
    const dw = b.w * scale;
    const dh = b.h * scale;
    const dx = rx + b.x - (dw - b.w) / 2;
    const dy = ry + b.y - (dh - b.h) / 2;
    const r = Math.min(14, b.w / 4, b.h / 4);
    const bw = a.borderWidth ?? spotBorder;

    // Layer 1: wide soft ambient floating shadow (levitating card feel)
    tctx.save();
    tctx.shadowColor = "rgba(0, 0, 0, 0.52)";
    tctx.shadowBlur = Math.round(32 + (scale - 1) * 90);
    tctx.shadowOffsetY = Math.round(14 + (scale - 1) * 55);
    tctx.fillStyle = "#0e1015";
    roundedRectPath(tctx, dx, dy, dw, dh, r);
    tctx.fill();
    tctx.restore();

    // Layer 2: tighter contact shadow for crisp depth separation
    tctx.save();
    tctx.shadowColor = "rgba(0, 0, 0, 0.36)";
    tctx.shadowBlur = 12;
    tctx.shadowOffsetY = 4;
    tctx.fillStyle = "#0e1015";
    roundedRectPath(tctx, dx, dy, dw, dh, r);
    tctx.fill();
    tctx.restore();

    // Sharp lifted cutout from the redacted screenshot (blur inside stays redacted!)
    tctx.save();
    roundedRectPath(tctx, dx, dy, dw, dh, r);
    tctx.clip();
    tctx.drawImage(redacted, b.x, b.y, b.w, b.h, dx, dy, dw, dh);
    tctx.restore();

    // Optional colored outline border (uses swatch color!) or subtle glass rim at 0px
    tctx.save();
    if (bw > 0) {
      roundedRectPath(tctx, dx, dy, dw, dh, r);
      tctx.strokeStyle = a.color;
      tctx.lineWidth = bw;
      tctx.stroke();
    } else {
      roundedRectPath(tctx, dx + 0.5, dy + 0.5, dw - 1, dh - 1, r);
      tctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
      tctx.lineWidth = 1;
      tctx.stroke();
    }
    tctx.restore();
  }
}

function drawVectorAnnotations(tctx: CanvasRenderingContext2D, ox: number, oy: number, list: Annotation[]): void {
  for (const a of list) {
    if (a.tool === "blur" || a.tool === "pixel" || a.tool === "spotlight") continue;
    tctx.save();
    tctx.strokeStyle = a.color;
    tctx.fillStyle = a.color;
    tctx.lineWidth = Math.max(2, a.size * 0.35);
    tctx.lineCap = "round";
    tctx.lineJoin = "round";
    if (a.tool === "rect") {
      const x = ox + Math.min(a.x1, a.x2);
      const y = oy + Math.min(a.y1, a.y2);
      const w = Math.abs(a.x2 - a.x1);
      const h = Math.abs(a.y2 - a.y1);
      roundedRectPath(tctx, x, y, w, h, 6);
      tctx.stroke();
    } else if (a.tool === "ellipse") {
      const cx = ox + (a.x1 + a.x2) / 2;
      const cy = oy + (a.y1 + a.y2) / 2;
      const rx = Math.abs(a.x2 - a.x1) / 2;
      const ry = Math.abs(a.y2 - a.y1) / 2;
      tctx.beginPath();
      tctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      tctx.stroke();
    } else if (a.tool === "arrow") {
      const x1 = ox + a.x1;
      const y1 = oy + a.y1;
      const x2 = ox + a.x2;
      const y2 = oy + a.y2;
      const len = Math.hypot(x2 - x1, y2 - y1);
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(13, Math.min(len * 0.65, tctx.lineWidth * 3.2));
      const baseX = x2 - Math.cos(angle) * head * 0.72;
      const baseY = y2 - Math.sin(angle) * head * 0.72;
      if (len > head * 0.5) {
        tctx.lineCap = "round";
        tctx.beginPath();
        tctx.moveTo(x1, y1);
        tctx.lineTo(baseX, baseY);
        tctx.stroke();
      }
      tctx.beginPath();
      tctx.moveTo(x2, y2);
      tctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6.2), y2 - head * Math.sin(angle - Math.PI / 6.2));
      tctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6.2), y2 - head * Math.sin(angle + Math.PI / 6.2));
      tctx.closePath();
      tctx.fill();
    } else if (a.tool === "pen" && a.points && a.points.length > 1) {
      tctx.beginPath();
      tctx.moveTo(ox + a.points[0].x, oy + a.points[0].y);
      for (let i = 1; i < a.points.length; i++) {
        tctx.lineTo(ox + a.points[i].x, oy + a.points[i].y);
      }
      tctx.stroke();
    } else if (a.tool === "step") {
      const r = Math.max(14, a.size * 1.15);
      const cx = ox + a.x1;
      const cy = oy + a.y1;
      tctx.shadowColor = "rgba(0, 0, 0, 0.45)";
      tctx.shadowBlur = 10;
      tctx.shadowOffsetY = 3;
      tctx.beginPath();
      tctx.arc(cx, cy, r, 0, Math.PI * 2);
      tctx.fillStyle = a.color;
      tctx.fill();
      tctx.shadowColor = "transparent";
      tctx.lineWidth = 2;
      tctx.strokeStyle = "rgba(255,255,255,0.92)";
      tctx.stroke();
      tctx.fillStyle = a.color.toLowerCase() === "#f8fafc" || a.color.toLowerCase() === "#fbbf24" ? "#09090b" : "#ffffff";
      tctx.font = `700 ${Math.round(r * 1.12)}px "IBM Plex Sans", sans-serif`;
      tctx.textAlign = "center";
      tctx.textBaseline = "middle";
      tctx.fillText(String(a.stepNum ?? 1), cx, cy + 1);
    } else if (a.tool === "text" && a.text) {
      const fs = Math.max(16, a.size * 1.7);
      tctx.font = `600 ${Math.round(fs)}px "IBM Plex Sans", sans-serif`;
      tctx.textBaseline = "alphabetic";
      tctx.textAlign = "left";
      tctx.shadowColor = "rgba(0, 0, 0, 0.72)";
      tctx.shadowBlur = 8;
      tctx.shadowOffsetY = 2;
      tctx.fillStyle = a.color;
      tctx.fillText(a.text, ox + a.x1, oy + a.y1);
    }
    tctx.restore();
  }
}

function drawSelectionUI(tctx: CanvasRenderingContext2D, ox: number, oy: number): void {
  if (selectedIndex < 0 || selectedIndex >= annotations.length) return;
  const a = annotations[selectedIndex];
  const scaleRatio = Math.max(1, canvas.width / Math.max(1, canvas.getBoundingClientRect().width));
  const hr = 6 * scaleRatio;

  tctx.save();
  tctx.strokeStyle = "#fafafa";
  tctx.fillStyle = "#09090b";
  tctx.lineWidth = 1.6 * scaleRatio;

  const drawHandle = (hx: number, hy: number) => {
    tctx.beginPath();
    tctx.arc(hx, hy, hr, 0, Math.PI * 2);
    tctx.fill();
    tctx.stroke();
  };

  if (a.tool === "arrow") {
    tctx.setLineDash([5 * scaleRatio, 4 * scaleRatio]);
    tctx.beginPath();
    tctx.moveTo(ox + a.x1, oy + a.y1);
    tctx.lineTo(ox + a.x2, oy + a.y2);
    tctx.stroke();
    tctx.setLineDash([]);
    drawHandle(ox + a.x1, oy + a.y1);
    drawHandle(ox + a.x2, oy + a.y2);
  } else {
    const b = boxOf(a);
    tctx.setLineDash([6 * scaleRatio, 4 * scaleRatio]);
    tctx.strokeRect(ox + b.x, oy + b.y, b.w, b.h);
    tctx.setLineDash([]);
    if (a.tool !== "pen" && a.tool !== "step" && a.tool !== "text") {
      drawHandle(ox + b.x, oy + b.y);
      drawHandle(ox + b.x + b.w, oy + b.y);
      drawHandle(ox + b.x, oy + b.y + b.h);
      drawHandle(ox + b.x + b.w, oy + b.y + b.h);
    }
  }
  tctx.restore();
}

function render(forExport = false): void {
  if (!sourceCanvas) {
    canvas.hidden = true;
    $("zoom-hud").hidden = true;
    emptyState.hidden = false;
    $("dims-label").textContent = "0 × 0";
    return;
  }
  canvas.hidden = false;
  $("zoom-hud").hidden = false;
  emptyState.hidden = true;

  const list = draft ? [...annotations, draft] : annotations;
  const { cw, ch, barH, rx, ry } = computeCanvasSize(sourceCanvas.width, sourceCanvas.height);
  canvas.width = cw;
  canvas.height = ch;
  drawRect = { x: rx, y: ry, w: sourceCanvas.width, h: sourceCanvas.height };

  ctx.clearRect(0, 0, cw, ch);

  // Background
  const preset = BG_PRESETS.find((b) => b.id === activeBg) ?? BG_PRESETS[0];
  if (preset.kind === "gradient" && preset.colors) {
    const grad = ctx.createLinearGradient(0, 0, cw, ch);
    grad.addColorStop(0, preset.colors[0]);
    if (preset.colors[2]) {
      grad.addColorStop(0.54, preset.colors[1]);
      grad.addColorStop(1, preset.colors[2]);
    } else {
      grad.addColorStop(1, preset.colors[1]);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);
    if (useGrain) {
      const pat = ctx.createPattern(buildGrainPattern(), "repeat");
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, cw, ch);
      }
    }
  } else if (preset.kind === "solid") {
    ctx.fillStyle = solidColor;
    ctx.fillRect(0, 0, cw, ch);
  }

  // Drop shadow behind framed shot
  const cardX = rx;
  const cardY = ry - barH;
  const cardW = sourceCanvas.width;
  const cardH = sourceCanvas.height + barH;

  if (shadow > 0) {
    ctx.save();
    ctx.shadowColor = `rgba(0, 0, 0, ${(shadow / 100) * 0.72})`;
    ctx.shadowBlur = Math.round(14 + shadow * 0.65);
    ctx.shadowOffsetY = Math.round(6 + shadow * 0.24);
    ctx.fillStyle = "#0e1015";
    roundedRectPath(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.fill();
    ctx.restore();
  }

  // Redact source irreversibly onto an offscreen canvas
  const redacted = document.createElement("canvas");
  drawRedactedSource(redacted, sourceCanvas, list);

  // Clip framed shot + optional window chrome
  ctx.save();
  roundedRectPath(ctx, cardX, cardY, cardW, cardH, radius);
  ctx.clip();

  if (chrome !== "none") {
    ctx.fillStyle = chrome === "dark" ? "#141722" : "#1f2330";
    ctx.fillRect(cardX, cardY, cardW, barH);
    const dotY = cardY + barH / 2;
    const dotColors = chrome === "dots" ? ["#ff5f57", "#febc2e", "#28c840"] : ["#475569", "#475569", "#475569"];
    dotColors.forEach((col, idx) => {
      ctx.beginPath();
      ctx.arc(cardX + 18 + idx * 20, dotY, 6, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    });
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(cardX, ry - 1, cardW, 1);
  }

  ctx.drawImage(redacted, rx, ry);
  ctx.restore();

  // Subtle glass edge border
  ctx.save();
  roundedRectPath(ctx, cardX + 0.5, cardY + 0.5, cardW - 1, cardH - 1, radius);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Spotlight cutouts float cleanly ABOVE the dimmed screenshot card (can even lift over edges!)
  drawSpotlights(ctx, redacted, rx, ry, list);

  // Vector annotations
  drawVectorAnnotations(ctx, rx, ry, list);

  // Draft outline hint for blur/pixel
  if (!forExport && draft && (draft.tool === "blur" || draft.tool === "pixel")) {
    const dx = rx + Math.min(draft.x1, draft.x2);
    const dy = ry + Math.min(draft.y1, draft.y2);
    const dw = Math.abs(draft.x2 - draft.x1);
    const dh = Math.abs(draft.y2 - draft.y1);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "#e0e7ff";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(dx, dy, dw, dh);
    ctx.restore();
  }

  // Selection handles (hidden during export!)
  if (!forExport) {
    drawSelectionUI(ctx, rx, ry);
  }

  // Offline watermark overlay
  if (wmEnabled && wmText.trim()) {
    ctx.save();
    ctx.font = `600 13px "IBM Plex Sans", "Segoe UI", sans-serif`;
    ctx.globalAlpha = wmOpacity / 100;
    const padWm = 14;
    const tw = ctx.measureText(wmText).width;
    const wx = wmPos.includes("l") ? padWm : cw - tw - padWm;
    const wy = wmPos.includes("t") ? padWm + 12 : ch - padWm;
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 6;
    ctx.fillStyle = "#fafafa";
    ctx.fillText(wmText, wx, wy);
    ctx.restore();
  }

  // Active in-editor crop overlay
  if (!forExport && cropRect) {
    const cx0 = rx + Math.min(cropRect.x1, cropRect.x2);
    const cy0 = ry + Math.min(cropRect.y1, cropRect.y2);
    const cw0 = Math.abs(cropRect.x2 - cropRect.x1);
    const ch0 = Math.abs(cropRect.y2 - cropRect.y1);
    if (cw0 > 2 && ch0 > 2) {
      ctx.save();
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.beginPath();
      ctx.rect(rx, ry, sourceCanvas.width, sourceCanvas.height);
      ctx.rect(cx0, cy0, cw0, ch0);
      ctx.fill("evenodd");
      ctx.strokeStyle = "#fafafa";
      ctx.lineWidth = 2;
      ctx.strokeRect(cx0, cy0, cw0, ch0);
      ctx.restore();
      $("crop-dims").textContent = `${Math.round(cw0)} × ${Math.round(ch0)}`;
      $("crop-bar").hidden = false;
    } else {
      $("crop-bar").hidden = true;
    }
  } else {
    $("crop-bar").hidden = true;
  }

  $("dims-label").textContent = `${cw} × ${ch}`;
  ($("btn-undo") as HTMLButtonElement).disabled = undoStack.length === 0;
  ($("btn-redo") as HTMLButtonElement).disabled = redoStack.length === 0;
  ($("btn-del") as HTMLButtonElement).disabled = selectedIndex < 0;
  ($("btn-clear") as HTMLButtonElement).disabled = annotations.length === 0;
  renderLayers();
}

function loadFromCanvas(next: HTMLCanvasElement): void {
  sourceCanvas = next;
  annotations = [];
  undoStack = [];
  redoStack = [];
  selectedIndex = -1;
  draft = null;
  dragOp = null;
  resetView();
  render();
}

async function loadImageBlob(blob: Blob): Promise<void> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext("2d")!.drawImage(bmp, 0, 0);
  bmp.close();
  loadFromCanvas(c);
}

async function loadPendingCrop(): Promise<void> {
  try {
    const shot = await getCrop();
    const c = document.createElement("canvas");
    c.width = shot.width;
    c.height = shot.height;
    c.getContext("2d")!.putImageData(new ImageData(shot.rgba, shot.width, shot.height), 0, 0);
    loadFromCanvas(c);
  } catch (err) {
    console.warn("no crop:", err);
  }
}

async function pasteFromClipboard(): Promise<void> {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imgType = item.types.find((tp) => tp.startsWith("image/"));
      if (imgType) {
        const blob = await item.getType(imgType);
        await loadImageBlob(blob);
        return;
      }
    }
    showToast(COPY[lang].pasteEmpty);
  } catch {
    showToast(COPY[lang].pasteEmpty);
  }
}

async function doPin(): Promise<void> {
  if (!sourceCanvas) return;
  try {
    render(true);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    render(false);
    await pinImage(canvas.width, canvas.height, data.data);
    showToast(COPY[lang].pinnedOk);
  } catch (err) {
    render(false);
    showToast(`${COPY[lang].error}: ${String(err)}`);
  }
}

function applyCrop(): void {
  if (!sourceCanvas || !cropRect) return;
  const x = Math.max(0, Math.round(Math.min(cropRect.x1, cropRect.x2)));
  const y = Math.max(0, Math.round(Math.min(cropRect.y1, cropRect.y2)));
  const w = Math.min(sourceCanvas.width - x, Math.round(Math.abs(cropRect.x2 - cropRect.x1)));
  const h = Math.min(sourceCanvas.height - y, Math.round(Math.abs(cropRect.y2 - cropRect.y1)));
  if (w < 8 || h < 8) {
    cropRect = null;
    render();
    return;
  }
  const next = document.createElement("canvas");
  next.width = w;
  next.height = h;
  next.getContext("2d")!.drawImage(sourceCanvas, x, y, w, h, 0, 0, w, h);
  pushUndo(annotations, sourceCanvas);
  sourceCanvas = next;
  annotations = annotations.map((a) => ({
    ...a,
    x1: a.x1 - x,
    y1: a.y1 - y,
    x2: a.x2 - x,
    y2: a.y2 - y,
    points: a.points ? a.points.map((p) => ({ x: p.x - x, y: p.y - y })) : undefined,
  }));
  cropRect = null;
  cropDragging = false;
  selectedIndex = -1;
  setActiveTool("select");
  resetView();
  showToast(`${COPY[lang].cropApplied}: ${w} × ${h}`);
}

async function doCopy(): Promise<void> {
  if (!sourceCanvas) return;
  try {
    render(true);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    render(false);
    await copyImage(canvas.width, canvas.height, data.data);
    showToast(COPY[lang].copied);
  } catch (err) {
    render(false);
    showToast(`${COPY[lang].error}: ${String(err)}`);
  }
}

function makeFilename(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `shotpot-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.png`;
}

async function doSave(): Promise<void> {
  if (!sourceCanvas) return;
  try {
    render(true);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    render(false);
    if (!blob) return;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const savedPath = await savePng(makeFilename(), bytes);
    showToast(`${COPY[lang].saved}: ${savedPath.split(/[\\/]/).pop()}`, COPY[lang].reveal, () => {
      void revealPath(savedPath);
    });
  } catch (err) {
    render(false);
    showToast(`${COPY[lang].error}: ${String(err)}`);
  }
}

function toSourceCoords(ev: MouseEvent): Point {
  const rect = canvas.getBoundingClientRect();
  const cx = ((ev.clientX - rect.left) / rect.width) * canvas.width;
  const cy = ((ev.clientY - rect.top) / rect.height) * canvas.height;
  return {
    x: Math.max(0, Math.min(drawRect.w, cx - drawRect.x)),
    y: Math.max(0, Math.min(drawRect.h, cy - drawRect.y)),
  };
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTest(p: Point): { index: number; handle: Handle } | null {
  const tol = Math.max(10, (12 * canvas.width) / Math.max(1, canvas.getBoundingClientRect().width));

  // Check selected handles first
  if (selectedIndex >= 0 && selectedIndex < annotations.length) {
    const a = annotations[selectedIndex];
    if (a.tool === "arrow") {
      if (Math.hypot(p.x - a.x1, p.y - a.y1) <= tol) return { index: selectedIndex, handle: "p1" };
      if (Math.hypot(p.x - a.x2, p.y - a.y2) <= tol) return { index: selectedIndex, handle: "p2" };
    } else if (a.tool !== "pen" && a.tool !== "step" && a.tool !== "text") {
      const b = boxOf(a);
      if (Math.hypot(p.x - b.x, p.y - b.y) <= tol) return { index: selectedIndex, handle: "nw" };
      if (Math.hypot(p.x - (b.x + b.w), p.y - b.y) <= tol) return { index: selectedIndex, handle: "ne" };
      if (Math.hypot(p.x - b.x, p.y - (b.y + b.h)) <= tol) return { index: selectedIndex, handle: "sw" };
      if (Math.hypot(p.x - (b.x + b.w), p.y - (b.y + b.h)) <= tol) return { index: selectedIndex, handle: "se" };
    }
  }

  // Hit test bodies top-to-bottom
  for (let i = annotations.length - 1; i >= 0; i--) {
    const a = annotations[i];
    if (a.tool === "arrow") {
      if (distToSegment(p.x, p.y, a.x1, a.y1, a.x2, a.y2) <= tol) {
        return { index: i, handle: "move" };
      }
    } else if (a.tool === "pen" && a.points) {
      for (let j = 1; j < a.points.length; j++) {
        if (distToSegment(p.x, p.y, a.points[j - 1].x, a.points[j - 1].y, a.points[j].x, a.points[j].y) <= tol) {
          return { index: i, handle: "move" };
        }
      }
    } else {
      const b = boxOf(a);
      if (p.x >= b.x - tol * 0.4 && p.x <= b.x + b.w + tol * 0.4 && p.y >= b.y - tol * 0.4 && p.y <= b.y + b.h + tol * 0.4) {
        return { index: i, handle: "move" };
      }
    }
  }
  return null;
}

function deleteSelected(): void {
  if (selectedIndex < 0 || selectedIndex >= annotations.length) return;
  pushUndo();
  annotations.splice(selectedIndex, 1);
  selectedIndex = -1;
  render();
  showToast(COPY[lang].deleted);
}

function initControls(): void {
  // Dock tool icons & inspector tabs
  document.querySelectorAll<HTMLButtonElement>(".tab-btn").forEach((b) => {
    b.onclick = () => setActiveTab((b.dataset.tab as "frame" | "tool") || "frame");
  });
  document.querySelectorAll<HTMLButtonElement>(".dock-btn[data-tool]").forEach((el) => {
    const key = el.dataset.tool as Tool;
    el.innerHTML = ICONS[key];
    el.onclick = () => setActiveTool(key);
  });
  $("btn-undo").innerHTML = ICONS.undo;
  $("btn-redo").innerHTML = ICONS.redo;
  $("btn-del").innerHTML = ICONS.del;
  $("btn-clear").innerHTML = ICONS.clear;

  // Swatches
  const swWrap = $("swatches");
  STROKE_COLORS.forEach((col, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch" + (i === 0 ? " active" : "");
    b.style.background = col;
    b.onclick = () => {
      activeColor = col;
      if (selectedIndex >= 0) {
        pushUndo();
        annotations[selectedIndex].color = col;
        render();
      }
      swWrap.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
      b.classList.add("active");
      savePrefs();
    };
    swWrap.appendChild(b);
  });

  // Backgrounds grid
  const bgGrid = $("bg-grid");
  BG_PRESETS.forEach((preset) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "bg-tile" + (preset.id === activeBg ? " active" : "");
    tile.title = preset.label;
    tile.style.background = preset.preview;
    tile.dataset.bg = preset.id;
    tile.onclick = () => {
      activeBg = preset.id;
      bgGrid.querySelectorAll(".bg-tile").forEach((t) => t.classList.remove("active"));
      tile.classList.add("active");
      savePrefs();
      render();
    };
    bgGrid.appendChild(tile);
  });

  // Solid color & grain
  const solidEl = $("solid-color") as HTMLInputElement;
  solidEl.value = solidColor;
  solidEl.oninput = () => {
    solidColor = solidEl.value;
    activeBg = "solid";
    bgGrid.querySelectorAll(".bg-tile").forEach((t) => {
      t.classList.toggle("active", (t as HTMLElement).dataset.bg === "solid");
    });
    savePrefs();
    render();
  };
  const grainEl = $("chk-grain") as HTMLInputElement;
  grainEl.checked = useGrain;
  grainEl.onchange = () => {
    useGrain = grainEl.checked;
    savePrefs();
    render();
  };

  // Sliders with per-slider ↺ reset buttons (highlighted whenever modified from default!)
  const updateResetDots = () => {
    const map: Record<string, boolean> = {
      padding: padding !== DEFAULTS.padding,
      radius: radius !== DEFAULTS.radius,
      shadow: shadow !== DEFAULTS.shadow,
      strength: strength !== DEFAULTS.strength,
      dim: dimPercent !== DEFAULTS.dimPercent,
      zoom: zoomPercent !== DEFAULTS.zoomPercent,
      spotBorder: spotBorder !== DEFAULTS.spotBorder,
    };
    document.querySelectorAll<HTMLButtonElement>(".slider-reset").forEach((b) => {
      const k = b.dataset.reset ?? "";
      b.classList.toggle("is-modified", Boolean(map[k]));
    });
  };

  const syncSliderFill = (el: HTMLInputElement) => {
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const pct = ((Number(el.value) - min) / Math.max(1, max - min)) * 100;
    el.style.setProperty("--fill", `${pct}%`);
  };

  const applySlider = (id: string, valId: string, suffix: string, value: number, set: (n: number) => void) => {
    set(value);
    const el = $(id) as HTMLInputElement;
    el.value = String(value);
    syncSliderFill(el);
    $(valId).textContent = `${value}${suffix}`;
    updateResetDots();
    savePrefs();
    render();
  };

  const bindSlider = (id: string, valId: string, suffix: string, set: (n: number) => void) => {
    const el = $(id) as HTMLInputElement;
    syncSliderFill(el);
    el.oninput = () => applySlider(id, valId, suffix, Number(el.value), set);
  };
  bindSlider("rng-padding", "val-padding", "px", (n) => (padding = n));
  bindSlider("rng-radius", "val-radius", "px", (n) => (radius = n));
  bindSlider("rng-shadow", "val-shadow", "%", (n) => (shadow = n));
  bindSlider("rng-strength", "val-strength", "", (n) => {
    strength = n;
    if (selectedIndex >= 0) annotations[selectedIndex].size = n;
  });
  bindSlider("rng-dim", "val-dim", "%", (n) => (dimPercent = n));
  bindSlider("rng-zoom", "val-zoom", "%", (n) => (zoomPercent = n));
  bindSlider("rng-spot-border", "val-spot-border", "px", (n) => {
    spotBorder = n;
    if (selectedIndex >= 0 && annotations[selectedIndex].tool === "spotlight") {
      annotations[selectedIndex].borderWidth = n;
    }
  });

  const resetters: Record<string, () => void> = {
    padding: () => applySlider("rng-padding", "val-padding", "px", DEFAULTS.padding, (n) => (padding = n)),
    radius: () => applySlider("rng-radius", "val-radius", "px", DEFAULTS.radius, (n) => (radius = n)),
    shadow: () => applySlider("rng-shadow", "val-shadow", "%", DEFAULTS.shadow, (n) => (shadow = n)),
    strength: () => applySlider("rng-strength", "val-strength", "", DEFAULTS.strength, (n) => {
      strength = n;
      if (selectedIndex >= 0) annotations[selectedIndex].size = n;
    }),
    dim: () => applySlider("rng-dim", "val-dim", "%", DEFAULTS.dimPercent, (n) => (dimPercent = n)),
    zoom: () => applySlider("rng-zoom", "val-zoom", "%", DEFAULTS.zoomPercent, (n) => (zoomPercent = n)),
    spotBorder: () => applySlider("rng-spot-border", "val-spot-border", "px", DEFAULTS.spotBorder, (n) => {
      spotBorder = n;
      if (selectedIndex >= 0 && annotations[selectedIndex].tool === "spotlight") {
        annotations[selectedIndex].borderWidth = n;
      }
    }),
  };

  document.querySelectorAll<HTMLButtonElement>(".slider-reset").forEach((b) => {
    b.onclick = () => {
      const fn = resetters[b.dataset.reset ?? ""];
      if (fn) fn();
    };
  });

  $("btn-reset-frame").onclick = () => {
    Object.values(resetters).forEach((fn) => fn());
    chrome = DEFAULTS.chrome;
    ratio = DEFAULTS.ratio;
    useGrain = DEFAULTS.useGrain;
    ($("chk-grain") as HTMLInputElement).checked = useGrain;
    $("chrome-group").querySelectorAll<HTMLButtonElement>(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.chrome === chrome);
    });
    $("ratio-group").querySelectorAll<HTMLButtonElement>(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.ratio === ratio);
    });
    updateResetDots();
    render();
    showToast(COPY[lang].frameResetDone);
  };
  updateResetDots();

  // Chrome & Ratio segmented controls
  $("chrome-group").querySelectorAll<HTMLButtonElement>(".seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.chrome === chrome);
    b.onclick = () => {
      chrome = b.dataset.chrome as Chrome;
      $("chrome-group").querySelectorAll(".seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      savePrefs();
      render();
    };
  });
  $("ratio-group").querySelectorAll<HTMLButtonElement>(".seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.ratio === ratio);
    b.onclick = () => {
      ratio = b.dataset.ratio as Ratio;
      $("ratio-group").querySelectorAll(".seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      savePrefs();
      render();
    };
  });

  // Actions
  const win = getCurrentWindow();
  $("win-min").onclick = () => void win.minimize();
  $("win-max").onclick = () => void win.toggleMaximize();
  $("win-close").onclick = () => void win.hide();
  $("btn-new").onclick = () => void requestCapture();
  $("empty-capture").onclick = () => void requestCapture();
  $("btn-paste").onclick = () => void pasteFromClipboard();
  $("empty-paste").onclick = () => void pasteFromClipboard();
  $("btn-open").onclick = () => fileInput.click();
  $("empty-open").onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const f = fileInput.files?.[0];
    if (f) void loadImageBlob(f);
    fileInput.value = "";
  };
  $("btn-pin").onclick = () => void doPin();
  $("btn-copy").onclick = () => void doCopy();
  $("btn-save").onclick = () => void doSave();
  $("crop-apply").onclick = () => applyCrop();
  $("crop-cancel").onclick = () => {
    cropRect = null;
    cropDragging = false;
    render();
  };

  // Watermark controls
  const wmChk = $("chk-wm") as HTMLInputElement;
  const wmTxt = $("wm-text") as HTMLInputElement;
  const wmOp = $("rng-wm-opacity") as HTMLInputElement;
  wmChk.checked = wmEnabled;
  wmTxt.value = wmText;
  wmOp.value = String(wmOpacity);
  wmOp.style.setProperty("--fill", `${((wmOpacity - 10) / 90) * 100}%`);
  $("val-wm-opacity").textContent = `${wmOpacity}%`;
  wmChk.onchange = () => {
    wmEnabled = wmChk.checked;
    savePrefs();
    render();
  };
  wmTxt.oninput = () => {
    wmText = wmTxt.value;
    savePrefs();
    render();
  };
  wmOp.oninput = () => {
    wmOpacity = Number(wmOp.value);
    wmOp.style.setProperty("--fill", `${((wmOpacity - 10) / 90) * 100}%`);
    $("val-wm-opacity").textContent = `${wmOpacity}%`;
    savePrefs();
    render();
  };
  $("wm-pos-group").querySelectorAll<HTMLButtonElement>(".seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.wmpos === wmPos);
    b.onclick = () => {
      wmPos = b.dataset.wmpos as WmPos;
      $("wm-pos-group").querySelectorAll(".seg-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      savePrefs();
      render();
    };
  });

  $("btn-undo").onclick = () => {
    const prev = undoStack.pop();
    if (!prev) return;
    redoStack.push({
      annotations: cloneList(annotations),
      source: prev.source && sourceCanvas ? cloneCanvas(sourceCanvas) : undefined,
    });
    if (prev.source) {
      sourceCanvas = prev.source;
      resetView();
    }
    annotations = prev.annotations;
    cropRect = null;
    cropDragging = false;
    selectedIndex = -1;
    render();
  };
  $("btn-redo").onclick = () => {
    const next = redoStack.pop();
    if (!next) return;
    undoStack.push({
      annotations: cloneList(annotations),
      source: next.source && sourceCanvas ? cloneCanvas(sourceCanvas) : undefined,
    });
    if (next.source) {
      sourceCanvas = next.source;
      resetView();
    }
    annotations = next.annotations;
    cropRect = null;
    cropDragging = false;
    selectedIndex = -1;
    render();
  };
  $("btn-del").onclick = () => deleteSelected();
  $("btn-clear").onclick = () => {
    if (annotations.length > 0) {
      pushUndo();
      annotations = [];
      selectedIndex = -1;
      render();
      showToast(COPY[lang].cleared);
    }
  };

  $("btn-lang").onclick = async () => {
    const next: Lang = lang === "ru" ? "en" : "ru";
    lang = next;
    applyLocale();
    await setLanguage(next);
  };

  $("btn-prtsc").onclick = async () => {
    try {
      const st = await setPrintscreenEnabled(!prtscEnabled);
      prtscEnabled = st.printscreenRegistered;
      $("shortcut-pill").textContent = st.printscreenRegistered
        ? `${st.shortcutLabel} / ${st.fallbackLabel}`
        : st.fallbackLabel;
      applyLocale();
    } catch (err) {
      showToast(`${COPY[lang].error}: ${String(err)}`);
    }
  };

  // Canvas interactions: pan (Space+Drag / Middle Mouse), select/move/resize OR draw
  stage.addEventListener("mousedown", (ev) => {
    if (!sourceCanvas) return;
    if (ev.button === 1 || (ev.button === 0 && spaceDown)) {
      ev.preventDefault();
      panDrag = { startX: ev.clientX, startY: ev.clientY, origX: panX, origY: panY };
      stage.classList.add("is-panning-active");
    }
  });

  canvas.addEventListener("mousedown", (ev) => {
    if (ev.button !== 0 || !sourceCanvas || spaceDown) return;
    const p = toSourceCoords(ev);

    if (activeTool === "select") {
      const hit = hitTest(p);
      if (hit) {
        selectedIndex = hit.index;
        const sel = annotations[hit.index];
        activeColor = sel.color;
        document.querySelectorAll<HTMLButtonElement>("#swatches .swatch").forEach((s, i) => {
          s.classList.toggle("active", STROKE_COLORS[i] === sel.color);
        });
        if (sel.tool === "spotlight" && sel.borderWidth !== undefined) {
          spotBorder = sel.borderWidth;
          const bEl = $("rng-spot-border") as HTMLInputElement;
          bEl.value = String(spotBorder);
          bEl.style.setProperty("--fill", `${(spotBorder / 8) * 100}%`);
          $("val-spot-border").textContent = `${spotBorder}px`;
        }
        dragOp = {
          index: hit.index,
          handle: hit.handle,
          startX: p.x,
          startY: p.y,
          orig: cloneList([annotations[hit.index]])[0],
          snapshot: cloneList(annotations),
          moved: false,
        };
      } else {
        selectedIndex = -1;
      }
      render();
      return;
    }

    if (activeTool === "crop") {
      cropRect = { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
      cropDragging = true;
      render();
      return;
    }

    // Commit inline text editor if clicked away
    if (activeTool === "eyedrop") {
      const rect = canvas.getBoundingClientRect();
      const px = Math.max(0, Math.min(canvas.width - 1, Math.round(((ev.clientX - rect.left) / rect.width) * canvas.width)));
      const py = Math.max(0, Math.min(canvas.height - 1, Math.round(((ev.clientY - rect.top) / rect.height) * canvas.height)));
      render(true);
      const data = ctx.getImageData(px, py, 1, 1).data;
      render(false);
      const hex = `#${[data[0], data[1], data[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
      activeColor = hex;
      void navigator.clipboard.writeText(hex).catch(() => {});
      showToast(`${COPY[lang].hexCopied}: ${hex}`);
      return;
    }

    if (activeTool === "step") {
      const maxStep = annotations.reduce((m, a) => (a.tool === "step" ? Math.max(m, a.stepNum ?? 0) : m), 0);
      pushUndo();
      annotations.push({
        tool: "step",
        color: activeColor,
        size: strength,
        stepNum: maxStep + 1,
        x1: p.x,
        y1: p.y,
        x2: p.x,
        y2: p.y,
      });
      selectedIndex = annotations.length - 1;
      render();
      return;
    }

    if (activeTool === "text") {
      pendingTextPoint = p;
      inlineTextInput.placeholder = COPY[lang].textPlaceholder;
      inlineTextInput.value = "";
      inlineTextInput.style.left = `${Math.min(window.innerWidth - 460, ev.clientX)}px`;
      inlineTextInput.style.top = `${Math.max(60, ev.clientY - 16)}px`;
      inlineTextInput.style.color = activeColor;
      inlineTextInput.hidden = false;
      window.setTimeout(() => inlineTextInput.focus(), 0);
      return;
    }

    // If user clicks an existing handle while on another tool, allow quick drag!
    selectedIndex = -1;
    draft = {
      tool: activeTool,
      color: activeColor,
      size: strength,
      borderWidth: activeTool === "spotlight" ? spotBorder : undefined,
      x1: p.x,
      y1: p.y,
      x2: p.x,
      y2: p.y,
      points: activeTool === "pen" ? [p] : undefined,
    };
    render();
  });

  const commitInlineText = () => {
    if (inlineTextInput.hidden || !pendingTextPoint) return;
    const val = inlineTextInput.value.trim();
    inlineTextInput.hidden = true;
    const pt = pendingTextPoint;
    pendingTextPoint = null;
    if (!val) return;
    pushUndo();
    annotations.push({
      tool: "text",
      color: activeColor,
      size: strength,
      text: val,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
    });
    selectedIndex = annotations.length - 1;
    render();
  };

  inlineTextInput.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      commitInlineText();
    } else if (ev.key === "Escape") {
      inlineTextInput.hidden = true;
      pendingTextPoint = null;
    }
  });
  inlineTextInput.addEventListener("blur", commitInlineText);

  window.addEventListener("mousemove", (ev) => {
    if (panDrag) {
      panX = panDrag.origX + (ev.clientX - panDrag.startX);
      panY = panDrag.origY + (ev.clientY - panDrag.startY);
      applyViewTransform();
      return;
    }
    if (!sourceCanvas) return;
    const p = toSourceCoords(ev);

    if (cropDragging && cropRect) {
      cropRect.x2 = p.x;
      cropRect.y2 = p.y;
      render();
      return;
    }
    if (dragOp) {
      const a = annotations[dragOp.index];
      const dx = p.x - dragOp.startX;
      const dy = p.y - dragOp.startY;
      if (Math.hypot(dx, dy) > 1) dragOp.moved = true;

      const orig = dragOp.orig;
      if (dragOp.handle === "move") {
        if (orig.tool === "pen" && orig.points) {
          a.points = orig.points.map((pt) => ({
            x: Math.max(0, Math.min(drawRect.w, pt.x + dx)),
            y: Math.max(0, Math.min(drawRect.h, pt.y + dy)),
          }));
        } else {
          const b = boxOf(orig);
          const clampDx = Math.max(-b.x, Math.min(drawRect.w - (b.x + b.w), dx));
          const clampDy = Math.max(-b.y, Math.min(drawRect.h - (b.y + b.h), dy));
          a.x1 = orig.x1 + clampDx;
          a.y1 = orig.y1 + clampDy;
          a.x2 = orig.x2 + clampDx;
          a.y2 = orig.y2 + clampDy;
        }
      } else if (dragOp.handle === "p1") {
        a.x1 = p.x;
        a.y1 = p.y;
      } else if (dragOp.handle === "p2") {
        a.x2 = p.x;
        a.y2 = p.y;
      } else {
        const b = boxOf(orig);
        let x1 = b.x;
        let y1 = b.y;
        let x2 = b.x + b.w;
        let y2 = b.y + b.h;
        if (dragOp.handle.includes("w")) x1 = p.x;
        if (dragOp.handle.includes("e")) x2 = p.x;
        if (dragOp.handle.includes("n")) y1 = p.y;
        if (dragOp.handle.includes("s")) y2 = p.y;
        a.x1 = Math.min(x1, x2);
        a.y1 = Math.min(y1, y2);
        a.x2 = Math.max(x1, x2);
        a.y2 = Math.max(y1, y2);
      }
      render();
      return;
    }

    if (draft) {
      draft.x2 = p.x;
      draft.y2 = p.y;
      if (draft.tool === "pen" && draft.points) {
        draft.points.push(p);
      }
      render();
    } else if (activeTool === "select") {
      const hit = hitTest(p);
      canvas.style.cursor = !hit
        ? "default"
        : hit.handle === "move"
          ? "move"
          : hit.handle === "nw" || hit.handle === "se"
            ? "nwse-resize"
            : hit.handle === "ne" || hit.handle === "sw"
              ? "nesw-resize"
              : "pointer";
    }
  });

  window.addEventListener("mouseup", () => {
    if (panDrag) {
      panDrag = null;
      stage.classList.remove("is-panning-active");
      return;
    }
    if (cropDragging) {
      cropDragging = false;
      render();
      return;
    }
    if (dragOp) {
      if (dragOp.moved) {
        pushUndo(dragOp.snapshot);
      }
      dragOp = null;
      render();
      return;
    }
    if (!draft) return;
    const moved = Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 6 || (draft.points?.length ?? 0) > 2;
    if (moved) {
      pushUndo();
      annotations.push(draft);
      selectedIndex = annotations.length - 1;
    }
    draft = null;
    render();
  });

  // Drag & drop
  stage.addEventListener("dragover", (ev) => {
    ev.preventDefault();
    stage.classList.add("drag-over");
  });
  stage.addEventListener("dragleave", () => stage.classList.remove("drag-over"));
  stage.addEventListener("drop", (ev) => {
    ev.preventDefault();
    stage.classList.remove("drag-over");
    const file = ev.dataTransfer?.files?.[0];
    if (file && file.type.startsWith("image/")) {
      void loadImageBlob(file);
    }
  });

  // Reliable DOM paste listener for WebView2 Ctrl+V
  window.addEventListener("paste", (ev) => {
    const items = ev.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const blob = items[i].getAsFile();
        if (blob) {
          ev.preventDefault();
          void loadImageBlob(blob);
          return;
        }
      }
    }
  });

  // Zoom HUD buttons & Ctrl+Wheel / Wheel pan
  $("zoom-in").onclick = () => setViewZoom(viewZoom * 1.2);
  $("zoom-out").onclick = () => setViewZoom(viewZoom / 1.2);
  $("zoom-reset").onclick = () => resetView();

  stage.addEventListener(
    "wheel",
    (ev) => {
      if (!sourceCanvas) return;
      ev.preventDefault();
      if (ev.ctrlKey || ev.metaKey) {
        const step = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
        setViewZoom(viewZoom * step, ev.clientX, ev.clientY);
      } else if (ev.altKey || ev.shiftKey) {
        panX -= ev.deltaY;
        applyViewTransform();
      } else {
        panX -= ev.deltaX;
        panY -= ev.deltaY;
        applyViewTransform();
      }
    },
    { passive: false },
  );

  // Keyboard shortcuts
  window.addEventListener("keyup", (ev) => {
    if (ev.code === "Space") {
      spaceDown = false;
      stage.classList.remove("is-panning");
    }
  });
  window.addEventListener("blur", () => {
    spaceDown = false;
    panDrag = null;
    stage.classList.remove("is-panning", "is-panning-active");
  });

  window.addEventListener("keydown", (ev) => {
    const target = ev.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

    const mod = ev.ctrlKey || ev.metaKey;
    const code = ev.code;

    if (!mod) {
      if (code === "Space") {
        ev.preventDefault();
        if (!spaceDown) {
          spaceDown = true;
          stage.classList.add("is-panning");
        }
      } else if (ev.key === "Delete" || ev.key === "Backspace") {
        if (selectedIndex >= 0) {
          ev.preventDefault();
          deleteSelected();
        }
      } else if (code === "KeyV") {
        setActiveTool("select");
      } else if (code === "KeyT") {
        setActiveTool("text");
      } else if (code === "KeyI") {
        setActiveTool("eyedrop");
      } else if (code === "KeyC") {
        setActiveTool("crop");
      } else if (ev.key === "Enter" && cropRect) {
        ev.preventDefault();
        applyCrop();
      } else if (ev.key === "Escape") {
        if (cropRect) {
          cropRect = null;
          cropDragging = false;
        }
        selectedIndex = -1;
        render();
      }
      return;
    }

    if (code === "Equal" || code === "NumpadAdd") {
      ev.preventDefault();
      setViewZoom(viewZoom * 1.2);
    } else if (code === "Minus" || code === "NumpadSubtract") {
      ev.preventDefault();
      setViewZoom(viewZoom / 1.2);
    } else if (code === "Digit0" || code === "Numpad0") {
      ev.preventDefault();
      resetView();
    } else if (code === "KeyZ" && !ev.shiftKey) {
      ev.preventDefault();
      $("btn-undo").click();
    } else if ((code === "KeyZ" && ev.shiftKey) || code === "KeyY") {
      ev.preventDefault();
      $("btn-redo").click();
    } else if (code === "KeyC") {
      ev.preventDefault();
      void doCopy();
    } else if (code === "KeyS" && ev.shiftKey) {
      ev.preventDefault();
      void requestCapture();
    } else if (code === "KeyS" && !ev.shiftKey) {
      ev.preventDefault();
      void doSave();
    }
    // Note: let Ctrl+V trigger the native `paste` DOM event above!
  });
}

async function boot(): Promise<void> {
  loadPrefs();
  initControls();
  // Sync saved slider values & active swatch/background tiles visually
  const syncNum = (id: string, valId: string, v: number, suffix: string) => {
    const el = $(id) as HTMLInputElement;
    el.value = String(v);
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    el.style.setProperty("--fill", `${((v - min) / Math.max(1, max - min)) * 100}%`);
    $(valId).textContent = `${v}${suffix}`;
  };
  syncNum("rng-padding", "val-padding", padding, "px");
  syncNum("rng-radius", "val-radius", radius, "px");
  syncNum("rng-shadow", "val-shadow", shadow, "%");
  syncNum("rng-strength", "val-strength", strength, "");
  syncNum("rng-dim", "val-dim", dimPercent, "%");
  syncNum("rng-zoom", "val-zoom", zoomPercent, "%");
  syncNum("rng-spot-border", "val-spot-border", spotBorder, "px");
  document.querySelectorAll<HTMLButtonElement>("#swatches .swatch").forEach((s, i) => {
    s.classList.toggle("active", STROKE_COLORS[i] === activeColor);
  });
  document.querySelectorAll<HTMLButtonElement>("#bg-grid .bg-tile").forEach((t) => {
    t.classList.toggle("active", t.dataset.bg === activeBg);
  });
  try {
    const s = await getSettings();
    lang = s.language;
    const sys = await getSystemState();
    prtscEnabled = sys.printscreenRegistered;
    $("shortcut-pill").textContent = sys.printscreenRegistered
      ? `${sys.shortcutLabel} / ${sys.fallbackLabel}`
      : sys.fallbackLabel;
  } catch {
    // ignore
  }
  applyLocale();

  await listen("editor:capture", async () => {
    await takeEditorPending();
    await loadPendingCrop();
  });

  if (await takeEditorPending()) {
    await loadPendingCrop();
  }
  render();
}

void boot();
