import assert from "node:assert/strict";
import { test } from "node:test";

import { workerMissingStats, buildingLines, calculatorBuildings, calculatorWorkers, workerLines, calculatorGameData, calculatorJewels, calculatorRelics, relicLines, relicMaxStars, calculatorStatues, statueLines, statueStat, emptyGuidedState, guidedLines, jewelLines, outfitLines, parseStatEffect, statMilestones } from "./guided.ts";

const outfit = (slug: string) => {
  const found = calculatorGameData.outfits.find((entry) => entry.slug === slug);
  assert.ok(found, slug);
  return found;
};

test("stat effects are read, other effects are not", () => {
  assert.deepEqual(parseStatEffect("Attack +155"), { stat: "attack", stage: "count", value: 155 });
  assert.deepEqual(parseStatEffect("Attack +2%"), { stat: "attack", stage: "percent", value: 2 });
  assert.deepEqual(parseStatEffect("Max HP + 1200"), { stat: "hp", stage: "count", value: 1200 });
  assert.deepEqual(parseStatEffect("HP  +5%"), { stat: "hp", stage: "percent", value: 5 });
  assert.deepEqual(parseStatEffect("Attak +50"), { stat: "attack", stage: "count", value: 50 });
  assert.equal(parseStatEffect("Damage to Mobs +138"), null);
  assert.equal(parseStatEffect("Weapon Damage +1%"), null);
  assert.equal(parseStatEffect(""), null);
});

const statue = (name: string, rarity: string) => {
  const found = calculatorStatues.find((entry) => entry.name === name && entry.rarity === rarity);
  assert.ok(found, `${name} ${rarity}`);
  return found;
};

test("dragon statue stats match the workbook's own example (Infernox Mythic Lv40)", () => {
  const infernox = statue("Infernox", "Mythic");
  assert.equal(statueStat(infernox, "attack", 40), 1329);
  assert.equal(statueStat(infernox, "rangedDamage", 40), 1218);
  assert.equal(statueStat(infernox, "hp", 40), 0);
  assert.equal(statueStat(infernox, "attack", 1), 900);
  assert.equal(statueStat(infernox, "attack", 99), 1329, "levels above 40 are capped");
});

test("dragon statues give flat Attack/HP lines only", () => {
  assert.deepEqual(statueLines({ id: "a", name: "Ferron", rarity: "Rare", level: 10 }).map((line) => [line.stat, line.stage, line.value]), [
    ["attack", "count", 600 + 11 * 9],
    ["hp", "count", 1500 + 34 * 9],
  ]);
  assert.deepEqual(statueLines({ id: "a", name: "Ferron", rarity: "Great", level: 10 }), [], "no Great Ferron in the data");
  const { lines } = guidedLines({ ...emptyGuidedState, statues: [{ id: "a", name: "Glacion", rarity: "Great", level: 1 }] }, null);
  assert.deepEqual(lines, [], "Glacion Great only has rear damage resistance");
});

const relic = (name: string) => {
  const found = calculatorRelics.find((entry) => entry.name === name);
  assert.ok(found, name);
  return found;
};

test("relics: typed base, star bonus and picked exclusive tier", () => {
  const staff = relic("Life Staff");
  const [hpRow] = staff.effects;
  const { lines, invalid } = relicLines(staff, { stars: 5, tiers: { [hpRow.sourceKey]: "Q" }, base: { [hpRow.sourceKey]: "2,400" } });
  assert.deepEqual(invalid, []);
  assert.deepEqual(lines.map((line) => [line.label, line.stat, line.stage, line.value]), [
    ["Life Staff base", "hp", "count", 2400],
    ["Life Staff 5☆", "hp", "percent", 10],
    ["Life Staff exclusive (15->19)", "hp", "count", 1050],
  ]);
});

test("relics: second-row star effects count too; nothing typed means no base line", () => {
  const cape = relic("Elven King's Cape");
  const [first] = cape.effects;
  const { lines } = relicLines(cape, { stars: 6, tiers: { [first.sourceKey]: "S" }, base: {} });
  assert.deepEqual(lines.map((line) => [line.label, line.stat, line.stage, line.value]), [
    ["Elven King's Cape exclusive (25->29)", "attack", "count", 600],
    ["Elven King's Cape 6☆", "attack", "percent", 2.5],
  ]);
});

test("relic exclusive percents: fractions below 1 become percent, larger values stay", () => {
  const sword = relic("Sword in Stone");
  const row = sword.effects.find((effect) => effect.exclusive?.name === "Max HP %");
  assert.ok(row);
  assert.deepEqual(relicLines(sword, { stars: 0, tiers: { [row.sourceKey]: "P" }, base: {} }).lines.filter((line) => line.label.includes("exclusive")).map((line) => line.value), [4.6]);

  const fractional = calculatorRelics.find((entry) => entry.effects.some((effect) => effect.exclusive?.name === "Attack %"));
  assert.ok(fractional);
  const fractionRow = fractional.effects.find((effect) => effect.exclusive?.name === "Attack %");
  assert.ok(fractionRow?.exclusive);
  const tier = fractionRow.exclusive.tiers[0];
  const exclusiveLine = relicLines(fractional, { stars: 0, tiers: { [fractionRow.sourceKey]: tier.column }, base: {} }).lines.find((line) => line.label.includes("exclusive"));
  assert.equal(exclusiveLine?.value, Number(((tier.value as number) * 100).toFixed(4)));
});

test("relics: bad typed base is reported; guided state uses relic names", () => {
  const staff = relic("Life Staff");
  const { lines, invalid } = guidedLines({ ...emptyGuidedState, relics: { "Life Staff": { stars: 0, tiers: {}, base: { [staff.effects[0].sourceKey]: "lots" } } } }, null);
  assert.deepEqual(invalid, ["Life Staff base Max HP"]);
  assert.deepEqual(lines.map((line) => line.label), ["Life Staff 0☆"]);
  assert.equal(relicMaxStars(staff), 6);
});

const worker = (name: string) => {
  const found = calculatorWorkers.find((entry) => entry.name === name);
  assert.ok(found, name);
  return found;
};

test("estate workers: own stats only when stationed, all-worker bonus always", () => {
  const john = worker("John");
  const label = (lines: ReturnType<typeof workerLines>) => lines.map((line) => [line.label, line.stat, line.stage, line.value]);
  assert.deepEqual(label(workerLines(john, { stars: 5, stationed: false })), [["John 5☆ (all workers)", "attack", "count", 130]]);
  assert.deepEqual(label(workerLines(john, { stars: 5, stationed: true })), [
    ["John 5☆", "attack", "count", 790],
    ["John 5☆ (all workers)", "attack", "count", 130],
  ]);
});

test("estate worker percents are fractions; missing star values add nothing", () => {
  const ivan = worker("Excellent Ivan");
  const percent = workerLines(ivan, { stars: 8, stationed: true }).find((line) => line.stage === "percent");
  assert.equal(percent?.value, 6);
  assert.deepEqual(workerLines(worker("Daniel"), { stars: 1, stationed: true }), [], "Daniel's all-worker Attack starts at 2☆");
});

test("worker stats missing above their last recorded star are reported, not guessed", () => {
  const mia = worker("Filthy Rich Mia");
  assert.deepEqual(workerMissingStats(mia, { stars: 8, stationed: true }), ["Attack", "Attack %"]);
  assert.deepEqual(workerMissingStats(mia, { stars: 8, stationed: false }), [], "own stats don't apply unstationed");
  assert.deepEqual(workerMissingStats(mia, { stars: 6, stationed: true }), []);
  assert.deepEqual(workerMissingStats(worker("Daniel"), { stars: 1, stationed: true }), [], "a bonus that starts at 2☆ is not missing at 1☆");
});

test("estate buildings give flat Attack/HP by level; unrecorded levels add nothing", () => {
  const fountain = calculatorBuildings.find((entry) => entry.name === "Fountain");
  assert.ok(fountain);
  assert.deepEqual(buildingLines(fountain, 100).map((line) => [line.stat, line.stage, line.value]), [["attack", "count", 1685]]);
  assert.deepEqual(buildingLines(fountain, 90), [], "level 90 has no value in the workbook");
  const iron = calculatorBuildings.find((entry) => entry.name === "Iron Mine");
  assert.ok(iron);
  assert.deepEqual(buildingLines(iron, 10), [], "Damage to Mobs is not Attack/HP");
  const { lines } = guidedLines({ ...emptyGuidedState, buildings: { Fountain: 1 }, workers: { John: { stars: 0, stationed: true } } }, null);
  assert.deepEqual(lines.map((line) => [line.label, line.value]), [["John 0☆", 300], ["Fountain Lv1", 30]]);
});

test("owning Lucky Lion and Incoming Spirit adds their unlock Attack", () => {
  const { lines } = guidedLines({ ...emptyGuidedState, outfits: { "lucky-lion": { level: 0 }, "incoming-spirit": { level: 0 } } }, "Atreus");
  assert.deepEqual(lines.map((line) => [line.label, line.value]), [["Incoming Spirit (owned)", 155], ["Lucky Lion (owned)", 200]]);
});

test("outfit level effects: all-hero ones always, the rest only on the outfit's hero", () => {
  const lion = outfit("lucky-lion");
  const level30 = outfitLines(lion, { level: 30 }, "Atreus").map((line) => line.label);
  // Lv5 Max HP and Lv20 Max HP are all-heroes; Lv30 Attack +2% is hero-only.
  assert.deepEqual(level30, ["Lucky Lion (owned)", "Lucky Lion Lv5", "Lucky Lion Lv20"]);
  if (lion.hero) {
    assert.ok(outfitLines(lion, { level: 30 }, lion.hero).some((line) => line.label === "Lucky Lion Lv30"));
  } else {
    assert.ok(outfitLines(lion, { level: 30, mine: true }, "Atreus").some((line) => line.label === "Lucky Lion Lv30"));
  }
});

test("hero milestones: Level and 2/7 stars count for every hero, Brave only for your hero", () => {
  const heroes = { Meowgik: { level: 60, stars: 0, brave: 0 }, Atreus: { level: 0, stars: 0, brave: 40 }, Phoren: { level: 0, stars: 7, brave: 0 } };
  const asAtreus = guidedLines({ ...emptyGuidedState, heroes }, "Atreus").lines.map((line) => `${line.label} ${line.value}`);
  // Reference build: Meowgik Lv20 +50, Lv60 +4%; Phoren 7☆ +200; Atreus Brave 20 +80, Brave 40 +2%.
  assert.deepEqual(asAtreus.sort(), ["Atreus Brave 20 80", "Atreus Brave 40 2", "Meowgik Level 20 50", "Meowgik Level 60 4", "Phoren 7☆ 200"]);
  const asHelix = guidedLines({ ...emptyGuidedState, heroes }, "Helix").lines.map((line) => line.label);
  assert.ok(!asHelix.some((label) => label.startsWith("Atreus Brave")));
});

test("weapon skins and answers are parsed; bad text is reported", () => {
  const { lines, invalid } = guidedLines({ ...emptyGuidedState, weaponSkins: { "Star Cluster Fury": "296" }, answers: { "altar-attack": "38%", "dragon-attack": "lots" } }, null);
  assert.deepEqual(lines.map((line) => [line.label, line.stage, line.value]), [["Star Cluster Fury", "count", 296], ["Altar Attack % (equipment + hero altar breaks)", "percent", 38]]);
  assert.deepEqual(invalid, ["Other dragon statues: Attack"]);
});

test("every hero milestone kind parses", () => {
  const kinds = new Set(statMilestones().map((milestone) => milestone.kind));
  assert.deepEqual([...kinds].sort(), ["brave", "level", "stars"]);
});

test("Lv13 Tourmaline gives the reference build's +1,200 outside-flat Attack", () => {
  const lines = jewelLines({ id: "a", name: "Tourmaline", level: 13, count: 1 });
  assert.deepEqual(lines.map((line) => [line.stat, line.stage, line.value]), [["attack", "outsideFlat", 1200]]);
});

test("jewel count multiplies; HP % fractions become percent", () => {
  const lines = jewelLines({ id: "a", name: "Dragonblood Stone", level: 13, count: 2 });
  assert.deepEqual(lines.map((line) => [line.label, line.stat, line.stage, line.value]), [
    ["Dragonblood Stone Lv13 ×2", "hp", "count", 12000],
    ["Dragonblood Stone Lv13 ×2 (HP %)", "hp", "percent", 4],
  ]);
});

test("jewels without the level or an Attack/HP effect add nothing", () => {
  assert.deepEqual(jewelLines({ id: "a", name: "Dragonblood Stone", level: 2, count: 1 }), []);
  assert.deepEqual(jewelLines({ id: "a", name: "Topaz", level: 13, count: 1 }), []);
  assert.deepEqual(jewelLines({ id: "a", name: "Unknown", level: 13, count: 1 }), []);
});

test("owned jewels flow into guided lines; older saved state without jewels still works", () => {
  const { lines } = guidedLines({ ...emptyGuidedState, jewels: [{ id: "a", name: "Ruby", level: 1, count: 3 }] }, null);
  assert.deepEqual(lines.map((line) => [line.label, line.value]), [["Ruby Lv1 ×3", 90]]);
  const legacy = { outfits: {}, weaponSkins: {}, heroes: {}, answers: {} } as unknown as typeof emptyGuidedState;
  assert.deepEqual(guidedLines(legacy, null).lines, []);
});

test("every jewel has level data", () => {
  assert.equal(calculatorJewels.length, 10);
  for (const jewel of calculatorJewels) assert.ok(jewel.effects.length > 0, jewel.name);
});
