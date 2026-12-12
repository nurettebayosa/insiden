// Find earlier incidents that look like this one, so the team sees repeats before writing the analysis.
// Plain scoring the team can read: same unit, same type, shared key words, how recent.

import type { IncidentType } from "./rules";

export type Past = { key: string; unit: string; type: IncidentType; text: string; occurredAt: Date };
export type Match = { key: string; score: number; why: string[] };

// Short list of filler words in English and Indonesian; key words are what's left.
const STOP = new Set(("a an the and or of to in on at for with by from was were is are be been it this that patient pasien " +
  "yang dan di ke dari pada untuk dengan oleh ini itu ada tidak sudah belum saat ketika karena " +
  "nurse perawat staff petugas ward ruang room bed " +
  "said says told found noticed saw after before during then when while has had his her their not but also " +
  "kata bilang melihat ditemukan setelah sebelum lalu juga").split(" "));

export function words(text: string): Set<string> {
  return new Set(text.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)));
}

export function similar(now: { unit: string; type: IncidentType; text: string; occurredAt: Date }, past: Past[], limit = 5): Match[] {
  const mine = words(now.text);
  const out: Match[] = [];
  for (const p of past) {
    const why: string[] = [];
    let score = 0;
    const shared = [...words(p.text)].filter(w => mine.has(w));
    if (shared.length) { score += Math.min(shared.length, 4) * 2; why.push(`shares "${shared.slice(0, 3).join('", "')}"`); }
    const sameUnit = p.unit.toLowerCase() === now.unit.toLowerCase();
    if (sameUnit) { score += 2; why.push("same unit"); }
    if (p.type === now.type) { score += 1; why.push("same type"); }
    const days = (now.occurredAt.getTime() - p.occurredAt.getTime()) / 86400_000;
    if (days >= 0 && days <= 90) { score += 1; why.push("in the last 90 days"); }
    // Words carry the match: unit and type alone are not "similar", and one shared word counts only on the same unit.
    if ((shared.length >= 2 || (shared.length && sameUnit)) && score >= 4) out.push({ key: p.key, score, why });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
