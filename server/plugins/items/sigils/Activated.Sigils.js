"use strict";

/**
 * The activated sigils of Deadman: Annihilation (Wiki: Sigil of Specialised Strikes / the Porcupine / Finality; docs/deadman-sigils.md).
 * An attuned one has Activate (and Check) on the item:
 * - Specialised Strikes: 12 seconds, the next special attack costs 10 less (only one costing more than 10); then a 10 second cooldown.
 * - Porcupine: 25 seconds, 2 or 4 damage back to the attacker of every hit taken (`recoilOf`); then a 1 minute cooldown.
 * - Finality: 12 seconds, the next special attack is guaranteed to hit; then a 10 second cooldown.
 * Timing is in game ticks (`World.getProcessCycle`, 0.6 s each: 12 s = 20, 25 s = 42, 10 s = 17, 60 s = 100); the effect ends when it is used up or after its time, the cooldown starts then.
 */
const SIGILS = {
  "Sigil of Specialised Strikes": { seconds: 12, cooldown: 10, key: "specialised" },
  "Sigil of the Porcupine": { seconds: 25, cooldown: 60, key: "porcupine" },
  "Sigil of Finality": { seconds: 12, cooldown: 10, key: "finality" },
};
const TICK_SECONDS = 0.6;
const ticks = (seconds) => Math.round(seconds / TICK_SECONDS);
const seconds = (count) => Math.ceil(count * TICK_SECONDS);
let clock = () => 0;
const CHEAPER = 10;
/** username -> { key: { until, ready } } (game ticks): a relog keeps the cooldown.
 * ponytail: in memory, a server restart forgets it; persist on the player if that matters. */
const state = new Map();

function slot(player, key) {
  const name = player.getUsername();
  if (!state.has(name)) state.set(name, {});
  const all = state.get(name);
  return (all[key] ??= { until: 0, ready: 0 });
}
const active = (player, key, now = clock()) => slot(player, key).until > now;
/** Wiki (Sigil of the Porcupine, Annihilation): 2 on the 3-60 and 61-80 worlds, 4 on the 81-95 and 96+ ones. We have one world for
 * every level, so the wearer's own combat level decides (ours). */
const recoilOf = (player) => (player.getSkillManager().getCombatLevel() <= 80 ? 2 : 4);
/** Used up: the effect ends and the cooldown starts now. */
function end(player, key, now = clock()) {
  const s = slot(player, key);
  s.until = 0;
  s.ready = now + ticks(Object.values(SIGILS).find((rule) => rule.key === key).cooldown);
}

module.exports = function attach(api) {
  const core = api.core;
  clock = () => core.World.getProcessCycle();
  const { attunedSigils } = require("./Common.Sigils");
  // These three "must be carried in the inventory to be used" (Wiki), unlike the passive sigils.
  const worn = (player, name) => attunedSigils(player, core).some((entry) => entry.name === name && player.getInventory().contains(entry.attuned));
  const itemName = (itemId) => core.CacheDefinitions.getItem(itemId).name;

  function activate({ player, itemId }) {
    const name = itemName(itemId);
    const rule = SIGILS[name];
    const s = slot(player, rule.key);
    const now = clock();
    if (s.until > now) { player.sendMessage("The sigil is already active."); return true; }
    if (s.ready > now) { player.sendMessage(`The sigil is on cooldown for ${seconds(s.ready - now)} more seconds.`); return true; }
    s.until = now + ticks(rule.seconds);
    s.ready = s.until + ticks(rule.cooldown); // unused, the cooldown follows the time
    player.sendMessage(`You activate the ${name}. It lasts ${rule.seconds} seconds.`);
    return true;
  }
  function check({ player, itemId }) {
    const name = itemName(itemId);
    const s = slot(player, SIGILS[name].key);
    const now = clock();
    player.sendMessage(s.until > now ? `The ${name} is active for ${seconds(s.until - now)} more seconds.`
      : s.ready > now ? `The ${name} is on cooldown for ${seconds(s.ready - now)} more seconds.` : `The ${name} is ready.`);
    return true;
  }
  const attunedNames = new Set(Object.keys(SIGILS));
  for (const entry of require("./Common.Sigils").DATA.sigils) {
    if (attunedNames.has(entry.name)) api.onItemAction(core.CacheDefinitions.getItem(entry.attuned).name, { Activate: activate, Check: check });
  }

  // The next special costs 10 less; a drain consumes it.
  api.onCustomEvent("combat-special:cost", (request) => {
    const player = request.player;
    if (!player?.isPlayer?.() || request.cost <= CHEAPER || !worn(player, "Sigil of Specialised Strikes") || !active(player, "specialised")) return;
    request.cost -= CHEAPER;
    if (request.phase === "drain") end(player, "specialised");
  });

  // The next special attack lands, every hit of it; the swing that used it consumes it.
  const swinging = new WeakSet();
  api.onCombatHitRoll((roll) => {
    const player = roll.attacker;
    if (!player?.isPlayer?.() || !player.isSpecialActivated?.() || !worn(player, "Sigil of Finality") || !active(player, "finality")) return;
    roll.forceAccurate = true;
    swinging.add(player);
  });
  // Claws and the like roll until one lands, past `onCombatHitRoll`: force the first of those rolls.
  api.onCustomEvent("combat:first-successful-accuracy", ({ attacker, accuracyRolls }) => {
    if (!attacker?.isPlayer?.() || !accuracyRolls?.[0] || !worn(attacker, "Sigil of Finality") || !active(attacker, "finality")) return;
    accuracyRolls[0].forceAccurate = true;
    swinging.add(attacker);
  });
  api.onCustomEvent("combat:attack-finished", ({ attacker }) => {
    if (swinging.delete(attacker)) end(attacker, "finality");
  });

  // Porcupine: 2 or 4 back at the attacker for each hit taken, as it lands (after prayers; claws too).
  api.onCombatHitResolved(({ attacker, target, hit }) => {
    if (!target?.isPlayer?.() || !attacker || !worn(target, "Sigil of the Porcupine") || !active(target, "porcupine")) return;
    const landed = (hit?.getHits?.() ?? []).filter((part) => part.getDamage() > 0).length;
    if (!landed || !core.CombatFactory.canReceiveRecoil(attacker)) return;
    const recoil = recoilOf(target);
    attacker.getCombat().getHitQueue().addPendingDamage(Array.from({ length: landed }, () =>
      new core.HitDamage(recoil, core.HitMask.RED).markReflected().setOrigin("recoil").setSource(target)));
  });
};
Object.assign(module.exports, { SIGILS, state });
