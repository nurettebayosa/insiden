import { test } from "node:test";
import assert from "node:assert/strict";
import { adfText, recordIssue, triage, queue, similarTo, draftInvestigation, forgetDeletedDraft, view, describe, type KV, type Confluence, type Stored } from "../src/service.ts";

function memKV(): KV & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    async get<T>(k: string) { const v = data.get(k); return v === undefined ? undefined : structuredClone(v) as T; },
    async set(k: string, v: unknown) { data.set(k, structuredClone(v)); },
    async list<T>(p: string) { return [...data].filter(([k]) => k.startsWith(p)).map(([, v]) => structuredClone(v) as T); },
  };
}

const adf = (text: string) => ({ type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const issue = (key: string, summary: string, text: string, created = "2026-12-01T08:00:00.000Z") =>
  ({ id: key.replace(/\D/g, ""), key, fields: { summary, description: adf(text), created } });

test("reads text out of Atlassian Document Format", () => {
  const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Wrong drug" }, { type: "hardBreak" }, { type: "text", text: "given" }] }, { type: "paragraph", content: [{ type: "text", text: "Ward 3" }] }] };
  assert.equal(adfText(doc), "Wrong drug\ngiven\nWard 3");
});

test("a new request is stored once, with privacy findings, even if the event arrives twice", async () => {
  const kv = memKV();
  const a = await recordIssue(kv, issue("PS-1", "Fall in ward", "Ny. Sari fell, No RM 123456"));
  assert.ok(a.findings.some(f => f.kind === "name") && a.findings.some(f => f.kind === "record"));
  await triage(kv, "PS-1", { unit: "Ward 3" });
  const again = await recordIssue(kv, issue("PS-1", "Fall in ward", "changed"));
  assert.equal(again.unit, "Ward 3");
});

test("triage checks its input and starts the investigation clock when grading is set", async () => {
  const kv = memKV();
  await recordIssue(kv, issue("PS-2", "Near miss", "wrong label caught"));
  await assert.rejects(triage(kv, "PS-2", { occurredAt: "2026-12-02T00:00:00Z" }, new Date("2026-12-05")), /after it was reported/);
  await assert.rejects(triage(kv, "PS-2", { type: "XYZ" as any }), /Unknown incident type/);
  const s = await triage(kv, "PS-2", { type: "KNC", grading: "blue", occurredAt: "2026-11-30T20:00:00Z" }, new Date("2026-12-01T09:00:00Z"));
  assert.equal(s.gradedAt, "2026-12-01T09:00:00.000Z");
  const v = view(s, new Date("2026-12-03T09:00:00Z"));
  const inv = v.deadlines.find(d => d.id === "investigate-blue")!;
  assert.equal(inv.due, "2026-12-08T09:00:00.000Z");
  assert.equal(inv.state, "open");
});

test("a report copied from paper keeps the times it really had", async () => {
  const kv = memKV();
  const now = new Date("2026-12-12T09:00:00Z");
  await recordIssue(kv, issue("PS-3", "Expired fluid on trolley", "found at night check", "2026-12-12T08:00:00Z"));
  // The paper form can't have reached the team after it was typed in, nor be graded before it arrived.
  await assert.rejects(triage(kv, "PS-3", { reportedAt: "2026-12-12T08:30:00Z" }, now), /before it is typed in/);
  await assert.rejects(triage(kv, "PS-3", { gradedAt: "2026-12-05T00:00:00Z" }, now), /grading before/);
  await assert.rejects(triage(kv, "PS-3", { occurredAt: "2026-12-01T00:00:00Z", reportedAt: "2026-12-02T00:00:00Z", grading: "blue", gradedAt: "2026-12-01T12:00:00Z" }, now), /before the report reached/);
  const s = await triage(kv, "PS-3", { type: "KPC", occurredAt: "2026-12-01T22:00:00Z", reportedAt: "2026-12-02T07:00:00Z", grading: "blue", gradedAt: "2026-12-03T10:00:00Z" }, now);
  assert.equal(s.filedAt, "2026-12-12T08:00:00.000Z");
  const v = view(s, now);
  assert.equal(v.deadlines.find(d => d.id === "report")!.state, "done");
  const inv = v.deadlines.find(d => d.id === "investigate-blue")!;
  assert.equal(inv.due, "2026-12-10T10:00:00.000Z");
  assert.equal(inv.state, "overdue");
  // A later save that leaves the dates alone keeps them.
  const again = await triage(kv, "PS-3", { unit: "Emergency" }, now);
  assert.equal(again.gradedAt, "2026-12-03T10:00:00.000Z");
});

test("the queue puts the nearest open deadline first and asks for what's missing", async () => {
  const kv = memKV();
  await recordIssue(kv, issue("PS-3", "Sentinel", "unexpected death after surgery", "2026-12-01T08:00:00Z"));
  await recordIssue(kv, issue("PS-4", "Near miss", "allergy band missing", "2026-12-01T08:00:00Z"));
  await triage(kv, "PS-3", { type: "SENTINEL", unit: "OR" }, new Date("2026-12-01T09:00:00Z"));
  await triage(kv, "PS-4", { type: "KNC", unit: "Ward 2", grading: "blue" }, new Date("2026-12-01T09:00:00Z"));
  const q = await queue(kv, new Date("2026-12-02T00:00:00Z"));
  assert.deepEqual(q.map(v => v.key), ["PS-4", "PS-3"]); // 7 days beats 45 days
  const y = await triage(kv, "PS-4", { grading: "yellow" });
  assert.ok(view(y, new Date()).needs.some(n => n.includes("yellow investigation timeline")));
});

test("finds the similar earlier incident on the same unit", async () => {
  const kv = memKV();
  await recordIssue(kv, issue("PS-5", "Insulin dose", "insulin given twice, double dose on ward 5"));
  await recordIssue(kv, issue("PS-6", "Insulin", "insulin double dose again on ward 5"));
  await recordIssue(kv, issue("PS-7", "Fall", "patient fell from bed in radiology"));
  for (const [k, u] of [["PS-5", "Ward 5"], ["PS-6", "Ward 5"], ["PS-7", "Radiology"]]) await triage(kv, k, { type: "KTD", unit: u });
  const m = await similarTo(kv, "PS-6");
  assert.equal(m[0].key, "PS-5");
  assert.equal(m[0].summary, "Insulin dose");
});

test("drafts the Confluence page once, in the configured space", async () => {
  const kv = memKV();
  const made: string[] = [];
  const conf: Confluence = {
    async spaceId(key) { return key === "PS" ? "98" : null; },
    async createPage(spaceId, title, storage) { made.push(`${spaceId}|${title}|${storage.length > 100}`); return { id: "1", url: "https://x.atlassian.net/wiki/pages/1" }; },
  };
  await recordIssue(kv, issue("PS-8", "Wrong patient", "Tn. Budi got the wrong drug"));
  await assert.rejects(draftInvestigation(kv, conf, "PS-8"), /incident type first/);
  await triage(kv, "PS-8", { type: "SENTINEL", unit: "ICU" });
  const a = await draftInvestigation(kv, conf, "PS-8");
  const b = await draftInvestigation(kv, conf, "PS-8");
  assert.deepEqual([a.created, b.created, made.length], [true, false, 1]);
  assert.match(made[0], /^98\|PS-8 Root cause analysis \(draft\)\|true$/);
  await kv.set("settings", { spaceKey: "NOPE" });
  await recordIssue(kv, issue("PS-9", "x", "y")); await triage(kv, "PS-9", { type: "KNC" });
  await assert.rejects(draftInvestigation(kv, conf, "PS-9"), /No Confluence space with key NOPE/);
});

test("writes a fresh draft when the old page was deleted", async () => {
  const kv = memKV();
  const live = new Set<string>(); let n = 0;
  const conf: Confluence = {
    async spaceId() { return "98"; },
    async createPage() { const id = String(++n); live.add(id); return { id, url: `https://x.atlassian.net/wiki/pages/${id}` }; },
    async pageExists(id) { return live.has(id); },
  };
  await recordIssue(kv, issue("PS-3", "Fall", "fell in the bathroom")); await triage(kv, "PS-3", { type: "KTD" });
  const a = await draftInvestigation(kv, conf, "PS-3");
  assert.equal((await draftInvestigation(kv, conf, "PS-3")).id, a.id);
  live.delete(a.id);
  const c = await draftInvestigation(kv, conf, "PS-3");
  assert.deepEqual([c.created, c.id], [true, "2"]);
  live.delete(c.id);
  const s = await forgetDeletedDraft(kv, conf, (await kv.get<Stored>("inc:PS-3"))!);
  assert.equal(s.page, undefined);
  assert.equal((await kv.get<Stored>("inc:PS-3"))!.page, undefined);
});

test("the agent's summary names sources and never repeats patient details", async () => {
  const kv = memKV();
  const s = await recordIssue(kv, issue("PS-10", "Fall", "Ny. Sari fell, phone 0812 3456 7890"));
  const text = describe(view(s as Stored, new Date("2026-12-01T09:00:00Z")));
  assert.match(text, /Permenkes 11\/2017, Article 18\(1\)/);
  assert.doesNotMatch(text, /Sari|0812/);
  assert.match(text, /possible patient detail/);
});

test("the agent reads long delays in days and is told when a high-risk incident has no investigation clock", async () => {
  const kv = memKV();
  await recordIssue(kv, issue("PS-11", "Late", "x"));
  await triage(kv, "PS-11", { type: "KTC", unit: "ICU", grading: "red", occurredAt: "2026-11-01T08:00:00Z" });
  const text = describe(view((await kv.get("inc:PS-11")) as Stored, new Date("2026-12-01T09:00:00Z")));
  assert.match(text, /no deadline yet\. National rules set no timeline for red gradings/);
  await recordIssue(kv, issue("PS-12", "Old", "x"));
  await triage(kv, "PS-12", { type: "KNC", unit: "ICU", grading: "blue" });
  const late = describe(view((await kv.get("inc:PS-12")) as Stored, new Date(Date.now() + 30 * 86400_000)));
  assert.match(late, /OVERDUE by 23 days/);
  assert.doesNotMatch(late, /\d{3,} h/);
});

test("a key reused by a different issue is recorded again, a repeated event is not", async () => {
  const kv = memKV();
  const first = await recordIssue(kv, { id: "1", key: "PS-1", fields: { summary: "Old", description: "old", created: "2026-12-01T08:00:00Z" } });
  const again = await recordIssue(kv, { id: "1", key: "PS-1", fields: { summary: "Changed", description: "x", created: "2026-12-01T08:00:00Z" } });
  const reused = await recordIssue(kv, { id: "2", key: "PS-1", fields: { summary: "New", description: "new", created: "2026-12-12T08:00:00Z" } });
  assert.deepEqual([first.summary, again.summary, reused.summary], ["Old", "Old", "New"]);
});

test("queue: an unverified report ranks right after overdue ones, and other projects are left out", async () => {
  const { queue, recordIssue, inProject } = await import("../src/service.ts");
  const store = new Map<string, unknown>();
  const kv = { async get(k: string) { return store.get(k) as any; }, async set(k: string, v: unknown) { store.set(k, v); },
    async list(p: string) { return [...store].filter(([k]) => k.startsWith(p)).map(([, v]) => v) as any; } };
  await kv.set("settings", { projectKey: "PS" });
  await recordIssue(kv, { id: "1", key: "PS-1", fields: { summary: "Patient fell from bed", created: "2026-12-01T00:00:00Z" } });
  await recordIssue(kv, { id: "2", key: "DEV-7", fields: { summary: "Fix login button", created: "2026-12-01T00:00:00Z" } });
  const q = await queue(kv, new Date("2026-12-02T00:00:00Z"));
  assert.deepEqual(q.map(v => v.key), ["PS-1"]);
  assert.equal(inProject("PS-12", { projectKey: "ps" }), true);
  assert.equal(inProject("PSX-1", { projectKey: "PS" }), false);
  assert.equal(inProject("DEV-7", { projectKey: "" }), true);
});

test("onlyVisible keeps only what the person may open, and treats a failed check as no", async () => {
  const { onlyVisible } = await import("../src/service.ts");
  const items = ["PS-1", "PS-2", "PS-3"].map(key => ({ key }));
  const out = await onlyVisible(items, async k => { if (k === "PS-3") throw new Error("403"); return k !== "PS-2"; });
  assert.deepEqual(out.map(x => x.key), ["PS-1"]);
});
