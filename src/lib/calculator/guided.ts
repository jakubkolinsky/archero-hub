import type { AttackContribution, AttackStage } from "./attack.ts";
import type { HpContribution, HpStage } from "./hp.ts";
import gameData from "./game-data.json" with { type: "json" };
import jewelData from "./jewel-data.json" with { type: "json" };
import statueData from "./dragon-statue-data.json" with { type: "json" };
import relicData from "./relic-data.json" with { type: "json" };
import estateData from "./estate-data.json" with { type: "json" };

/**
 * Guided calculator ("questionnaire"): the player answers simple questions —
 * which outfits they own, which weapon skins, how far each hero is raised —
 * and the matching Attack/HP bonuses are looked up from imported game data.
 *
 * Data comes from the imported workbooks and is not yet curator-verified, so
 * looked-up values are shown and weapon skin values can be overridden.
 *
 * Scope assumptions (from the reference build and player reports):
 * - Outfit unlock effects and level effects marked "all heroes" apply to every
 *   hero; other level effects only apply when playing the outfit's hero.
 * - Weapon skin "shared" bonuses are flat Attack for every hero.
 * - Hero Level and 2☆/7☆ milestones apply to all heroes; Brave and 8☆
 *   milestones only to that hero.
 */

export type OutfitLevel = { level: number; allHeroes: boolean; effect: string };
export type OutfitData = { slug: string; name: string; hero: string | null; unlock: string; levels: OutfitLevel[]; image: string | null };
export type WeaponSkinData = { name: string; weapon: string; bonus: number };
export type MilestoneData = { hero: string; milestone: string; effect: string };
export type GameData = { outfits: OutfitData[]; weaponSkins: WeaponSkinData[]; heroMilestones: MilestoneData[] };

export const calculatorGameData = gameData as GameData;

export type JewelEffect = { effect: string; sourceKey: string; values: Record<string, number> };
export type JewelData = { name: string; effects: JewelEffect[] };
export const calculatorJewels = (jewelData as { jewels: JewelData[] }).jewels;
export const jewelLevels = Array.from({ length: 13 }, (_, index) => index + 1);

/**
 * Jewel effects that count toward Attack/HP, and where they enter the formula.
 * Jewel Attack is "outside flat": the reference build's Lv13 Tourmaline +1,200
 * is added after Attack %. Workbook percents are fractions (0.02 = 2%).
 */
const jewelStatEffects: Record<string, { stat: "attack" | "hp"; stage: AttackStage | HpStage; scale: number }> = {
  Attack: { stat: "attack", stage: "outsideFlat", scale: 1 },
  "Max HP": { stat: "hp", stage: "count", scale: 1 },
  "Max HP %": { stat: "hp", stage: "percent", scale: 100 },
};

export type StatueStats = Partial<Record<"hp" | "attack" | "rearDamageResistance" | "meleeDamage" | "rangedDamage", number>>;
export type DragonStatueData = { name: string; rarity: string; rarityRank: number; sourceKey: string; base: StatueStats; perLevel: StatueStats };
export const calculatorStatues = (statueData as { statues: DragonStatueData[] }).statues;
export const statueMaxLevel = (statueData as { maxLevel: number }).maxLevel;

export type OwnedStatue = { id: string; name: string; rarity: string; level: number };

/** Dragon statue stat at a level, as the workbook computes it: base + per level × (level − 1). */
export function statueStat(statue: DragonStatueData, stat: keyof StatueStats, level: number): number {
  const base = statue.base[stat] ?? 0;
  const perLevel = statue.perLevel[stat] ?? 0;
  return base + perLevel * (Math.min(Math.max(level, 1), statueMaxLevel) - 1);
}

/** Flat Attack/HP from one owned dragon statue. Other statue stats are combat-only. */
export function statueLines(owned: OwnedStatue, statues: DragonStatueData[] = calculatorStatues): GuidedLine[] {
  const statue = statues.find((entry) => entry.name === owned.name && entry.rarity === owned.rarity);
  if (!statue) return [];
  const label = `${statue.name} statue (${statue.rarity}) Lv${owned.level}`;
  return (["attack", "hp"] as const).flatMap((stat) => {
    if (statue.base[stat] === undefined) return [];
    return [{ label, source: "Dragon statue", stat, stage: "count" as const, value: statueStat(statue, stat, owned.level) }];
  });
}

/** A workbook cell: a number, or text when the cell is not a plain number (e.g. "-30m"). */
type Cell = number | string;
export type RelicEffect = {
  sourceKey: string;
  base: { name: string; value: Cell };
  advanced: { name: string; byStars: Record<string, Cell> };
  exclusive: { name: string; tiers: { column: string; range: string; value: Cell }[] } | null;
};
export type RelicData = { name: string; effects: RelicEffect[] };
export const calculatorRelics = (relicData as { relics: RelicData[] }).relics;

type StatTarget = { stat: "attack" | "hp"; stage: "count" | "percent" };
const relicBaseStats: Record<string, StatTarget> = { Attack: { stat: "attack", stage: "count" }, "Max HP": { stat: "hp", stage: "count" } };
const relicStarStats: Record<string, StatTarget> = {
  "Attack %": { stat: "attack", stage: "percent" },
  "Max HP %": { stat: "hp", stage: "percent" },
  "Max HP": { stat: "hp", stage: "count" },
};
const relicExclusiveStats: Record<string, StatTarget> = {
  Attack: { stat: "attack", stage: "count" },
  HP: { stat: "hp", stage: "count" },
  "Attack %": { stat: "attack", stage: "percent" },
  "HP %": { stat: "hp", stage: "percent" },
  "HP%": { stat: "hp", stage: "percent" },
  "Max HP %": { stat: "hp", stage: "percent" },
};

/**
 * Exclusive percents are mostly fractions in the workbook (0.1 = 10%, confirmed
 * by the owner), but "Max HP %" rows use plain percents (2.25–4.6). Values
 * below 1 are read as fractions; the rest as written.
 */
export function exclusivePercent(value: number) {
  return value < 1 ? Number((value * 100).toFixed(4)) : value;
}

export const relicIsStatRelevant = (relic: RelicData) =>
  relic.effects.some((effect) => effect.base.name in relicBaseStats || effect.advanced.name in relicStarStats || (effect.exclusive && effect.exclusive.name in relicExclusiveStats));

export function relicMaxStars(relic: RelicData) {
  return Math.max(0, ...relic.effects.flatMap((effect) => Object.keys(effect.advanced.byStars).map(Number)));
}

export type OwnedRelic = {
  stars: number;
  /** Exclusive effect tier per effect row: sourceKey → workbook column (O–T). */
  tiers: Record<string, string>;
  /** Base Attack/HP typed from the game per effect row: sourceKey → text. Growth with level is not in the workbook. */
  base: Record<string, string>;
};

export const relicBaseEffects = (relic: RelicData) => relic.effects.filter((effect) => effect.base.name in relicBaseStats);
export const relicExclusiveEffects = (relic: RelicData) => relic.effects.filter((effect) => effect.exclusive && effect.exclusive.name in relicExclusiveStats);

/** Attack/HP lines for one owned relic: typed base effects, star (advanced) effects and the picked exclusive tier. */
export function relicLines(relic: RelicData, owned: OwnedRelic): { lines: GuidedLine[]; invalid: string[] } {
  const lines: GuidedLine[] = [];
  const invalid: string[] = [];
  for (const effect of relic.effects) {
    const base = relicBaseStats[effect.base.name];
    const typed = owned.base?.[effect.sourceKey] ?? "";
    if (base && typed.trim()) {
      const value = parseNumber(typed);
      if (value === null) invalid.push(`${relic.name} base ${effect.base.name}`);
      else lines.push({ label: `${relic.name} base`, source: "Relic", ...base, value });
    }

    const star = relicStarStats[effect.advanced.name];
    const starValue = effect.advanced.byStars[String(owned.stars)];
    if (star && typeof starValue === "number") lines.push({ label: `${relic.name} ${owned.stars}☆`, source: "Relic", ...star, value: starValue });

    const exclusive = effect.exclusive && relicExclusiveStats[effect.exclusive.name];
    const tier = effect.exclusive?.tiers.find((entry) => entry.column === owned.tiers?.[effect.sourceKey]);
    if (exclusive && tier && typeof tier.value === "number") {
      const value = exclusive.stage === "percent" ? exclusivePercent(tier.value) : tier.value;
      lines.push({ label: `${relic.name} exclusive (${tier.range})`, source: "Relic", ...exclusive, value });
    }
  }
  return { lines, invalid };
}

export type EstateWorker = { name: string; sourceKey: string; stats: { stat: string; byStars: Record<string, number> }[] };
export type EstateBuilding = { name: string; stat: string; sourceKey: string; byLevel: Record<string, number> };
export const calculatorWorkers = (estateData as { workers: EstateWorker[] }).workers;
export const calculatorBuildings = (estateData as { buildings: EstateBuilding[] }).buildings;

/**
 * Estate rules from the owner: a worker's own stats count only while it is
 * stationed in a building; its "(All Workers)" bonus counts for every owned
 * worker; building Attack/HP is flat. Worker percents (0.01–0.06) are read as
 * fractions (0.03 = 3%), by inference from the relic convention.
 */
const workerOwnStats: Record<string, StatTarget & { scale: number }> = {
  Attack: { stat: "attack", stage: "count", scale: 1 },
  "Max HP": { stat: "hp", stage: "count", scale: 1 },
  "Attack %": { stat: "attack", stage: "percent", scale: 100 },
  "Max HP %": { stat: "hp", stage: "percent", scale: 100 },
};
const workerAllStats: Record<string, StatTarget> = {
  "(All Workers) Attack": { stat: "attack", stage: "count" },
  "(All Workers) HP": { stat: "hp", stage: "count" },
  "(All Workers) Max HP": { stat: "hp", stage: "count" },
};
const buildingStats: Record<string, StatTarget> = { Attack: { stat: "attack", stage: "count" }, HP: { stat: "hp", stage: "count" } };

export const workerIsStatRelevant = (worker: EstateWorker) => worker.stats.some((entry) => entry.stat in workerOwnStats || entry.stat in workerAllStats);
export const buildingIsStatRelevant = (building: EstateBuilding) => building.stat in buildingStats;
export const workerMaxStars = (worker: EstateWorker) => Math.max(0, ...worker.stats.flatMap((entry) => Object.keys(entry.byStars).map(Number)));
export const buildingLevelsWithData = (building: EstateBuilding) => Object.keys(building.byLevel).map(Number).sort((a, b) => a - b);

export type OwnedWorker = { stars: number; stationed: boolean };

export function workerLines(worker: EstateWorker, owned: OwnedWorker): GuidedLine[] {
  return worker.stats.flatMap((entry) => {
    const value = entry.byStars[String(owned.stars)];
    if (value === undefined) return [];
    const all = workerAllStats[entry.stat];
    if (all) return [{ label: `${worker.name} ${owned.stars}☆ (all workers)`, source: "Estate worker", ...all, value }];
    const own = workerOwnStats[entry.stat];
    if (own && owned.stationed) {
      return [{ label: `${worker.name} ${owned.stars}☆${own.stage === "percent" ? " %" : ""}`, source: "Estate worker (stationed)", stat: own.stat, stage: own.stage, value: Number((value * own.scale).toFixed(4)) }];
    }
    return [];
  });
}

/**
 * Attack/HP stats that would apply at these stars but have no workbook value,
 * because the data stops at a lower star (e.g. Filthy Rich Mia's Attack ends at 6☆).
 * Gaps below a stat's first recorded star are real (the bonus starts later).
 */
export function workerMissingStats(worker: EstateWorker, owned: OwnedWorker): string[] {
  return worker.stats
    .filter((entry) => entry.stat in workerAllStats || (entry.stat in workerOwnStats && owned.stationed))
    .filter((entry) => {
      const stars = Object.keys(entry.byStars).map(Number);
      return stars.length > 0 && owned.stars > Math.max(...stars);
    })
    .map((entry) => entry.stat);
}

export function buildingLines(building: EstateBuilding, level: number): GuidedLine[] {
  const target = buildingStats[building.stat];
  const value = building.byLevel[String(level)];
  return target && value !== undefined ? [{ label: `${building.name} Lv${level}`, source: "Estate building", ...target, value }] : [];
}

export type OwnedJewel = { id: string; name: string; level: number; count: number };

/** Attack/HP lines for one row of owned jewels (same jewel, level and count). */
export function jewelLines(owned: OwnedJewel, jewels: JewelData[] = calculatorJewels): GuidedLine[] {
  const jewel = jewels.find((entry) => entry.name === owned.name);
  if (!jewel || owned.count <= 0) return [];
  const suffix = owned.count > 1 ? ` ×${owned.count}` : "";
  return jewel.effects.flatMap((effect) => {
    const target = jewelStatEffects[effect.effect];
    const base = effect.values[String(owned.level)];
    if (!target || base === undefined) return [];
    const value = Number((base * target.scale * owned.count).toFixed(4));
    return [{ label: `${jewel.name} Lv${owned.level}${suffix}${target.scale === 1 ? "" : " (HP %)"}`, source: "Jewel", stat: target.stat, stage: target.stage, value }];
  });
}

export type ParsedStat = { stat: "attack" | "hp"; stage: "count" | "percent"; value: number };

/** Reads "Attack +155", "Attack +2%", "Max HP +102", "HP 5%". Anything else (conditional damage, crit, …) is not Attack/HP. */
export function parseStatEffect(text: string): ParsedStat | null {
  const match = text.trim().match(/^(attack|attak|max\s*hp|hp)\s*\+?\s*([\d.]+)\s*(%?)$/i);
  if (!match) return null;
  const value = Number(match[2]);
  if (!Number.isFinite(value)) return null;
  return { stat: /^att/i.test(match[1]) ? "attack" : "hp", stage: match[3] ? "percent" : "count", value };
}

export const outfitLevels = [0, 5, 10, 20, 30, 40, 50, 60, 70, 80];
export const heroLevelSteps = [0, 20, 60, 120];
export const heroStarSteps = [0, 2, 7, 8];
export const braveSteps = [0, 20, 40, 100];

export type GuidedState = {
  /** Owned outfits: slug → outfit level (0 = owned, not levelled). `mine` marks an outfit of unknown hero as the current hero's. */
  outfits: Record<string, { level: number; mine?: boolean }>;
  /** Owned weapon skins: name → Attack bonus as typed (prefilled from data). */
  weaponSkins: Record<string, string>;
  /** Highest milestone reached per hero. */
  heroes: Record<string, { level: number; stars: number; brave: number }>;
  /** Owned jewels, one row per jewel + level. */
  jewels: OwnedJewel[];
  /** Owned dragon statues. */
  statues: OwnedStatue[];
  /** Owned relics by name. */
  relics: Record<string, OwnedRelic>;
  /** Owned estate workers by name. */
  workers: Record<string, OwnedWorker>;
  /** Estate building level by name (0 or missing = not counted). */
  buildings: Record<string, number>;
  /** Answers to the numeric questions, by question id. */
  answers: Record<string, string>;
};

export const emptyGuidedState: GuidedState = { outfits: {}, weaponSkins: {}, heroes: {}, jewels: [], statues: [], relics: {}, workers: {}, buildings: {}, answers: {} };

export type GuidedQuestion = {
  id: string;
  stat: "attack" | "hp";
  stage: AttackStage | HpStage;
  question: string;
  hint: string;
  percent?: boolean;
};

export const guidedQuestionGroups: { title: string; questions: GuidedQuestion[] }[] = [
  {
    title: "Your hero",
    questions: [
      { id: "powerup-attack", stat: "attack", stage: "count", question: "Hero Powerup Attack", hint: "Talents / Powerup screen" },
      { id: "powerup-hp", stat: "hp", stage: "count", question: "Hero Powerup HP", hint: "Talents / Powerup screen" },
    ],
  },
  {
    title: "Altars and equipment unlocks",
    questions: [
      { id: "altar-attack", stat: "attack", stage: "percent", percent: true, question: "Altar Attack % (equipment + hero altar breaks)", hint: "Add both altars, e.g. 15 + 23 = 38" },
      { id: "altar-hp", stat: "hp", stage: "percent", percent: true, question: "Altar HP %", hint: "Add both altars" },
      { id: "rarity-attack", stat: "attack", stage: "percent", percent: true, question: "Equipment rarity unlock Attack %", hint: "e.g. Chaos weapon +15%, Chaos bracelet +20%" },
      { id: "rarity-hp", stat: "hp", stage: "percent", percent: true, question: "Equipment rarity unlock HP %", hint: "e.g. Chaos armor or locket unlocks" },
    ],
  },
  {
    title: "Collections",
    questions: [
      { id: "relic-attack", stat: "attack", stage: "count", question: "Other relics: flat Attack", hint: "Only relics not added in the Relics step" },
      { id: "relic-attack-pct", stat: "attack", stage: "percent", percent: true, question: "Other relics: Attack %", hint: "Only relics not added in the Relics step" },
      { id: "relic-hp", stat: "hp", stage: "count", question: "Other relics: flat HP", hint: "Only relics not added in the Relics step" },
      { id: "relic-hp-pct", stat: "hp", stage: "percent", percent: true, question: "Other relics: HP %", hint: "Only relics not added in the Relics step" },
      { id: "dragon-attack", stat: "attack", stage: "count", question: "Other dragon statues: Attack", hint: "Only statues not added in the Dragon statues step" },
      { id: "dragon-hp", stat: "hp", stage: "count", question: "Other dragon statues: HP", hint: "Only statues not added in the Dragon statues step" },
      { id: "sigil-attack", stat: "attack", stage: "count", question: "Sigil imprints: flat Attack", hint: "Sum of all imprints" },
      { id: "sigil-attack-pct", stat: "attack", stage: "percent", percent: true, question: "Sigil imprints: Attack %", hint: "Sum of all imprints" },
      { id: "wings-attack", stat: "attack", stage: "count", question: "Wings: Attack", hint: "Equipped wings plus owned-wings bonus" },
      { id: "wings-hp", stat: "hp", stage: "count", question: "Wings: HP", hint: "Equipped wings plus owned-wings bonus" },
      { id: "gem-attack", stat: "attack", stage: "outsideFlat", question: "Other jewels: Attack", hint: "Only jewels not added in the Jewels step; added after Attack %" },
      { id: "gem-hp", stat: "hp", stage: "count", question: "Other jewels: HP", hint: "Only jewels not added in the Jewels step" },
    ],
  },
  {
    title: "In battle",
    questions: [
      { id: "combat-multiplier", stat: "attack", stage: "multiplier", percent: true, question: "Damage bonus from sigil skills", hint: "e.g. War Frenzy +60. Applied last." },
    ],
  },
];

const globalMilestone = (milestone: string) => /^Level /.test(milestone) || /^[27]☆$/.test(milestone);

/** Numeric threshold of a milestone, by kind. */
function milestoneStep(milestone: string): { kind: "level" | "stars" | "brave"; at: number } | null {
  const level = milestone.match(/^Level (\d+)$/);
  if (level) return { kind: "level", at: Number(level[1]) };
  const stars = milestone.match(/^(\d+)☆$/);
  if (stars) return { kind: "stars", at: Number(stars[1]) };
  const brave = milestone.match(/^Brave (\d+)$/);
  if (brave) return { kind: "brave", at: Number(brave[1]) };
  return null;
}

export type GuidedMilestone = MilestoneData & { stat: ParsedStat; global: boolean; kind: "level" | "stars" | "brave"; at: number };

/** Attack/HP milestones per hero. */
export function statMilestones(data: GameData = calculatorGameData): GuidedMilestone[] {
  return data.heroMilestones.flatMap((entry) => {
    const stat = parseStatEffect(entry.effect);
    const step = milestoneStep(entry.milestone);
    return stat && step ? [{ ...entry, stat, global: globalMilestone(entry.milestone), ...step }] : [];
  });
}

export type GuidedLine = { label: string; source: string; stat: "attack" | "hp"; stage: AttackStage | HpStage; value: number };

export function outfitLabel(outfit: OutfitData) {
  return outfit.name || "Unnamed outfit";
}

/** Bonuses one owned outfit gives the current hero. */
export function outfitLines(outfit: OutfitData, owned: { level: number; mine?: boolean }, heroName: string | null): GuidedLine[] {
  const forMyHero = outfit.hero ? outfit.hero === heroName : Boolean(owned.mine);
  const effects = [
    { text: outfit.unlock, label: `${outfitLabel(outfit)} (owned)` },
    ...outfit.levels
      .filter((level) => level.level <= owned.level && (level.allHeroes || forMyHero))
      .map((level) => ({ text: level.effect, label: `${outfitLabel(outfit)} Lv${level.level}` })),
  ];
  return effects.flatMap(({ text, label }) => {
    const stat = parseStatEffect(text);
    return stat ? [{ label, source: "Outfit", ...stat }] : [];
  });
}

export function guidedLines(state: GuidedState, heroName: string | null, data: GameData = calculatorGameData): { lines: GuidedLine[]; invalid: string[] } {
  const lines: GuidedLine[] = [];
  const invalid: string[] = [];

  for (const outfit of data.outfits) {
    const owned = state.outfits[outfit.slug];
    if (owned) lines.push(...outfitLines(outfit, owned, heroName));
  }

  for (const [name, text] of Object.entries(state.weaponSkins)) {
    if (!text.trim()) continue;
    const value = parseNumber(text);
    if (value === null) invalid.push(name);
    else lines.push({ label: name, source: "Weapon skin", stat: "attack", stage: "count", value });
  }

  for (const milestone of statMilestones(data)) {
    const reached = state.heroes[milestone.hero];
    if (!reached || reached[milestone.kind] < milestone.at) continue;
    if (!milestone.global && milestone.hero !== heroName) continue;
    lines.push({ label: `${milestone.hero} ${milestone.milestone}`, source: milestone.global ? "Hero milestone (all heroes)" : "Hero milestone", ...milestone.stat });
  }

  for (const owned of state.jewels ?? []) lines.push(...jewelLines(owned));
  for (const owned of state.statues ?? []) lines.push(...statueLines(owned));
  for (const [name, owned] of Object.entries(state.workers ?? {})) {
    const worker = calculatorWorkers.find((entry) => entry.name === name);
    if (worker) lines.push(...workerLines(worker, owned));
  }
  for (const [name, level] of Object.entries(state.buildings ?? {})) {
    const building = calculatorBuildings.find((entry) => entry.name === name);
    if (building) lines.push(...buildingLines(building, level));
  }
  for (const [name, owned] of Object.entries(state.relics ?? {})) {
    const relic = calculatorRelics.find((entry) => entry.name === name);
    if (!relic) continue;
    const result = relicLines(relic, owned);
    lines.push(...result.lines);
    invalid.push(...result.invalid);
  }

  for (const group of guidedQuestionGroups) {
    for (const question of group.questions) {
      const text = state.answers[question.id] ?? "";
      if (!text.trim()) continue;
      const value = parseNumber(text);
      if (value === null) invalid.push(question.question);
      else lines.push({ label: question.question, source: group.title, stat: question.stat, stage: question.stage, value });
    }
  }

  return { lines, invalid };
}

export function splitLines(lines: GuidedLine[]): { attack: AttackContribution[]; hp: HpContribution[] } {
  return {
    attack: lines.filter((line) => line.stat === "attack").map(({ label, source, stage, value }) => ({ label, source, stage: stage as AttackStage, value })),
    hp: lines.filter((line) => line.stat === "hp").map(({ label, source, stage, value }) => ({ label, source, stage: stage as HpStage, value })),
  };
}

function parseNumber(text: string): number | null {
  const cleaned = text.trim().replace(/[\s,%+]/g, "");
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}
