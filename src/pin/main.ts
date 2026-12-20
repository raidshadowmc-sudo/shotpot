import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getPinned } from "../lib/ipc";

const canvas = document.getElementById("pin-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const wrap = document.getElementById("pin-wrap") as HTMLElement;
const closeBtn = document.getElementById("pin-close") as HTMLButtonElement;

let opacity = 1;

async function renderPin(): Promise<void> {
  try {
    const shot = await getPinned();
    canvas.width = shot.width;
    canvas.height = shot.height;
    ctx.putImageData(new ImageData(shot.rgba, shot.width, shot.height), 0, 0);
  } catch (err) {
    console.warn("pin load err:", err);
  }
}

closeBtn.onclick = () => void getCurrentWindow().hide();
wrap.ondblclick = () => void getCurrentWindow().hide();
window.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") void getCurrentWindow().hide();
});
window.addEventListener("contextmenu", (ev) => {
  ev.preventDefault();
  void getCurrentWindow().hide();
});
// Wheel adjusts pin window opacity (35% - 100%)
window.addEventListener("wheel", (ev) => {
  opacity = Math.max(0.35, Math.min(1, opacity + (ev.deltaY < 0 ? 0.08 : -0.08)));
  document.body.style.opacity = String(opacity);
});

void listen("pin:refresh", () => {
  void renderPin();
});
void renderPin();
