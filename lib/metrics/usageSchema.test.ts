import { describe, expect, it } from "vitest";
import snapshot from "./data/usage-6mo.json";
import { toolTotal, usageExportSchema, usageSnapshotSchema, USAGE_EXPORT_VERSION, type UsageSnapshot } from "./usageSchema";

const day: UsageSnapshot["days"][number] = {
  d: "2026-10-01",
  claude: { in: 10, out: 5, cr: 1000, cw: 2, msgs: 1 },
  codex: { in: 3, out: 1, cr: 0, cw: 0, msgs: 1 },
  cursor: { req: 4 },
};
const head = { generated: "t", tz: "UTC", tools: { claude: { unit: "tokens" }, codex: { unit: "tokens" }, cursor: { unit: "requests" } }, toolkit: { customSkills: 1, installedSkills: 2, plugins: 3, mcpServers: 4, named: [{ name: "living-docs", group: "written", calls: 4 }] } };

describe("usage snapshot", () => {
  it("parses a well-formed file, and rejects one without the toolkit's counts", () => {
    expect(usageSnapshotSchema.safeParse({ ...head, days: [day] }).success).toBe(true);
    expect(usageSnapshotSchema.safeParse({ ...head, toolkit: undefined, days: [day] }).success).toBe(false);
  });

  it("rejects an unknown key or a bad name in the named tools", () => {
    const named = (tool: unknown) => ({ ...head, toolkit: { ...head.toolkit, named: [tool] }, days: [day] });
    expect(usageSnapshotSchema.safeParse(named({ name: "living-docs", group: "written", calls: 4 })).success).toBe(true);
    expect(usageSnapshotSchema.safeParse(named({ name: "living-docs", group: "written", calls: 4, path: "/x" })).success).toBe(false);
    expect(usageSnapshotSchema.safeParse(named({ name: "Living Docs", group: "written", calls: 4 })).success).toBe(false);
    expect(usageSnapshotSchema.safeParse(named({ name: "plugin:skill", group: "written", calls: 4 })).success).toBe(false);
    expect(usageSnapshotSchema.safeParse(named({ name: "living-docs", group: "other", calls: 4 })).success).toBe(false);
    expect(usageSnapshotSchema.safeParse(named({ name: "living-docs", group: "written", calls: 1.5 })).success).toBe(false);
    expect(usageSnapshotSchema.safeParse({ ...head, toolkit: { ...head.toolkit, named: undefined }, days: [day] }).success).toBe(false);
  });

  it("rejects a file that smuggles a string into a day", () => {
    const bad = { ...head, days: [{ ...day, note: "secret" }] };
    expect(usageSnapshotSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects a fractional or negative count", () => {
    const frac = { ...day, claude: { ...day.claude, in: 1.5 } };
    const neg = { ...day, codex: { ...day.codex, out: -1 } };
    for (const d of [frac, neg]) {
      expect(usageSnapshotSchema.safeParse({ ...head, days: [d] }).success).toBe(false);
    }
  });

  it("totals a tool as input, output, cache reads and cache writes", () => {
    expect(toolTotal(day.claude)).toBe(1017);
    expect(toolTotal(day.codex)).toBe(4);
  });

  it("parses the committed snapshot: daily integers and nothing else", () => {
    expect(usageSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it("parses a snapshot that carries Muse Code, and one from before it", () => {
    const muse = { in: 1, out: 2, cr: 3, cw: 0, msgs: 1 };
    const withMuse = { ...head, tools: { ...head.tools, muse: { unit: "tokens" } }, days: [{ ...day, muse }] };
    expect(usageSnapshotSchema.safeParse(withMuse).success).toBe(true);
    expect(usageSnapshotSchema.safeParse({ ...head, days: [day] }).success).toBe(true);
    expect(usageSnapshotSchema.safeParse({ ...withMuse, days: [{ ...day, muse: { ...muse, prompt: "x" } }] }).success).toBe(false);
    expect(usageSnapshotSchema.safeParse({ ...withMuse, days: [{ ...day, muse: { ...muse, in: -1 } }] }).success).toBe(false);
  });
});

describe("the daily feed", () => {
  const feedHead = { version: USAGE_EXPORT_VERSION, generatedAt: "2026-12-07T06:00:00.000Z", tz: "America/Chicago", toolkit: head.toolkit };

  it("parses a day with or without Muse Code's total", () => {
    expect(usageExportSchema.safeParse({ ...feedHead, days: [{ d: "2026-10-01", claude: 5, codex: 1 }] }).success).toBe(true);
    expect(usageExportSchema.safeParse({ ...feedHead, days: [{ d: "2026-11-20", claude: 5, codex: 1, muse: 3 }] }).success).toBe(true);
  });

  it("still rejects an unknown agent, or a Muse total that is not a whole number of tokens", () => {
    const bad = [
      { d: "2026-11-20", claude: 5, codex: 1, cursor: 2 },
      { d: "2026-11-20", claude: 5, codex: 1, muse: 1.5 },
      { d: "2026-11-20", claude: 5, codex: 1, muse: -1 },
      { d: "2026-11-20", claude: 5, codex: 1, muse: "3" },
    ];
    for (const d of bad) expect(usageExportSchema.safeParse({ ...feedHead, days: [d] }).success).toBe(false);
  });
});
