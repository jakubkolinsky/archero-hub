#!/usr/bin/env node
// Exports jewel level effects for the calculator from the staged workbook import.
//
// Source: the jewel_source_effects rows in
// supabase/migrations/202611090002_import_clean_workbook_sources.sql
// (Archero Jewels.xlsx, imported as unreviewed). Output is deterministic.
//
// Usage: node scripts/export-jewel-data.mjs [OUTPUT.json]
// Default output: src/lib/calculator/jewel-data.json

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migration = join(root, "supabase/migrations/202611090002_import_clean_workbook_sources.sql");
const output = process.argv[2] ?? join(root, "src/lib/calculator/jewel-data.json");

const sql = readFileSync(migration, "utf8");
const quoted = "'((?:[^']|'')*)'";
const row = new RegExp(`^\\s*\\(${quoted}, ${quoted}, ${quoted}, ${quoted}, ${quoted}\\),?$`);
const unquote = (text) => text.replace(/''/g, "'");

const jewels = new Map();
let count = 0;

for (const line of sql.split("\n")) {
  if (!line.includes("Archero Jewels.xlsx:sheet:Jewels:row:")) continue;
  const match = line.match(row);
  if (!match) continue; // source_records rows have three fields, not five
  const [sourceKey, jewelName, effectName, levelText, valueText] = match.slice(1).map(unquote);
  const level = Number(levelText);
  const value = Number(valueText);
  if (!Number.isInteger(level) || !Number.isFinite(value)) throw new Error(`Bad jewel row: ${line.trim()}`);

  if (!jewels.has(jewelName)) jewels.set(jewelName, new Map());
  const effects = jewels.get(jewelName);
  if (!effects.has(sourceKey)) effects.set(sourceKey, { effect: effectName, sourceKey, values: {} });
  effects.get(sourceKey).values[level] = value;
  count += 1;
}

if (!count) throw new Error("No jewel rows found; did the migration format change?");

const sourceRow = (key) => Number(key.match(/:row:(\d+)$/)[1]);
const data = [...jewels.entries()].map(([name, effects]) => ({
  name,
  effects: [...effects.values()].sort((a, b) => sourceRow(a.sourceKey) - sourceRow(b.sourceKey)),
}));
// Keep workbook order: sort jewels by their first effect's source row.
data.sort((a, b) => sourceRow(a.effects[0].sourceKey) - sourceRow(b.effects[0].sourceKey));

writeFileSync(output, `${JSON.stringify({ source: "Archero Jewels.xlsx (unreviewed)", jewels: data }, null, 2)}\n`);
console.log(`Wrote ${data.length} jewels, ${count} level effects to ${output}`);
