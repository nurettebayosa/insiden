import React from "react";
import { Lozenge } from "@forge/react";

// Indonesian incident types with the English terms a reviewer will know.
export const TYPE_OPTIONS = [
  { value: "KTD", label: "KTD: adverse event (harm)" },
  { value: "KTC", label: "KTC: reached the patient, no harm" },
  { value: "KNC", label: "KNC: near miss (did not reach the patient)" },
  { value: "KPC", label: "KPC: reportable circumstance" },
  { value: "SENTINEL", label: "Sentinel event (death or serious harm)" },
];
export const GRADE_OPTIONS = [
  { value: "blue", label: "Blue (low)" },
  { value: "green", label: "Green (moderate)" },
  { value: "yellow", label: "Yellow (high)" },
  { value: "red", label: "Red (extreme)" },
];

const STATE = {
  open: { appearance: "inprogress", text: "Open" },
  overdue: { appearance: "removed", text: "Overdue" },
  done: { appearance: "success", text: "Done in time" },
  "late-done": { appearance: "moved", text: "Done late" },
};

export function StateLozenge({ state, hoursLeft }) {
  const s = STATE[state] ?? STATE.open;
  // Under a day left reads as urgent even before it is overdue.
  const appearance = state === "open" && hoursLeft < 24 ? "moved" : s.appearance;
  return <Lozenge appearance={appearance}>{s.text}</Lozenge>;
}

/** "in 5 h", "in 3 days", "11 h ago" */
export function relative(iso, now = Date.now()) {
  const h = (Date.parse(iso) - now) / 3600_000;
  const abs = Math.abs(h);
  const amount = abs < 48 ? `${Math.max(1, Math.round(abs))} h` : `${Math.round(abs / 24)} days`;
  return h >= 0 ? `in ${amount}` : `${amount} ago`;
}

export const when = iso => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
