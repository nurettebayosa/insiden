import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recordIssue, triage, queue, type KV } from "../src/service.ts";
import { sheet, filingOrder, type Demo } from "../scripts/seed.ts";

// The demo site gets real requests, filed today. The sheet must still tell the video's story once it is entered
// through the same triage the issue panel uses, with every paper date passing its checks.
test("the triage sheet, entered on requests filed today, gives the queue the video shows", async () => {
  const data = new Map<string, unknown>();
  const kv: KV = {
    async get<T>(k: string) { return structuredClone(data.get(k)) as T | undefined; },
    async set(k, v) { data.set(k, structuredClone(v)); },
    async list<T>(p: string) { return [...data].filter(([k]) => k.startsWith(p)).map(([, v]) => structuredClone(v) as T); },
  };
  const { incidents } = JSON.parse(readFileSync(new URL("../demo/incidents.json", import.meta.url), "utf8")) as { incidents: Demo[] };
  const filed = new Date("2026-12-20T08:00:00Z");
  const keys: string[] = [];
  for (const [n, { x, i }] of filingOrder(incidents).entries()) {
    keys[i] = `PS-${n + 1}`;
    await recordIssue(kv, { id: String(n + 1), key: keys[i], fields: { summary: x.summary, description: x.story, created: filed.toISOString() } });
  }
  const triagedAt = new Date("2026-12-20T08:30:00Z");
  const rows = sheet(incidents, keys, triagedAt);
  for (const r of rows) {
    await triage(kv, r.key, { type: r.type as any, unit: r.unit, grading: r.type === "SENTINEL" ? undefined : (r.grading as any),
      wideImpact: r.wideImpact, occurredAt: r.occurredAt, reportedAt: r.reportedAt, gradedAt: r.gradedAt }, triagedAt);
  }
  assert.equal(rows.filter(r => r.paper).length, 7);
  const q = await queue(kv, new Date("2026-12-20T09:00:00Z"));
  const bySummary = (k: string) => incidents[keys.indexOf(k)].summary;
  // Oldest first in filing order, so the insulin pen (900 h) is PS-1.
  assert.equal(bySummary("PS-1"), "Insulin pen shared between two patients");
  assert.deepEqual(q.slice(0, 4).map(v => bySummary(v.key)), [
    "Insulin pen shared between two patients", "Lab result sent to the wrong ward",
    "Wrong side marked for knee arthroscopy", "Feeding tube connected to IV line",
  ], q.map(v => `${v.key} ${v.nextDue} ${v.noClock}`).join("\n"));
});
