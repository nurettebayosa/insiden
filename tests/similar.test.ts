import { test } from "node:test";
import assert from "node:assert/strict";
import { similar, words } from "../src/similar.ts";

const d = (s: string) => new Date(s + "T08:00:00+07:00");
const past = [
  { key: "PS-1", unit: "Ward 3", type: "KNC" as const, text: "Heparin dose drawn up twice the prescribed amount, caught before giving", occurredAt: d("2026-11-20") },
  { key: "PS-2", unit: "ICU", type: "KTD" as const, text: "Patient fell from bed at night, bed rail down", occurredAt: d("2026-10-02") },
  { key: "PS-3", unit: "Ward 3", type: "KTC" as const, text: "Wrong label on blood sample tube", occurredAt: d("2026-06-01") },
  { key: "PS-4", unit: "Ward 3", type: "KNC" as const, text: "Infusion pump alarm ignored", occurredAt: d("2026-11-28") },
];

test("drops filler words in English and Indonesian", () => {
  assert.deepEqual([...words("Pasien jatuh dari tempat tidur di ruang 3")], ["jatuh", "tempat", "tidur"]);
});

test("a repeat heparin error on the same ward ranks first, with reasons", () => {
  const m = similar({ unit: "Ward 3", type: "KNC", text: "Heparin infusion prepared at double dose", occurredAt: d("2026-12-01") }, past);
  assert.equal(m[0].key, "PS-1");
  assert.ok(m[0].why.includes("same unit"));
  assert.match(m[0].why[0], /heparin/);
});

test("same unit and type without shared words is not a match", () => {
  const m = similar({ unit: "Ward 3", type: "KNC", text: "Visitor slipped on wet floor", occurredAt: d("2026-12-01") }, past);
  assert.deepEqual(m, []);
});

test("one shared word on another unit is not a repeat", () => {
  const now = { unit: "Ward 5", type: "KNC" as const, text: "Insulin nearly given twice, the nurse said after handover", occurredAt: new Date("2026-12-10") };
  const past = [{ key: "PS-7", unit: "Operating theatre", type: "KNC" as const, text: "The surgeon said the wrong knee was marked", occurredAt: new Date("2026-12-09") }];
  assert.deepEqual(similar(now, past), []);
});
