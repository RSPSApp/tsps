#!/usr/bin/env node
"use strict";

/**
 * Lists every clue step (every tier, beginner included) whose tile no league area names, so that
 * `league:area-at` answers "open" and a league player gets it whatever they have unlocked (the
 * Burthorpe Games Room emote step on a Varlamore-only Demonic Pacts character). Such a square is
 * either truly open (Tutorial Island, an instance) or an off-map square the area data has not
 * named yet (league-areas.json `squares`).
 *
 * Usage (after `yarn build`): node scripts/audit-league-clue-areas.cjs [leagueType=6] [--all]
 * --all also prints every step with its area. Exits 1 when an open step is not listed in
 * ALLOWED_OPEN below.
 */
const path = require("node:path");
process.chdir(path.join(__dirname, ".."));
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
CachePipeline.initialize();
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const Common = require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks");
const Regions = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");
const Catalogue = require("../plugins/treasuretrails/trails/Catalogue.TreasureTrails");
const BeginnerData = require("../plugins/treasuretrails/beginner/Data.BeginnerTreasureTrails");
const { TIERS } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");

const LEAGUE_AREAS = require("../plugins/modes/data/league-areas.json");
const CLUE_AREAS = require("../plugins/treasuretrails/trails/data/league-clue-areas.json");

/** Squares no area names on purpose, in every league (map square "x,y" -> why). */
const ALLOWED_OPEN = {
  "47,74": "the Abyssal Nexus, fairy ring DIP (Wiki leagueRegion General)",
};
/** Sailing-only squares: the clue rule refuses them to every league character. */
const SAILING = new Map(CLUE_AREAS.sailing.squares.map(([x, y, name]) => [`${x},${y}`, name]));

const args = process.argv.slice(2);
const type = Number(args.find(a => /^\d+$/.test(a)) ?? 6);
const all = args.includes("--all");
Common.init({ core, emitCustomEvent() {}, getPluginConfig: (_, d) => d });
// A league's override that opens a square (area null: Zanaris, Puro-Puro, the Abyss in Demonic Pacts).
for (const override of LEAGUE_AREAS.leagues[type]?.overrides ?? []) {
  if (override.area !== null) continue;
  const [minX, minY, maxX, maxY] = override.rect;
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) ALLOWED_OPEN[`${x},${y}`] ??= `league override: ${override._comment ?? "open"}`;
}

const rows = [];
function add(tier, step, what, location) {
  // A step with no tile (an elite "kill a ..." cryptic) reads as 0,0: it is open everywhere.
  if (!location || (location.x === 0 && location.y === 0)) return;
  const area = Regions.areaAt(type, location.x, location.y);
  rows.push({ tier, key: step.key, text: String(step.text ?? step.description ?? "").replace(/<br>/g, " ").slice(0, 90), family: step.family ?? "", what, ...location, square: `${location.x >> 6},${location.y >> 6}`,
    area: area == null ? null : Common.area(area).key });
}
for (const tier of TIERS) {
  if (tier.name === "beginner") continue;
  const catalogue = Catalogue.load(core, tier);
  for (const step of catalogue.steps) {
    add(tier.name, step, "target", step.location);
    if (step.stash) add(tier.name, step, "stash", step.stash.location);
  }
}
for (const step of BeginnerData.load(core).steps ?? []) {
  add("beginner", step, "target", step.location);
  if (step.stash) add("beginner", step, "stash", step.stash.location);
}

const never = rows.filter(r => SAILING.has(r.square));
const open = rows.filter(r => r.area == null && !SAILING.has(r.square));
if (all) for (const r of rows) console.log(`${r.tier}\t${r.family}\t${r.key}\t${r.what}\t${r.x},${r.y},${r.z}\t${r.square}\t${r.area ?? "OPEN"}`);
console.log(`league ${type}: ${rows.length} step tiles, ${never.length} never given (Sailing only), ${open.length} in squares no area names`);
const bySquare = new Map();
for (const r of open) bySquare.set(r.square, [...(bySquare.get(r.square) ?? []), r]);
let unexplained = 0;
for (const [square, list] of [...bySquare].sort()) {
  const why = ALLOWED_OPEN[square];
  if (!why) unexplained++;
  console.log(`\n${square}${why ? ` (open: ${why})` : ""}`);
  for (const r of list) console.log(`  ${r.tier}\t${r.family}\t${r.key}\t${r.what}\t${r.x},${r.y},${r.z}\t${r.text}`);
}
// Kill steps have no tile: the clue rule reads where their NPCs spawn (npc-spawns.json).
const NPC_SPAWNS = require("../data/definitions/npc-spawns.json");
console.log("\nkill steps (areas of their NPCs' world spawns; none = spawned only by content, open everywhere)");
for (const tier of TIERS) {
  if (tier.name === "beginner") continue;
  for (const step of Catalogue.load(core, tier).steps) {
    if (step.target !== "kill") continue;
    const ids = new Set(step.npcIds);
    const areas = new Set(NPC_SPAWNS.filter(e => ids.has(e.id ?? core.NpcIdentifiers[e.key]))
      .map(e => Regions.areaAt(type, e.x, e.y)).map(id => (id == null ? "OPEN" : Common.area(id).key)));
    console.log(`  ${tier.name}\t${step.key}\t${[...areas].join(", ") || "none"}`);
  }
}
process.exit(unexplained ? 1 : 0);
