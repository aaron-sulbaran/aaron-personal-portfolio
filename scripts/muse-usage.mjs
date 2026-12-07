// Reads Muse Code session logs and returns daily integer token totals.
// Only dates and integers leave this module: no prompts, paths, ids or names.

import { createReadStream, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";

function isObj(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  const truncated = Math.trunc(value);
  return Number.isSafeInteger(truncated) ? truncated : 0;
}

function capAdd(current, delta) {
  const sum = current + delta;
  return sum > Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : sum;
}

function dedupeKey(prefix, id) {
  if (typeof id === "string" && id.length > 0) return `${prefix}:${id}`;
  if (typeof id === "number" && Number.isFinite(id)) return `${prefix}:${id}`;
  return null;
}

function blank() {
  return { in: 0, out: 0, cr: 0, cw: 0, msgs: 0 };
}

function dayOf(recordedAt, fmt) {
  try {
    const parts = fmt.formatToParts(new Date(recordedAt / 1000));
    const get = (type) => parts.find((part) => part.type === type)?.value;
    const year = get("year");
    const month = get("month");
    const day = get("day");
    if (!year || !month || !day) return null;
    return `${year}-${month}-${day}`;
  } catch {
    return null;
  }
}

function extract(row) {
  const event = isObj(row.payload) ? row.payload.event : undefined;
  if (!isObj(event)) return null;
  if (event.kind === "model_completed") {
    if (!isObj(event.usage)) return null;
    const usage = event.usage;
    return {
      key: dedupeKey("call", row.id),
      input: usage.input_tokens,
      cr: usage.cached_tokens ?? usage.cache_read_tokens ?? 0,
      cw: usage.cache_write_tokens ?? 0,
      out: usage.output_tokens,
    };
  }
  if (event.kind === "automated_review_completed") {
    if (!isObj(event.usage)) return null;
    const usage = event.usage;
    return {
      key: dedupeKey("review", row.id),
      input: usage.input_tokens,
      cr: usage.cached_input_tokens ?? 0,
      cw: usage.cache_write_tokens ?? 0,
      out: usage.output_tokens,
    };
  }
  if (event.kind === "goal_usage_attribution") {
    const record = event.record;
    if (!isObj(record)) return null;
    if (record.usage_family !== "provider") return null;
    if (!isObj(record.owner) || record.owner.owner_type !== "reminder_child") return null;
    const quantity = record.quantity;
    if (!isObj(quantity)) return null;
    if (quantity.unit !== "tokens") return null;
    if (quantity.reported === false) return null;
    return {
      key: dedupeKey("usage", record.usage_id),
      input: quantity.input_tokens,
      cr: quantity.cached_tokens ?? quantity.cache_read_tokens ?? 0,
      cw: quantity.cache_write_tokens ?? 0,
      out: quantity.output_tokens,
    };
  }
  return null;
}

function makeAccumulator(opts = {}) {
  const since = opts?.since;
  const timeZone = opts?.timeZone ?? "UTC";
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const seen = new Set();
  const days = new Map();
  function add(row) {
    if (!isObj(row)) return;
    const recordedAt = row.recorded_at;
    if (typeof recordedAt !== "number" || !Number.isFinite(recordedAt) || recordedAt <= 0) return;
    const counted = extract(row);
    if (!counted) return;
    if (counted.key !== null) {
      if (seen.has(counted.key)) return;
      seen.add(counted.key);
    }
    const day = dayOf(recordedAt, fmt);
    if (!day) return;
    if (since && day < since) return;
    const input = num(counted.input);
    const cr = num(counted.cr);
    const cw = num(counted.cw);
    const out = num(counted.out);
    const bucket = days.get(day) ?? blank();
    bucket.in = capAdd(bucket.in, Math.max(0, input - cr - cw));
    bucket.out = capAdd(bucket.out, out);
    bucket.cr = capAdd(bucket.cr, cr);
    bucket.cw = capAdd(bucket.cw, cw);
    bucket.msgs = capAdd(bucket.msgs, 1);
    days.set(day, bucket);
  }
  function result() {
    return [...days.keys()].sort().map((d) => {
      const bucket = days.get(d);
      return {
        d,
        in: Math.trunc(bucket.in),
        out: Math.trunc(bucket.out),
        cr: Math.trunc(bucket.cr),
        cw: Math.trunc(bucket.cw),
        msgs: Math.trunc(bucket.msgs),
      };
    });
  }
  return { add, result };
}

export function museDays(rows, opts = {}) {
  const acc = makeAccumulator(opts);
  for (const row of rows ?? []) acc.add(row);
  return acc.result();
}

function isSessionPath(root, path) {
  const parts = relative(root, path).split(sep);
  if (parts.some((part) => !part || part.startsWith("."))) return false;
  if (!/^\d{4}$/.test(parts[0]) || !/^\d{2}$/.test(parts[1]) || !/^\d{2}$/.test(parts[2])) return false;
  if (parts.length === 5) return parts[4] === "session.jsonl";
  if (parts.length === 7) return parts[4] === "subagent" && parts[6] === "session.jsonl";
  return false;
}

function walk(dir, root, acc) {
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, root, acc);
    else if (entry.isFile() && isSessionPath(root, path)) acc.push(path);
  }
}

export function museSessionFiles(root) {
  if (typeof root !== "string" || !root) return [];
  const absRoot = resolve(root);
  const acc = [];
  walk(absRoot, absRoot, acc);
  return acc.sort();
}

async function readLines(path, onLine) {
  const stream = createReadStream(path, { encoding: "utf8" });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    onLine(row);
  }
}

export async function scanMuse(root, opts) {
  const acc = makeAccumulator(opts);
  for (const path of museSessionFiles(root)) {
    try {
      await readLines(path, (row) => acc.add(row));
    } catch {
      continue;
    }
  }
  return acc.result();
}
