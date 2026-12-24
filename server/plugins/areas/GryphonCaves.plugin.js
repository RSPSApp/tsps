/**
 * The south-eastern Gryphon Cave under the Great Conch (https://oldschool.runescape.wiki/w/Gryphon_Caves,
 * docs/gryphons.md): Elder Kelmo stops anyone without a gryphon Slayer task from attacking its
 * gryphons. The north-western cave has no guard, so only this one is an Area. The ways in and out
 * are rows of world/data/loc-teleports.json, and Troubled Tortugans shuts both until it is done.
 */
const KELMO_NAME = "Elder Kelmo";
const KELMO_MESSAGE = "Elder Kelmo wants you to stick to your Slayer assignments.";
const KELMO_LINE = "Wait! These gryphons do not currently pose a threat to us. You shouldn't attack them without permission!";
/** The dire gryphon is their superior, so it only comes to a player on the task anyway. */
const GRYPHON_NAMES = new Set(["Gryphon", "Dire gryphon"]);
/** The south-eastern cave's map square, less the column the Shellbane gryphon's cave reaches. */
const SOUTH_EAST_CAVE = [3201, 3263, 8832, 8895];
const ON_TASK_EVENT = "slayer:on-task";

const { toldLately, noteRefusal } = require("../world/GuardRefusals");

let api = null;
const GUARD_KEY = "gryphon-caves";

/** Whether the player's Slayer task (or content counting every Slayer monster) covers this gryphon. */
function onTask(player, npc) {
  const request = { player, npc, onTask: false };
  api.emitCustomEvent(ON_TASK_EVENT, request);
  return request.onTask === true;
}

/** Kelmo's refusal (Transcript:Elder Kelmo): the game message, then his line. */
function refuse(player) {
  const { DialogueChainBuilder, NpcDialogue, NpcIdentifiers } = api.core;
  noteRefusal(player, GUARD_KEY, api.core.World.getProcessCycle());
  player.sendMessage(KELMO_MESSAGE);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, NpcIdentifiers.ELDER_KELMO, KELMO_LINE, KELMO_NAME)));
}

function createSouthEastCave() {
  const { Area, Boundary } = api.core;
  class SouthEastGryphonCave extends Area {
    /** `slayer:task-only` (Tasks.Slayer.js): what canAttack refuses for want of a task, asked without a word to the player. */
    refusesOffTask(player, npc) {
      const name = (npc.getCurrentDefinition?.() ?? npc.getDefinition?.())?.getName?.();
      return GRYPHON_NAMES.has(name) && !onTask(player, npc);
    }

    canAttack(attacker, target) {
      if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return null;
      const player = attacker.getAsPlayer();
      if (!this.refusesOffTask(player, target)) return null;
      // Only an attack of the player's own, a click or a swing back, is refused aloud, as the other
      // guardians do it: canAttack is also a permission probe (the dwarf cannon, target scans), and a
      // probe must stay silent.
      const combat = player.getCombat();
      if (combat.getTarget() === target && !toldLately(player, GUARD_KEY, api.core.World.getProcessCycle())) refuse(player);
      return false;
    }
  }
  return new SouthEastGryphonCave([new Boundary(...SOUTH_EAST_CAVE, 0)]);
}

function attach(pluginApi) {
  api = pluginApi;
  api.registerArea(createSouthEastCave());
}

module.exports = {
  name: "GryphonCaves",
  description: "Stops anyone without a gryphon Slayer task from attacking the gryphons in the south-eastern Gryphon Cave, with Elder Kelmo warning them off.",
  members: true,
  register(pluginApi) {
    attach(pluginApi);
  },
  _test: { SOUTH_EAST_CAVE, KELMO_MESSAGE, KELMO_LINE },
};
