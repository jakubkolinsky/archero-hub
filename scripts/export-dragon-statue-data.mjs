#!/usr/bin/env node
// Exports dragon statue stats for the calculator from the staged workbook import.
//
// Source: the dragon_statue_source_stats rows in
// supabase/migrations/202611090004_import_dragon_statue_workbook.sql
// (Archero - Dragon Statues.xlsx, Data sheet, imported as unreviewed).
// Columns E–I are base HP, ATK, rear damage resistance, melee and ranged
// damage; J–N are the same stats gained per level. The workbook's Front sheet
// computes stat = base + per level × (level − 1), levels 1–40 (its example:
// Infernox Mythic Lv40 = 900 + 11 × 39 = 1,329 Attack). Output is deterministic.
//
// Usage: node scripts/export-dragon-statue-data.mjs [OUTPUT.json]
// Default output: src/lib/calculator/dragon-statue-data.json

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migration = join(root, "supabase/migrations/202611090004_import_dragon_statue_workbook.sql");
const output = process.argv[2] ?? join(root, "src/lib/calculator/dragon-statue-data.json");

const sql = readFileSync(migration, "utf8");
const quoted = "'((?:[^']|'')*)'";
const json = "'(\\{[^']*\\})'::jsonb";
const row = new RegExp(`^\\s*\\(${quoted}, ${quoted}, ${quoted}, ${quoted}, ${quoted}, ${json}, ${json}\\),?$`);
const unquote = (text) => text.replace(/''/g, "'");

const baseColumns = { E: "hp", F: "attack", G: "rearDamageResistance", H: "meleeDamage", I: "rangedDamage" };
const levelColumns = { J: "hp", K: "attack", L: "rearDamageResistance", M: "meleeDamage", N: "rangedDamage" };

function stats(values, columns) {
  const result = {};
  for (const [column, text] of Object.entries(values)) {
    const key = columns[column];
    const value = Number(text);
    if (!key || !Number.isFinite(value)) throw new Error(`Unexpected column ${column}=${text}`);
    result[key] = value;
  }
  return result;
}

const statues = [];
for (const line of sql.split("\n")) {
  if (!line.includes("Archero - Dragon Statues.xlsx:sheet:Data:row:")) continue;
  const match = line.match(row);
  if (!match) continue; // source_records rows have a different shape
  const [sourceKey, name, rarity, rarityLevel, dataAvailable] = match.slice(1, 6).map(unquote);
  if (dataAvailable !== "Y") continue;
  statues.push({
    name,
    rarity,
    rarityRank: Number(rarityLevel),
    sourceKey,
    base: stats(JSON.parse(match[6]), baseColumns),
    perLevel: stats(JSON.parse(match[7]), levelColumns),
  });
}

if (!statues.length) throw new Error("No dragon statue rows found; did the migration format change?");
statues.sort((a, b) => a.name.localeCompare(b.name) || a.rarityRank - b.rarityRank);

const data = { source: "Archero - Dragon Statues.xlsx (unreviewed)", maxLevel: 40, statues };
writeFileSync(output, `${JSON.stringify(data, null, 2)}\n`);
console.log(`Wrote ${statues.length} dragon statue rows to ${output}`);
