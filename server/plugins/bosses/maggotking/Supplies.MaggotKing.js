"use strict";

// The Maggot King's two untradeable drops: the Dull ancient medal (Polish) and the Stymphike tartare.
// Live: the recorded kills (two polishes, six tartare eats, game revision 243); Wiki: Dull ancient medal,
// Stymphike tartare. The tartare itself is an entry of items/data/food.json (heal 26, eat delay 1, attack delay 4).
const Common = require("./Common.MaggotKing");
const Instance = require("./Instance.MaggotKing");

// varp N holds the map_clock tick the effect started on; the varbit counts the steps left (live, both polishes).
const PRAYER_START_VARP = 5606;
const PRAYER_STEPS_VARBIT = 15438;
const MAGIC_START_VARP = 5605;
const MAGIC_STEPS_VARBIT = 15437;
// Prayer: +8 every 6 ticks, 20 times (live: 20 -> 0 over 120 ticks; Wiki: "8 Prayer points every 6 ticks for 120 ticks").
const PRAYER_STEPS = 20;
const PRAYER_PERIOD = 6;
const PRAYER_RESTORE = 8;
// Boost: the varbit counts 16 steps of 25 ticks (400 ticks); live re-applied the boost 100 ticks in (117 -> 118).
const BOOST_STEPS = 16;
const BOOST_PERIOD = 25;
const BOOST_REAPPLY = 100;
// Live polishes: one prayer-only, one with the boost; Wiki: the boost is a 3/7 chance.
const BOOST_ODDS = [3, 7];
// Fitted to the one boosted polish at level 99 (118/118/118/112/109 = +19/+19/+19/+13/+10): 3 + a rounded share of
// the base level. An estimate: the Wiki gives only the maxima (+20 melee, +14 ranged, +11 magic).
const BOOSTS = [["ATTACK", 0.16], ["STRENGTH", 0.16], ["DEFENCE", 0.16], ["RANGED", 0.10], ["MAGIC", 0.07]];
const BOOST_FLAT = 3;
const BOOST_DAMAGE = 1;

const MESSAGES = Object.freeze({
  prayerOnly: "@mes_hl_pur@The medal releases a trace of ancient magic as it falls apart.",
  boosted: "The medal quivers with magic and breaks apart!",
  prayerEnd: "Your prayer restoration blessing dissipates.",
  // Wiki (Dull ancient medal): the end of the combat boost.
  boostEnd: "You feel the power start to diffuse.",
  // Wiki: "The medal falls apart as you polish it." outside Vampyrium, with no effect.
  outside: "The medal falls apart as you polish it.",
  // Wiki (Stymphike tartare): eaten outside Vampyrium.
  rotten: "On closer inspection, it looks like that meat is rotten.",
});

// Vampyrium's own map: the main island and its forest and bridge instances, as the 117HD plugin's "VAMPYRIUM" sky area
// lists them (minX, minY, maxX, maxY, minPlane, maxPlane); the lair itself is an instance (a session). The castle's rooms
// are the quest's own areas (TheBloodMoonRises.Quest.js answers for those).
const MAP = Object.freeze([
  [2368, 7680, 2815, 8063, 0, 3],
  [2944, 7808, 2975, 7839, 0, 3],
  [2944, 7840, 2983, 7871, 0, 3],
  [2976, 7808, 3007, 7839, 0, 3],
  [2816, 7616, 2879, 7679, 0, 3],
  [2880, 7808, 2943, 7871, 0, 3],
  [2880, 7872, 3071, 7935, 0, 3],
  [2880, 7552, 3071, 7807, 0, 3],
]);

let api = null;
let core = null;
/** player -> the running effect; a second polish replaces it. */
const effects = new WeakMap();
/** Players in Vampyrium with a tartare in the pack, as of their last tick. */
const carrying = new WeakSet();

function inVampyrium(player) {
  if (Instance.sessionOf(player)) return true;
  const request = { player, area: "vampyrium", inside: false };
  api.emitCustomEvent("food:area", request);
  return request.inside === true;
}

/** The lair and Vampyrium's whole map count as Vampyrium. With a `location` it is asked of that place, not the player's. */
function markInside(request) {
  const player = request.player;
  if (!request.location && Instance.sessionOf(player)) {
    request.inside = true;
    return;
  }
  const at = request.location ?? player.getLocation?.();
  if (!at) return;
  const [x, y, z] = [at.getX(), at.getY(), at.getZ()];
  if (MAP.some(([minX, minY, maxX, maxY, minZ, maxZ]) => x >= minX && x <= maxX && y >= minY && y <= maxY && z >= minZ && z <= maxZ)) {
    request.inside = true;
  }
}

/** The area says what the tartare eaten outside Vampyrium does: it is refused with the rot message. */
function answerArea(request) {
  if (request?.area !== "vampyrium" || !request.player || request.inside === true) return;
  if (request.itemId === core.ItemIdentifiers.STYMPHIKE_TARTARE) request.message = MESSAGES.rotten;
  markInside(request);
}

/** "food:refused": the tartare refused outside Vampyrium rots (every one in the pack), as on leaving it. */
function rotOutside({ player, itemId }) {
  if (itemId === core.ItemIdentifiers.STYMPHIKE_TARTARE) rotAll(player);
}

/**
 * Wiki: "When leaving Vampyrium with the item present in the inventory, it will turn into rotten stymphike tartare".
 * Only leaving does it: one taken from a bank elsewhere keeps until it is eaten.
 */
function watchTartare({ player }) {
  if (!player.getInventory().contains(core.ItemIdentifiers.STYMPHIKE_TARTARE)) {
    carrying.delete(player);
  } else if (inVampyrium(player)) {
    carrying.add(player);
  } else if (carrying.delete(player)) {
    rotAll(player);
  }
}

function rotAll(player) {
  const { ItemIdentifiers } = core;
  const inventory = player.getInventory();
  const items = inventory.getItems();
  for (let slot = 0; slot < items.length; slot++) {
    const item = items[slot];
    if (item?.getId?.() === ItemIdentifiers.STYMPHIKE_TARTARE) {
      inventory.setItem(slot, new core.Item(ItemIdentifiers.ROTTEN_STYMPHIKE_TARTARE, item.getAmount(), item.getMeta?.()));
    }
  }
  inventory.refreshItems();
}

function boostAmount(player, skill, share) {
  return BOOST_FLAT + Math.round(player.getSkillManager().getMaxLevel(skill) * share);
}

/**
 * Raises each combat skill by its boost, never past base + boost (a boosted level is only topped up), and
 * records what it actually added: leaving Vampyrium takes back the medal's share alone.
 */
function applyBoost(player, effect) {
  const skills = player.getSkillManager();
  for (const [name, share] of BOOSTS) {
    const skill = core.Skill[name];
    const boost = boostAmount(player, skill, share);
    const cap = skills.getMaxLevel(skill) + boost;
    const before = skills.getCurrentLevel(skill);
    if (before >= cap) continue;
    skills.increaseCurrentLevel(skill, boost, cap);
    effect.granted[name] = (effect.granted[name] ?? 0) + (skills.getCurrentLevel(skill) - before);
  }
}

/** What the medal gave goes; a level something else holds up (a dose drunk since) is left alone. */
function dropBoost(player, effect) {
  const skills = player.getSkillManager();
  for (const [name] of BOOSTS) {
    const granted = effect.granted[name] ?? 0;
    if (granted <= 0) continue;
    const skill = core.Skill[name];
    const base = skills.getMaxLevel(skill);
    const current = skills.getCurrentLevel(skill);
    if (current > base) skills.setCurrentLevel(skill, Math.max(base, current - granted), true);
  }
}

/**
 * A death restores the combat levels to base, taking the medal's boost with it, so what the medal recorded as granted is
 * stale: the effect itself carries over the death in Vampyrium (Wiki), and its next reapply records fresh amounts.
 */
function afterDeath(player) {
  const effect = effects.get(player);
  if (effect) effect.granted = {};
}

function clearEffect(player, effect) {
  const sender = player.getPacketSender();
  if (effect.prayer) {
    sender.sendConfig(PRAYER_START_VARP, 0);
    sender.sendVarbit(PRAYER_STEPS_VARBIT, 0);
  }
  if (effect.boost) {
    sender.sendConfig(MAGIC_START_VARP, 0);
    sender.sendVarbit(MAGIC_STEPS_VARBIT, 0);
  }
  effect.prayer = effect.boost = false;
}

/** One tick of an effect: the prayer and boost steps fall on their own periods from the polish. */
function step(player, effect) {
  const sender = player.getPacketSender();
  const skills = player.getSkillManager();
  effect.elapsed++;
  if (effect.prayer && effect.elapsed % PRAYER_PERIOD === 0) {
    const left = PRAYER_STEPS - effect.elapsed / PRAYER_PERIOD;
    skills.increaseCurrentLevel(core.Skill.PRAYER, PRAYER_RESTORE, skills.getMaxLevel(core.Skill.PRAYER));
    sender.sendVarbit(PRAYER_STEPS_VARBIT, left);
    if (left <= 0) {
      sender.sendConfig(PRAYER_START_VARP, 0);
      effect.prayer = false;
      player.sendMessage(MESSAGES.prayerEnd);
    }
  }
  if (effect.boost && effect.elapsed % BOOST_PERIOD === 0) {
    const left = BOOST_STEPS - effect.elapsed / BOOST_PERIOD;
    sender.sendVarbit(MAGIC_STEPS_VARBIT, left);
    if (left <= 0) {
      sender.sendConfig(MAGIC_START_VARP, 0);
      effect.boost = false;
      player.sendMessage(MESSAGES.boostEnd);
    } else if (effect.elapsed % BOOST_REAPPLY === 0) {
      applyBoost(player, effect);
    }
  }
}

function run(player, effect) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, player, false);
    }
    execute() {
      if (effects.get(player) !== effect || !player.isRegistered()) return this.stop();
      // Both effects end the moment the player leaves Vampyrium (Wiki), the boost with what it gave.
      if (!inVampyrium(player)) {
        clearEffect(player, effect);
        dropBoost(player, effect);
        effects.delete(player);
        return this.stop();
      }
      step(player, effect);
      if (!effect.prayer && !effect.boost) {
        effects.delete(player);
        this.stop();
      }
    }
  })());
}

/** Polish: the medal is used up; in Vampyrium it restores Prayer, and 3 times in 7 boosts combat as well. */
function polish({ player, item, itemId, slot }) {
  const { ItemIdentifiers } = core;
  const inventory = player.getInventory();
  if (itemId !== ItemIdentifiers.DULL_ANCIENT_MEDAL || inventory.getItems()[slot] !== item) return false;
  if (player.busy()) return true;
  inventory.deleteAtSlot(slot, 1);
  if (!inVampyrium(player)) {
    player.sendMessage(MESSAGES.outside);
    return true;
  }
  const boosted = Math.floor(Math.random() * BOOST_ODDS[1]) < BOOST_ODDS[0];
  const previous = effects.get(player);
  if (previous) clearEffect(player, previous);
  const effect = { elapsed: 0, prayer: true, boost: boosted, granted: {} };
  effects.set(player, effect);
  const sender = player.getPacketSender();
  const clock = core.World.getProcessCycle();
  sender.sendConfig(PRAYER_START_VARP, clock);
  sender.sendVarbit(PRAYER_STEPS_VARBIT, PRAYER_STEPS);
  if (boosted) {
    sender.sendConfig(MAGIC_START_VARP, clock);
    sender.sendVarbit(MAGIC_STEPS_VARBIT, BOOST_STEPS);
    player.sendMessage(MESSAGES.boosted);
    player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(BOOST_DAMAGE, core.HitMask.RED)]);
    applyBoost(player, effect);
  } else {
    player.sendMessage(MESSAGES.prayerOnly);
  }
  run(player, effect);
  return true;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.onItemAction("Dull ancient medal", { Polish: polish });
  api.onCustomEvent("food:area", answerArea);
  api.onCustomEvent("potions:area", answerArea);
  api.onCustomEvent("food:refused", rotOutside);
  api.onPlayerProcess(watchTartare);
}

module.exports = {
  attach,
  inVampyrium,
  afterDeath,
  MESSAGES,
  MAP,
  _test: { effects, PRAYER_START_VARP, PRAYER_STEPS_VARBIT, MAGIC_START_VARP, MAGIC_STEPS_VARBIT, BOOSTS, BOOST_FLAT, boostAmount },
};
