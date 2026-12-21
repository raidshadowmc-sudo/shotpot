import test from "node:test";
import assert from "node:assert/strict";
import { createRedactSeed, EDGE_GAP, generateRedactedRegion } from "./redact.ts";

function makeGradientImage(width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = 20 + Math.round((x / width) * 60);
      data[i + 1] = 26 + Math.round((y / height) * 50);
      data[i + 2] = 44 + Math.round(((x + y) / (width + height)) * 70);
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

function paintRect(img, rect, rgba, pad = 0) {
  const x0 = Math.max(0, rect.x - pad);
  const y0 = Math.max(0, rect.y - pad);
  const x1 = Math.min(img.width, rect.x + rect.w + pad);
  const y1 = Math.min(img.height, rect.y + rect.h + pad);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 4;
      img.data[i] = rgba[0];
      img.data[i + 1] = rgba[1];
      img.data[i + 2] = rgba[2];
      img.data[i + 3] = rgba[3];
    }
  }
}

test("blur output is bit-for-bit identical regardless of hidden interior pixels", () => {
  const a = makeGradientImage(320, 180);
  const b = makeGradientImage(320, 180);
  const rect = { x: 60, y: 50, w: 180, h: 40 };

  // Image A has bright white stripes inside rect; Image B has solid neon magenta
  paintRect(a, rect, [255, 255, 255, 255]);
  paintRect(b, rect, [255, 0, 255, 255]);

  const outA = generateRedactedRegion(a, rect, [rect], "blur", 14, 0x12345678);
  const outB = generateRedactedRegion(b, rect, [rect], "blur", 14, 0x12345678);

  assert.equal(Buffer.compare(Buffer.from(outA), Buffer.from(outB)), 0);
});

test("pixelate output is bit-for-bit identical regardless of hidden interior pixels", () => {
  const a = makeGradientImage(320, 180);
  const b = makeGradientImage(320, 180);
  const rect = { x: 60, y: 50, w: 180, h: 40 };

  paintRect(a, rect, [250, 240, 10, 255]);
  paintRect(b, rect, [0, 0, 0, 255]);

  const outA = generateRedactedRegion(a, rect, [rect], "pixel", 14, 0x87654321);
  const outB = generateRedactedRegion(b, rect, [rect], "pixel", 14, 0x87654321);

  assert.equal(Buffer.compare(Buffer.from(outA), Buffer.from(outB)), 0);
});

test("EDGE_GAP safety halo prevents anti-aliasing bleed outside rect boundary", () => {
  const a = makeGradientImage(320, 180);
  const b = makeGradientImage(320, 180);
  const rect = { x: 80, y: 60, w: 140, h: 36 };

  // Mutate BOTH the interior AND the 2px halo immediately outside rect
  paintRect(a, rect, [255, 255, 255, 255], EDGE_GAP);
  paintRect(b, rect, [0, 255, 128, 255], EDGE_GAP);

  const blurA = generateRedactedRegion(a, rect, [rect], "blur", 16, 0xabcdef01);
  const blurB = generateRedactedRegion(b, rect, [rect], "blur", 16, 0xabcdef01);
  const pixA = generateRedactedRegion(a, rect, [rect], "pixel", 16, 0xabcdef01);
  const pixB = generateRedactedRegion(b, rect, [rect], "pixel", 16, 0xabcdef01);

  assert.equal(Buffer.compare(Buffer.from(blurA), Buffer.from(blurB)), 0);
  assert.equal(Buffer.compare(Buffer.from(pixA), Buffer.from(pixB)), 0);
});

test("stacked adjacent redactions never leak into each other", () => {
  const a = makeGradientImage(320, 180);
  const b = makeGradientImage(320, 180);
  const line1 = { x: 60, y: 40, w: 180, h: 28 };
  const line2 = { x: 60, y: 70, w: 180, h: 28 }; // only 2px gap between line1 and line2!
  const all = [line1, line2];

  // Change secret inside line2 drastically
  paintRect(a, line2, [255, 0, 0, 255]);
  paintRect(b, line2, [0, 255, 255, 255]);

  // line1 output must remain 100% identical
  const outA = generateRedactedRegion(a, line1, all, "blur", 14, 0x55aa55aa);
  const outB = generateRedactedRegion(b, line1, all, "blur", 14, 0x55aa55aa);
  assert.equal(Buffer.compare(Buffer.from(outA), Buffer.from(outB)), 0);
});

test("full-image redaction falls back safely without NaN or bounds errors", () => {
  const img = makeGradientImage(120, 80);
  const full = { x: 0, y: 0, w: 120, h: 80 };
  const blur = generateRedactedRegion(img, full, [full], "blur", 14, 42);
  const pix = generateRedactedRegion(img, full, [full], "pixel", 14, 42);
  assert.equal(blur.length, 120 * 80 * 4);
  assert.equal(pix.length, 120 * 80 * 4);
  assert.equal(blur[3], 255);
  assert.equal(pix[3], 255);
});

test("distinct CSPRNG seeds produce distinct synthetic decoy patterns", () => {
  const img = makeGradientImage(240, 120);
  const rect = { x: 40, y: 30, w: 160, h: 40 };
  const s1 = createRedactSeed();
  const s2 = s1 ^ 0x5a5a5a5a;
  const out1 = generateRedactedRegion(img, rect, [rect], "blur", 14, s1);
  const out2 = generateRedactedRegion(img, rect, [rect], "blur", 14, s2);
  assert.notEqual(Buffer.compare(Buffer.from(out1), Buffer.from(out2)), 0);
});
