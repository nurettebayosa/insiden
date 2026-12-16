// What the app does, without Forge: the resolvers, the issue trigger and the Rovo actions all call
// these functions with real storage and product APIs; the tests call them with fakes.

import { deadlines, next, status, DEFAULT_SETTINGS, type Grading, type Incident, type IncidentType, type Settings } from "./rules";
import { similar, type Match, type Past } from "./similar";
import { scan, redact, type Finding } from "./privacy";
import { draftPage, draftTitle, type Report } from "./draft";
import { stamp, DEFAULT_ZONE } from "./time";

/** One incident as the app keeps it (dates as ISO strings, so it stores as JSON). */
export type Stored = {
  key: string; issueId: string; summary: string; story: string; immediateAction?: string;
  unit: string; type?: IncidentType; wideImpact?: boolean;
  occurredAt: string; reportedAt: string; grading?: Grading; gradedAt?: string; investigatedAt?: string;
  /** When the request was filed in Jira. A report copied from paper reached the team earlier than this. */
  filedAt?: string;
  findings: Finding[]; page?: { id: string; url: string };
};

/** projectKey: the JSM project that holds incident reports. Empty until the queue page is first opened there. */
export type AppSettings = Settings & { spaceKey: string; timeZone: string; projectKey: string };
export const DEFAULT_APP_SETTINGS: AppSettings = { ...DEFAULT_SETTINGS, spaceKey: "PS", timeZone: DEFAULT_ZONE, projectKey: "" };

/** True when the issue belongs to the incident project (or no project is set yet). */
export function inProject(key: string, set: Pick<AppSettings, "projectKey">): boolean {
  return !set.projectKey || key.toUpperCase().startsWith(`${set.projectKey.toUpperCase()}-`);
}

/** Keeps only the items the person asking may open in Jira. canSee is checked a few keys at a time. */
export async function onlyVisible<T extends { key: string }>(items: T[], canSee: (key: string) => Promise<boolean>, batch = 10): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < items.length; i += batch) {
    const part = items.slice(i, i + batch);
    const ok = await Promise.all(part.map(x => canSee(x.key).catch(() => false)));
    part.forEach((x, j) => { if (ok[j]) out.push(x); });
  }
  return out;
}

export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  /** Every value whose key starts with the prefix. */
  list<T>(prefix: string): Promise<T[]>;
}
export interface Confluence {
  spaceId(key: string): Promise<string | null>;
  createPage(spaceId: string, title: string, storage: string): Promise<{ id: string; url: string }>;
  /** False once the page has been deleted or moved to the trash. */
  pageExists?(id: string): Promise<boolean>;
}

const K = (key: string) => `inc:${key}`;

export async function settings(kv: KV): Promise<AppSettings> {
  return { ...DEFAULT_APP_SETTINGS, ...((await kv.get<Partial<AppSettings>>("settings")) ?? {}) };
}

/** Plain text from an Atlassian Document Format value (or a plain string). */
export function adfText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  const out: string[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "text" && typeof n.text === "string") out.push(n.text);
    if (n.type === "hardBreak") out.push("\n");
    if (Array.isArray(n.content)) n.content.forEach(walk);
    if (n.type === "paragraph" || n.type === "heading" || n.type === "listItem") out.push("\n");
  };
  walk(v);
  return out.join("").replace(/\n{3,}/g, "\n\n").trim();
}

/** Called by the issue-created trigger: the report clock starts at the moment the request reached the team. */
export async function recordIssue(kv: KV, issue: { id: string; key: string; fields: { summary?: string; description?: unknown; created?: string } }): Promise<Stored> {
  const existing = await kv.get<Stored>(K(issue.key));
  // Events can arrive twice. A key reused by a new issue (project deleted and made again) starts fresh.
  if (existing && (!existing.issueId || existing.issueId === issue.id)) return existing;
  const story = adfText(issue.fields.description);
  const created = issue.fields.created ? new Date(issue.fields.created).toISOString() : new Date().toISOString();
  const s: Stored = {
    key: issue.key, issueId: issue.id, summary: issue.fields.summary ?? "", story, unit: "",
    // Until the team corrects it, the event time is taken as the report time: the 2×24 h clock is then shown as met,
    // and the panel asks for the real time of the event.
    occurredAt: created, reportedAt: created, filedAt: created,
    findings: scan(`${issue.fields.summary ?? ""}\n${story}`),
  };
  await kv.set(K(issue.key), s);
  return s;
}

const asIncident = (s: Stored): Incident => ({
  type: s.type ?? "KNC", occurredAt: new Date(s.occurredAt), wideImpact: s.wideImpact,
  reportedAt: new Date(s.reportedAt), grading: s.grading, gradedAt: s.gradedAt ? new Date(s.gradedAt) : undefined,
  investigatedAt: s.investigatedAt ? new Date(s.investigatedAt) : undefined,
});
const asReport = (s: Stored): Report => ({ ...asIncident(s), key: s.key, unit: s.unit || "Not set", summary: s.summary, story: s.story, immediateAction: s.immediateAction });

export type Triage = {
  unit?: string; type?: IncidentType; wideImpact?: boolean; occurredAt?: string; grading?: Grading | null; investigated?: boolean;
  /** Only for a report copied from paper: when the paper form reached the team, and when the team graded it. */
  reportedAt?: string; gradedAt?: string;
};
const TYPES: IncidentType[] = ["KTD", "KNC", "KTC", "KPC", "SENTINEL"];
const GRADES: Grading[] = ["blue", "green", "yellow", "red"];

/** The patient-safety team's verification. Grading stamps the time it was set; that starts the investigation clock. */
export async function triage(kv: KV, key: string, t: Triage, now = new Date()): Promise<Stored> {
  const s = await kv.get<Stored>(K(key));
  if (!s) throw new Error(`No incident ${key}`);
  if (t.type !== undefined && !TYPES.includes(t.type)) throw new Error("Unknown incident type");
  if (t.grading != null && !GRADES.includes(t.grading)) throw new Error("Unknown grading");
  const at = (v: string, what: string) => {
    const d = new Date(v);
    if (Number.isNaN(d.getTime()) || d > now) throw new Error(`${what} must be a real time, not in the future`);
    return d;
  };
  const occurred = t.occurredAt !== undefined ? at(t.occurredAt, "The event time") : new Date(s.occurredAt);
  const reported = t.reportedAt !== undefined ? at(t.reportedAt, "The report time") : new Date(s.reportedAt);
  if (t.reportedAt !== undefined && s.filedAt && reported > new Date(s.filedAt)) throw new Error("A paper report reaches the team before it is typed in, so its time can't be after the request was filed");
  if (occurred > reported) throw new Error("The event can't have happened after it was reported");
  if (t.unit !== undefined) s.unit = t.unit.trim().slice(0, 80);
  if (t.type !== undefined) s.type = t.type;
  if (t.wideImpact !== undefined) s.wideImpact = t.wideImpact;
  if (t.grading !== undefined && t.grading !== s.grading) { s.grading = t.grading ?? undefined; s.gradedAt = t.grading ? now.toISOString() : undefined; }
  if (t.gradedAt !== undefined) {
    if (!s.grading) throw new Error("Choose a grading before giving its date");
    const g = at(t.gradedAt, "The grading time");
    if (g < reported) throw new Error("The grading can't come before the report reached the team");
    s.gradedAt = g.toISOString();
  }
  if (s.gradedAt && new Date(s.gradedAt) < reported) throw new Error("The grading can't come before the report reached the team");
  s.occurredAt = occurred.toISOString(); s.reportedAt = reported.toISOString();
  if (t.investigated !== undefined) s.investigatedAt = t.investigated ? (s.investigatedAt ?? now.toISOString()) : undefined;
  await kv.set(K(key), s);
  return s;
}

export type DeadlineView = { id: string; label: string; source: string; due: string; state: "done" | "late-done" | "open" | "overdue"; hoursLeft: number };
export type IncidentView = Stored & { deadlines: DeadlineView[]; nextDue: string | null; needs: string[]; noClock: boolean };

export function view(s: Stored, now: Date, set: Settings = DEFAULT_SETTINGS): IncidentView {
  const ds = deadlines(asIncident(s), set).map(d => ({ id: d.rule.id, label: d.rule.label, source: d.rule.source, due: d.due.toISOString(), ...status(d, now) }));
  const n = next(asIncident(s), now, set);
  // What the team still has to fill in before the deadlines are complete.
  const needs: string[] = [];
  if (!s.type) needs.push("incident type");
  if (!s.unit) needs.push("unit");
  if (s.type && s.type !== "SENTINEL" && !s.grading) needs.push("grading");
  if (s.grading && (s.grading === "yellow" ? set.yellowHours : s.grading === "red" ? set.redHours : 1) == null)
    needs.push(`a ${s.grading} investigation timeline in settings (no verified national rule)`);
  // Not finished, yet no deadline is running: a yellow or red grading without a timeline set by the hospital.
  const noClock = !n && !s.investigatedAt && !!s.grading && (s.grading === "yellow" || s.grading === "red");
  return { ...s, deadlines: ds, nextDue: n ? n.due.toISOString() : null, needs, noClock };
}

/** Overdue first, then high-risk incidents with no timeline set, then open ones by due time; finished ones last. */
export async function queue(kv: KV, now = new Date()): Promise<IncidentView[]> {
  const set = await settings(kv);
  const all = (await kv.list<Stored>("inc:")).filter(s => inProject(s.key, set)).map(s => view(s, now, set));
  // Overdue, then reports nobody has verified yet (their clock can't start until someone does),
  // then high-risk ones with no timeline, then the nearest deadline, then finished ones.
  const rank = (v: IncidentView) => v.nextDue ? (Date.parse(v.nextDue) < now.getTime() ? 0 : 3) : !v.type ? 1 : v.noClock ? 2 : 4;
  return all.sort((a, b) => rank(a) - rank(b) || (a.nextDue ? Date.parse(a.nextDue) : 0) - (b.nextDue ? Date.parse(b.nextDue) : 0));
}

/** A similar incident, with its title so the team recognises it without opening it. */
export type SimilarMatch = Match & { summary: string };

export async function similarTo(kv: KV, key: string, limit = 5): Promise<SimilarMatch[]> {
  const set = await settings(kv);
  const all = (await kv.list<Stored>("inc:")).filter(s => s.key === key || inProject(s.key, set));
  const me = all.find(s => s.key === key);
  if (!me) throw new Error(`No incident ${key}`);
  const past: Past[] = all.filter(s => s.key !== key && s.type)
    .map(s => ({ key: s.key, unit: s.unit, type: s.type!, text: `${s.summary} ${s.story}`, occurredAt: new Date(s.occurredAt) }));
  const title = new Map(all.map(s => [s.key, s.summary]));
  return similar({ unit: me.unit, type: me.type ?? "KNC", text: `${me.summary} ${me.story}`, occurredAt: new Date(me.occurredAt) }, past, limit)
    .map(m => ({ ...m, summary: title.get(m.key) ?? "" }));
}

/** Writes the investigation (or RCA) draft in Confluence once; asking again returns the same page,
 *  unless that page was deleted, in which case a fresh draft is written. */
export async function draftInvestigation(kv: KV, conf: Confluence, key: string): Promise<{ id: string; url: string; created: boolean }> {
  const s = await kv.get<Stored>(K(key));
  if (!s) throw new Error(`No incident ${key}`);
  if (s.page && (!conf.pageExists || await conf.pageExists(s.page.id))) return { ...s.page, created: false };
  if (!s.type) throw new Error("Set the incident type first: the draft differs for sentinel events");
  const set = await settings(kv);
  const spaceId = await conf.spaceId(set.spaceKey);
  if (!spaceId) throw new Error(`No Confluence space with key ${set.spaceKey}. Change it in the app settings.`);
  const matches = await similarTo(kv, key);
  const page = await conf.createPage(spaceId, draftTitle(asReport(s)), draftPage(asReport(s), matches, set, set.timeZone));
  s.page = page;
  await kv.set(K(key), s);
  return { ...page, created: true };
}

/** Drops the link to a draft page someone deleted in Confluence, so the panel offers to write it again. */
export async function forgetDeletedDraft(kv: KV, conf: Confluence, s: Stored): Promise<Stored> {
  if (!s.page || !conf.pageExists || await conf.pageExists(s.page.id)) return s;
  delete s.page;
  await kv.set(K(s.key), s);
  return s;
}

/** Short plain-text answers for the Rovo agent. */
export function describe(v: IncidentView, tz: string = DEFAULT_ZONE): string {
  const lines = [`${v.key}: ${redact(v.summary)}`, `Type: ${v.type ?? "not set"}${v.grading ? `, ${v.grading} grading` : ""}. Unit: ${v.unit || "not set"}.`];
  // Hours read well up to two days; past that, days.
  const span = (h: number) => (Math.abs(h) < 48 ? `${Math.abs(h)} h` : `${Math.round(Math.abs(h) / 24)} days`);
  for (const d of v.deadlines) {
    const when = d.state === "open" ? `due in ${span(d.hoursLeft)}` : d.state === "overdue" ? `OVERDUE by ${span(d.hoursLeft)}` : d.state === "done" ? "done in time" : "done late";
    lines.push(`- ${d.label}: ${when} (${stamp(new Date(d.due), tz)}). Source: ${d.source}.`);
  }
  if (v.noClock) lines.push(`- Investigation: no deadline yet. National rules set no timeline for ${v.grading} gradings, and the hospital has not set one. A team lead can set it under Settings on the Incident deadlines page.`);
  if (v.findings.length) lines.push(`Privacy: the report text contains ${v.findings.length} possible patient detail(s) (${[...new Set(v.findings.map(f => f.kind))].join(", ")}). Do not repeat them.`);
  if (v.needs.length) lines.push(`Still to fill in: ${v.needs.join("; ")}.`);
  if (v.page) lines.push(`Investigation draft: ${v.page.url}`);
  return lines.join("\n");
}
