// Forge entry points: the UI resolvers, the issue-created trigger and the Rovo actions.
// All the logic lives in service.ts; this file only connects it to Forge storage and the product APIs.

import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { kvs, WhereConditions } from "@forge/kvs";
import {
  recordIssue, triage, queue, similarTo, draftInvestigation, forgetDeletedDraft, view, describe, settings,
  type KV, type Confluence, type Stored, type Triage, type AppSettings,
} from "./service";
import { isZone } from "./time";
import { redact } from "./privacy";

const kv: KV = {
  async get<T>(key: string) { return ((await kvs.get(key)) ?? undefined) as T | undefined; },
  async set(key: string, value: unknown) { await kvs.set(key, value as any); },
  async list<T>(prefix: string) {
    const out: T[] = [];
    let cursor: string | undefined;
    do {
      let q = kvs.query().where("key", WhereConditions.beginsWith(prefix)).limit(100);
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      out.push(...page.results.map(r => r.value as T));
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  },
};

const confluence: Confluence = {
  async spaceId(key) {
    const r = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?keys=${key}`);
    if (!r.ok) throw new Error(`Confluence spaces: ${r.status}`);
    const body = await r.json();
    return body.results?.[0]?.id ?? null;
  },
  async createPage(spaceId, title, storage) {
    const r = await api.asApp().requestConfluence(route`/wiki/api/v2/pages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ spaceId, status: "current", title, body: { representation: "storage", value: storage } }),
    });
    if (!r.ok) throw new Error(`Confluence page: ${r.status} ${await r.text()}`);
    const page = await r.json();
    return { id: String(page.id), url: `${page._links?.base ?? ""}${page._links?.webui ?? ""}` };
  },
  async pageExists(id) {
    const r = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${id}`);
    if (r.status === 404) return false;
    if (!r.ok) return true; // Unsure: keep the link rather than write a second draft.
    return (await r.json()).status === "current";
  },
};

async function issueFields(key: string) {
  const r = await api.asApp().requestJira(route`/rest/api/3/issue/${key}?fields=summary,description,created`);
  if (!r.ok) throw new Error(`Jira issue ${key}: ${r.status}`);
  return r.json() as Promise<{ id: string; key: string; fields: { summary?: string; description?: unknown; created?: string } }>;
}

/** The incident for an issue, recorded on first sight (for requests filed before the app was installed). */
async function ensure(key: string): Promise<Stored> {
  return (await kv.get<Stored>(`inc:${key}`)) ?? recordIssue(kv, await issueFields(key));
}

// ---------- UI resolvers ----------
const resolver = new Resolver();
const issueKey = (context: any): string => context?.extension?.issue?.key;

resolver.define("getIncident", async ({ context }) => {
  const s = await forgetDeletedDraft(kv, confluence, await ensure(issueKey(context)));
  return view(s, new Date(), await settings(kv));
});
resolver.define("saveTriage", async ({ payload, context }) => {
  const s = await triage(kv, issueKey(context), payload as Triage);
  return view(s, new Date(), await settings(kv));
});
resolver.define("getSimilar", async ({ context }) => similarTo(kv, issueKey(context)));
resolver.define("draft", async ({ context }) => draftInvestigation(kv, confluence, issueKey(context)));
resolver.define("getQueue", async () => queue(kv));
resolver.define("getSettings", async () => settings(kv));
resolver.define("saveSettings", async ({ payload }) => {
  const p = payload as Partial<AppSettings>;
  const hours = (v: unknown) => (v == null || v === "" ? null : Math.max(1, Math.min(24 * 365, Math.round(Number(v)))));
  const current = await settings(kv);
  const timeZone = p.timeZone === undefined ? current.timeZone : String(p.timeZone);
  if (!isZone(timeZone)) throw new Error("Choose WIB, WITA, WIT or UTC");
  const next: AppSettings = { ...current, yellowHours: hours(p.yellowHours), redHours: hours(p.redHours), spaceKey: String(p.spaceKey ?? "PS").trim().slice(0, 255), timeZone };
  await kv.set("settings", next);
  return next;
});
export const handler = resolver.getDefinitions();

// ---------- trigger ----------
export async function onCreated(event: any) {
  await recordIssue(kv, await issueFields(event.issue.key));
}

// ---------- Rovo actions (they return text the agent reads) ----------
const keyOf = (payload: any) => String(payload?.issueKey ?? "").trim().toUpperCase();

export async function actStatus(payload: any) {
  const s = await ensure(keyOf(payload));
  const set = await settings(kv);
  return describe(view(s, new Date(), set), set.timeZone);
}

export async function actSimilar(payload: any) {
  const key = keyOf(payload);
  await ensure(key);
  const m = await similarTo(kv, key);
  if (!m.length) return `No earlier incident looks like ${key}.`;
  return m.map(x => `${x.key} "${redact(x.summary)}" (score ${x.score} of 12): ${x.why.join("; ")}`).join("\n");
}

export async function actDueSoon(payload: any) {
  const hours = Number(payload?.hours) > 0 ? Number(payload.hours) : 48;
  const now = new Date();
  const due = (await queue(kv, now)).filter(v => v.noClock || (v.nextDue && Date.parse(v.nextDue) - now.getTime() <= hours * 3600_000));
  if (!due.length) return `Nothing is due in the next ${hours} hours and nothing is overdue.`;
  const { timeZone } = await settings(kv);
  return due.map(v => describe(v, timeZone)).join("\n\n");
}

export async function actDraft(payload: any) {
  const key = keyOf(payload);
  await ensure(key);
  const p = await draftInvestigation(kv, confluence, key);
  return p.created ? `Draft created: ${p.url}` : `A draft already exists: ${p.url}`;
}
