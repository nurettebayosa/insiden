import { test } from "node:test";
import assert from "node:assert/strict";
import { draftPage, draftTitle, type Report } from "../src/draft.ts";

const base: Report = {
  key: "INS-12", unit: "Ward Mawar", type: "KTD", grading: "green",
  occurredAt: new Date("2026-12-01T02:00:00Z"), reportedAt: new Date("2026-12-01T09:00:00Z"), gradedAt: new Date("2026-12-02T00:00:00Z"),
  summary: "Fall from bed", story: "Tn. Budi jatuh dari tempat tidur, No. RM 123456. Rail <b>down</b> & bel tidak dijawab.",
};

test("the draft keeps patient details out, even when the story has them", () => {
  const html = draftPage(base);
  assert.ok(!html.includes("Budi"));
  assert.ok(!html.includes("123456"));
  assert.ok(html.includes("[patient] jatuh"));
});

test("story text is escaped for Confluence storage format", () => {
  const html = draftPage(base);
  assert.ok(html.includes("Rail &lt;b&gt;down&lt;/b&gt; &amp; bel"));
  assert.ok(!html.includes("<b>down</b>"));
});

test("deadlines come with their source; green grading gets the 14-day investigation", () => {
  const html = draftPage(base);
  assert.ok(html.includes("Permenkes 11/2017, Article 18(1)"));
  assert.ok(html.includes("Simple investigation (green grading)</td><td>16 Dec 2026, 07:00 WIB"));
  assert.ok(draftPage(base, [], undefined, "Asia/Jayapura").includes("16 Dec 2026, 09:00 WIT"));
  assert.equal(draftTitle(base), "INS-12 Simple investigation (draft)");
});

test("a sentinel event gets the RCA title and the 5 whys; a KTD does not", () => {
  const s = draftPage({ ...base, type: "SENTINEL", grading: undefined });
  assert.ok(s.includes("5 whys"));
  assert.ok(s.includes("Root cause analysis of a sentinel event"));
  assert.ok(!draftPage(base).includes("5 whys"));
  assert.equal(draftTitle({ ...base, type: "SENTINEL" }), "INS-12 Root cause analysis (draft)");
});

test("similar past incidents are listed with the reasons", () => {
  const html = draftPage(base, [{ key: "INS-3", score: 7, why: ["same unit", "3 shared words"] }]);
  assert.ok(html.includes("<li>INS-3 (score 7 of 12): same unit, 3 shared words</li>"));
  // The title helps the team recognise it; a name in a title is redacted like the story.
  const titled = draftPage(base, [{ key: "INS-4", score: 9, why: ["same unit"], summary: "Ny. Rina Wulandari fell" }]);
  assert.ok(titled.includes("INS-4 “") && titled.includes("(score 9 of 12)") && !titled.includes("Rina Wulandari"));
  assert.ok(draftPage(base).includes("No similar report found"));
});
