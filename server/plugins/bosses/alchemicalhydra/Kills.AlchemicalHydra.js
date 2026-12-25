/**
 * The Alchemical Hydra's death (rsprox captures, 152 kills): the enraged form plays its death
 * sequence, 3 ticks later becomes the dead form playing the final one, and is taken away 7 ticks
 * after that; its pools, currents and fires go with it. On the tick it goes the fight duration (from
 * its first attack, with the personal best) and "Your Alchemical Hydra kill count is: N." show, then
 * the tasks its count or time finishes, then its loot (rsprox 227/910530 tick 14516; the loot in all
 * 155 kills). The tasks about how it was fought come 10 ticks sooner, with the killing hit
 * (227/910504 tick 10027), and so does the Slayer credit: 1,320 experience (Wiki, monsters-complete) and one off
 * the task, 10 ticks before the count in 153 of the 155 kills (227/910176 tick 494). A brimstone key waits for the loot.
 * Its loot is the "alchemical_hydra" table (NpcDrops), the Ikkle hydra roll the pets table's; the
 * chamber's door opens again.
 */
const Common = require("./Common.AlchemicalHydra");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");

/** Combat Achievements' count for the Hydra, or null when it doesn't answer. */
function countedKills(player) {
  const request = { player, monster: Common.data.kill.monster };
  Common.api.emitCustomEvent("combat-achievements:count", request);
  return Number.isInteger(request.total) ? request.total : null;
}

/** "Fight duration: ..." from its first attack to its removal, against the player's best. */
function fightDuration(player, ticks) {
  const best = Number(player.getAttribute(Common.BEST_TICKS_ATTRIBUTE)) || 0;
  const precise = Common.preciseTiming(player);
  const time = Common.formatTicks(ticks, precise);
  if (best <= 0 || ticks < best) {
    player.setAttribute(Common.BEST_TICKS_ATTRIBUTE, ticks);
    return Common.message(precise ? "durationBestPrecise" : "durationBest", { time });
  }
  return Common.message(precise ? "durationPrecise" : "duration", { time, best: Common.formatTicks(best, precise) });
}

/** It is taken away: the engine's death ends as its last form does (its deathTicks in npc-combat-defs.json). */
function hydraDeath(event) {
  const { npc, killer } = event;
  if (!Common.isHydra(npc)) return;
  // The chamber closes with a player who has left it by now, its fight with it.
  const firstAttack = npc.__hydraFirstAttack ?? null;
  npc.__hydraFight?.stop();
  npc.__hydraLair?.recordKill?.(npc);
  npc.__hydraLair?.respawnLater?.();
  const player = killer?.isPlayer?.() ? killer : null;
  if (!player?.isRegistered?.()) return;
  const own = (Number(player.getAttribute(Common.KILLS_ATTRIBUTE)) || 0) + 1;
  player.setAttribute(Common.KILLS_ATTRIBUTE, own);
  if (firstAttack !== null) player.sendMessage(fightDuration(player, Math.max(1, Common.worldTick() - firstAttack)));
  const kills = Math.max(own, countedKills(player) ?? 0);
  sendBossKillCount(player, Common.message("killCount", { kills }));
}

/** "slayer:task-kill": the Hydra's Slayer experience is its own, not its hitpoints. */
function slayerXp(kill) {
  if (Common.isHydra(kill?.npc)) kill.xp = Common.data.kill.slayerXp;
}

/**
 * Before it is enraged no hit kills it (it changes form instead). Enraged, it dies: its form's
 * death sequence plays now, and 3 ticks later it becomes the dead form playing the final one.
 */
function beforeDeath(event) {
  if (!Common.isHydra(event.npc) || event.preventDeath) return;
  const npc = event.npc;
  const fight = npc.__hydraFight;
  // Direct damage (such as recoil) can bypass the normal attack modifier.
  if (fight && !fight.enraged) {
    event.preventDeath = true;
    npc.setHitpoints(1);
    return;
  }
  const { Animation } = Common.core;
  // Its death is played from here: the engine's death task runs on the next tick even if it was walking, and
  // waits out this form's death ticks.
  event.animateAtOnce = true;
  npc.performAnimation(new Animation(Common.ids.seqs.deathStart));
  const players = fight?.lair?.players?.() ?? [];
  Common.areaSound(players, "death", npc.getLocation());
  npc.__hydraFirstAttack = fight?.firstAttackTick ?? null;
  fight?.clear?.();
  // The tasks about how it was fought are finished with the killing hit.
  Common.api.emitCustomEvent("combat-achievements:felled", { npc });
  const killer = npc.getCombat?.()?.getKiller?.(false);
  if (killer) Common.api.emitCustomEvent("slayer:credit-kill", { player: killer, npc, lootLater: true });
  Common.later(Common.data.kill.deathStartTicks, () => {
    if (npc.isRegistered?.() === false) return;
    npc.setNpcTransformationId(Common.ids.npcs.dead);
    npc.performAnimation(new Animation(Common.ids.seqs.death));
  });
}

function attach(api) {
  api.persistAttribute(Common.KILLS_ATTRIBUTE, 0);
  api.persistAttribute(Common.BEST_TICKS_ATTRIBUTE, 0);
  api.onNpcBeforeDeath(beforeDeath);
  api.onNpcDeath(hydraDeath);
  api.onCustomEvent("slayer:task-kill", slayerXp);
}

module.exports = { attach, hydraDeath, slayerXp, countedKills, fightDuration, beforeDeath };
