import { test } from "node:test";
import assert from "node:assert/strict";
import { scan, redact } from "../src/privacy.ts";

const kinds = (t: string) => scan(t).map(f => f.kind);

test("catches names, record numbers, NIK, phones and birth dates", () => {
  assert.deepEqual(kinds("Tn. Budi Santoso jatuh dari tempat tidur"), ["name"]);
  assert.deepEqual(kinds("Ny Sari menerima obat yang salah"), ["name"]);
  assert.deepEqual(kinds("By. Ny. Ani tertukar gelang identitas"), ["name"]);
  assert.deepEqual(kinds("pasien bernama Rafi Pratama"), ["name"]);
  assert.deepEqual(kinds("No. RM: 123456 salah label"), ["record"]);
  assert.deepEqual(kinds("MRN 00-12-34-56"), ["record"]);
  assert.deepEqual(kinds("NIK 3204123456780001"), ["nik"]);
  assert.deepEqual(kinds("keluarga di 0812-3456-7890"), ["phone"]);
  assert.deepEqual(kinds("call +62 812 3456 7890"), ["phone"]);
  assert.deepEqual(kinds("tgl lahir 12/03/1958"), ["birthdate"]);
});

test("leaves ordinary incident text alone", () => {
  for (const t of [
    "An Ambulance arrived late at the ER",
    "Ibu Kepala Ruangan sudah diberi tahu",
    "Pasien jatuh di kamar mandi bed 12, dosis 500 mg",
    "Infus 1000 ml habis jam 14.30",
    "the patient named in the chart",
  ]) assert.deepEqual(kinds(t), [], t);
});

test("redact swaps each finding for a neutral marker", () => {
  assert.equal(redact("Tn. Budi (No. RM 123456) jatuh"), "[patient] ([record removed]) jatuh");
});
