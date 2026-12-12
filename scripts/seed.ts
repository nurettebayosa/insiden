// Files the fictional demo incidents (demo/incidents.json) as Jira Service Management requests on a demo site,
// then writes the sheet the patient-safety team would fill in the issue panel for each one.
//
//   node --env-file=.env.seed --experimental-strip-types scripts/seed.ts            # file and write the sheet
//   node --env-file=.env.seed --experimental-strip-types scripts/seed.ts --dry-run  # only show what it would do
//
// .env.seed (git-ignored): ATLASSIAN_SITE=your-site.atlassian.net, ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN,
// optional JSM_PROJECT (default PS) and JSM_REQUEST_TYPE (default: the first request type whose name has "incident").
//
// Running it twice files nothing new: a request whose summary is already in the project is skipped.
// Jira stamps every request with the time it is filed. Older demo incidents are entered the way a hospital enters
// a report that arrived on a paper form: the sheet gives the time the paper reached the team and when it was graded.

import { readFileSync, writeFileSync } from "node:fs";

export type Demo = { summary: string; story: string; unit: string; type: string; grading?: string; wideImpact?: boolean; hoursAgo: number };
export type SheetRow = {
  key: string; summary: string; type: string; unit: string; grading?: string; wideImpact?: boolean;
  occurredAt: string; paper: boolean; reportedAt?: string; gradedAt?: string;
};

/** Reports older than a day are treated as copied from paper; a fresh one came in through the portal. */
export const PAPER_AFTER_HOURS = 24;

export function sheet(incidents: Demo[], keys: string[], now: Date): SheetRow[] {
  const h = (n: number) => new Date(now.getTime() - n * 3600_000).toISOString();
  return incidents.map((x, i) => {
    const paper = x.hoursAgo > PAPER_AFTER_HOURS;
    const row: SheetRow = {
      key: keys[i], summary: x.summary, type: x.type, unit: x.unit, grading: x.grading, wideImpact: x.wideImpact,
      occurredAt: h(x.hoursAgo), paper,
    };
    if (paper) {
      // The paper form reaches the team two hours after the event; the team grades it three hours after that.
      row.reportedAt = h(x.hoursAgo - 2);
      if (x.grading && x.type !== "SENTINEL") row.gradedAt = h(x.hoursAgo - 5);
    }
    return row;
  });
}

/** Oldest first, so the request keys run in the order the incidents happened. */
export const filingOrder = (incidents: Demo[]) => incidents.map((x, i) => ({ x, i })).sort((a, b) => b.x.hoursAgo - a.x.hoursAgo);

async function main() {
  const dry = process.argv.includes("--dry-run");
  const site = process.env.ATLASSIAN_SITE, email = process.env.ATLASSIAN_EMAIL, token = process.env.ATLASSIAN_API_TOKEN;
  const project = process.env.JSM_PROJECT ?? "PS";
  if (!site || !email || !token) throw new Error("Set ATLASSIAN_SITE, ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN (see the top of this file)");
  const base = `https://${site.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  const auth = "Basic " + Buffer.from(`${email}:${token}`).toString("base64");
  const call = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(base + path, { ...init, headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json", ...init.headers } });
    if (!r.ok) throw new Error(`${init.method ?? "GET"} ${path}: ${r.status} ${(await r.text()).slice(0, 300)}`);
    return r.json() as Promise<any>;
  };

  const { incidents } = JSON.parse(readFileSync(new URL("../demo/incidents.json", import.meta.url), "utf8")) as { incidents: Demo[] };
  const desks = await call("/rest/servicedeskapi/servicedesk");
  const desk = desks.values.find((d: any) => d.projectKey === project);
  if (!desk) throw new Error(`No service project with key ${project}`);
  const types = await call(`/rest/servicedeskapi/servicedesk/${desk.id}/requesttype`);
  const wanted = process.env.JSM_REQUEST_TYPE;
  const type = types.values.find((t: any) => (wanted ? t.name === wanted : /incident/i.test(t.name))) ?? (wanted ? undefined : types.values[0]);
  if (!type) throw new Error(`No request type ${wanted} in ${project}`);
  console.log(`Project ${project} (service desk ${desk.id}), request type "${type.name}"`);

  const existing = new Map<string, string>();
  const jql = encodeURIComponent(`project = ${project} ORDER BY created ASC`);
  let next: string | undefined;
  do {
    const page = await call(`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=100${next ? `&nextPageToken=${encodeURIComponent(next)}` : ""}`);
    for (const it of page.issues) existing.set(it.fields.summary, it.key);
    next = page.nextPageToken;
  } while (next);

  const keys: string[] = new Array(incidents.length);
  for (const { x, i } of filingOrder(incidents)) {
    const had = existing.get(x.summary);
    if (had) { keys[i] = had; console.log(`${had}  already filed: ${x.summary}`); continue; }
    if (dry) { keys[i] = "(new)"; console.log(`(new)  would file: ${x.summary}`); continue; }
    const r = await call("/rest/servicedeskapi/request", {
      method: "POST",
      body: JSON.stringify({ serviceDeskId: desk.id, requestTypeId: type.id, requestFieldValues: { summary: x.summary, description: x.story } }),
    });
    keys[i] = r.issueKey;
    console.log(`${r.issueKey}  filed: ${x.summary}`);
  }

  const rows = sheet(incidents, keys, new Date());
  if (!dry) writeFileSync(new URL("../demo/triage-sheet.json", import.meta.url), JSON.stringify(rows, null, 2) + "\n");
  console.table(rows.map(r => ({ key: r.key, type: r.type, grading: r.grading ?? "", paper: r.paper, occurred: r.occurredAt.slice(0, 16) })));
  if (!dry) console.log("Wrote demo/triage-sheet.json: enter each row in the issue panel, then record within a few hours so the clocks match.");
}

if (import.meta.main) main().catch(e => { console.error(e.message); process.exit(1); });
