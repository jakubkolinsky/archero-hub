#!/usr/bin/env node
// Exports estate workers and building levels for the calculator from the
// staged workbook import.
//
// Source: estate_source_workers and estate_source_building_levels rows in
// supabase/migrations/202611180005_import_estate_workbook.sql
// (Archero Workers, Estate.xlsx, imported as unreviewed).
// Workers: stats by stars (0☆–8☆). Buildings: one stat by building level.
// Output is deterministic.
//
// Usage: node scripts/export-estate-data.mjs [OUTPUT.json]
// Default output: src/lib/calculator/estate-data.json

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migration = join(root, "supabase/migrations/202611180005_import_estate_workbook.sql");
const output = process.argv[2] ?? join(root, "src/lib/calculator/estate-data.json");

const sql = readFileSync(migration, "utf8");
const text = "'((?:[^']|'')*)'";
const unquote = (value) => value.replace(/''/g, "'");
const sourceRow = (key) => Number(key.match(/:row:(\d+)$/)[1]);

/** {"3☆": {"raw": "0.01", "number": 0.01}} → {"3": 0.01}; cells without a number are left out. */
function numbers(values, keyPattern) {
  const result = {};
  for (const [key, cell] of Object.entries(values)) {
    const match = key.match(keyPattern);
    if (!match) throw new Error(`Unexpected key ${key}`);
    if (typeof cell?.number === "number") result[match[1]] = cell.number;
  }
  return result;
}

const workerRow = new RegExp(`\\(('workbook:Archero Workers, Estate\\.xlsx:sheet:Workers:row:\\d+'), \\d+, \\d+, ${text}, '(\\[[\\s\\S]*?\\])'::jsonb\\)`, "g");
const workers = [...sql.matchAll(workerRow)].map((match) => ({
  name: unquote(match[2]).trim(),
  sourceKey: match[1].slice(1, -1),
  stats: JSON.parse(unquote(match[3])).map((entry) => ({ stat: entry.stat.trim(), byStars: numbers(entry.values, /^(\d)☆$/) })),
}));

const buildingRow = new RegExp(`\\(('workbook:Archero Workers, Estate\\.xlsx:sheet:[^']+'), \\d+, \\d+, ${text}, ${text}, '(\\{[\\s\\S]*?\\})'::jsonb`, "g");
const buildings = [...sql.matchAll(buildingRow)]
  .map((match) => ({
    name: unquote(match[2]).trim(),
    stat: unquote(match[3]).trim(),
    sourceKey: match[1].slice(1, -1),
    byLevel: numbers(JSON.parse(unquote(match[4])), /^(\d+)$/),
  }))
  .filter((building) => Object.keys(building.byLevel).length > 0);

if (!workers.length || !buildings.length) throw new Error("No estate rows found; did the migration format change?");
workers.sort((a, b) => sourceRow(a.sourceKey) - sourceRow(b.sourceKey));

writeFileSync(output, `${JSON.stringify({ source: "Archero Workers, Estate.xlsx (unreviewed)", workers, buildings }, null, 2)}\n`);
console.log(`Wrote ${workers.length} workers and ${buildings.length} building level tracks to ${output}`);
