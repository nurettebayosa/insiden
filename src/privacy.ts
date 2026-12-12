// Incident reports describe what happened, not who it happened to. Permenkes 11/2017 keeps the
// report confidential, so the portal warns before a nurse sends a name, a record number, an ID
// number or a phone number in free text. It warns; it never blocks, because a false alarm must not
// stop a report.

export type Finding = { kind: "name" | "record" | "nik" | "phone" | "birthdate"; text: string; at: number; hint: string };

const RULES: { kind: Finding["kind"]; re: RegExp; hint: string }[] = [
  // Forms of address hospitals put in front of a patient's name: Tn. Budi, Ny. Sari, Nn. Dewi, An. Rafi, By. Ny. Ani.
  // "An." and "By." need the dot, so English "An Ambulance" is not a name. "Ibu"/"Bapak" are left out: staff use them too.
  { kind: "name", re: /\b(?:(?:Tn|Ny|Nn|Sdr|Sdri)\.?|An\.|By\.(?:\s*Ny\.?)?)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/g,
    hint: "Write \"the patient\" or the bed number instead of the name." },
  { kind: "name", re: /\b[Pp](?:asien|atient)\s+(?:bernama|atas nama|a\.n\.|named)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?/g,
    hint: "Write \"the patient\" or the bed number instead of the name." },
  // Medical record number after its usual labels: No. RM 123456, MRN: 00-12-34, rekam medis 1234567.
  { kind: "record", re: /\b(?:no\.?\s*rm|nrm|mrn|rekam medis|medical record)\s*(?:no\.?|number|nomor)?\s*[:#]?\s*\d[\d.\-]{4,}/gi,
    hint: "The record number goes in the restricted field, not in the story." },
  // NIK: 16 digits, starting with a province code 11-94.
  { kind: "nik", re: /\b(?:1[1-9]|[2-8]\d|9[0-4])\d{14}\b/g,
    hint: "Remove the ID number." },
  // Indonesian mobile numbers: 08xx or +62 8xx, with optional spaces or dashes.
  { kind: "phone", re: /(?:\+62[\s-]?|\b0)8\d(?:[\s-]?\d){7,10}\b/g,
    hint: "Remove the phone number." },
  { kind: "birthdate", re: /\b(?:tgl\.?\s*lahir|tanggal lahir|lahir|dob|born)\s*:?\s*\d{1,2}[\/\-. ]\d{1,2}[\/\-. ]\d{2,4}/gi,
    hint: "Write the age instead of the birth date." },
];

export function scan(text: string): Finding[] {
  const out: Finding[] = [];
  for (const r of RULES) {
    for (const m of text.matchAll(r.re)) {
      const at = m.index ?? 0;
      // A NIK-looking run inside a longer number, or one already caught as a record number, is skipped.
      if (out.some(f => at < f.at + f.text.length && f.at < at + m[0].length)) continue;
      out.push({ kind: r.kind, text: m[0], at, hint: r.hint });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// The same text with each finding replaced by a neutral marker, for the "fix it for me" button.
export function redact(text: string, found = scan(text)): string {
  let s = text;
  for (const f of [...found].sort((a, b) => b.at - a.at)) {
    const mark = f.kind === "name" ? "[patient]" : `[${f.kind} removed]`;
    s = s.slice(0, f.at) + mark + s.slice(f.at + f.text.length);
  }
  return s;
}
