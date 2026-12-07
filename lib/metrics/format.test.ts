import { describe, expect, it } from "vitest";
import { siteContent } from "@/lib/content";
import { snapshotSeries } from "./snapshot";
import { compactScale, formatCompact, peakDay, seriesStats, shortDate, slotStats, staleStamp, tokenTip, toolkitTotal } from "./format";
import { DEFAULT_LABELS } from "./labels";
import type { UsageSeries } from "./series";

const m = siteContent.metrics;

describe("the stats", () => {
  it("reads the snapshot as the current streak, the total and the active days: GitHub's figures only", () => {
    expect(seriesStats(snapshotSeries()).map((s) => [s.key, s.value, s.unit, s.label, s.sub])).toEqual([
      ["streak", "60", m.days, m.streakLabel, `${m.since} Aug 8`],
      ["total", "2,501", undefined, m.totalLabel, undefined],
      ["active", "94", undefined, m.activeLabel, undefined],
    ]);
  });
  it("has no slot figure beside them since the LinkedIn line came off; the mechanism stays for a later one", () => {
    expect(slotStats()).toEqual([]);
    expect(m.slots).toEqual({ linkedin: null, fun: null });
  });
  it("words each figure through the labels it is given, the site's copy by default", () => {
    const renamed = { ...DEFAULT_LABELS, commitsStreak: "Streak now", commitsTotal: "Shipped", commitsActive: "Days" };
    expect(seriesStats(snapshotSeries(), renamed).map((s) => s.label)).toEqual(["Streak now", "Shipped", "Days"]);
    expect(seriesStats(snapshotSeries()).map((s) => s.label)).toEqual(seriesStats(snapshotSeries(), DEFAULT_LABELS).map((s) => s.label));
  });
  it("writes dates as Aug 8, the copy sentence case and first person, no dashes", () => {
    expect(shortDate("2026-08-08")).toBe("Aug 8");
    expect([m.streakLabel, m.totalLabel, m.activeLabel]).toEqual(["Current streak of contributions", "contributions in the last 6 months", "days I shipped something"]);
    expect(JSON.stringify(m)).not.toMatch(/[\u2013\u2014]/);
    const built =
      m.chart.label("1", "a", "b", true) + m.chart.label("1", "a", "b", false) + m.chart.highlight("X") + m.tokens.label("1", "a", "b", true) + m.tokens.tip("1", "a", "b") + m.tokens.toolkitMore(3);
    expect(built).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("compact numbers", () => {
  it("writes K, M and B with one decimal under a hundred, dropping a trailing zero", () => {
    expect([0, 7, 950, 1_200, 75_000_000, 3_480_000_000, 7_000_000_000, 45_920_000_000, 120_400_000].map((n) => formatCompact(n))).toEqual([
      "0",
      "7",
      "950",
      "1.2K",
      "75M",
      "3.5B",
      "7B",
      "45.9B",
      "120M",
    ]);
  });
  it("rounds up into the next unit rather than writing 1000K", () => {
    expect(formatCompact(999_600)).toBe("1M");
    expect(formatCompact(999)).toBe("999");
    expect(compactScale(999_999_000).suffix).toBe("B");
  });
  it("writes a number in a given unit", () => {
    expect(formatCompact(120_000_000, compactScale(3_500_000_000))).toBe("0.1B");
  });
});

describe("the token tooltip", () => {
  const day = (date: string, claude: number, codex: number) => ({ date, claude, codex, count: claude + codex });
  it("names the day, the total and each tool's share in the total's unit", () => {
    expect(tokenTip(day("2026-09-28", 3_400_000_000, 120_000_000))).toBe("3.5B tokens on Monday, September 28: Claude 3.4B, Codex 0.1B");
  });
  it("writes a share too small for the total's unit in its own, and leaves out a tool with nothing", () => {
    expect(tokenTip(day("2026-09-28", 7_391_000_000, 74_600_000))).toBe("7.5B tokens on Monday, September 28: Claude 7.4B, Codex 74.6M");
    expect(tokenTip(day("2026-10-04", 821_000_000, 0))).toBe("821M tokens on Sunday, October 4: Claude 821M");
    expect(tokenTip(day("2026-10-05", 0, 0))).toBe("No tokens on Monday, October 5");
  });
  it("adds Muse Code's share after Codex's, and leaves it out on a day without it", () => {
    const withMuse = { date: "2026-11-30", claude: 2_400_000_000, codex: 15_400_000, muse: 7_700_000, count: 2_423_100_000 };
    expect(tokenTip(withMuse)).toBe("2.4B tokens on Monday, November 30: Claude 2.4B, Codex 15.4M, Muse 7.7M");
    expect(tokenTip({ ...withMuse, muse: 0, count: 2_415_400_000 })).toBe("2.4B tokens on Monday, November 30: Claude 2.4B, Codex 15.4M");
  });
});

describe("the token figures", () => {
  const series: UsageSeries = {
    kind: "usage",
    window: "6mo",
    range: { from: "2026-10-01", to: "2026-10-04" },
    days: [
      { date: "2026-10-01", claude: 0, codex: 0, count: 0 },
      { date: "2026-10-02", claude: 2_000_000_000, codex: 100_000_000, count: 2_100_000_000 },
      { date: "2026-10-03", claude: 900_000, codex: 0, count: 900_000 },
      { date: "2026-10-04", claude: 2_100_000_000, codex: 0, count: 2_100_000_000 },
    ],
    total: 4_200_900_000,
    activeDays: 3,
    streak: { days: 3, start: "2026-10-02", end: "2026-10-04" },
    stale: true,
    toolkit: { customSkills: 18, installedSkills: 16, plugins: 7, mcpServers: 9, named: [] },
  };
  const rows = () => seriesStats(series).map((s) => [s.key, s.value, s.unit, s.label, s.sub]);
  it("shows three figures: the total, the active days and the biggest day with its date", () => {
    expect(rows()).toEqual([
      ["total", "4.2B", undefined, m.tokens.totalLabel, undefined],
      ["active", "3", undefined, m.tokens.activeLabel, undefined],
      ["peak", "2.1B", undefined, m.tokens.peakLabel, "Oct 2"],
    ]);
  });
  it("words the figures through the labels, the toolkit title and the groups in tokens and agents, never a tool's name", () => {
    expect(seriesStats(series, { ...DEFAULT_LABELS, tokensPeak: "my best day" })[2].label).toBe("my best day");
    expect(DEFAULT_LABELS.toolkitTitle).toBe("tools in my agent setup");
    expect([m.tokens.groups.written, m.tokens.groups.used, m.tokens.groups.plugin, m.tokens.groups.mcp]).toEqual(["Skills I wrote", "Skills I use", "Plugins", "MCP servers"]);
  });
  it("counts the whole agent setup from the snapshot's counts", () => {
    expect(toolkitTotal(series.toolkit)).toBe(50);
  });
  it("stamps a stale series 'Updated Oct 4' and a fresh one with nothing", () => {
    expect(staleStamp(series)).toBe("Updated Oct 4");
    expect(staleStamp({ ...series, stale: false })).toBeNull();
    expect(staleStamp(series, { ...DEFAULT_LABELS, updated: "As of" })).toBe("As of Oct 4");
  });
  it("finds the busiest day, the earliest of a tie, and none when every day is empty", () => {
    expect(peakDay(series.days)?.date).toBe("2026-10-02");
    expect(peakDay([{ date: "2026-10-01", count: 0 }])).toBeNull();
  });
});
