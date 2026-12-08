"use strict";

/**
 * The Elite Karamja Diary's Fight Cave resurrection (Wiki: TzHaar Fight Cave, Karamja Diary): once
 * a day, on reaching 0 hitpoints in the cave, the player carries on with full hitpoints and
 * restored stats instead of dying.
 *
 * Recorded (RSProx, rev 243): it plays like a death up to the respawn. 0 hitpoints on tick 1328, the death animation
 * on 1331, then on 1335, where a death would have moved the player out, the animation stops, every stat is back to its
 * level (boosts gone, hitpoints and prayer full) and the blessing line comes; the monsters let go meanwhile and come
 * on again after. Ours holds the player there, untargetable, rather than running the death, whose hooks (a death
 * counted by other content) would all fire.
 */

const RESURRECTED_ATTRIBUTE = "tzhaar:fight-cave-resurrected-on";
// Saved with the day's use: a save inside the held death (a logout, a restart, the periodic save) would otherwise keep
// the use with 0 hitpoints. A logout restores before its save; anything else restores at the next login.
const RESURRECTING_ATTRIBUTE = "tzhaar:fight-cave-resurrecting";
const DAY_MS = 24 * 60 * 60 * 1000;
const DEATH_ANIMATION = 836; // HUMAN_DEATH
/** Ticks from 0 hitpoints to the death animation, and to the blessing, as recorded (the real death's respawn too). */
const ANIMATION_TICKS = 3;
const BLESSING_TICKS = 7;
const BLESSING_MESSAGE = "<col=0b610b>The blessing bestowed upon you for completing the Karamja elite diary empowers you to continue."
  + " Carry on the fight!";
/** karamja_fightcave_ressurection: 1 once today's is used (the diary's task list shows it). */
const USED_VARBIT_NAME = "karamja_fightcave_ressurection";

let api;
let inRun;

/** OSRS resets daily limits at 00:00 UTC. */
const today = () => Math.floor(Date.now() / DAY_MS);

function eliteDiaryDone(player) {
  const request = { player, diary: "karamja", tier: "elite", complete: false };
  api.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function sendUsed(player, used) {
  const id = api.core.CacheDefinitions?.getVarbitId?.(USED_VARBIT_NAME);
  if (id != null && id >= 0) player.getPacketSender().sendVarbit(id, used ? 1 : 0);
}

function restore(player, blessing = true) {
  const { Animation, Skill } = api.core;
  player.setAttribute(RESURRECTING_ATTRIBUTE, false);
  player.getMovementQueue?.().setBlockMovement(false);
  player.setUntargetable?.(false);
  player.performAnimation(Animation.DEFAULT_RESET_ANIMATION ?? new Animation(-1));
  const skills = player.getSkillManager();
  for (const skill of Skill.values()) {
    skills.setCurrentLevels(skill, skills.getMaxLevel(skill));
    player.getPacketSender().sendSkill(skill);
  }
  if (blessing) player.sendMessage(BLESSING_MESSAGE);
}

/** Ticks through the held death: the animation, then the blessing. */
function heldDeath(player) {
  let ticks = 0;
  return new (class extends api.core.Task {
    execute() {
      ticks++;
      if (ticks === ANIMATION_TICKS) player.performAnimation(new api.core.Animation(DEATH_ANIMATION));
      if (ticks < BLESSING_TICKS) return;
      this.stop();
      if (player.getAttribute(RESURRECTING_ATTRIBUTE) === true) restore(player);
    }
  })(1, player, false);
}

function resurrect(event) {
  const { player } = event;
  if (!inRun(player) || player.getAttribute(RESURRECTED_ATTRIBUTE) === today()) return;
  if (!eliteDiaryDone(player)) return;
  event.preventDeath = true;
  player.setAttribute(RESURRECTED_ATTRIBUTE, today());
  player.setAttribute(RESURRECTING_ATTRIBUTE, true);
  sendUsed(player, true);
  // Hits already on their way would kill the player again.
  player.getCombat().getHitQueue().clear();
  player.setPoisonDamage(0);
  player.setVenomed(false);
  player.getCombat().reset();
  player.getMovementQueue?.().setBlockMovement(true).reset();
  player.setUntargetable?.(true);
  api.core.TaskManager.submit(heldDeath(player));
}

function showUsed({ player }) {
  if (player.getAttribute(RESURRECTING_ATTRIBUTE) === true) restore(player);
  if (player.getAttribute(RESURRECTED_ATTRIBUTE) === today()) sendUsed(player, true);
}

/** Logging out inside the held death: the stats come back before the save (the task is cancelled first). */
function finishOnLogout({ player }) {
  if (player.getAttribute(RESURRECTING_ATTRIBUTE) === true) restore(player, false);
}

module.exports = function attachResurrection(pluginApi, { inRun: isInRun }) {
  api = pluginApi;
  inRun = isInRun;
  pluginApi.persistAttribute(RESURRECTED_ATTRIBUTE, 0);
  pluginApi.persistAttribute(RESURRECTING_ATTRIBUTE, false);
  pluginApi.onPlayerBeforeDeath(resurrect);
  pluginApi.onPlayerLogin(showUsed);
  pluginApi.onPlayerLogout(finishOnLogout);
};
Object.assign(module.exports, { resurrect, today, RESURRECTED_ATTRIBUTE, RESURRECTING_ATTRIBUTE, BLESSING_MESSAGE, BLESSING_TICKS });
