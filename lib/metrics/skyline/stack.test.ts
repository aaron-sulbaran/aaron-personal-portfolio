import { describe, expect, it } from "vitest";
import { defaultGap, lowerShare, segmentHeights, splitAt, stackCuts, stackHeights, tokenColors, tokenRamps, CODEX_COLORS, TOKEN_SETS, TOKEN_TOOLS } from "./stack";

describe("stacked shares", () => {
  it("gives the lower tool its share of the day, all of an empty or one-tool day", () => {
    expect(lowerShare(3, 1)).toBeCloseTo(0.75, 9);
    expect(lowerShare(0, 0)).toBe(1);
    expect(lowerShare(5, 0)).toBe(1);
    expect(lowerShare(0, 5)).toBe(0);
  });
  it("keeps a sliver at the floor when one is asked for, and never past half", () => {
    expect(lowerShare(990, 10, 0)).toBeCloseTo(0.99, 9);
    expect(lowerShare(990, 10, 0.08)).toBeCloseTo(0.92, 9);
    expect(lowerShare(10, 990, 0.08)).toBeCloseTo(0.08, 9);
    expect(lowerShare(1, 1, 0.9)).toBeCloseTo(0.5, 9);
    expect(lowerShare(0, 10, 0.08)).toBe(0);
  });
  it("cuts a bar into two segments that sum to the bar", () => {
    for (const [h, s] of [[7.6, 0.75], [0.2, 1], [3, 0], [5, 0.33]]) {
      const [lo, up] = segmentHeights(h, s);
      expect(lo + up).toBeCloseTo(h, 9);
      expect(lo).toBeCloseTo(h * s, 9);
    }
    expect(segmentHeights(2, 1.4)).toEqual([2, 0]);
  });
});

describe("the flat split square", () => {
  it("puts the lower tool at the bottom of the square, in proportion", () => {
    expect(splitAt(0.1, 0.8, 0.75)).toBeCloseTo(0.3, 9);
    expect(splitAt(0.1, 0.8, 1)).toBeCloseTo(0.1, 9);
    expect(splitAt(0.1, 0.8, 0)).toBeCloseTo(0.9, 9);
    expect(splitAt(0, 1, -2)).toBe(1);
  });
});

describe("the segment gap", () => {
  it("parts the two brand sets by a pixel and leaves the sea sets touching", () => {
    expect(TOKEN_SETS.map((set) => [set, defaultGap(set)])).toEqual([["brand", 1], ["official", 1], ["sea", 0], ["ink", 0]]);
  });
});

describe("token colours", () => {
  it("names each set's pair of custom properties, never a raw colour", () => {
    expect(tokenColors("brand")).toEqual({ claude: "var(--tokens-brand-claude)", codex: "var(--tokens-brand-codex)", muse: "var(--tokens-brand-codex)" });
    for (const set of TOKEN_SETS) {
      const ramps = tokenRamps(set, 30);
      expect(ramps.claude).toHaveLength(4);
      expect(ramps.codex).toHaveLength(4);
      expect(ramps.claude[3]).toBe(`var(--tokens-${set}-claude)`);
      expect(ramps.codex[0]).toBe(`color-mix(in srgb, var(--tokens-${set}-codex) 30%, var(--color-background))`);
      for (const step of [...ramps.claude, ...ramps.codex]) expect(step).not.toMatch(/#[0-9a-f]{3,8}/i);
    }
  });
});

describe("the Codex colour", () => {
  it("keeps the set's own Codex colour for blue and names a token for the other three", () => {
    expect(CODEX_COLORS).toEqual(["blue", "stone", "sand", "slate"]);
    expect(tokenColors("official", "blue").codex).toBe("var(--tokens-official-codex)");
    for (const name of ["stone", "sand", "slate"] as const) {
      expect(tokenColors("official", name)).toEqual({ claude: "var(--tokens-official-claude)", codex: `var(--tokens-codex-${name})`, muse: "var(--tokens-official-codex)" });
      const ramps = tokenRamps("official", 30, name);
      expect(ramps.codex[3]).toBe(`var(--tokens-codex-${name})`);
      expect(ramps.codex[0]).toBe(`color-mix(in srgb, var(--tokens-codex-${name}) 30%, var(--color-background))`);
      expect(ramps.claude[3]).toBe("var(--tokens-official-claude)");
    }
  });
});

describe("three tools in one bar", () => {
  it("stacks the tools from the base in order: Claude Code, Codex, Muse Code", () => {
    expect(TOKEN_TOOLS).toEqual(["claude", "codex", "muse"]);
  });
  it("cuts the bar at each tool's cumulative share, one cut fewer than the tools", () => {
    const cuts = stackCuts([60, 30, 10]);
    expect(cuts).toHaveLength(2);
    expect(cuts[0]).toBeCloseTo(0.6, 9);
    expect(cuts[1]).toBeCloseTo(0.9, 9);
  });
  it("gives an empty day to the first tool and a one-tool day to that tool alone", () => {
    expect(stackCuts([0, 0, 0], 0.02)).toEqual([1, 1]);
    expect(stackCuts([0, 0, 10], 0.02)).toEqual([0, 0]);
    expect(stackCuts([0, 10, 0], 0.02)).toEqual([0, 1]);
    expect(stackCuts([10, 0, 0], 0.02)).toEqual([1, 1]);
  });
  it("lifts two slivers to the floor, taking the difference from the largest tool", () => {
    const [a, b] = stackCuts([990, 5, 5], 0.02);
    expect(a).toBeCloseTo(0.96, 9);
    expect(b - a).toBeCloseTo(0.02, 9);
    expect(1 - b).toBeCloseTo(0.02, 9);
  });
  it("gives no floor to a tool with nothing, and none past an even split", () => {
    const [a, b] = stackCuts([990, 0, 10], 0.02);
    expect(a).toBeCloseTo(0.98, 9);
    expect(b).toBeCloseTo(0.98, 9);
    const even = stackCuts([1, 1, 1], 0.9);
    expect(even[0]).toBeCloseTo(1 / 3, 9);
    expect(even[1]).toBeCloseTo(2 / 3, 9);
  });
  it("matches lowerShare exactly with two tools, across a range of days and floors", () => {
    for (const lo of [0, 1, 7, 50, 990, 1e9]) {
      for (const up of [0, 1, 3, 50, 10, 2e7]) {
        for (const floor of [0, 0.02, 0.08, 0.5, 0.9]) {
          expect(stackCuts([lo, up], floor)[0]).toBeCloseTo(lowerShare(lo, up, floor), 9);
        }
      }
    }
  });
  it("keeps every cut between 0 and 1 and never falling, across a range of days", () => {
    for (const day of [[5, 3, 1], [1, 1e9, 2], [0, 4, 4], [7, 0, 0], [1e10, 1, 1], [-3, 5, 2]]) {
      for (const floor of [0, 0.02, 0.2]) {
        const cuts = stackCuts(day, floor);
        expect(cuts).toHaveLength(2);
        for (const cut of cuts) expect(cut).toBeGreaterThanOrEqual(0);
        for (const cut of cuts) expect(cut).toBeLessThanOrEqual(1);
        expect(cuts[1]).toBeGreaterThanOrEqual(cuts[0]);
      }
    }
  });
  it("turns the cuts into one segment height per tool, summing to the bar", () => {
    for (const [h, cuts] of [[10, [0.6, 0.9]], [2.5, [1, 1]], [4, [0, 0]], [7.6, [0.25, 0.25]]] as const) {
      const heights = stackHeights(h, cuts);
      expect(heights).toHaveLength(3);
      expect(heights.reduce((a, b) => a + b, 0)).toBeCloseTo(h, 9);
      for (const part of heights) expect(part).toBeGreaterThanOrEqual(0);
    }
    const [claude, codex, muse] = stackHeights(10, [0.6, 0.9]);
    expect(claude).toBeCloseTo(6, 9);
    expect(codex).toBeCloseTo(3, 9);
    expect(muse).toBeCloseTo(1, 9);
    expect(stackHeights(3, [0.75])).toEqual(segmentHeights(3, 0.75));
  });
});

describe("the Muse colour", () => {
  it("takes the set's own Codex blue while Codex keeps its chosen colour, and ramps like the others", () => {
    expect(tokenColors("official", "slate")).toEqual({
      claude: "var(--tokens-official-claude)",
      codex: "var(--tokens-codex-slate)",
      muse: "var(--tokens-official-codex)",
    });
    const ramps = tokenRamps("official", 30, "slate");
    expect(ramps.muse).toHaveLength(4);
    expect(ramps.muse[3]).toBe("var(--tokens-official-codex)");
    expect(ramps.muse[0]).toBe("color-mix(in srgb, var(--tokens-official-codex) 30%, var(--color-background))");
    for (const step of ramps.muse) expect(step).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});
