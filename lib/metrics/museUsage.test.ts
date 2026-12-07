import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { museDays, museSessionFiles, scanMuse } from "../../scripts/muse-usage.mjs";

// Synthetic Muse Code session lines: the envelope and the three kinds of
// record that carry tokens, with made-up numbers. No real log is read here.
const us = (iso: string) => Date.parse(iso) * 1000;
const completed = (id: string, iso: string, usage: Record<string, number>) => ({
  id,
  payload_type: "event",
  recorded_at: us(iso),
  payload: { kind: "run", event: { kind: "model_completed", usage } },
});
const review = (id: string, iso: string, usage: Record<string, number>) => ({
  id,
  payload_type: "event",
  recorded_at: us(iso),
  payload: { kind: "approval", event: { kind: "automated_review_completed", usage } },
});
const attribution = (id: string, iso: string, record: Record<string, unknown>) => ({
  id,
  payload_type: "event",
  recorded_at: us(iso),
  payload: { kind: "run", event: { kind: "goal_usage_attribution", record } },
});
const reminder = (usageId: string, quantity: Record<string, unknown>, patch: Record<string, unknown> = {}) => ({
  usage_id: usageId,
  usage_family: "provider",
  owner: { owner_type: "reminder_child" },
  quantity: { unit: "tokens", ...quantity },
  ...patch,
});
const UTC = { since: "2026-11-01", timeZone: "UTC" };

describe("museDays: the three kinds of call", () => {
  it("splits a model call's input into fresh, cache read and cache write, and never adds reasoning", () => {
    const rows = [completed("a", "2026-11-20T15:00:00Z", { input_tokens: 1000, cached_tokens: 800, cache_write_tokens: 50, output_tokens: 120, reasoning_tokens: 100 })];
    expect(museDays(rows, UTC)).toEqual([{ d: "2026-11-20", in: 150, out: 120, cr: 800, cw: 50, msgs: 1 }]);
  });

  it("reads a model call's cache reads under either name", () => {
    const rows = [completed("a", "2026-11-20T15:00:00Z", { input_tokens: 400, cache_read_tokens: 300, output_tokens: 10 })];
    expect(museDays(rows, UTC)).toEqual([{ d: "2026-11-20", in: 100, out: 10, cr: 300, cw: 0, msgs: 1 }]);
  });

  it("counts an automated approval review with its own cache field", () => {
    const rows = [review("r1", "2026-11-20T15:00:00Z", { input_tokens: 500, cached_input_tokens: 400, output_tokens: 30, reasoning_tokens: 20 })];
    expect(museDays(rows, UTC)).toEqual([{ d: "2026-11-20", in: 100, out: 30, cr: 400, cw: 0, msgs: 1 }]);
  });

  it("counts a goal reminder's provider tokens, which only its attribution record carries", () => {
    const rows = [
      attribution("x1", "2026-11-20T15:00:00Z", reminder("u1", { input_tokens: 200, output_tokens: 20 })),
      attribution("x2", "2026-11-20T16:00:00Z", reminder("u2", { input_tokens: 300, cached_tokens: 250, output_tokens: 5 })),
    ];
    expect(museDays(rows, UTC)).toEqual([{ d: "2026-11-20", in: 250, out: 25, cr: 250, cw: 0, msgs: 2 }]);
  });

  it("adds the three kinds into one day, and the four fields sum to input plus output", () => {
    const rows = [
      completed("a", "2026-11-20T10:00:00Z", { input_tokens: 1000, cached_tokens: 800, cache_write_tokens: 50, output_tokens: 120 }),
      review("r1", "2026-11-20T11:00:00Z", { input_tokens: 500, cached_input_tokens: 400, output_tokens: 30 }),
      attribution("x1", "2026-11-20T12:00:00Z", reminder("u1", { input_tokens: 200, output_tokens: 20 })),
    ];
    const [day] = museDays(rows, UTC);
    expect(day.msgs).toBe(3);
    expect(day.in + day.cr + day.cw + day.out).toBe(1000 + 120 + 500 + 30 + 200 + 20);
  });
});

describe("museDays: what never counts", () => {
  it("skips main-turn attributions, which repeat model calls already counted", () => {
    const rows = [
      completed("a", "2026-11-20T10:00:00Z", { input_tokens: 100, output_tokens: 10 }),
      attribution("x1", "2026-11-20T10:00:01Z", { ...reminder("u1", { input_tokens: 100, output_tokens: 10 }), owner: { owner_type: "main_root" } }),
    ];
    expect(museDays(rows, UTC)).toEqual([{ d: "2026-11-20", in: 100, out: 10, cr: 0, cw: 0, msgs: 1 }]);
  });

  it("skips an attribution that is not provider tokens, or is marked unreported", () => {
    const rows = [
      attribution("x1", "2026-11-20T10:00:00Z", reminder("u1", { input_tokens: 100, output_tokens: 10 }, { usage_family: "tool" })),
      attribution("x2", "2026-11-20T10:00:00Z", reminder("u2", { input_tokens: 100, output_tokens: 10, unit: "requests" })),
      attribution("x3", "2026-11-20T10:00:00Z", reminder("u3", { input_tokens: 100, output_tokens: 10, reported: false })),
    ];
    expect(museDays(rows, UTC)).toEqual([]);
  });

  it("counts each call once when a line repeats, even across files", () => {
    const call = completed("a", "2026-11-20T10:00:00Z", { input_tokens: 100, output_tokens: 10 });
    const check = review("r1", "2026-11-20T10:00:00Z", { input_tokens: 50, output_tokens: 5 });
    const remind = attribution("x1", "2026-11-20T10:00:00Z", reminder("u1", { input_tokens: 20, output_tokens: 2 }));
    const again = attribution("x9", "2026-11-20T10:05:00Z", reminder("u1", { input_tokens: 20, output_tokens: 2 }));
    const [day] = museDays([call, check, remind, call, check, remind, again], UTC);
    expect(day.msgs).toBe(3);
    expect(day.in + day.cr + day.cw + day.out).toBe(110 + 55 + 22);
  });

  it("skips a record with a missing or invalid time rather than booking it today", () => {
    const usage = { input_tokens: 100, output_tokens: 10 };
    const bad = [undefined, null, "2026-11-20", Number.NaN, -1, 0].map((recorded_at, i) => ({ ...completed(`b${i}`, "2026-11-20T10:00:00Z", usage), recorded_at }));
    expect(museDays(bad, UTC)).toEqual([]);
  });

  it("ignores lines of every other kind, and a model call without usage", () => {
    const started = { id: "s", recorded_at: us("2026-11-20T10:00:00Z"), payload: { kind: "run", event: { kind: "started", prompt: "a private prompt" } } };
    const tool = { id: "t", recorded_at: us("2026-11-20T10:00:00Z"), payload: { kind: "tool", event: { kind: "tool_output", output: "private output" } } };
    const noUsage = { id: "n", recorded_at: us("2026-11-20T10:00:00Z"), payload: { kind: "run", event: { kind: "model_completed" } } };
    expect(museDays([started, tool, noUsage, "not json", null, 42], UTC)).toEqual([]);
  });

  it("counts records with no usable id one by one instead of merging them", () => {
    const usage = { input_tokens: 10, output_tokens: 1 };
    const ids = [undefined, undefined, "", "", { nested: 1 }, { nested: 2 }, null, null];
    const calls = ids.map((id) => ({ ...completed("x", "2026-11-20T10:00:00Z", usage), id }));
    const checks = ids.map((id) => ({ ...review("x", "2026-11-20T10:00:00Z", usage), id }));
    const reminders = ids.map((usageId) => attribution("x", "2026-11-20T10:00:00Z", { ...reminder("x", usage), usage_id: usageId }));
    const [day] = museDays([...calls, ...checks, ...reminders], UTC);
    expect(day.msgs).toBe(24);
    expect(day.in + day.out).toBe(24 * 11);
  });

  it("keeps every field a safe whole number, even when a value is absurd", () => {
    const huge = { input_tokens: 1e308, cached_tokens: 5, output_tokens: 1e308 };
    const rows = [completed("a", "2026-11-20T10:00:00Z", huge), completed("b", "2026-11-20T11:00:00Z", huge)];
    const [day] = museDays(rows, UTC);
    for (const key of ["in", "out", "cr", "cw", "msgs"] as const) expect(Number.isSafeInteger(day[key])).toBe(true);
  });

  it("never lets fresh input go below zero", () => {
    const rows = [completed("a", "2026-11-20T10:00:00Z", { input_tokens: 100, cached_tokens: 150, output_tokens: 10 })];
    expect(museDays(rows, UTC)[0]).toMatchObject({ in: 0, cr: 150, out: 10 });
  });
});

describe("museDays: days", () => {
  it("buckets by the feed's time zone, not UTC", () => {
    const rows = [completed("a", "2026-11-20T04:30:00Z", { input_tokens: 100, output_tokens: 10 })];
    expect(museDays(rows, { since: "2026-11-01", timeZone: "America/Chicago" })[0].d).toBe("2026-11-19");
    expect(museDays(rows, UTC)[0].d).toBe("2026-11-20");
  });

  it("drops days before since and returns the rest in date order", () => {
    const rows = [
      completed("c", "2026-11-22T10:00:00Z", { input_tokens: 3, output_tokens: 0 }),
      completed("a", "2026-10-31T10:00:00Z", { input_tokens: 1, output_tokens: 0 }),
      completed("b", "2026-11-14T10:00:00Z", { input_tokens: 2, output_tokens: 0 }),
    ];
    expect(museDays(rows, UTC).map((d) => [d.d, d.in])).toEqual([["2026-11-14", 2], ["2026-11-22", 3]]);
  });
});

describe("reading the session folders", () => {
  let root: string;
  const write = (rel: string, lines: unknown[]) => {
    const path = join(root, rel);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, lines.map((line) => (typeof line === "string" ? line : JSON.stringify(line))).join("\n") + "\n");
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "muse-sessions-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("reads each session's main log and its subagents' logs, and nothing else in the folder", () => {
    write("2026/11/20/s1/session.jsonl", []);
    write("2026/11/20/s1/subagent/k1/session.jsonl", []);
    write("2026/11/21/s2/session.jsonl", []);
    write("2026/11/20/s1/reviewer/r1/session.jsonl", []);
    write("2026/11/20/s1/approval-review.jsonl", []);
    write("2026/11/20/s1/tool-output.jsonl", []);
    write("2026/11/20/s1/.cache/session.jsonl", []);
    write("2026/11/20/session.jsonl", []);
    expect(museSessionFiles(root).map((path: string) => path.slice(root.length + 1)).sort()).toEqual([
      "2026/11/20/s1/session.jsonl",
      "2026/11/20/s1/subagent/k1/session.jsonl",
      "2026/11/21/s2/session.jsonl",
    ]);
  });

  it("returns absolute paths, even for a relative root", () => {
    write("2026/11/20/s1/session.jsonl", []);
    expect(museSessionFiles(relative(process.cwd(), root))).toEqual([join(root, "2026/11/20/s1/session.jsonl")]);
  });

  it("returns nothing for a folder that does not exist", () => {
    expect(museSessionFiles(join(root, "missing"))).toEqual([]);
  });

  it("totals the main logs, skips a reviewer's own log, and emits only dates and integers", async () => {
    const checked = review("r1", "2026-11-20T10:00:00Z", { input_tokens: 50, cached_input_tokens: 40, output_tokens: 5 });
    write("2026/11/20/s1/session.jsonl", [
      { id: "s", recorded_at: us("2026-11-20T09:59:00Z"), payload: { kind: "run", event: { kind: "started", prompt: "a private prompt" } } },
      completed("a", "2026-11-20T10:00:00Z", { input_tokens: 100, cached_tokens: 60, output_tokens: 10 }),
      checked,
      "{ not json",
    ]);
    write("2026/11/20/s1/subagent/k1/session.jsonl", [completed("k", "2026-11-20T11:00:00Z", { input_tokens: 30, output_tokens: 3 })]);
    write("2026/11/20/s1/reviewer/r1/session.jsonl", [completed("rv", "2026-11-20T10:00:00Z", { input_tokens: 999, output_tokens: 99 }), checked]);
    const days = await scanMuse(root, UTC);
    expect(days).toEqual([{ d: "2026-11-20", in: 40 + 10 + 30, out: 10 + 5 + 3, cr: 60 + 40, cw: 0, msgs: 3 }]);
    const text = JSON.stringify(days);
    expect(text).not.toContain("private");
    expect(text).not.toContain(root);
  });
});
