/**
 * The Wilderness Slayer Cave's task-only monsters.
 *
 * Wiki (Wilderness Slayer Cave, citing Mod Ash, 16 March 2022): abyssal demons, nechryaels, dust
 * devils and jellies can only be killed while on a Slayer task. Peeve (11237), a ghost roaming the
 * cave, stops anyone else; Transcript:Peeve has the two lines, by whether Peeve is understood.
 *
 * The other Slayer guardians send a game message and, the same tick, their line over their chat
 * head (rsprox 3038, Weve). No capture has Peeve, so the message follows their wording.
 *
 * Keyed on the cave's own NPC ids rather than registered as an Area: the cave is in the
 * Wilderness, and a tile belongs to one area.
 */

const TASK_ONLY_NAMES = Object.freeze([
  "ABYSSAL_DEMON", // 11239
  "DUST_DEVIL_3", // 11238
  "GREATER_NECHRYAEL_2", // 11240
  "JELLY_8", "JELLY_9", "JELLY_10", "JELLY_11", "JELLY_12", // 11241-11245
]);
const ON_TASK_EVENT = "slayer:on-task";
const PEEVE = 11237; // cache NPC "Peeve"; NpcIdentifiers has no constant for it
const PEEVE_NAME = "Peeve";
const REFUSAL_MESSAGE = "Peeve wants you to stick to your Slayer assignments.";
const PEEVE_LINE = "Sneaky one! Don't touch these unless you have a Slayer task to kill them.";
const GHOSTLY_LINE = "wooooo ooo woo-woo";

const { toldLately, noteRefusal } = require("../world/GuardRefusals");

let api = null;
const GUARD_KEY = "wilderness-slayer-cave";
let taskOnlyIds = new Set();

/** Whether the player's Slayer task (or content counting every Slayer monster) covers this NPC. */
function onTask(player, npc) {
  const request = { player, npc, onTask: false };
  api.emitCustomEvent(ON_TASK_EVENT, request);
  return request.onTask === true;
}

function wearsGhostspeak(player) {
  const { Equipment, ItemIdentifiers: I } = api.core;
  const equipment = player.getEquipment?.();
  const amulet = equipment?.get?.(Equipment.AMULET_SLOT)?.getId?.();
  const legs = equipment?.get?.(Equipment.LEG_SLOT)?.getId?.();
  // Wiki (Ghostspeak amulet): worn Morytania legs 2 or better replace the amulet here.
  return amulet === I.GHOSTSPEAK_AMULET || amulet === I.GHOSTSPEAK_AMULET_2
    || [I.MORYTANIA_LEGS_2, I.MORYTANIA_LEGS_3, I.MORYTANIA_LEGS_4].includes(legs);
}

/** The refusal as the guardians give it: the game message, then the line over the chat head. */
function refuse(player) {
  const { DialogueChainBuilder, NpcDialogue } = api.core;
  noteRefusal(player, GUARD_KEY, api.core.World.getProcessCycle());
  player.sendMessage(REFUSAL_MESSAGE);
  const line = wearsGhostspeak(player) ? PEEVE_LINE : GHOSTLY_LINE;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, PEEVE, line, PEEVE_NAME)));
}

/** `slayer:task-only` (Tasks.Slayer.js): the cave's monsters are known by id, not by an Area. */
function answerTaskOnly(request) {
  if (taskOnlyIds.has(request.npc.getId()) && !onTask(request.player, request.npc)) request.refused = true;
}

/** Refuses a player's attack on a task-only cave monster they have no task for. */
function refuseOffTask(event) {
  const { attacker, target } = event;
  if (!target?.isNpc?.() || !taskOnlyIds.has(target.getId()) || !attacker?.isPlayer?.()) return;
  const player = attacker.getAsPlayer?.() ?? attacker;
  if (onTask(player, target)) return;
  event.allow = false;
  // Only the player's own pending attack is refused aloud, as the other guardians do it: this is also
  // a permission probe (the dwarf cannon, splash targets, the agent MCP) and a probe stays silent, as
  // does hitting back at one still attacking them. Not event.message, which would follow the dialogue.
  const combat = player.getCombat?.();
  if (combat?.getTarget?.() === target && !combat.isAutoRetaliating?.() && !toldLately(player, GUARD_KEY, api.core.World.getProcessCycle())) refuse(player);
}

function attach(pluginApi) {
  api = pluginApi;
  taskOnlyIds = new Set(TASK_ONLY_NAMES.map((name) => pluginApi.core.NpcIdentifiers[name]));
  pluginApi.onCanAttack(refuseOffTask);
  pluginApi.onCustomEvent("slayer:task-only", answerTaskOnly);
}

module.exports = {
  name: "WildernessSlayerCave",
  description: "Only a matching Slayer task lets a player attack the Wilderness Slayer Cave's abyssal demons, dust devils, Greater Nechryaels and jellies; Peeve refuses everyone else.",
  members: true,
  register(pluginApi) {
    attach(pluginApi);
  },
  _test: { attach, refuseOffTask, TASK_ONLY_NAMES, PEEVE, REFUSAL_MESSAGE, PEEVE_LINE, GHOSTLY_LINE },
};
