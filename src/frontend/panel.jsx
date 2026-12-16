import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Box, Button, Checkbox, DatePicker, Heading, Inline, Label, Link, SectionMessage, Select, Spinner, Stack, Text, Textfield, TimePicker,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import { GRADE_OPTIONS, StateLozenge, TYPE_OPTIONS, relative, when } from "./shared.jsx";

const pad = n => String(n).padStart(2, "0");
const split = iso => { const d = new Date(iso); return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, `${pad(d.getHours())}:${pad(d.getMinutes())}`]; };
const join = (date, time) => new Date(`${date}T${time || "00:00"}`).toISOString();

function When({ id, label, date, time, onChange }) {
  return (
    <Box>
      <Label labelFor={`${id}-date`}>{label}</Label>
      <Inline space="space.100">
        <DatePicker id={`${id}-date`} value={date} onChange={v => onChange(v, time)} />
        <TimePicker id={`${id}-time`} timeIsEditable value={time} onChange={v => onChange(date, v)} />
      </Inline>
    </Box>
  );
}

const KIND = { name: "a patient name", record: "a medical record number", nik: "a national ID number (NIK)", phone: "a phone number", birthdate: "a date of birth" };

function Panel() {
  const [inc, setInc] = useState(/** @type {any} */ (null));
  const [form, setForm] = useState(/** @type {any} */ ({}));
  const [error, setError] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(/** @type {any} */ (null));
  const [similar, setSimilar] = useState(/** @type {any} */ (null));

  const load = v => {
    setInc(v);
    const [date, time] = split(v.occurredAt);
    const [rdate, rtime] = split(v.reportedAt);
    const [gdate, gtime] = split(v.gradedAt ?? v.reportedAt);
    setForm({
      type: v.type ?? null, unit: v.unit ?? "", grading: v.grading ?? null, wideImpact: !!v.wideImpact, investigated: !!v.investigatedAt,
      date, time, rdate, rtime, gdate, gtime,
      paper: !!v.filedAt && v.reportedAt !== v.filedAt,
    });
  };
  useEffect(() => { invoke("getIncident").then(load).catch(e => setError(e.message)); }, []);

  const run = async (name, fn) => {
    setBusy(name); setError(null);
    try { await fn(); } catch (e) { setError(e.message ?? String(e)); }
    setBusy(null);
  };
  const save = () => run("save", async () => {
    const sentinel = form.type === "SENTINEL";
    load(await invoke("saveTriage", {
      type: form.type ?? undefined, unit: form.unit, grading: sentinel ? undefined : form.grading,
      wideImpact: sentinel ? form.wideImpact : undefined, investigated: form.investigated, occurredAt: join(form.date, form.time),
      reportedAt: form.paper ? join(form.rdate, form.rtime) : undefined,
      gradedAt: form.paper && !sentinel && form.grading ? join(form.gdate, form.gtime) : undefined,
    }));
  });
  const findSimilar = () => run("similar", async () => setSimilar(await invoke("getSimilar")));
  const draft = () => run("draft", async () => { const p = /** @type {any} */ (await invoke("draft")); setInc({ ...inc, page: { id: p.id, url: p.url } }); });

  if (error && !inc) return <SectionMessage appearance="error" title="Couldn't load this incident"><Text>{error}</Text></SectionMessage>;
  if (!inc) return <Spinner label="Loading the incident" />;
  if (inc.outside) return <Text>Not a patient-safety incident: this panel only works in the incident project ({inc.projectKey}).</Text>;

  const kinds = [...new Set(inc.findings.map(f => f.kind))];
  return (
    <Stack space="space.200">
      {kinds.length > 0 && (
        <SectionMessage appearance="warning" title="This report may identify a patient">
          <Text>It contains what looks like {kinds.map(k => KIND[k]).join(", ")}. Edit the request to remove it: the investigation draft leaves these out, but the request itself still holds them.</Text>
        </SectionMessage>
      )}

      <Stack space="space.100">
        <Heading as="h3" size="small">Deadlines</Heading>
        {inc.deadlines.map(d => (
          <Stack key={d.id} space="space.025">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <StateLozenge state={d.state} hoursLeft={d.hoursLeft} />
              <Text weight="medium">{d.label}</Text>
            </Inline>
            <Text size="small" color="color.text.subtle">Due {when(d.due)} ({relative(d.due)}). Source: {d.source}</Text>
          </Stack>
        ))}
        {inc.needs.length > 0 && <Text size="small">Still to fill in: {inc.needs.join("; ")}.</Text>}
      </Stack>

      <Stack space="space.100">
        <Heading as="h3" size="small">Verification by the patient-safety team</Heading>
        <Box>
          <Label labelFor="inc-type">Incident type</Label>
          <Select inputId="inc-type" options={TYPE_OPTIONS} value={TYPE_OPTIONS.find(o => o.value === form.type) ?? null} onChange={o => setForm({ ...form, type: o?.value ?? null })} placeholder="Choose the type" />
        </Box>
        {form.type === "SENTINEL" ? (
          <Checkbox label="Wide or national impact (report within 1 hour)" isChecked={form.wideImpact} onChange={e => setForm({ ...form, wideImpact: e.target.checked })} />
        ) : (
          <Box>
            <Label labelFor="inc-grade">Risk grading</Label>
            <Select inputId="inc-grade" options={GRADE_OPTIONS} value={GRADE_OPTIONS.find(o => o.value === form.grading) ?? null} onChange={o => setForm({ ...form, grading: o?.value ?? null })} placeholder="Grade after verifying" />
          </Box>
        )}
        <Box>
          <Label labelFor="inc-unit">Unit or ward</Label>
          <Textfield id="inc-unit" value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} placeholder="For example: Ward 3, ICU, Pharmacy" />
        </Box>
        <When id="inc" label="When it happened (the report clock runs from here)" date={form.date} time={form.time} onChange={(date, time) => setForm({ ...form, date, time })} />
        <Checkbox label="Copied from a paper report form" isChecked={form.paper} onChange={e => setForm({ ...form, paper: e.target.checked })} />
        {form.paper && (
          <Stack space="space.100">
            <When id="rep" label="When the paper form reached the patient-safety team" date={form.rdate} time={form.rtime} onChange={(rdate, rtime) => setForm({ ...form, rdate, rtime })} />
            {form.type !== "SENTINEL" && form.grading && (
              <When id="grd" label="When the team graded it (the investigation clock runs from here)" date={form.gdate} time={form.gtime} onChange={(gdate, gtime) => setForm({ ...form, gdate, gtime })} />
            )}
          </Stack>
        )}
        <Checkbox label="Investigation finished" isChecked={form.investigated} onChange={e => setForm({ ...form, investigated: e.target.checked })} />
        {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
        <Inline space="space.100">
          <Button appearance="primary" onClick={save} isDisabled={busy !== null}>{busy === "save" ? "Saving…" : "Save"}</Button>
        </Inline>
      </Stack>

      <Stack space="space.100">
        <Heading as="h3" size="small">Has this happened before?</Heading>
        {similar === null ? (
          <Inline><Button onClick={findSimilar} isDisabled={busy !== null}>{busy === "similar" ? "Looking…" : "Find similar incidents"}</Button></Inline>
        ) : similar.length === 0 ? (
          <Text>No earlier incident looks like this one.</Text>
        ) : (
          similar.map(m => <Text key={m.key}><Link href={`/browse/${m.key}`}>{m.key}</Link> {m.summary} <Text as="strong">{m.score} of 12</Text>: {m.why.join(", ")}</Text>)
        )}
      </Stack>

      <Stack space="space.100">
        <Heading as="h3" size="small">Investigation draft</Heading>
        {inc.page ? (
          <Text><Link href={inc.page.url} openNewTab>Open the draft in Confluence</Link>. The causes and recommendations are for the team to fill in.</Text>
        ) : (
          <Stack space="space.050">
            <Text size="small">Creates a Confluence page with the facts, the deadlines and their sources, and similar incidents. Patient details are left out.</Text>
            <Inline><Button onClick={draft} isDisabled={busy !== null || !inc.type}>{busy === "draft" ? "Writing the draft…" : inc.type === "SENTINEL" ? "Draft the root cause analysis" : "Draft the investigation"}</Button></Inline>
          </Stack>
        )}
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><Panel /></React.StrictMode>);
