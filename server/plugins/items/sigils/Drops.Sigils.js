"use strict";

/**
 * Monster drops (docs/deadman-sigils.md; Deadman only, the plugin attaches nothing otherwise). A kill of an NPC in the open world rolls twice: whether a sigil drops, 1 in
 * 100,000 / its hitpoints (hitpoints held between 5 and 1,000, so never worse than 1/20,000 or better than 1/100),
 * then which one, weighted by the inverse of its price (a 750K sigil is 20 times a 15M one). The world's
 * `Sigils:dropRateMultiplier` multiplies the first chance. Every sigil drop is announced to the world.
 * A boss that rolls its own loot asks for the roll with "sigils:kill-drops" { player, npc, npcId, drops, hitpoints? }, once a kill, for the
 * top damager, before its "npc-drops:roll"; then "sigils:dropped" { drops } once the loot is settled announces a sigil still in it.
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

/**
 * Whether a kill can drop one. A minigame or event is told apart three ways, because not every one spawns through
 * the plugin API: the plugin that spawned the NPC (its lineage), the plugin whose area the NPC stands in, and the
 * one whose area the killer stands in (Pest Control, Nightmare Zone and Soul Wars create their NPCs themselves).
 */
function eligible(npc, player) {
  const owners = excludedOwners();
  return ![npc?.getSpawnLineage?.()?.owner, npc?.getArea?.()?.pluginName, player?.getArea?.()?.pluginName]
    .some((owner) => owner && owners.has(owner));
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

/** The sigil drops rolled and not yet announced: the drop object -> the sigil and who found it. */
const pending = new WeakMap();

function addSigil(event) {
  const { player, npc, drops } = event;
  if (!player || !Array.isArray(drops) || !eligible(npc, player)) return;
  roll(event, Number(npc.getMaxHitpoints?.()));
}

/** A boss's own loot: the body it is taken from may have no hitpoints of its own (a corpse), so the boss's are asked by its id. */
function addToOwnLoot(event) {
  const { player, npc, npcId, drops } = event;
  if (!player || !Array.isArray(drops) || !eligible(npc, player)) return;
  roll(event, Number(event.hitpoints ?? core.NpcDefinition.forId(npcId)?.getHitpoints?.()));
}

function roll({ player, drops }, hitpoints) {
  if (!(hitpoints > 0) || Math.random() >= dropChance(hitpoints, multiplier())) return;
  const sigil = pickSigil(Math.random());
  const drop = { itemId: sigil.unattuned, amount: 1, sigil: true };
  drops.push(drop);
  pending.set(drop, { player, sigil });
}

/** "npc-drops:generated": every editor of the drops has run (Yama's contract loot clears them), so announce only a sigil still dropping. */
function announce({ drops }) {
  if (!Array.isArray(drops)) return;
  for (const drop of drops) {
    const found = pending.get(drop);
    if (!found || !(drop.amount > 0)) continue;
    pending.delete(drop);
    core.World.sendMessage(`<col=ef1020>News: ${found.player.getDisplayName()} has found a ${found.sigil.name}!</col>`);
  }
}

module.exports = function attachSigilDrops(api_) {
  api = api_;
  core = api.core;
  api.onCustomEvent("npc-drops:add", addSigil);
  api.onCustomEvent("npc-drops:generated", announce);
  api.onCustomEvent("sigils:kill-drops", addToOwnLoot);
  api.onCustomEvent("sigils:dropped", announce);
};
Object.assign(module.exports, { dropChance, pickSigil, eligible, MULTIPLIER_CONFIG });
