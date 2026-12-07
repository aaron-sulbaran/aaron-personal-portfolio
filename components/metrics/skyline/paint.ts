import type { RGB } from "@/lib/metrics/skyline/maths";
import { TOKEN_TOOLS } from "@/lib/metrics/skyline/stack";

// Canvas helpers: colour resolution, the quad routines and the polyline path.

// The canvas fill parser never resolves var(), so a token string is first
// handed to a probe element inside the chart (custom properties resolve
// there), and the computed colour, plain rgb() or color(srgb ...) from a
// color-mix, is read back. A 1px canvas paints anything the regexes miss.
let pixel: CanvasRenderingContext2D | null = null;

const paintedRGB = (css: string): RGB | null => {
  if (!pixel) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    pixel = c.getContext("2d", { willReadFrequently: true });
  }
  if (!pixel) return null;
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = "rgba(0,0,0,0)";
  pixel.fillStyle = css;
  pixel.fillRect(0, 0, 1, 1);
  const d = pixel.getImageData(0, 0, 1, 1).data;
  return d[3] < 8 ? null : [d[0], d[1], d[2]];
};

export const parseComputed = (computed: string): RGB | null => {
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(computed);
  if (rgb) {
    if (rgb[4] !== undefined && parseFloat(rgb[4]) < 0.03) return null;
    return [+rgb[1], +rgb[2], +rgb[3]];
  }
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/.exec(computed);
  if (srgb) {
    if (srgb[4] !== undefined && parseFloat(srgb[4]) < 0.03) return null;
    return [+srgb[1] * 255, +srgb[2] * 255, +srgb[3] * 255];
  }
  return paintedRGB(computed);
};

export const resolveColor = (probe: HTMLElement, css: string, fallback: RGB): RGB => {
  probe.style.color = "";
  probe.style.color = css;
  return parseComputed(getComputedStyle(probe).color) ?? fallback;
};

// A token that carries its own alpha (the Coil's --card-hi): the colour and
// its alpha, read the same way.
export const resolveRGBA = (probe: HTMLElement, css: string, fallback: [RGB, number]): [RGB, number] => {
  probe.style.color = "";
  probe.style.color = css;
  const computed = getComputedStyle(probe).color;
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+)(%?))?\s*\)$/.exec(computed);
  if (!m) return fallback;
  const a = m[4] === undefined ? 1 : m[5] ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return [[+m[1], +m[2], +m[3]], a];
};

// A cell's colour slots in the scene's CssCache (lib/metrics/skyline/cssCache.ts):
// its top, its two side faces and its hover stroke, then each higher tool's
// segment top and faces (toolSlot plus SLOT_TOP, SLOT_FACE_X, SLOT_FACE_Y).
export const CELL_SLOTS = 4 + (TOKEN_TOOLS.length - 1) * 3;
export const SLOT_TOP = 0;
export const SLOT_FACE_X = 1;
export const SLOT_FACE_Y = 2;
export const SLOT_HOVER = 3;
export const SLOT_UPPER = 4;
export const toolSlot = (tool: number): number => (tool === 0 ? 0 : SLOT_UPPER + (tool - 1) * 3);

export const rgbString = (r: number, g: number, b: number) =>
  "rgb(" + Math.round(r) + "," + Math.round(g) + "," + Math.round(b) + ")";

export const rgbaString = (c: RGB, a: number) =>
  "rgba(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + "," + a.toFixed(3) + ")";

// One rgba string, rebuilt only when its colour or alpha changes, so a steady
// frame paints without allocating. Colours are replaced on retheme, never
// mutated, so the reference check sees a new theme.
export type AlphaCss = { rgb: RGB | null; a: number; css: string };
export const newAlphaCss = (): AlphaCss => ({ rgb: null, a: NaN, css: "" });
export const alphaCss = (c: AlphaCss, rgb: RGB, a: number): string => {
  if (c.a !== a || c.rgb !== rgb) {
    c.rgb = rgb;
    c.a = a;
    c.css = rgbaString(rgb, a);
  }
  return c.css;
};

export const pointInQuad = (p: Float32Array, o: number, x: number, y: number): boolean => {
  let sign = 0;
  for (let k = 0; k < 4; k++) {
    const ax = p[o + k * 2];
    const ay = p[o + k * 2 + 1];
    const bx = p[o + ((k + 1) % 4) * 2];
    const by = p[o + ((k + 1) % 4) * 2 + 1];
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (Math.abs(cross) < 1e-9) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return sign !== 0;
};

// A closed polyline of n points from `p` (x, y pairs), shifted by (dx, dy):
// the rounded cell's outline and the prism's silhouette.
export const polyPath = (ctx: CanvasRenderingContext2D, p: Float32Array, n: number, dx = 0, dy = 0) => {
  ctx.moveTo(p[0] + dx, p[1] + dy);
  for (let k = 1; k < n; k++) ctx.lineTo(p[k * 2] + dx, p[k * 2 + 1] + dy);
  ctx.closePath();
};
