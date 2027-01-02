const Common = require('./Common.Leviathan');
const { own } = require('./Fight.Leviathan');
const Records = require('./Records.Leviathan');
const { sendBossKillCount } = require('../../interface/BossKillCount.plugin');
const { QUEST_KILLS_ATTRIBUTE } = require('../../achievements/combatachievements/Kills.CombatAchievements');
const OrnamentKit = require('../ForgottenFour.OrnamentKit');
const MONSTER = Common.MONSTER;
const BOSS_NAME = 'Leviathan';
/** m:ss.cc, as the boss lines show a fight's time (0:34.20). */
function formatTicks(ticks) {
  const centis = Math.round(ticks * 60);
  const minutes = Math.floor(centis / 6000);
  const seconds = Math.floor((centis % 6000) / 100);
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(centis % 100).padStart(2, "0")}`;
}

/**
 * The fight `npc` was beaten in. A player who has left since its last hitpoint still has the kill, with its loot.
 * Desert Treasure II keeps its own kill: its count, its loot's place and what comes next are the quest's.
 */
function current(npc, player = null) {
  const f = own(npc);
  return f && !f.quest && f.boss === npc && f.over && f.session.fight === f &&
    npc.getHitpoints() === 0 && (!player || f.player === player) ? f : null;
}
function context(event) {
  const fight = current(event.npc, event.player);
  if (fight && event.context) event.context.perfectKill = fight.perfect;
}
/**
 * rsprox 227 (286 kills): the loot (and its spotanim 85) lands on 18 different tiles, wherever the
 * player stood, never on one fixed spot. Off the arena floor it falls back to the authored tile. The
 * island is gone once its player has left: the loot then lies where its boat returns to.
 */
function location(event) {
  const fight = current(event.npc, event.player);
  if (!fight) return;
  const outside = Common.location(Common.data.site.campReturn);
  if (fight.session.ended) {
    event.location = outside;
    event.area = null;
    return;
  }
  event.exit = outside;
  const at = fight.hazards.playerTile();
  event.location = fight.session.tile(fight.hazards.floor.has(`${at[0]},${at[1]}`) ? [...at, 0] : Common.data.arena.loot);
}
/** A normal kill, reported to Combat Achievements by event: an awakened kill, the same NPC's death, is not one of these. */
function countNormal(player) {
  const own = Common.normalKills(player) + 1;
  let announced = false;
  const announce = kills => { announced = true; sendBossKillCount(player, `Your Leviathan kill count is: <col=ff0000>${kills}</col>.`); };
  const request = { player, monster: MONSTER, count: own, announce };
  Common.api.emitCustomEvent('combat-achievements:kill', request);
  const kills = Number.isInteger(request.total) ? request.total : own;
  if (!announced) announce(kills);
  player.setAttribute(Common.KILLS_ATTRIBUTE, kills);
  player.getPacketSender().sendConfig(Common.ids.varps.kills, kills);
}
/** Its own count; the normal one stays put (rsprox 227/1751: normal 52, awakened 1, normal 53). */
function countAwakened(player) {
  const kills = Common.count(player, Common.AWAKENED_KILLS_ATTRIBUTE) + 1;
  sendBossKillCount(player, `Your Leviathan (Awakened) kill count is: <col=ff0000>${kills}</col>.`);
  player.setAttribute(Common.AWAKENED_KILLS_ATTRIBUTE, kills);
  player.setAttribute(Common.AWAKENED_APART_ATTRIBUTE, Common.count(player, Common.AWAKENED_APART_ATTRIBUTE) + 1);
  player.getPacketSender().sendConfig(Common.ids.varps.awakenedKills, kills);
}
function died({ npc, killer }) {
  const fight = current(npc, killer);
  if (!fight || fight.rewarded || killer !== fight.player) return;
  fight.rewarded = true;
  // rsprox 227 (286/286 kills): "Fight duration" runs from the spawn to this kill message, after the
  // six-tick death animation, not to the lethal hit.
  fight.finishedTicks = Math.max(1, Common.core.World.getProcessCycle() - fight.startCycle);
  const { player, session, awakened } = fight;
  if (awakened) countAwakened(player);
  else countNormal(player);
  const bestKey = awakened ? Common.AWAKENED_BEST_ATTRIBUTE : Common.BEST_ATTRIBUTE;
  const previous = Common.count(player, bestKey), ticks = fight.finishedTicks;
  if (!previous || ticks < previous) player.setAttribute(bestKey, ticks);
  if (!previous || ticks < previous) Common.api.emitCustomEvent('boss:personal-best', { player, boss: `${awakened ? 'Awakened ' : ''}${BOSS_NAME}`, ticks });
  Records.won(fight);
  // rsprox 227/00100.txt:78155 "Fight duration: <col=ff0000>0:34.20</col> (new personal best)", and :80961
  // "Fight duration: <col=ff0000>0:35.40</col>. Personal best: 0:34.20".
  player.sendMessage(!previous || ticks < previous
    ? `Fight duration: <col=ff0000>${formatTicks(ticks)}</col> (new personal best)`
    : `Fight duration: <col=ff0000>${formatTicks(ticks)}</col>. Personal best: ${formatTicks(previous)}`);
  const complete = task => Common.api.emitCustomEvent('combat-achievements:complete', { player, task });
  if (awakened) complete('Leviathan Sleeper');
  else {
    if (fight.unconventional.eligible && fight.unconventional.fired) complete('Unconventional');
    if (fight.perfect && ++session.perfectKills >= 5) complete('Perfect Leviathan');
    if (fight.stuns <= 1) complete('Serpentine Solo');
    if (!fight.onSlayerTask) for (const [name, seconds] of [['Trialist', 110], ['Chaser', 85], ['Runner', 70]])
      if (ticks * 0.6 < seconds) complete(`Leviathan Speed-${name}`);
  }
  if (session.ended) return;
  session.scheduleRespawn?.(fight);
  // The island rowboat becomes "Leave" (49214) at the kill, and the rubble crumbles a tick later.
  session.killed?.();
  Common.later(Common.data.rubbleCrumbleTicks, () => { if (!session.ended && session.fight === fight) fight.hazards.crumble(); });
}
/**
 * Before 27 December 2026 an awakened kill also went into Combat Achievements' count, and from there into this
 * plugin's at the next normal kill or login. This takes those kills out of both, once: AWAKENED_APART says how many
 * awakened kills are already out, so a kill counted since is never taken off, nor one taken off before.
 * Every awakened kill was in Combat Achievements' count. If that is behind this plugin's, staff have reset or lowered
 * it, and nobody can tell how many this plugin's holds: it stays, so that no real kill is lost.
 * Returns the count to use, or null when there was nothing to take out.
 */
function separateAwakened(player) {
  const awakened = Common.count(player, Common.AWAKENED_KILLS_ATTRIBUTE);
  const mixed = awakened - Common.count(player, Common.AWAKENED_APART_ATTRIBUTE);
  if (mixed <= 0) return null;
  const request = { player, monster: MONSTER, total: 0 };
  Common.api.emitCustomEvent('combat-achievements:count', request);
  const own = Common.count(player, Common.KILLS_ATTRIBUTE), total = Math.max(0, Math.trunc(Number(request.total) || 0));
  player.setAttribute(Common.AWAKENED_APART_ATTRIBUTE, awakened);
  if (total < own) return own;
  // The quest's kill, and the normal kill that set a normal best time, did happen.
  const quest = Math.max(0, Math.trunc(Number(player.getAttribute(QUEST_KILLS_ATTRIBUTE)?.[MONSTER]) || 0));
  const certain = quest + (Common.count(player, Common.BEST_ATTRIBUTE) > 0 ? 1 : 0);
  const kills = Math.min(total, Math.max(total - mixed, certain));
  player.setAttribute(Common.KILLS_ATTRIBUTE, kills);
  player.getPacketSender().sendConfig(Common.ids.varps.kills, kills); // a login of ours before this one sent the old count
  return kills;
}
/** Combat Achievements asks at login, before it checks any task; `exact` brings its own count down to a corrected one. */
function counts(request) {
  const separated = request.exact ? separateAwakened(request.player) : null;
  if (separated !== null) {
    request.counts[MONSTER] = separated;
    request.exact[MONSTER] = true;
    return;
  }
  const count = Common.count(request.player, Common.KILLS_ATTRIBUTE);
  if (count) request.counts[MONSTER] = Math.max(count, Number(request.counts[MONSTER]) || 0);
}
function best(request) {
  if (request.monster !== MONSTER) return;
  const own = Common.count(request.player, Common.BEST_ATTRIBUTE);
  if (own > 0) request.best = request.best > 0 ? Math.min(request.best, own) : own;
}
function login({ player }) {
  const kills = Common.normalKills(player);
  player.setAttribute(Common.KILLS_ATTRIBUTE, kills);
  player.getPacketSender().sendConfig(Common.ids.varps.kills, kills);
  player.getPacketSender().sendConfig(Common.ids.varps.awakenedKills, Common.count(player, Common.AWAKENED_KILLS_ATTRIBUTE));
}
/** Wiki, The Leviathan: the awakened kill rolls the tradeable unique table at 3/96, not 1/96. */
function dropChance({ npc, rules }) {
  const fight = own(npc);
  if (!fight?.awakened || fight.quest || !Array.isArray(rules)) return;
  rules.push({ pattern: /^tradeable_uniques$/, multiplier: 3 });
}
/** Wiki: the Ancient blood ornament kit from the last of the four awakened bosses. */
function questItemDrop(request) {
  const fight = own(request?.npc);
  if (!fight) return;
  OrnamentKit.answer(request, 'leviathan', !!fight.awakened && !fight.quest);
}
function attach(api) {
  OrnamentKit.attach(api);
  api.persistAttribute(Common.KILLS_ATTRIBUTE, 0);
  api.persistAttribute(Common.AWAKENED_KILLS_ATTRIBUTE, 0);
  api.persistAttribute(Common.AWAKENED_APART_ATTRIBUTE, 0);
  api.persistAttribute(Common.BEST_ATTRIBUTE, 0);
  api.persistAttribute(Common.AWAKENED_BEST_ATTRIBUTE, 0);
  api.onNpcDeath(died);
  api.onPlayerLogin(login);
  api.onCustomEvent('npc-drops:chance', dropChance);
  api.onCustomEvent('npc-drops:quest-item', questItemDrop);
  api.onCustomEvent('npc-drops:context', context);
  api.onCustomEvent('npc-drops:location', location);
  api.onCustomEvent('combat-achievements:kill-count', counts);
  api.onCustomEvent('combat-achievements:personal-best', best);
}
module.exports = { attach, dropChance, questItemDrop };
