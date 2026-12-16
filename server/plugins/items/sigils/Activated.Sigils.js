"use strict";

/**
 * The activated sigils of Deadman: Annihilation (Wiki: Sigil of Specialised Strikes / the Porcupine / Finality; docs/deadman-sigils.md).
 * An attuned one has Activate (and Check) on the item:
 * - Specialised Strikes: 12 seconds, the next special attack costs 10 less (only one costing more than 10); then a 10 second cooldown.
 * - Porcupine: 25 seconds, 4 damage back to the attacker of every hit taken (the Wiki's 81+ worlds; 2 on lower ones); then a 1 minute cooldown.
 * - Finality: 12 seconds, the next special attack is guaranteed to hit; then a 10 second cooldown.
 * Timing is wall-clock; the effect ends when it is used up or after its time, the cooldown starts then.
 */
const SIGILS = {
  "Sigil of Specialised Strikes": { seconds: 12, cooldown: 10, key: "specialised" },
  "Sigil of the Porcupine": { seconds: 25, cooldown: 60, key: "porcupine" },
  "Sigil of Finality": { seconds: 12, cooldown: 10, key: "finality" },
};
const RECOIL = 4;
const CHEAPER = 10;
/** player -> { key: { until, ready } } (ms). */
const state = new WeakMap();

function slot(player, key) {
  if (!state.has(player)) state.set(player, {});
  const all = state.get(player);
  return (all[key] ??= { until: 0, ready: 0 });
}
const active = (player, key, now = Date.now()) => slot(player, key).until > now;
/** Used up: the effect ends and the cooldown starts now. */
function end(player, key, now = Date.now()) {
  const s = slot(player, key);
  s.until = 0;
  s.ready = now + Object.values(SIGILS).find((rule) => rule.key === key).cooldown * 1000;
}

module.exports = function attach(api) {
  const core = api.core;
  const { attunedSigils } = require("./Common.Sigils");
  const worn = (player, name) => attunedSigils(player, core).some((entry) => entry.name === name);
  const itemName = (itemId) => core.CacheDefinitions.getItem(itemId).name;

  function activate({ player, itemId }) {
    const name = itemName(itemId);
    const rule = SIGILS[name];
    const s = slot(player, rule.key);
    const now = Date.now();
    if (s.until > now) { player.sendMessage("The sigil is already active."); return true; }
    if (s.ready > now) { player.sendMessage(`The sigil is on cooldown for ${Math.ceil((s.ready - now) / 1000)} more seconds.`); return true; }
    s.until = now + rule.seconds * 1000;
    s.ready = s.until + rule.cooldown * 1000; // unused, the cooldown follows the time
    player.sendMessage(`You activate the ${name}. It lasts ${rule.seconds} seconds.`);
    return true;
  }
  function check({ player, itemId }) {
    const name = itemName(itemId);
    const s = slot(player, SIGILS[name].key);
    const now = Date.now();
    player.sendMessage(s.until > now ? `The ${name} is active for ${Math.ceil((s.until - now) / 1000)} more seconds.`
      : s.ready > now ? `The ${name} is on cooldown for ${Math.ceil((s.ready - now) / 1000)} more seconds.` : `The ${name} is ready.`);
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

  // The next special attack lands; the roll that uses it consumes it.
  api.onCombatHitRoll((roll) => {
    const player = roll.attacker;
    if (!player?.isPlayer?.() || !player.isSpecialActivated?.() || !worn(player, "Sigil of Finality") || !active(player, "finality")) return;
    roll.forceAccurate = true;
    end(player, "finality");
  });

  // Porcupine: 4 back at the attacker of each hit taken that lands.
  api.onCombatHitDamage((event) => {
    const target = event.target;
    if (!target?.isPlayer?.() || !event.attacker || event.damage.getDamage() <= 0 || !worn(target, "Sigil of the Porcupine") || !active(target, "porcupine")) return;
    if (!core.CombatFactory.canReceiveRecoil(event.attacker)) return;
    event.attacker.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(RECOIL, core.HitMask.RED).markReflected().setOrigin("recoil")]);
  });
};
Object.assign(module.exports, { SIGILS, state });
