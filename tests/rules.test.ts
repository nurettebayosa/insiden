import { test } from "node:test";
import assert from "node:assert/strict";
import { deadlines, status, next, RULES } from "../src/rules.ts";

const t0 = new Date("2026-12-01T08:00:00+07:00");
const h = (n: number) => new Date(t0.getTime() + n * 3600_000);

test("every incident must reach the team within 48 hours", () => {
  const d = deadlines({ type: "KNC", occurredAt: t0 });
  assert.equal(d.length, 1);
  assert.equal(d[0].rule.id, "report");
  assert.equal(d[0].due.getTime(), h(48).getTime());
});

test("a wide-impact sentinel event has a 1-hour report and a 45-day RCA from the report", () => {
  const d = deadlines({ type: "SENTINEL", occurredAt: t0, wideImpact: true, reportedAt: h(0.5) });
  assert.deepEqual(d.map(x => x.rule.id), ["report", "sentinel-wide", "rca-sentinel"]);
  assert.equal(d[1].due.getTime(), h(1).getTime());
  assert.equal(d[2].due.getTime(), h(0.5 + 45 * 24).getTime());
});

test("blue and green gradings get 7 and 14 days from grading", () => {
  const blue = deadlines({ type: "KTC", occurredAt: t0, reportedAt: h(2), grading: "blue", gradedAt: h(10) });
  assert.equal(blue[1].due.getTime(), h(10 + 7 * 24).getTime());
  const green = deadlines({ type: "KTD", occurredAt: t0, reportedAt: h(2), grading: "green", gradedAt: h(10) });
  assert.equal(green[1].due.getTime(), h(10 + 14 * 24).getTime());
});

test("yellow and red have no deadline until the facility sets one", () => {
  assert.equal(deadlines({ type: "KTD", occurredAt: t0, grading: "red", gradedAt: h(5) }).length, 1);
  const d = deadlines({ type: "KTD", occurredAt: t0, grading: "red", gradedAt: h(5) }, { yellowHours: null, redHours: 72 });
  assert.equal(d[1].rule.source, "Set by this facility");
  assert.equal(d[1].due.getTime(), h(77).getTime());
});

test("status tells open, overdue, done and late", () => {
  const [r] = deadlines({ type: "KPC", occurredAt: t0 });
  assert.deepEqual(status(r, h(40)), { state: "open", hoursLeft: 8 });
  assert.equal(status(r, h(49)).state, "overdue");
  assert.equal(status({ ...r, doneAt: h(47) }, h(100)).state, "done");
  assert.equal(status({ ...r, doneAt: h(50) }, h(100)).state, "late-done");
});

test("next picks the earliest open deadline", () => {
  const n = next({ type: "SENTINEL", occurredAt: t0, wideImpact: true }, h(0.2));
  assert.equal(n?.rule.id, RULES.sentinelWide.id);
});
