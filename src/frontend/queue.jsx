import React, { useEffect, useState } from "react";
import ForgeReconciler, { Button, DynamicTable, Heading, Inline, Label, Link, Lozenge, SectionMessage, Select, Stack, Text, Textfield } from "@forge/react";
import { invoke } from "@forge/bridge";
import { StateLozenge, relative, when } from "./shared.jsx";

const head = {
  cells: [
    { key: "key", content: "Request" },
    { key: "what", content: "What happened" },
    { key: "type", content: "Type" },
    { key: "unit", content: "Unit" },
    { key: "next", content: "Next deadline" },
  ],
};

const ZONE_OPTIONS = [
  { value: "Asia/Jakarta", label: "WIB (UTC+7)" },
  { value: "Asia/Makassar", label: "WITA (UTC+8)" },
  { value: "Asia/Jayapura", label: "WIT (UTC+9)" },
  { value: "UTC", label: "UTC" },
];

function Settings() {
  const [s, setS] = useState(/** @type {any} */ (null));
  const [msg, setMsg] = useState(/** @type {any} */ (null));
  useEffect(() => { invoke("getSettings").then(setS); }, []);
  if (!s) return null;
  const save = async () => {
    try { setS(await invoke("saveSettings", s)); setMsg("Saved."); } catch (e) { setMsg(e.message); }
  };
  return (
    <Stack space="space.100">
      <Heading as="h3" size="small">Settings</Heading>
      <Text size="small">Blue (7 days), green (14 days) and sentinel (45 days) timelines come from the accreditation instrument and can't be changed here. National rules set no timeline for yellow and red, so your hospital sets them.</Text>
      <Inline space="space.200" shouldWrap>
        <Stack space="space.050">
          <Label labelFor="set-yellow">Yellow investigation, hours</Label>
          <Textfield id="set-yellow" type="number" value={s.yellowHours ?? ""} onChange={e => setS({ ...s, yellowHours: e.target.value })} placeholder="Not set" />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="set-red">Red investigation, hours</Label>
          <Textfield id="set-red" type="number" value={s.redHours ?? ""} onChange={e => setS({ ...s, redHours: e.target.value })} placeholder="Not set" />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="set-zone">Hospital time zone, for drafts and the agent</Label>
          <Select inputId="set-zone" options={ZONE_OPTIONS} value={ZONE_OPTIONS.find(o => o.value === s.timeZone) ?? null} onChange={o => setS({ ...s, timeZone: o?.value })} />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="set-project">Incident project key</Label>
          <Textfield id="set-project" value={s.projectKey ?? ""} onChange={e => setS({ ...s, projectKey: e.target.value })} placeholder="Set when this page first opens" />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="set-space">Confluence space key for drafts</Label>
          <Textfield id="set-space" value={s.spaceKey} onChange={e => setS({ ...s, spaceKey: e.target.value })} />
        </Stack>
      </Inline>
      <Inline space="space.100" alignBlock="center"><Button onClick={save}>Save settings</Button>{msg && <Text>{msg}</Text>}</Inline>
    </Stack>
  );
}

function Queue() {
  const [rows, setRows] = useState(/** @type {any} */ (null));
  const [error, setError] = useState(/** @type {any} */ (null));
  useEffect(() => { invoke("getQueue").then(setRows).catch(e => setError(e.message)); }, []);

  if (error) return <SectionMessage appearance="error" title="Couldn't load the incidents"><Text>{error}</Text></SectionMessage>;

  const now = Date.now();
  const open = (rows ?? []).filter(v => v.nextDue || v.noClock);
  const overdue = open.filter(v => v.nextDue && Date.parse(v.nextDue) < now).length;
  const day = open.filter(v => v.nextDue && Date.parse(v.nextDue) >= now && Date.parse(v.nextDue) - now < 24 * 3600_000).length;
  const noClock = open.filter(v => v.noClock).length;
  const toVerify = (rows ?? []).filter(v => !v.type).length;

  const tableRows = (rows ?? []).map(v => {
    const d = v.deadlines.find(x => x.due === v.nextDue);
    return {
      key: v.key,
      cells: [
        { key: "key", content: <Link href={`/browse/${v.key}`}>{v.key}</Link> },
        { key: "what", content: v.summary },
        { key: "type", content: v.type ? `${v.type}${v.grading ? `, ${v.grading}` : ""}` : <Lozenge appearance="new">To verify</Lozenge> },
        { key: "unit", content: v.unit || "Not set" },
        {
          key: "next",
          content: d ? (
            <Stack space="space.025">
              <Inline space="space.100" alignBlock="center"><StateLozenge state={d.state} hoursLeft={d.hoursLeft} /><Text>{relative(d.due, now)}</Text></Inline>
              <Text size="small">{d.label}, {when(d.due)}</Text>
            </Stack>
          ) : v.noClock ? <Lozenge appearance="removed">No timeline set ({v.grading})</Lozenge> : !v.type ? <Lozenge appearance="new">To verify</Lozenge> : <Lozenge appearance="success">All done</Lozenge>,
        },
      ],
    };
  });

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Text>{rows === null ? "Loading…" : `${open.length + toVerify} open: ${overdue} overdue, ${toVerify} new to verify, ${day} due within 24 hours${noClock ? `, ${noClock} high-risk without a timeline (set one below)` : ""}. Most urgent first.`}</Text>
      </Stack>
      <DynamicTable head={head} rows={tableRows} isLoading={rows === null} rowsPerPage={20} emptyView={<Text>No incidents yet. New requests appear here as soon as they are filed.</Text>} />
      <Settings />
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><Queue /></React.StrictMode>);
