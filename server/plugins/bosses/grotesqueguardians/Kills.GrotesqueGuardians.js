/**
 * The Guardians' deaths (Wiki): Dawn finished with a hammer starts the last phase (Fight); Dusk
 * finished is the kill. The tick after the blow the fight's duration is told, with the personal
 * best; his death played, "Your Grotesque Guardians kill count is: N." and the tasks the
 * fight earned (CombatAchievements.GrotesqueGuardians.js), all as rsprox shows them, and 1,350
 * Slayer experience on task; the roof's statues go back on their plinths, ready for the bell. Dawn
 * gives nothing of her own. Dusk's kill rolls the drop table in data/grotesque-guardians.json (Wiki,
 * Drops), including Noon, in place of NpcDrops' death roll for her (npc-drops:generated). An Echo
 * roof's Dusk (Echo) gives the fight's duration as he falls and, once his death has played, the same
 * loot and EchoBosses' completion; no ordinary kill count.
 */
const Common = require("./Common.GrotesqueGuardians");
const CombatAchievements = require("./CombatAchievements.GrotesqueGuardians");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");
const BOSS_NAME = "Grotesque Guardians";

function countedKills(player) {
  const request = { player, monster: Common.data.kill.monster };
  Common.api.emitCustomEvent("combat-achievements:count", request);
  return Number.isInteger(request.total) ? request.total : null;
}

/**
 * "npc-drops:location" (a Slayer key's too): for a player who has left alive the roof is gone as Dusk's loot falls, so
 * it lies by the way up (ours).
 */
function lootOutside(where) {
  if (where.npc?.__ggRoof?.area.isDestroyed() !== true) return;
  where.location = Common.toLocation(Common.data.roof.outside);
  where.area = null;
}

/**
 * Dusk's loot (Wiki, Drops): the table in data/grotesque-guardians.json through NpcDrops' roller,
 * so weights, quantities and the Noon tertiary stay data. The pet goes through Pets' award.
 * `contextual`: what NpcDrops' own death roll for her carried (an echo orb), placed and told to the
 * loot tracker with the table's loot as one kill, as gargboss_dusk_death (rsprox_transcripts/237/01144.txt).
 * `at`: where it falls, as "npc-drops:place" takes it.
 */
function rollDrops(player, npc, contextual = [], at = { location: npc.getLocation() }) {
  const where = { npc, ...at };
  lootOutside(where);
  const drops = [];
  Common.api.emitCustomEvent("npc-drops:roll-table", {
    player, npc, npcId: Common.ids.npcs.duskDeath, table: Common.data.drops, drops,
  });
  // NpcDrops' own death roll for Dusk (empty: she has no dumped table, but it carries the contextual drops) already
  // counts the kill in the collection log; this roll only logs the loot.
  Common.api.emitCustomEvent("npc-drops:roll", { player, npc, npcId: npc.getId?.(), drops, countKill: false });
  Common.api.emitCustomEvent("npc-drops:place", {
    player, npc, drops: [...contextual, ...drops], npcId: Common.ids.npcs.duskDeath, location: where.location, area: where.area, exit: where.exit,
  });
}

/**
 * "npc-drops:generated": NpcDrops' death roll for Dusk is taken over and rolled with her table, so the kill is placed
 * and reported once (live sends one loot tracker key per kill). Its drops stay in place: the collection log reads them.
 */
function duskGenerated(event) {
  if (!Common.isDusk(event?.npc)) return;
  const player = event.player?.isPlayer?.() ? event.player : null;
  if (!player?.isRegistered?.()) return;
  event.handled = true;
  rollDrops(player, event.npc, Array.isArray(event.drops) ? event.drops : []);
}

/**
 * A fight's duration line, normal or Echo, held against the Guardians' personal best (live keeps
 * one record for both): "(new personal best)" when beaten.
 */
function durationLine(player, ticks) {
  const previous = Number(player.getAttribute(Common.BEST_ATTRIBUTE)) || 0;
  const best = previous > 0 ? Math.min(previous, ticks) : ticks;
  player.setAttribute(Common.BEST_ATTRIBUTE, best);
  const beaten = !previous || ticks < previous;
  if (beaten) Common.api.emitCustomEvent("boss:personal-best", { player, boss: BOSS_NAME, ticks });
  return beaten ? Common.message("durationBest", { time: Common.formatTicks(ticks) })
    : Common.message("duration", { time: Common.formatTicks(ticks), best: Common.formatTicks(best) });
}

/** Echo Dusk down: the fight's duration the same tick, as live sends it (and its record is the Guardians'). */
function echoDuskDown(roof) {
  const player = roof.player;
  if (!player?.isRegistered?.() || roof.startedAt < 0) return;
  player.sendMessage(durationLine(player, Common.core.World.getProcessCycle() - roof.startedAt));
}

/**
 * Dusk at 0 hitpoints on a normal roof. If that finishes him (Finishers.Slayer.js otherwise keeps him waiting for
 * the hammer) the clock stops and the duration is told the tick after the blow, even while a step he had just taken
 * holds his death animation back (rsprox 1863: the time at +1, the animation at +3).
 */
function duskBeforeDeath({ npc }) {
  const roof = npc?.__ggRoof;
  const fight = npc?.__ggFight;
  if (!fight || !Common.isDusk(npc) || !roof || roof.echo) return;
  Common.later(1, () => {
    if (roof.finished === fight || !npc.isDyingFunction()) return;
    // No time for a kill that will be nobody's: none of the damage was a player's.
    const player = npc.getCombat().getKiller(false);
    if (!player) return;
    roof.finished = fight;
    fight.duration = Common.core.World.getProcessCycle() - roof.startedAt;
    player.sendMessage(durationLine(player, fight.duration));
  });
}

/**
 * An Echo gargoyle at 0 hitpoints dies the fight's way (EchoFight.gargoyleDown), not the core's:
 * live's death and smash in the Echo death models, then out of the world as it is, with Dusk's
 * ending the encounter (Roof.completeEcho) and the others giving nothing of their own.
 */
function echoBeforeDeath(event) {
  const fight = event?.npc?.__ggRoof?.echo ? event.npc.__ggRoof.fight : null;
  if (fight?.gargoyleDown?.(event.npc)) event.preventDeath = true;
}

/** "npc-drops:claim": an Echo gargoyle drops nothing of its own; the encounter's loot comes on completion. */
function claimEchoDrops(claim) {
  if (claim?.npc?.__ggRoof?.echo) claim.handled = true;
}

function guardianDeath({ npc, killer }) {
  const echoRoof = npc?.__ggRoof?.echo ? npc.__ggRoof : null;
  // Its death is the fight's (echoBeforeDeath); nothing of the ordinary kill.
  if (echoRoof) return;
  const fight = npc?.__ggFight;
  if (Common.isDawn(npc)) {
    fight?.dawnDied();
    return;
  }
  if (!Common.isDusk(npc)) return;
  const roof = npc.__ggRoof;
  fight?.stop();
  // Unless the bell has started another fight since.
  if (roof) Common.later(2, () => { if (roof.fight === fight) roof.clearGuardians(); });
  const player = killer?.isPlayer?.() ? killer : null;
  if (!player?.isRegistered?.()) return;
  const own = (Number(player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0) + 1;
  player.setAttribute(Common.KILLS_ATTRIBUTE, own);
  sendBossKillCount(player, Common.message("killCount", { kills: Math.max(own, countedKills(player) ?? 0) }));
  // Not `fight`: a player who left while he was dying has stopped it, and the kill is still theirs.
  const finished = roof?.finished;
  if (!finished) return;
  roof.finished = null;
  CombatAchievements.killed(roof, finished, player);
}

/** "slayer:task-kill": Dusk's Slayer experience is the pair's (Wiki). */
function slayerXp(kill) {
  if (kill?.npc?.__ggRoof?.echo) { kill.xp = 0; return; }
  if (Common.isDusk(kill?.npc)) kill.xp = Common.data.kill.slayerXp;
}

/**
 * "slayer:target-eligible": the pair is one kill on the task (Wiki), so Dawn's death doesn't count.
 * Only her death: alive she is on task for the Slayer helmet and the like.
 */
function dawnKillEligible(query) {
  const npc = query?.npc;
  if (Common.isDawn(npc) && (npc.getHitpoints?.() <= 0 || npc.isDyingFunction?.())) query.eligible = false;
  // Nor do the Echo's Dawn and Definitely Not Dusk (a Dusk form) count as a kill of their own.
  const roof = npc?.__ggRoof;
  if (roof?.echo && npc !== roof.dusk && (npc.getHitpoints?.() <= 0 || npc.isDyingFunction?.())) query.eligible = false;
}

function describeDuskTable({ sources }) {
  sources.push({ npcId: Common.ids.npcs.duskDeath, table: Common.data.drops });
}

function attach(api) {
  api.persistAttribute(Common.KILLS_ATTRIBUTE, 0);
  api.persistAttribute(Common.BEST_ATTRIBUTE, 0);
  api.onNpcDeath(guardianDeath);
  api.onNpcBeforeDeath(echoBeforeDeath);
  api.onCustomEvent("npc-drops:encounter-tables", describeDuskTable);
  api.onNpcBeforeDeath(duskBeforeDeath);
  api.onCustomEvent("npc-drops:generated", duskGenerated);
  api.onCustomEvent("npc-drops:location", lootOutside);
  api.onCustomEvent("npc-drops:claim", claimEchoDrops);
  api.onCustomEvent("slayer:task-kill", slayerXp);
  api.onCustomEvent("slayer:target-eligible", dawnKillEligible);
}

module.exports = { attach, guardianDeath, slayerXp, dawnKillEligible, countedKills, rollDrops, duskGenerated, echoDuskDown, claimEchoDrops, echoBeforeDeath, duskBeforeDeath };
