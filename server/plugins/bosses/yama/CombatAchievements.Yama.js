/**
 * Yama's Combat Achievements (plugins/achievements/combatachievements/), task names and wording from the cache, what
 * counts for each from the Wiki's pages (docs/yama.md). The fight's units report here as it goes; the record closes as
 * Yama falls, and the tasks are given after the kill's messages (captured: rsprox 3285). A solo fight: "anybody" is the
 * challenger. Yama Adept and Veteran are kill counts, and finish by themselves.
 * - Yama Speed-Trialist, -Chaser and -Runner: the average of the last four kills, saved with the player. An escape or
 *   a death is no kill and leaves them as they are.
 * - Shadow dancer and Fire fighter: nothing of that element got through (a hit the right prayer let a share of through
 *   doesn't count). Shadow dancer also: never more than a tile from a Shadow Crash's centre. Fire fighter also: void
 *   flares killed by special attacks, one at least, and by nothing else (an explosion is allowed).
 * - Back so soon?: no attack on the Judge stopped by its prayers, and at most one instance of damage each exile.
 * - Contract Choreographer: those three, and no other hit that could have been kept off (`source`, Hits.Yama).
 * - No toppings, no drinks, thanks: no potion, and Hitpoints from nothing but plain pizza, from the Challenge on.
 * - Contractually Unbound: one of the six contracts that change the fight for more than an acquisition.
 */
const Common = require("./Common.Yama");
const Domain = require("./Domain.Yama");

/** How long the last kills took, in ticks, oldest first: at most RECENT_KILLS of them. */
const RECENT_TICKS_ATTRIBUTE = "yama:recent-ticks";
const RECENT_KILLS = 4;
/** The average to beat, in seconds. */
const SPEED_TASKS = [["Yama Speed-Trialist", 218], ["Yama Speed-Chaser", 180], ["Yama Speed-Runner", 154]];
const TICKS_PER_MINUTE = 100;
const SECONDS_PER_MINUTE = 60;
/** How far from a Shadow Crash's centre the challenger may be. */
const CRASH_REACH = 1;
const PLAIN_PIZZA = /^(1\/2 )?plain pizza$/i;
const ACQUISITION = "acquisition";

/** What has happened in a fight that a task forbids. */
function newRecord() {
  return {
    /** The sources ("fire", "shadow", "melee", "flare") of the hits the challenger could have kept off. */
    hitBy: new Set(),
    strayed: false,
    /** Whether a void flare has been killed by a special attack, and whether one has by anything else. */
    flareFelled: false,
    flareKilled: false,
    /** Void flares that have just fallen, until the special attack that felled one says so. */
    fallen: new Set(),
    /** The cycle of the challenger's last special attack. */
    specialCycle: -1,
    judgeFailed: false,
    /** While they are with the Judge: { hits, poison }, its instances of damage and the poison splats counted so far. */
    exile: null,
    fed: false,
    /** While they eat: whether it is plain pizza. */
    eating: null,
    /** Hitpoints just gained that nothing has explained yet: { amount, regen }. */
    gained: null,
  };
}

/** The record of the fight a player is in, while it still counts. */
function recordOf(player) {
  const fight = Domain.sessionOf(player)?.fight;
  return fight && !fight.over && !fight.stopped ? fight.record : null;
}

const poisonSplats = (player) => player.getCombat().getHitQueue().getPoisonSplatCount();

// ------------------------------------------------------------------ the fight's reports

/** Yama's damage as it lands. `source`: what it was, when the challenger could have kept it off (Hits.Yama). */
function hurt(fight, amount, source) {
  const { record } = fight;
  if (!record || fight.over || amount <= 0) return;
  if (source) record.hitBy.add(source);
  if (record.exile) exileHits(record, 1);
}

function exileHits(record, hits) {
  record.exile.hits += hits;
  if (record.exile.hits > 1) record.judgeFailed = true;
}

/** Every tick, and as Yama falls: what the last tick left open. */
function settle(fight) {
  const { record, player } = fight;
  if (!record || fight.over) return;
  if (record.fallen.size > 0) {
    record.flareKilled = true;
    record.fallen.clear();
  }
  settleGain(record);
  if (!record.exile) return;
  // Poison counts as an instance of damage too (captured: 4 exiles whose first damage was a poison splat).
  const splats = poisonSplats(player);
  if (splats === record.exile.poison) return;
  exileHits(record, splats - record.exile.poison);
  record.exile.poison = splats;
  player.getPacketSender().sendVarbit(Common.data.transition.damageVarbit, 1);
}

/** The challenger lands at the Judge's. */
function exiled({ record, player }) {
  if (record) record.exile = { hits: 0, poison: poisonSplats(player) };
}

function returned({ record }) {
  if (record) record.exile = null;
}

/** The Judge's prayers stop an attack. */
function wrongStyle({ record }) {
  if (record) record.judgeFailed = true;
}

/** A Shadow Crash's shadows appear around `centre`, with the challenger on `tile`. */
function crashed(fight, centre, tile) {
  if (!fight.record || fight.over) return;
  if (Math.max(Math.abs(tile[0] - centre[0]), Math.abs(tile[1] - centre[1])) > CRASH_REACH) fight.record.strayed = true;
}

// ------------------------------------------------------------------ void flares

function flareFight(npc) {
  const fight = npc?.__yamaFlare ? npc.__yamaSession?.fight : null;
  return fight?.record && !fight.over ? fight : null;
}

/** One that has already gone off, and lies there a tick or two more, counts for nothing. */
function onFlareFall({ npc }) {
  const fight = flareFight(npc);
  if (fight?.flares.some((flare) => flare.npc === npc && !flare.exploded)) fight.record.fallen.add(npc);
}

function onSpecial({ player }) {
  const record = recordOf(player);
  if (record) record.specialCycle = Common.core.World.getProcessCycle();
}

/**
 * A special attack on a flare: if one of its hits is what fells it, the flare died as it should. The armed special
 * alone isn't enough: a spell cast by hand goes first and leaves it unspent, so it has to have been performed.
 */
function onFlareAttack({ player, target, hit }) {
  const fight = flareFight(target);
  if (!fight || !player.isSpecialActivated() || fight.record.specialCycle !== Common.core.World.getProcessCycle()) return;
  for (const part of hit.getHits()) {
    part.onApplied((taken) => {
      if (taken > 0 && target.getHitpoints() <= 0 && fight.record.fallen.delete(target)) fight.record.flareFelled = true;
    });
  }
}

// ------------------------------------------------------------------ food and drink

/** A potion is one of the potions' doses, a hunter's mix too; a beer or a tea is a drink (`beverage`), and only heals. */
function onDose({ player, beverage }) {
  const record = recordOf(player);
  if (record && !beverage) record.fed = true;
}

function onEating({ player, itemId }) {
  const record = recordOf(player);
  if (record) record.eating = { pizza: PLAIN_PIZZA.test(Common.core.ItemDefinition.forId(itemId)?.getName?.() ?? "") };
}

function onEaten({ player }) {
  const record = recordOf(player);
  if (record) record.eating = null;
}

/** Every way of gaining Hitpoints ends in the level going up: food, special attacks, spells, prayers, jewellery. */
function onLevelChanged({ player, skill, previous, current }) {
  if (skill !== Common.core.Skill.HITPOINTS || current <= previous) return;
  const record = recordOf(player);
  if (!record) return;
  if (record.eating) {
    record.fed ||= !record.eating.pizza;
    return;
  }
  settleGain(record);
  record.gained = { amount: current - previous, regen: null };
}

/**
 * Hitpoints coming back by themselves are nobody healing: right after them their next countdown starts, which asks what
 * it will give ("stats:hitpoints-regen"). The answer is read later, once every listener has given it.
 */
function onRegen(event) {
  const gained = recordOf(event.player)?.gained;
  if (gained) gained.regen ??= event;
}

/** A Hitpoints level gained raises the current one with it. */
function onLevelUp({ player, skill }) {
  const record = recordOf(player);
  if (record && skill === Common.core.Skill.HITPOINTS) record.gained = null;
}

function settleGain(record) {
  const { gained } = record;
  if (!gained) return;
  record.gained = null;
  if (!gained.regen || gained.amount > gained.regen.amount) record.fed = true;
}

// ------------------------------------------------------------------ the kill

function recentTicks(player) {
  const stored = player.getAttribute(RECENT_TICKS_ATTRIBUTE);
  return Array.isArray(stored) ? stored.map(Number).filter((ticks) => ticks > 0) : [];
}

/** Whether these kills average under `seconds`, in whole numbers. */
function averageUnder(recent, seconds) {
  const total = recent.reduce((sum, ticks) => sum + ticks, 0);
  return total * SECONDS_PER_MINUTE < seconds * recent.length * TICKS_PER_MINUTE;
}

/** The tasks this kill finishes, given to the challenger by their id, as live does. `ticks`: how long it took. */
function award(fight, ticks) {
  const { player, record, contract } = fight;
  const recent = [...recentTicks(player), ticks].slice(-RECENT_KILLS);
  player.setAttribute(RECENT_TICKS_ATTRIBUTE, recent);
  const shadow = !record.hitBy.has("shadow") && !record.strayed;
  const fire = !record.hitBy.has("fire") && record.flareFelled && !record.flareKilled;
  const judge = !record.judgeFailed;
  const finished = [
    ...SPEED_TASKS.map(([task, seconds]) => [task, recent.length === RECENT_KILLS && averageUnder(recent, seconds)]),
    ["No toppings, no drinks, thanks", !record.fed],
    ["Shadow dancer", shadow],
    ["Fire fighter", fire],
    ["Back so soon?", judge],
    ["Contract Choreographer", shadow && fire && judge && record.hitBy.size === 0],
    ["Contractually Unbound", Boolean(contract) && Common.data.contracts.list[contract.key].kind !== ACQUISITION],
  ];
  for (const [task, done] of finished) {
    if (done) Common.api.emitCustomEvent("combat-achievements:complete", { player, task });
  }
}

function attachCombatAchievements(api) {
  api.persistAttribute(RECENT_TICKS_ATTRIBUTE, []);
  api.onNpcBeforeDeath(onFlareFall);
  api.onCustomEvent("combat-special:performed", onSpecial);
  api.onPlayerDealtDamage(onFlareAttack);
  api.onCustomEvent("potions:dose", onDose);
  api.onCustomEvent("food:eating", onEating);
  api.onCustomEvent("food:eaten", onEaten);
  api.onCustomEvent("skills:current-level-changed", onLevelChanged);
  api.onCustomEvent("stats:hitpoints-regen", onRegen);
  api.onPlayerLevelUp(onLevelUp);
}

module.exports = { attachCombatAchievements, newRecord, hurt, settle, exiled, returned, wrongStyle, crashed, award, RECENT_TICKS_ATTRIBUTE };
