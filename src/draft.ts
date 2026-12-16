// The investigation page the Rovo agent drafts in Confluence (storage format).
// It fills in only what the system knows: the facts of the report, the deadlines with their
// sources, and past incidents that look alike. Causes and recommendations are left as headed
// blanks for the team: the agent drafts, people decide.

import { deadlines, type Incident, type Settings, DEFAULT_SETTINGS } from "./rules";
import type { Match } from "./similar";
import { redact } from "./privacy";
import { stamp, DEFAULT_ZONE } from "./time";

export type Report = Incident & { key: string; unit: string; summary: string; story: string; immediateAction?: string };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Contributory-factor headings for the fishbone. Generic; the facility can rename them.
export const FACTORS = ["Patient", "Task and technology", "Individual staff", "Team and communication", "Work environment", "Organisation and management"];

export function isSentinel(r: Report) { return r.type === "SENTINEL"; }

export function draftTitle(r: Report): string {
  return `${r.key} ${isSentinel(r) ? "Root cause analysis" : "Simple investigation"} (draft)`;
}

export function draftPage(r: Report, matches: (Match & { summary?: string })[] = [], s: Settings = DEFAULT_SETTINGS, tz: string = DEFAULT_ZONE): string {
  const when = (d: Date) => stamp(d, tz);
  const p: string[] = [];
  p.push(`<ac:structured-macro ac:name="note"><ac:rich-text-body><p>Draft written by the Safety analyst agent from report ${esc(r.key)}. `
    + `The causes and recommendations are for the patient-safety team to decide. Patient details are left out on purpose.</p></ac:rich-text-body></ac:structured-macro>`);

  p.push(`<h2>What happened</h2>`);
  p.push(`<table><tbody>`
    + `<tr><th>Report</th><td>${esc(r.key)}</td></tr>`
    + `<tr><th>Unit</th><td>${esc(r.unit)}</td></tr>`
    + `<tr><th>Type</th><td>${esc(r.type)}${r.grading ? `, ${esc(r.grading)} grading` : ""}</td></tr>`
    + `<tr><th>Occurred</th><td>${when(r.occurredAt)}</td></tr>`
    + (r.reportedAt ? `<tr><th>Reported</th><td>${when(r.reportedAt)}</td></tr>` : "")
    + `</tbody></table>`);
  // The story is redacted again here, in case a name slipped past the portal warning.
  p.push(`<p>${esc(redact(r.story))}</p>`);
  if (r.immediateAction) p.push(`<p><strong>Immediate action:</strong> ${esc(redact(r.immediateAction))}</p>`);

  p.push(`<h2>Deadlines</h2><table><tbody><tr><th>Step</th><th>Due</th><th>Source</th></tr>`);
  for (const d of deadlines(r, s)) p.push(`<tr><td>${esc(d.rule.label)}</td><td>${when(d.due)}</td><td>${esc(d.rule.source)}</td></tr>`);
  p.push(`</tbody></table>`);

  p.push(`<h2>Has this happened before?</h2>`);
  if (!matches.length) p.push(`<p>No similar report found among the incidents recorded on this site.</p>`);
  else p.push(`<ul>${matches.map(m => `<li>${esc(m.key)}${m.summary ? ` “${esc(redact(m.summary))}”` : ""} (score ${m.score} of 12): ${esc(m.why.join(", "))}</li>`).join("")}</ul>`);

  p.push(`<h2>Timeline</h2><table><tbody><tr><th>Time</th><th>What happened</th><th>Source</th></tr><tr><td></td><td></td><td></td></tr></tbody></table>`);
  if (isSentinel(r)) {
    p.push(`<h2>Why did it happen? (5 whys)</h2><ol>${"<li></li>".repeat(5)}</ol>`);
  }
  p.push(`<h2>Contributing factors</h2><table><tbody><tr><th>Factor</th><th>Finding</th></tr>`
    + FACTORS.map(f => `<tr><td>${f}</td><td></td></tr>`).join("") + `</tbody></table>`);
  p.push(`<h2>Recommendations</h2><table><tbody><tr><th>Action</th><th>Owner</th><th>Due</th><th>Jira task</th></tr><tr><td></td><td></td><td></td><td></td></tr></tbody></table>`);
  return p.join("\n");
}
