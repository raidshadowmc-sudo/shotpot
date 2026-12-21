/**
 * Zero-leak cryptographic redaction engine for shotpot.
 *
 * Traditional Gaussian blur and pixelation compute output pixels from the hidden
 * interior pixels, which leaves recoverable signal for Depix, blind deconvolution,
 * and neural deblurring models.
 *
 * Here, neither Blur nor Pixelate EVER reads a single pixel inside any redacted
 * rectangle (or within a 2px anti-aliasing safety halo around it). Instead:
 *   1. Outer perimeter pixels are sampled strictly outside the safety halo,
 *      automatically skipping pixels that belong to any other redaction box.
 *   2. A 3-tap median filter removes stray border contrast spikes before building
 *      a smooth Coons patch that matches the surrounding surface seamlessly.
 *   3. Realistic frosted blur decoys or mosaic tiles are synthesized strictly from
 *      a CSPRNG seed (crypto.getRandomValues) with zero mutual information with
 *      the hidden content.
 */

export interface PixelBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface RedactRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type RedactMode = "blur" | "pixel";

type RGB = [number, number, number];

/** Safety margin outside the box to avoid ClearType / anti-aliasing halo bleed. */
export const EDGE_GAP = 2;
/** Thickness of the outer perimeter sampling strip (starts EDGE_GAP px outside). */
export const EDGE_BAND = 4;
const COONS_CELL = 8;
const NEUTRAL_BG: RGB = [28, 30, 38];

/** Generates a non-zero 32-bit cryptographically random seed. */
export function createRedactSeed(): number {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] || 0x9e3779b9;
  }
  return ((Math.random() * 0xffffffff) >>> 0) || 0x9e3779b9;
}

/** Deterministic PRNG seeded from a CSPRNG uint32 (stable while editing, uncorrelated with image). */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function median3(a: number, b: number, c: number): number {
  if (a > b) {
    if (b > c) return b;
    return a > c ? c : a;
  }
  if (a > c) return a;
  return b > c ? c : b;
}

function smoothEdge(edge: RGB[]): RGB[] {
  const n = edge.length;
  if (n < 3) return edge;
  const out: RGB[] = new Array(n);
  out[0] = edge[0];
  out[n - 1] = edge[n - 1];
  for (let i = 1; i < n - 1; i++) {
    out[i] = [
      median3(edge[i - 1][0], edge[i][0], edge[i + 1][0]),
      median3(edge[i - 1][1], edge[i][1], edge[i + 1][1]),
      median3(edge[i - 1][2], edge[i][2], edge[i + 1][2]),
    ];
  }
  return out;
}

function isProtectedPixel(px: number, py: number, protectedRects: RedactRect[]): boolean {
  for (let i = 0; i < protectedRects.length; i++) {
    const r = protectedRects[i];
    if (
      px >= r.x - EDGE_GAP &&
      px < r.x + r.w + EDGE_GAP &&
      py >= r.y - EDGE_GAP &&
      py < r.y + r.h + EDGE_GAP
    ) {
      return true;
    }
  }
  return false;
}

function sampleSafeBlock(
  src: PixelBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  protectedRects: RedactRect[],
): RGB | null {
  const sx0 = Math.max(0, x0);
  const sy0 = Math.max(0, y0);
  const sx1 = Math.min(src.width, x1);
  const sy1 = Math.min(src.height, y1);
  if (sx1 <= sx0 || sy1 <= sy0) return null;

  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const d = src.data;

  for (let y = sy0; y < sy1; y++) {
    for (let x = sx0; x < sx1; x++) {
      if (isProtectedPixel(x, y, protectedRects)) continue;
      const idx = (y * src.width + x) * 4;
      r += d[idx];
      g += d[idx + 1];
      b += d[idx + 2];
      n++;
    }
  }
  if (n === 0) return null;
  return [r / n, g / n, b / n];
}

function sampleEdgeProfile(
  src: PixelBuffer,
  rect: RedactRect,
  side: "top" | "bottom" | "left" | "right",
  count: number,
  protectedRects: RedactRect[],
): (RGB | null)[] {
  const samples: (RGB | null)[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const a = i / count;
    const b = (i + 1) / count;
    if (side === "top" || side === "bottom") {
      const x0 = Math.floor(rect.x + a * rect.w);
      const x1 = Math.max(x0 + 1, Math.ceil(rect.x + b * rect.w));
      const y0 = side === "top" ? rect.y - EDGE_GAP - EDGE_BAND : rect.y + rect.h + EDGE_GAP;
      samples[i] = sampleSafeBlock(src, x0, y0, x1, y0 + EDGE_BAND, protectedRects);
    } else {
      const y0 = Math.floor(rect.y + a * rect.h);
      const y1 = Math.max(y0 + 1, Math.ceil(rect.y + b * rect.h));
      const x0 = side === "left" ? rect.x - EDGE_GAP - EDGE_BAND : rect.x + rect.w + EDGE_GAP;
      samples[i] = sampleSafeBlock(src, x0, y0, x0 + EDGE_BAND, y1, protectedRects);
    }
  }
  return samples;
}

function fillProfileGaps(raw: (RGB | null)[], fallback: RGB): RGB[] {
  const n = raw.length;
  const out: RGB[] = new Array(n);
  // Find nearest valid sample on left and right to bridge masked segments smoothly
  const leftValid: (number | null)[] = new Array(n);
  const rightValid: (number | null)[] = new Array(n);
  let last: number | null = null;
  for (let i = 0; i < n; i++) {
    if (raw[i] !== null) last = i;
    leftValid[i] = last;
  }
  last = null;
  for (let i = n - 1; i >= 0; i--) {
    if (raw[i] !== null) last = i;
    rightValid[i] = last;
  }
  for (let i = 0; i < n; i++) {
    if (raw[i] !== null) {
      out[i] = raw[i]!;
    } else {
      const l = leftValid[i];
      const r = rightValid[i];
      if (l !== null && r !== null) {
        const t = (i - l) / (r - l);
        out[i] = mixRgb(raw[l]!, raw[r]!, t);
      } else if (l !== null) {
        out[i] = raw[l]!;
      } else if (r !== null) {
        out[i] = raw[r]!;
      } else {
        out[i] = fallback;
      }
    }
  }
  return smoothEdge(out);
}

/** Fast O(W*H) separable box blur on a single-channel Float32Array (3 passes ~ Gaussian). */
function boxBlur1Channel(buf: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.min(radius, Math.max(w, h)));
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = 2 * r + 1;

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -r; k <= r; k++) {
      const cx = k < 0 ? 0 : k >= w ? w - 1 : k;
      acc += buf[row + cx];
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / win;
      const prev = x - r < 0 ? 0 : x - r;
      const next = x + r + 1 >= w ? w - 1 : x + r + 1;
      acc += buf[row + next] - buf[row + prev];
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) {
      const cy = k < 0 ? 0 : k >= h ? h - 1 : k;
      acc += tmp[cy * w + x];
    }
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / win;
      const prev = y - r < 0 ? 0 : y - r;
      const next = y + r + 1 >= h ? h - 1 : y + r + 1;
      acc += tmp[next * w + x] - tmp[prev * w + x];
    }
  }

  return out;
}

/**
 * Generates an RGBA pixel buffer (w * h * 4) for a redacted rectangle.
 * Guaranteed 0 bits read from inside `rect` or any rect in `allRedactions`
 * (including their EDGE_GAP safety halos).
 */
export function generateRedactedRegion(
  src: PixelBuffer,
  rect: RedactRect,
  allRedactions: RedactRect[],
  mode: RedactMode,
  strength: number,
  seed: number,
): Uint8ClampedArray {
  const w = Math.max(1, Math.round(rect.w));
  const h = Math.max(1, Math.round(rect.h));
  const rNorm: RedactRect = {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    w,
    h,
  };
  const protectedRects = allRedactions.length > 0 ? allRedactions : [rNorm];

  // 1. Sample safe outer edges (never inside any protected rect + EDGE_GAP)
  const gw = Math.max(2, Math.min(64, Math.ceil(w / COONS_CELL)));
  const gh = Math.max(2, Math.min(64, Math.ceil(h / COONS_CELL)));

  const rawTop = sampleEdgeProfile(src, rNorm, "top", gw, protectedRects);
  const rawBottom = sampleEdgeProfile(src, rNorm, "bottom", gw, protectedRects);
  const rawLeft = sampleEdgeProfile(src, rNorm, "left", gh, protectedRects);
  const rawRight = sampleEdgeProfile(src, rNorm, "right", gh, protectedRects);

  const validSamples: RGB[] = [];
  for (const arr of [rawTop, rawBottom, rawLeft, rawRight]) {
    for (const s of arr) {
      if (s !== null) validSamples.push(s);
    }
  }

  const fallback: RGB =
    validSamples.length > 0
      ? [
          validSamples.reduce((acc, c) => acc + c[0], 0) / validSamples.length,
          validSamples.reduce((acc, c) => acc + c[1], 0) / validSamples.length,
          validSamples.reduce((acc, c) => acc + c[2], 0) / validSamples.length,
        ]
      : NEUTRAL_BG;

  const top = fillProfileGaps(rawTop, fallback);
  const bottom = fillProfileGaps(rawBottom, fallback);
  const left = fillProfileGaps(rawLeft, fallback);
  const right = fillProfileGaps(rawRight, fallback);

  // 2. Evaluate smooth Coons patch across (w x h)
  const c00 = mixRgb(top[0], left[0], 0.5);
  const c10 = mixRgb(top[gw - 1], right[0], 0.5);
  const c01 = mixRgb(bottom[0], left[gh - 1], 0.5);
  const c11 = mixRgb(bottom[gw - 1], right[gh - 1], 0.5);

  const sampleEdge = (arr: RGB[], t: number): RGB => {
    const pos = t * (arr.length - 1);
    const i0 = Math.floor(pos);
    const i1 = Math.min(arr.length - 1, i0 + 1);
    return mixRgb(arr[i0], arr[i1], pos - i0);
  };

  const coonsAt = (u: number, v: number): RGB => {
    const tC = sampleEdge(top, u);
    const bC = sampleEdge(bottom, u);
    const lC = sampleEdge(left, v);
    const rC = sampleEdge(right, v);
    return [
      (1 - v) * tC[0] + v * bC[0] + (1 - u) * lC[0] + u * rC[0] -
        ((1 - u) * (1 - v) * c00[0] + u * (1 - v) * c10[0] + (1 - u) * v * c01[0] + u * v * c11[0]),
      (1 - v) * tC[1] + v * bC[1] + (1 - u) * lC[1] + u * rC[1] -
        ((1 - u) * (1 - v) * c00[1] + u * (1 - v) * c10[1] + (1 - u) * v * c01[1] + u * v * c11[1]),
      (1 - v) * tC[2] + v * bC[2] + (1 - u) * lC[2] + u * rC[2] -
        ((1 - u) * (1 - v) * c00[2] + u * (1 - v) * c10[2] + (1 - u) * v * c01[2] + u * v * c11[2]),
    ];
  };

  // Estimate surface luminance strictly from the safe outer Coons patch
  const centerC = coonsAt(0.5, 0.5);
  const surfaceLum = (0.2126 * centerC[0] + 0.7152 * centerC[1] + 0.0722 * centerC[2]) / 255;
  const rand = mulberry32(seed);
  const out = new Uint8ClampedArray(w * h * 4);

  if (mode === "pixel") {
    // Zero-leak synthetic mosaic: Coons base snapped to crisp block grid + CSPRNG decoy luminance/chroma clusters
    const block = Math.max(6, Math.round(strength * 1.1));
    const cols = Math.max(1, Math.ceil(w / block));
    const rows = Math.max(1, Math.ceil(h / block));

    // Synthesize coherent decoy cluster field (mimics pixelated UI/text without any real data)
    const cellDelta = new Float32Array(cols * rows);
    for (let gy = 0; gy < rows; gy++) {
      // Simulate subtle horizontal line density so mosaic looks natural over text or cards
      const lineActive = rows <= 2 || gy % 2 === 0 || rand() > 0.32;
      let runVal = 0;
      for (let gx = 0; gx < cols; gx++) {
        if (gx === 0 || rand() > 0.55) {
          const baseAmp = lineActive ? (rand() < 0.58 ? 0.45 + rand() * 0.55 : rand() * 0.2) : rand() * 0.14;
          runVal = baseAmp;
        }
        cellDelta[gy * cols + gx] = runVal;
      }
    }

    const contrastDir = surfaceLum > 0.5 ? -1 : 1;
    const contrastSpan = surfaceLum > 0.5 ? 58 : 52;

    for (let gy = 0; gy < rows; gy++) {
      const yStart = gy * block;
      const yEnd = Math.min(h, yStart + block);
      const v = rows === 1 ? 0.5 : (gy + 0.5) / rows;
      for (let gx = 0; gx < cols; gx++) {
        const xStart = gx * block;
        const xEnd = Math.min(w, xStart + block);
        const u = cols === 1 ? 0.5 : (gx + 0.5) / cols;
        const base = coonsAt(u, v);
        const d = cellDelta[gy * cols + gx];
        const jitterR = (rand() - 0.5) * 14;
        const jitterG = (rand() - 0.5) * 14;
        const jitterB = (rand() - 0.5) * 18;
        const shift = contrastDir * d * contrastSpan;
        const cr = clampByte(base[0] + shift + jitterR);
        const cg = clampByte(base[1] + shift + jitterG);
        const cb = clampByte(base[2] + shift + jitterB);

        for (let py = yStart; py < yEnd; py++) {
          let rowOff = (py * w + xStart) * 4;
          for (let px = xStart; px < xEnd; px++) {
            out[rowOff] = cr;
            out[rowOff + 1] = cg;
            out[rowOff + 2] = cb;
            out[rowOff + 3] = 255;
            rowOff += 4;
          }
        }
      }
    }
    return out;
  }

  // Mode: "blur" — Zero-Leak Frosted Blur
  // Work at a reduced decoy grid for silky fast Gaussian synthesis, then upscale smoothly.
  const scaleDiv = Math.max(2, Math.min(6, Math.round(strength * 0.25)));
  const dw = Math.max(4, Math.ceil(w / scaleDiv));
  const dh = Math.max(4, Math.ceil(h / scaleDiv));
  const decoy = new Float32Array(dw * dh);

  // Synthesize natural multi-word decoy strokes (independent of real content)
  const linePitchPx = Math.max(18, Math.min(30, 16 + strength * 0.45));
  const lines = Math.max(1, Math.min(16, Math.round(h / linePitchPx)));
  const stepY = dh / lines;

  for (let i = 0; i < lines; i++) {
    const bandH = Math.max(1.2, stepY * (0.36 + rand() * 0.14));
    const y0 = Math.max(0, Math.floor(i * stepY + (stepY - bandH) * 0.5));
    const y1 = Math.min(dh, Math.ceil(y0 + bandH));

    // Break each line into 2..5 varied "word" clusters with natural gaps
    const marginX = Math.floor(dw * (0.04 + rand() * 0.04));
    const maxEndX = Math.floor(
      dw * (i === lines - 1 && lines > 1 ? 0.45 + rand() * 0.35 : 0.78 + rand() * 0.16),
    );
    let cursor = marginX;
    while (cursor < maxEndX - 2) {
      const segW = Math.max(2, Math.floor(dw * (0.1 + rand() * 0.22)));
      const segEnd = Math.min(maxEndX, cursor + segW);
      const weight = 0.55 + rand() * 0.45;
      for (let py = y0; py < y1; py++) {
        const off = py * dw;
        for (let px = cursor; px < segEnd; px++) {
          decoy[off + px] = weight;
        }
      }
      cursor = segEnd + Math.max(1, Math.floor(dw * (0.03 + rand() * 0.045)));
    }
  }

  // 3-pass separable box blur (tight Gaussian approximation) controlled by strength slider
  const blurRadius = Math.max(1, Math.round((strength * 0.55) / scaleDiv) + 1);
  let blurred = boxBlur1Channel(decoy, dw, dh, blurRadius);
  blurred = boxBlur1Channel(blurred, dw, dh, blurRadius);
  blurred = boxBlur1Channel(blurred, dw, dh, Math.max(1, blurRadius - 1));

  // Sample blurred decoy bilinearly onto full-res Coons patch + CSPRNG frosted grain
  const decoyTint: RGB = surfaceLum > 0.5 ? [24, 28, 38] : [235, 240, 248];
  const decoyAlphaMax = surfaceLum > 0.5 ? 0.36 : 0.32;

  for (let y = 0; y < h; y++) {
    const v = h === 1 ? 0.5 : y / (h - 1);
    const fy = (y + 0.5) * (dh / h) - 0.5;
    const y0 = Math.max(0, Math.min(dh - 1, Math.floor(fy)));
    const y1 = Math.min(dh - 1, y0 + 1);
    const ty = Math.max(0, Math.min(1, fy - y0));

    // Soft 2px vertical edge taper so decoy never clips harshly on borders
    const edgeVy = Math.min(1, Math.min(y + 1, h - y) / Math.min(6, Math.max(2, h * 0.2)));

    for (let x = 0; x < w; x++) {
      const u = w === 1 ? 0.5 : x / (w - 1);
      const fx = (x + 0.5) * (dw / w) - 0.5;
      const x0 = Math.max(0, Math.min(dw - 1, Math.floor(fx)));
      const x1 = Math.min(dw - 1, x0 + 1);
      const tx = Math.max(0, Math.min(1, fx - x0));

      const d00 = blurred[y0 * dw + x0];
      const d10 = blurred[y0 * dw + x1];
      const d01 = blurred[y1 * dw + x0];
      const d11 = blurred[y1 * dw + x1];
      const dv = (d00 * (1 - tx) + d10 * tx) * (1 - ty) + (d01 * (1 - tx) + d11 * tx) * ty;

      const edgeVx = Math.min(1, Math.min(x + 1, w - x) / Math.min(6, Math.max(2, w * 0.2)));
      const alpha = Math.min(1, dv * edgeVx * edgeVy) * decoyAlphaMax;

      const base = coonsAt(u, v);
      const grain = (rand() - 0.5) * 14;
      const idx = (y * w + x) * 4;
      out[idx] = clampByte(base[0] * (1 - alpha) + decoyTint[0] * alpha + grain);
      out[idx + 1] = clampByte(base[1] * (1 - alpha) + decoyTint[1] * alpha + grain);
      out[idx + 2] = clampByte(base[2] * (1 - alpha) + decoyTint[2] * alpha + grain);
      out[idx + 3] = 255;
    }
  }

  return out;
}

// Fast canvas-side cache so interactive editing stays 60fps
const sourceImageCache = new WeakMap<HTMLCanvasElement, ImageData>();
const patchCache = new Map<string, HTMLCanvasElement>();
const MAX_PATCH_CACHE = 48;

export function getSourceImageData(src: HTMLCanvasElement): ImageData {
  let cached = sourceImageCache.get(src);
  if (!cached || cached.width !== src.width || cached.height !== src.height) {
    const sctx = src.getContext("2d", { willReadFrequently: true })!;
    cached = sctx.getImageData(0, 0, src.width, src.height);
    sourceImageCache.set(src, cached);
  }
  return cached;
}

export function clearRedactCache(): void {
  patchCache.clear();
}

export function renderSecureRedactPatch(
  src: HTMLCanvasElement,
  rect: RedactRect,
  allRedactions: RedactRect[],
  mode: RedactMode,
  strength: number,
  seed: number,
): HTMLCanvasElement {
  const maskSig = allRedactions.map((r) => `${r.x},${r.y},${r.w},${r.h}`).join("|");
  const key = `${src.width}x${src.height}:${mode}:${strength}:${seed}:${rect.x},${rect.y},${rect.w},${rect.h}:${maskSig}`;
  const hit = patchCache.get(key);
  if (hit) return hit;

  const imgData = getSourceImageData(src);
  const rgba = generateRedactedRegion(
    { width: imgData.width, height: imgData.height, data: imgData.data },
    rect,
    allRedactions,
    mode,
    strength,
    seed,
  );

  const patch = document.createElement("canvas");
  patch.width = Math.max(1, Math.round(rect.w));
  patch.height = Math.max(1, Math.round(rect.h));
  const pctx = patch.getContext("2d")!;
  pctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), patch.width, patch.height), 0, 0);

  if (patchCache.size >= MAX_PATCH_CACHE) {
    const oldest = patchCache.keys().next().value;
    if (oldest !== undefined) patchCache.delete(oldest);
  }
  patchCache.set(key, patch);
  return patch;
}
