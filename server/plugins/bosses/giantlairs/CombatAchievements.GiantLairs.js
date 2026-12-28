"use strict";

/**
 * Obor's and Bryophyta's Combat Achievements (plugins/achievements/combatachievements/): their kill-count
 * tasks count chests opened ("Open Obor's chest 5 times."), the lairs' own count, and beating
 * either on a free-to-play world is a task of its own. Two follow the fight itself:
 *   - Quick Cutter, "Kill all 3 of Bryophyta's growthlings within 3 seconds of the first one dying": every
 *     summons is another try (Wiki), and the task is done as the third falls, not when she does. rsprox
 *     1858 gave it 5 ticks after the first (13230 to 13235), 3275 after 4.
 *   - Back to the Wall, "Kill Obor without being pushed back more than one square by his knockback attack".
 * The rest are fight rules (plugins/achievements/combatachievements/tasks/).
 */

const Common = require("./Common.GiantLairs");

const ON_A_FREE_WORLD = { Obor: "Fighting as Intended", Bryophyta: "Fighting as Intended II" };

const GROWTHLINGS = 3;
const QUICK_CUTTER_TICKS = 5; // 3 seconds

/** growthling -> the summons it came with: { player, fallen, firstFell }. */
const summons = new WeakMap();
/** Obors who have knocked the player back more than one tile. */
const pushedFar = new WeakSet();

let api;

function growthlingsSummoned(player, growthlings) {
  const summoned = { player, fallen: 0, firstFell: 0 };
  for (const growthling of growthlings) summons.set(growthling, summoned);
}

function damageApplied({ target }) {
  const summoned = summons.get(target);
  if (!summoned || target.getHitpoints() > 0) return;
  summons.delete(target);
  const now = api.core.World.getProcessCycle();
  if (++summoned.fallen === 1) summoned.firstFell = now;
  if (summoned.fallen === GROWTHLINGS && now - summoned.firstFell <= QUICK_CUTTER_TICKS) {
    api.emitCustomEvent("combat-achievements:complete", { player: summoned.player, task: "Quick Cutter" });
  }
}

function knockedBack(obor, tiles) {
  if (tiles > 1) pushedFar.add(obor);
}

function chestOpened(player, lair, opened) {
  api.emitCustomEvent("combat-achievements:kill", { player, monster: lair.name, count: opened });
}

function bossKilled(player, lair, npc) {
  if (!api.core.WorldDefinition.isMembersWorld()) {
    api.emitCustomEvent("combat-achievements:complete", { player, task: ON_A_FREE_WORLD[lair.name] });
  }
  if (lair.slug === "obor" && !pushedFar.has(npc)) {
    api.emitCustomEvent("combat-achievements:complete", { player, task: "Back to the Wall" });
  }
  const killingBlow = npc?.getCombat?.().getHitQueue?.().getLastAppliedHit?.();
  if (lair.slug === "bryophyta" && killingBlow?.getHitmask?.() === api.core.HitMask.GREEN) {
    api.emitCustomEvent("combat-achievements:complete", { player, task: "A Slow Death" });
  }
}

function answerKillCount({ player, counts }) {
  for (const lair of Common.lairs) {
    const opened = Number(player.getAttribute(Common.CHESTS_ATTRIBUTE[lair.slug])) || 0;
    if (opened > 0) counts[lair.name] = opened;
  }
}

module.exports = function registerGiantLairsCombatAchievements(pluginApi) {
  api = pluginApi;
  pluginApi.onCustomEvent("combat-achievements:kill-count", answerKillCount);
  pluginApi.onCustomEvent("combat:damage-applied", damageApplied);
};
Object.assign(module.exports, { chestOpened, bossKilled, growthlingsSummoned, knockedBack });
