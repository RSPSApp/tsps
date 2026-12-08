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

function restore(player) {
  const { Animation, Skill } = api.core;
  player.getMovementQueue?.().setBlockMovement(false);
  player.setUntargetable?.(false);
  player.performAnimation(Animation.DEFAULT_RESET_ANIMATION ?? new Animation(-1));
  const skills = player.getSkillManager();
  for (const skill of Skill.values()) {
    skills.setCurrentLevels(skill, skills.getMaxLevel(skill));
    player.getPacketSender().sendSkill(skill);
  }
  player.sendMessage(BLESSING_MESSAGE);
}

/** Ticks through the held death: the animation, then the blessing. */
function heldDeath(player) {
  let ticks = 0;
  return new (class extends api.core.Task {
    execute() {
      ticks++;
      // Logged out meanwhile: the stats still come back, so the save isn't left at 0 hitpoints.
      const gone = player.isRegistered?.() === false;
      if (ticks === ANIMATION_TICKS && !gone) player.performAnimation(new api.core.Animation(DEATH_ANIMATION));
      if (ticks < BLESSING_TICKS && !gone) return;
      this.stop();
      restore(player);
    }
  })(1, player, false);
}

function resurrect(event) {
  const { player } = event;
  if (!inRun(player) || player.getAttribute(RESURRECTED_ATTRIBUTE) === today()) return;
  if (!eliteDiaryDone(player)) return;
  event.preventDeath = true;
  player.setAttribute(RESURRECTED_ATTRIBUTE, today());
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
  if (player.getAttribute(RESURRECTED_ATTRIBUTE) === today()) sendUsed(player, true);
}

module.exports = function attachResurrection(pluginApi, { inRun: isInRun }) {
  api = pluginApi;
  inRun = isInRun;
  pluginApi.persistAttribute(RESURRECTED_ATTRIBUTE, 0);
  pluginApi.onPlayerBeforeDeath(resurrect);
  pluginApi.onPlayerLogin(showUsed);
};
Object.assign(module.exports, { resurrect, today, RESURRECTED_ATTRIBUTE, BLESSING_MESSAGE, BLESSING_TICKS });
