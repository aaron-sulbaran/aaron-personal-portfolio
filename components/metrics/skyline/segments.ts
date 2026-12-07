import { FACE_X, FACE_Y, switchAt } from "@/lib/metrics/skyline/maths";
import { frontChain, frontEdgeX, OUTLINE_LEN, prismSilhouette } from "@/lib/metrics/skyline/prism";
import { rgbCss } from "@/lib/metrics/skyline/cssCache";
import type { Scene } from "./draw";
import { TOKEN_TOOLS } from "@/lib/metrics/skyline/stack";
import { polyPath, SLOT_FACE_X, SLOT_FACE_Y, SLOT_TOP, toolSlot } from "./paint";

// A bar in one segment per tool: the first tool from the base, each next on
// top, and the switch between two series. draw() calls these inside its cell
// loop; nothing here allocates.

// Scene point to canvas pixels under the frame's camera and transform.
export const px = (s: Scene, x: number, y: number) => s.ox + (x * s.cam.cs - y * s.cam.sn) * s.sc;
export const py = (s: Scene, x: number, y: number, z: number) =>
  s.oy + ((x * s.cam.sn + y * s.cam.cs) * s.cam.se - z * s.cam.ce) * s.sc;

// Every bar's shown height, stack cuts and one colour per tool: the last
// series' (captured when the switch began) mixed into the current one's, bar
// by bar on the staggered switch clock. The current colours come from the
// eased palettes by level: each tool's ramp in pals, in TOKEN_TOOLS order.
export const blend = (s: Scene) => {
  const { n, col, pals, cFrom, seg, hFrom, hTo, hgt, cutsFrom, cutsTo, cuts, lv, wk, dy } = s;
  const done = s.sw >= 1;
  const cutsPer = TOKEN_TOOLS.length - 1;
  for (let i = 0; i < n; i++) {
    const p = done ? 1 : switchAt(s.sw, wk[i], s.weeks, dy[i], s.swStagger, s.swReverse);
    const q = 1 - p;
    hgt[i] = hFrom[i] * q + hTo[i] * p;
    for (let k = 0; k < cutsPer; k++) cuts[i * cutsPer + k] = cutsFrom[i * cutsPer + k] * q + cutsTo[i * cutsPer + k] * p;
    const L = lv[i] * 3;
    const U = lv[i] >= 1 && lv[i] <= 4 ? (lv[i] - 1) * 3 : -1;
    const o = i * TOKEN_TOOLS.length * 3;
    for (let tool = 0; tool < TOKEN_TOOLS.length; tool++) {
      for (let ch = 0; ch < 3; ch++) {
        seg[o + tool * 3 + ch] = cFrom[o + tool * 3 + ch] * q + (U >= 0 ? pals[tool * 12 + U + ch] : col[L + ch]) * p;
      }
    }
  }
};

// A bar's colours after the legend's dim and the hover's lift, into s.tone
// (one r, g, b per tool, in TOKEN_TOOLS order).
export const tone = (s: Scene, i: number) => {
  const { tone: t, col, fg } = s;
  const d = s.dim[i];
  const hv = s.hover[i];
  for (let k = 0; k < TOKEN_TOOLS.length; k++) {
    const base = (i * TOKEN_TOOLS.length + k) * 3;
    let r = s.seg[base];
    let g = s.seg[base + 1];
    let b = s.seg[base + 2];
    if (d > 0.002) {
      r += (col[0] - r) * 0.72 * d;
      g += (col[1] - g) * 0.72 * d;
      b += (col[2] - b) * 0.72 * d;
    }
    if (hv > 0.002) {
      const m = 0.16 * hv;
      r += (fg[0] - r) * m;
      g += (fg[1] - g) * m;
      b += (fg[2] - b) * m;
    }
    t[k * 3] = r;
    t[k * 3 + 1] = g;
    t[k * 3 + 2] = b;
  }
};

// One segment's two visible faces inside its own silhouette.
const faces = (s: Scene, slot: number, n: number, front: number, r: number, g: number, b: number) => {
  const { ctx } = s;
  ctx.save();
  ctx.beginPath();
  polyPath(ctx, s.sil, n);
  ctx.clip();
  ctx.fillStyle = rgbCss(s.cellCss, slot + SLOT_FACE_Y, r * FACE_Y, g * FACE_Y, b * FACE_Y);
  ctx.fillRect(0, 0, front, s.Hmax);
  ctx.fillStyle = rgbCss(s.cellCss, slot + SLOT_FACE_X, r * FACE_X, g * FACE_X, b * FACE_X);
  ctx.fillRect(front, 0, s.W - front, s.Hmax);
  ctx.restore();
};

// The bar's side faces, `rise` screen pixels tall, cut at the stack cuts for
// the cell at `cutsAt`. Each higher segment is painted over the one below, so
// only the lower segment's front edges show where they meet. A one-tool bar
// is one segment, as before. The gap parts every pair of adjacent segments.
export const segmentSides = (s: Scene, slot: number, rise: number, cutsAt: number) => {
  const t = s.tone;
  const front = frontEdgeX(s.outline, OUTLINE_LEN);
  let bottom = 0;
  for (let tool = 0; tool < TOKEN_TOOLS.length; tool++) {
    const cut = tool === TOKEN_TOOLS.length - 1 ? 1 : s.cuts[cutsAt + tool];
    const top = tool === TOKEN_TOOLS.length - 1 || cut >= 0.9995 ? rise : Math.max(bottom, rise * cut);
    if (top - bottom > 0.05) faces(s, slot + toolSlot(tool), prismSilhouette(s.sil, s.outline, OUTLINE_LEN, top - bottom, bottom), front, t[tool * 3], t[tool * 3 + 1], t[tool * 3 + 2]);
    bottom = top;
  }
  if (s.gap > 0) {
    let at = 0;
    for (let tool = 0; tool < TOKEN_TOOLS.length - 1; tool++) {
      const cut = s.cuts[cutsAt + tool];
      const top = cut >= 0.9995 ? rise : Math.max(at, rise * cut);
      const above = tool === TOKEN_TOOLS.length - 2 ? rise : Math.max(top, rise * s.cuts[cutsAt + tool + 1]);
      if (top > 0.05 && above - top > 0.05) frontSeam(s, top);
      at = top;
    }
  }
};

// The seam along a bar's front edges at height `at` screen pixels.
const frontSeam = (s: Scene, at: number) => {
  const { ctx } = s;
  const m = frontChain(s.sil, s.outline, OUTLINE_LEN, at);
  ctx.beginPath();
  ctx.moveTo(s.sil[0], s.sil[1]);
  for (let k = 1; k < m; k++) ctx.lineTo(s.sil[k * 2], s.sil[k * 2 + 1]);
  seam(s);
};

// The current path stroked in the page colour, s.gap pixels wide.
const seam = (s: Scene) => {
  const { ctx } = s;
  ctx.strokeStyle = s.bgCss;
  ctx.lineWidth = s.gap;
  ctx.lineCap = "butt";
  ctx.stroke();
};

// The seam across the top face (and the flat cell) where the upper tool's
// rows meet the lower's, kept inside the cell's own outline.
export const topSeam = (s: Scene, x0: number, w: number, split: number, rise: number) => {
  if (s.gap <= 0) return;
  const { ctx } = s;
  const xa = x0 - 0.5;
  const xb = x0 + w + 0.5;
  ctx.save();
  ctx.beginPath();
  polyPath(ctx, s.outline, OUTLINE_LEN, 0, -rise);
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(px(s, xa, split), py(s, xa, split, 0) - rise);
  ctx.lineTo(px(s, xb, split), py(s, xb, split, 0) - rise);
  seam(s);
  ctx.restore();
};

// Clips to the upper tool's part of the cell's top face: its rows above
// `split` (grid units), raised `rise` pixels. The quad overhangs the cell on
// three sides, so the cell's own outline is what bounds it there.
export const clipUpper = (s: Scene, x0: number, y0: number, w: number, split: number, rise: number) => {
  const { ctx } = s;
  const xa = x0 - 0.5;
  const xb = x0 + w + 0.5;
  const ya = y0 - 0.5;
  ctx.beginPath();
  ctx.moveTo(px(s, xa, ya), py(s, xa, ya, 0) - rise);
  ctx.lineTo(px(s, xb, ya), py(s, xb, ya, 0) - rise);
  ctx.lineTo(px(s, xb, split), py(s, xb, split, 0) - rise);
  ctx.lineTo(px(s, xa, split), py(s, xa, split, 0) - rise);
  ctx.closePath();
  ctx.clip();
};

// The top face with no flat depth: the first tool's colour, then each higher
// tool's over its rows, in TOKEN_TOOLS order.
export const splitTop = (s: Scene, slot: number, x0: number, y0: number, w: number, cutsAt: number, rise: number) => {
  const { ctx, tone: t } = s;
  ctx.beginPath();
  polyPath(ctx, s.outline, OUTLINE_LEN, 0, -rise);
  ctx.fillStyle = rgbCss(s.cellCss, slot + SLOT_TOP, t[0], t[1], t[2]);
  ctx.fill();
  for (let tool = 1; tool < TOKEN_TOOLS.length; tool++) {
    const cut = s.cuts[cutsAt + tool - 1];
    if (cut >= 0.9995) continue;
    ctx.save();
    clipUpper(s, x0, y0, w, y0 + w * (1 - Math.max(0, Math.min(1, cut))), rise);
    ctx.beginPath();
    polyPath(ctx, s.outline, OUTLINE_LEN, 0, -rise);
    ctx.fillStyle = rgbCss(s.cellCss, slot + toolSlot(tool) + SLOT_TOP, t[tool * 3], t[tool * 3 + 1], t[tool * 3 + 2]);
    ctx.fill();
    ctx.restore();
  }
};
