"use strict";

/**
 * The quests a Deadman character has completed from the start (data/iterations.json, `completed`; docs/deadman-mode-preparation.md
 * "Completed quests"). Each iteration has its own list. They complete the way a league's do (`league:complete-quests`: no
 * experience, no item rewards, no line per quest), at every login, so a character made before the list gets them too, and as
 * Tutorial Island ends, never while the character is still on it. A quest already complete is left alone.
 */
const Tutorial = require("../../areas/tutorialisland/Common.TutorialIsland");
const QuestRuntime = require("../../quests/QuestRuntime");
const Common = require("./Common.DeadmanMode");

const ROPES = "Learning the Ropes";
let api;

/** Levels the start gives (Annihilation: Herblore 3, as Druidic Ritual would), never lowering one, with the recorded line. */
function raiseLevels(player, levels) {
  const { Skill, SkillManager } = api.core;
  const skills = player.getSkillManager();
  for (const [name, level] of Object.entries(levels)) {
    const skill = Skill[name];
    const experience = SkillManager.getExperienceForLevel(level);
    if (skills.getExperience(skill) >= experience) continue;
    const gained = Math.max(0, level - skills.getMaxLevel(skill));
    skills.setExperience(skill, experience).setMaxLevel(skill, Math.max(level, skills.getMaxLevel(skill)));
    if (gained === 0) continue;
    skills.setCurrentLevels(skill, skills.getCurrentLevel(skill) + gained);
    player.sendMessage(`Congratulations, you've just advanced your ${skill.getName()} level. You are now level ${level}.`);
  }
}

function complete({ player }) {
  if (!Common.participant(player) || Tutorial.isActive(player)) return;
  const { quests, barbarianTraining, shieldOfArravGang, levels = {} } = Common.iteration(api).completed;
  // Before the quests: Shield of Arrav publishes the gang as it completes.
  if (shieldOfArravGang) api.emitCustomEvent("shield-of-arrav:default-gang", { player, gang: shieldOfArravGang });
  api.emitCustomEvent("league:complete-quests", { player, quests, items: false, announce: false });
  if (barbarianTraining) api.emitCustomEvent("barbarian-training:complete", { player, completed: [] });
  // Its stage is the tutorial's own varp: short of the last step the client keeps some side tabs locked.
  const ropes = QuestRuntime.questNamed(ROPES);
  if (ropes?.isComplete(player) && ropes.getStage(player) < Tutorial.STEP.COMPLETED) ropes.setStage(player, Tutorial.STEP.COMPLETED);
  raiseLevels(player, levels);
}

module.exports = function attachQuests(pluginApi) {
  if (!Common.enabled(pluginApi)) return;
  api = pluginApi;
  api.onPlayerLogin(complete);
  api.onCustomEvent("tutorial:completed", complete);
};
