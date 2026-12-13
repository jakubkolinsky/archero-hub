#!/usr/bin/env node
// Exports relic effects for the calculator from the staged workbook import.
//
// Source: the relic_source_entries rows in
// supabase/migrations/202611090002_import_clean_workbook_sources.sql
// (Archero Relics.xlsx, Stats sheet, imported as unreviewed).
// Each row: base effect (name + value; the workbook does not say how it grows
// with relic level), advanced effect by stars (columns F–N = 0☆–8☆), and an
// exclusive effect (name) with values in columns O–T. The sheet labels O–T as
// relic level ranges (0->4, 5->14, 15->19, 20->24, 25->29, 30), but relics fill
// different subsets of them, so the calculator lets the player pick the tier.
// Output is deterministic.
//
// Usage: node scripts/export-relic-data.mjs [OUTPUT.json]
// Default output: src/lib/calculator/relic-data.json

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migration = join(root, "supabase/migrations/202611090002_import_clean_workbook_sources.sql");
const output = process.argv[2] ?? join(root, "src/lib/calculator/relic-data.json");

const sql = readFileSync(migration, "utf8");
const quoted = "'((?:[^']|'')*)'";
const json = "'(\\{[^']*\\})'::jsonb";
// Values can span lines (one exclusive effect text has a line break), so match over the whole file.
const row = new RegExp(`\\((${"'workbook:Archero Relics\\.xlsx:sheet:Stats:row:\\d+'"}), ${quoted}, ${quoted}, ${quoted}, ${quoted}, ${json}, ${quoted}\\)`, "g");
const unquote = (text) => text.replace(/''/g, "'");

const starColumns = ["F", "G", "H", "I", "J", "K", "L", "M", "N"];
const exclusiveColumns = { O: "0->4", P: "5->14", Q: "15->19", R: "20->24", S: "25->29", T: "30" };

const relics = new Map();
let count = 0;

for (const match of sql.matchAll(row)) {
  const [quotedKey, relicName, baseName, baseValue, advancedName] = match.slice(1, 6).map(unquote);
  const sourceKey = quotedKey.slice(1, -1);
  const values = JSON.parse(match[6]);
  const exclusiveName = unquote(match[7]).trim();
  // Some cells are not plain numbers (e.g. "-30m" for minutes): keep the text, no value.
  const number = (text) => {
    const value = Number(text);
    return Number.isFinite(value) ? value : String(text);
  };

  const byStars = {};
  starColumns.forEach((column, stars) => {
    if (values[column] !== undefined) byStars[stars] = number(values[column]);
  });
  const tiers = Object.entries(exclusiveColumns)
    .filter(([column]) => values[column] !== undefined)
    .map(([column, range]) => ({ column, range, value: number(values[column]) }));

  const name = relicName.trim();
  if (!relics.has(name)) relics.set(name, []);
  relics.get(name).push({
    sourceKey,
    base: { name: baseName.trim(), value: number(baseValue) },
    advanced: { name: advancedName.trim(), byStars },
    exclusive: exclusiveName && tiers.length ? { name: exclusiveName, tiers } : null,
  });
  count += 1;
}

if (!count) throw new Error("No relic rows found; did the migration format change?");

const sourceRow = (key) => Number(key.match(/:row:(\d+)$/)[1]);
const data = [...relics.entries()]
  .map(([name, effects]) => ({ name, effects: effects.sort((a, b) => sourceRow(a.sourceKey) - sourceRow(b.sourceKey)) }))
  .sort((a, b) => sourceRow(a.effects[0].sourceKey) - sourceRow(b.effects[0].sourceKey));

writeFileSync(output, `${JSON.stringify({ source: "Archero Relics.xlsx (unreviewed)", relics: data }, null, 2)}\n`);
console.log(`Wrote ${data.length} relics, ${count} effect rows to ${output}`);
