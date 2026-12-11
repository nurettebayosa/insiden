// Deadlines for a patient-safety incident, from rules we could verify in official text.
// Each rule carries its source so the app can show where a deadline comes from.

export type IncidentType = "KTD" | "KNC" | "KTC" | "KPC" | "SENTINEL";
export type Grading = "blue" | "green" | "yellow" | "red";

export type Rule = { id: string; label: string; hours: number; source: string };

const H = 1, D = 24;

export const RULES = {
  report: { id: "report", label: "Report to the patient-safety team", hours: 2 * D, source: "Permenkes 11/2017, Article 18(1)" },
  sentinelWide: { id: "sentinel-wide", label: "Report a wide-impact sentinel event (phone, then in writing)", hours: 1 * H, source: "Permenkes 11/2017, Article 23(1)" },
  blue: { id: "investigate-blue", label: "Simple investigation (blue grading)", hours: 7 * D, source: "Kepdirjen Yankes HK.02.02/D/47104/2024, PMKP 8" },
  green: { id: "investigate-green", label: "Simple investigation (green grading)", hours: 14 * D, source: "Kepdirjen Yankes HK.02.02/D/47104/2024, PMKP 8" },
  sentinelRca: { id: "rca-sentinel", label: "Root cause analysis of a sentinel event", hours: 45 * D, source: "Kepdirjen Yankes HK.02.02/D/47104/2024, PMKP 8" },
} satisfies Record<string, Rule>;

/** Yellow and red have no verified timeline yet: the facility sets them (null = not configured). */
export type Settings = { yellowHours: number | null; redHours: number | null };
export const DEFAULT_SETTINGS: Settings = { yellowHours: null, redHours: null };

export type Incident = {
  type: IncidentType;
  occurredAt: Date;      // when it happened (or was noticed)
  wideImpact?: boolean;  // sentinel with wide or national impact
  reportedAt?: Date;     // when the report reached the team
  gradedAt?: Date;
  grading?: Grading;
  investigatedAt?: Date; // investigation or RCA finished
};

export type Deadline = { rule: Rule | { id: string; label: string; hours: number; source: string }; due: Date; doneAt?: Date };

const add = (d: Date, hours: number) => new Date(d.getTime() + hours * 3600_000);

export function deadlines(i: Incident, s: Settings = DEFAULT_SETTINGS): Deadline[] {
  const out: Deadline[] = [{ rule: RULES.report, due: add(i.occurredAt, RULES.report.hours), doneAt: i.reportedAt }];
  if (i.type === "SENTINEL" && i.wideImpact) out.push({ rule: RULES.sentinelWide, due: add(i.occurredAt, RULES.sentinelWide.hours), doneAt: i.reportedAt });
  if (i.type === "SENTINEL") {
    // RCA clock starts when the report reaches the team (the team forms investigators on receipt).
    const start = i.reportedAt ?? i.occurredAt;
    out.push({ rule: RULES.sentinelRca, due: add(start, RULES.sentinelRca.hours), doneAt: i.investigatedAt });
  } else if (i.grading && i.gradedAt) {
    const r = i.grading === "blue" ? RULES.blue : i.grading === "green" ? RULES.green : null;
    const hours = r ? r.hours : i.grading === "yellow" ? s.yellowHours : s.redHours;
    if (hours != null) {
      const rule = r ?? { id: `investigate-${i.grading}`, label: `Investigation (${i.grading} grading)`, hours, source: "Set by this facility" };
      out.push({ rule, due: add(i.gradedAt, hours), doneAt: i.investigatedAt });
    }
  }
  return out;
}

export type Status = { state: "done" | "late-done" | "open" | "overdue"; hoursLeft: number };

export function status(d: Deadline, now: Date): Status {
  if (d.doneAt) return { state: d.doneAt <= d.due ? "done" : "late-done", hoursLeft: 0 };
  const left = (d.due.getTime() - now.getTime()) / 3600_000;
  return { state: left < 0 ? "overdue" : "open", hoursLeft: Math.round(left * 10) / 10 };
}

/** The open deadline that comes first, for sorting a queue by urgency. */
export function next(i: Incident, now: Date, s: Settings = DEFAULT_SETTINGS): Deadline | null {
  const open = deadlines(i, s).filter(d => !d.doneAt).sort((a, b) => a.due.getTime() - b.due.getTime());
  return open[0] ?? null;
}
