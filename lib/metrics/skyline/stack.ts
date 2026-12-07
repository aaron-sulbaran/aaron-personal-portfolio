import { rampOf } from "./maths";

// A stacked day: the tools in one bar, stacked from the base in TOKEN_TOOLS
// order. In the skyline the bar is cut across its height; in the flat view
// the square is cut across its rows, the first tool at the bottom. One set
// of cuts drives both.

export const TOKEN_TOOLS = ["claude", "codex", "muse"] as const;
export type TokenTool = (typeof TOKEN_TOOLS)[number];

// The lower tool's share of the bar, 0 to 1. A day with nothing, or only the
// lower tool, is all lower (1); a day with only the upper tool is 0.
// `minShare` keeps a tool that has any tokens at least that share of the bar,
// so a sliver stays visible; 0 is the true proportion.
export const lowerShare = (lower: number, upper: number, minShare = 0): number => {
  const lo = lower > 0 ? lower : 0;
  const up = upper > 0 ? upper : 0;
  if (up === 0) return 1;
  if (lo === 0) return 0;
  const floor = Math.max(0, Math.min(0.5, minShare));
  const share = lo / (lo + up);
  return Math.min(1 - floor, Math.max(floor, share));
};

// The tools in one bar, the first from the base: each tool's share of the day
// as cumulative cuts, one fewer than the tools (the first tool's top, then
// the second's). A day with nothing is all first tool (every cut 1).
// `minShare` keeps every tool with tokens at least that share, taken from the
// largest, so each sliver stays visible; 0 is the true proportion. With two
// tools it equals lowerShare exactly.
export const stackCuts = (values: readonly number[], minShare = 0): number[] => {
  const v = values.map((x) => (x > 0 ? x : 0));
  const total = v.reduce((a, b) => a + b, 0);
  if (total === 0) return v.slice(1).map(() => 1);
  const floor = Math.max(0, Math.min(v.length > 0 ? 1 / v.length : 0, minShare));
  const shares = v.map((x) => x / total);
  let deficit = 0;
  for (let i = 0; i < shares.length; i++) {
    if (v[i] > 0 && shares[i] < floor) {
      deficit += floor - shares[i];
      shares[i] = floor;
    }
  }
  if (deficit > 0) {
    const big = shares.indexOf(Math.max(...shares));
    shares[big] -= deficit;
  }
  const cuts: number[] = [];
  let at = 0;
  for (let i = 0; i < shares.length - 1; i++) {
    at += shares[i];
    cuts.push(Math.min(1, Math.max(0, at)));
  }
  return cuts;
};

// One segment height per tool from the cuts, summing to the bar.
export const stackHeights = (height: number, cuts: readonly number[]): number[] => {
  const out: number[] = [];
  let prev = 0;
  for (let i = 0; i < cuts.length; i++) {
    const cut = Math.max(prev, Math.min(1, Math.max(0, cuts[i])));
    out.push(height * (cut - prev));
    prev = cut;
  }
  out.push(height * (1 - prev));
  return out;
};

// The two segments' heights: the lower tool's and the upper's, summing to the bar.
export const segmentHeights = (height: number, share: number): [number, number] => {
  const lower = height * Math.max(0, Math.min(1, share));
  return [lower, height - lower];
};

// The flat cell's cut, in grid units: the square from y0 to y0 + w is the
// upper tool above `split` and the lower tool below it (y grows down the
// screen in the flat view).
export const splitAt = (y0: number, w: number, share: number): number => y0 + w * (1 - Math.max(0, Math.min(1, share)));

// The token colour sets the lab compares. Each is a pair of custom properties
// in app/globals.css (light and dark), never a raw colour here.
export type TokenColorSet = "brand" | "official" | "sea" | "ink";
export const TOKEN_SETS: readonly TokenColorSet[] = ["brand", "official", "sea", "ink"];

// The seam between the two segments, in CSS pixels. The two brand sets put
// two colours of close brightness side by side, so they part by a pixel of
// page; the sea sets already differ in lightness.
export type SegmentGap = 0 | 1 | 2;
export const SEGMENT_GAPS: readonly SegmentGap[] = [0, 1, 2];
export const defaultGap = (set: TokenColorSet): SegmentGap => (set === "brand" || set === "official" ? 1 : 0);

// Codex's own colour, apart from the set. "blue" keeps the set's Codex colour
// (the official kit's blue); the other three are warm or neutral greys that sit
// beside Claude's orange, each a --tokens-codex-<name> in app/globals.css.
export type CodexColor = "blue" | "stone" | "sand" | "slate";
export const CODEX_COLORS: readonly CodexColor[] = ["blue", "stone", "sand", "slate"];

export const tokenColors = (set: TokenColorSet, codexColor: CodexColor = "blue") => ({
  claude: `var(--tokens-${set}-claude)`,
  codex: codexColor === "blue" ? `var(--tokens-${set}-codex)` : `var(--tokens-codex-${codexColor})`,
  muse: `var(--tokens-${set}-codex)`,
});

// Each tool's four steps toward the page, the same rule as the accent's ramp.
export const tokenRamps = (set: TokenColorSet, lightestShare: number, codexColor: CodexColor = "blue") => {
  const c = tokenColors(set, codexColor);
  return { claude: rampOf(c.claude, lightestShare), codex: rampOf(c.codex, lightestShare), muse: rampOf(c.muse, lightestShare) };
};
