"use strict";

/**
 * Monster drops (SIGILS.md). A kill of an NPC in the open world rolls twice: whether a sigil drops, 1 in
 * 100,000 / its hitpoints (hitpoints held between 5 and 1,000, so never worse than 1/20,000 or better than 1/100),
 * then which one, weighted by the inverse of its price (a 750K sigil is 20 times a 15M one). The world's
 * `Sigils:dropRateMultiplier` multiplies the first chance. Every sigil drop is announced to the world.
 * Raids, minigames and events don't drop them: an NPC a minigame or event plugin spawned is left out (the world's
 * own spawns and every other plugin's NPCs, the Wilderness bosses included, count).
 */
const fs = require("node:fs");
const path = require("node:path");
const Common = require("./Common.Sigils");

const BASE_DENOMINATOR = 100000;
const MIN_HITPOINTS = 5;
const MAX_HITPOINTS = 1000;
const MULTIPLIER_CONFIG = "Sigils:dropRateMultiplier";
/** The plugin directories whose spawns are raids, minigames or events. */
const EXCLUDED_DIRECTORIES = ["minigames", "events"];

let api;
let core;
let excluded = null;

/** The spawn-lineage owners of those plugins: each file's base name and the `name` its plugin declares. */
function excludedOwners() {
  if (excluded) return excluded;
  excluded = new Set();
  for (const directory of EXCLUDED_DIRECTORIES) {
    const root = path.join(__dirname, "../..", directory);
    for (const file of fs.readdirSync(root, { recursive: true })) {
      if (!String(file).endsWith(".plugin.js")) continue;
      excluded.add(path.basename(file, ".plugin.js"));
      const declared = /^\s*name:\s*"([^"]+)"/m.exec(fs.readFileSync(path.join(root, file), "utf8"));
      if (declared) excluded.add(declared[1]);
    }
  }
  return excluded;
}

function eligible(npc) {
  const owner = npc?.getSpawnLineage?.()?.owner;
  return owner === undefined || !excludedOwners().has(owner);
}

/** The chance of a sigil from one kill of an NPC with this many hitpoints. */
function dropChance(hitpoints, multiplier = 1) {
  const held = Math.min(MAX_HITPOINTS, Math.max(MIN_HITPOINTS, hitpoints));
  return Math.min(1, (held / BASE_DENOMINATOR) * multiplier);
}

/** A sigil chosen by weight 1 / price, `roll` in [0, 1). */
function pickSigil(roll) {
  const weights = Common.DATA.sigils.map((sigil) => 1 / sigil.price);
  let remaining = roll * weights.reduce((total, weight) => total + weight, 0);
  for (let i = 0; i < weights.length; i++) {
    remaining -= weights[i];
    if (remaining < 0) return Common.DATA.sigils[i];
  }
  return Common.DATA.sigils.at(-1);
}

function multiplier() {
  const value = Number(api.getPluginConfig(MULTIPLIER_CONFIG, 1));
  return Number.isFinite(value) && value > 1 ? value : 1;
}

function addSigil(event) {
  const { player, npc, drops } = event;
  if (!player || !Array.isArray(drops) || !eligible(npc)) return;
  const hitpoints = Number(npc.getMaxHitpoints?.());
  if (!(hitpoints > 0) || Math.random() >= dropChance(hitpoints, multiplier())) return;
  const sigil = pickSigil(Math.random());
  drops.push({ itemId: sigil.unattuned, amount: 1 });
  core.World.sendMessage(`<col=ef1020>News: ${player.getDisplayName()} has found a ${sigil.name}!</col>`);
}

module.exports = function attachSigilDrops(api_) {
  api = api_;
  core = api.core;
  api.onCustomEvent("npc-drops:add", addSigil);
};
Object.assign(module.exports, { dropChance, pickSigil, eligible, MULTIPLIER_CONFIG });
