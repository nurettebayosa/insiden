import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recordIssue, triage, queue, similarTo, type KV } from "../src/service.ts";

// The demo story must hold with the demo data: the agent finds the insulin repeat on Ward 5,
// the two reports with made-up identifiers are flagged, and the sentinel event is near the top.
test("demo data tells the story the video shows", async () => {
  const data = new Map<string, unknown>();
  const kv: KV = {
    async get<T>(k: string) { return data.get(k) as T | undefined; },
    async set(k, v) { data.set(k, structuredClone(v)); },
    async list<T>(p: string) { return [...data].filter(([k]) => k.startsWith(p)).map(([, v]) => v as T); },
  };
  const { incidents } = JSON.parse(readFileSync(new URL("../demo/incidents.json", import.meta.url), "utf8"));
  const now = new Date("2026-12-20T09:00:00Z");
  for (const [i, x] of incidents.entries()) {
    const at = new Date(now.getTime() - x.hoursAgo * 3600_000).toISOString();
    const key = `PS-${i + 1}`;
    await recordIssue(kv, { id: String(i + 1), key, fields: { summary: x.summary, description: x.story, created: at } });
    await triage(kv, key, { unit: x.unit, type: x.type, grading: x.grading, wideImpact: x.wideImpact, occurredAt: at }, new Date(Date.parse(at) + 3600_000));
  }
  const q = await queue(kv, now);
  const flagged = q.filter(v => v.findings.length).map(v => v.key).sort();
  assert.deepEqual(flagged, ["PS-4", "PS-7"]);
  const m = await similarTo(kv, "PS-2");
  assert.equal(m[0]?.key, "PS-1", JSON.stringify(m));
  // Overdue blue investigations first, then the yellow and red ones nobody has a timeline for yet.
  assert.deepEqual(q.slice(0, 4).map(v => v.key), ["PS-10", "PS-9", "PS-3", "PS-8"], q.map(v => `${v.key} ${v.nextDue}`).join("\n"));
  assert.ok(q.find(v => v.key === "PS-5")!.deadlines.some(d => d.id === "rca-sentinel" && d.state === "open"));
});
