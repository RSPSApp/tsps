/**
 * The Stronghold Slayer Cave under the Tree Gnome Stronghold
 * (https://oldschool.runescape.wiki/w/Stronghold_Slayer_Cave; docs/stronghold-slayer-cave.md):
 * anyone may walk in, but its monsters can only be attacked on a Slayer task for them. Nieve, or
 * Steve once Monkey Madness II is done, stops everyone else (live: rsprox.com 77f662f5 and the
 * other recordings the doc lists).
 */
const NIEVE = Object.freeze({ npc: "NIEVE", name: "Nieve" });
/** No recording has Steve speak here: his words are Nieve's under his own name and head. */
const STEVE = Object.freeze({ npc: "STEVE", name: "Steve" });
const LINE = "That's not your assigned Slayer target. In my cave, I expect people to focus on their Slayer training.";
const EXPRESSION = "chatang2"; // cache seq of her chat head animation (captured: 615)
/** What lives in the cave, with the superiors its tasks bring. */
const MONSTERS = new Set([
  "Aberrant spectre", "Abhorrent spectre", "Ankou", "Bloodveld", "Insatiable Bloodveld", "Fire giant", "Hellhound",
]);
/**
 * The cave's spawns lie in x 2391-2489, y 9769-9834. Two rectangles, because Brimstail's cave
 * (2409, 9812 and north) fills the corner above the fire giants and hellhounds.
 */
const CAVE = Object.freeze([
  Object.freeze([2380, 2495, 9760, 9807]),
  Object.freeze([2420, 2495, 9808, 9840]),
]);
/**
 * How long she stays quiet after a refusal when the player only hits back. Live said nothing on
 * nine more attacks over 35 ticks, and spoke again after 156; the 100 between them is ours.
 */
const QUIET_TICKS = 100;
const ON_TASK_EVENT = "slayer:on-task";
const QUEST_COMPLETE_EVENT = "quest:is-complete";

let api = null;
/** Player -> the tick of the last refusal they were told. */
const lastRefusal = new WeakMap();

const refusalMessage = ({ name }) => `${name} wants you to stick to your Slayer assignments.`;

function monsterName(npc) {
  return (npc.getCurrentDefinition?.() ?? npc.getDefinition?.())?.getName?.() ?? "";
}

/** Whether the player's Slayer task (or content counting every Slayer monster) covers this NPC. */
function onTask(player, npc) {
  const request = { player, npc, onTask: false };
  api.emitCustomEvent(ON_TASK_EVENT, request);
  return request.onTask === true;
}

function guardFor(player) {
  const request = { player, key: "monkey_madness_ii", complete: false };
  api.emitCustomEvent(QUEST_COMPLETE_EVENT, request);
  return request.complete === true ? STEVE : NIEVE;
}

/** The refusal: the game message, then the line over the guard's chat head (captured, one tick together). */
function refuse(player) {
  const { DialogueChainBuilder, NpcDialogue, NpcIdentifiers, CacheDefinitions, World } = api.core;
  const guard = guardFor(player);
  lastRefusal.set(player, World.getProcessCycle());
  player.sendMessage(refusalMessage(guard));
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, NpcIdentifiers[guard.npc], LINE, guard.name, CacheDefinitions.getSeqId(EXPRESSION))));
}

function toldLately(player) {
  const last = lastRefusal.get(player);
  return last != null && api.core.World.getProcessCycle() - last < QUIET_TICKS;
}

function createCave(pluginApi) {
  const { Area, Boundary } = pluginApi.core;
  class StrongholdSlayerCave extends Area {
    /** `slayer:task-only` (Tasks.Slayer.js): what canAttack refuses for want of a task, asked without a word to the player. */
    refusesOffTask(player, npc) {
      return MONSTERS.has(monsterName(npc)) && !onTask(player, npc);
    }

    canAttack(attacker, target, method) {
      if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return null;
      const player = attacker.getAsPlayer?.() ?? attacker;
      if (!this.refusesOffTask(player, target)) return null;
      // canAttack is also a permission probe (minions, target scans, the dwarf cannon, the agent
      // MCP), which must stay silent, also about the monster the player is attacking: only combat
      // itself names the method. Live she speaks up when the player hits back too, but not again
      // on the attacks that follow.
      const combat = player.getCombat?.();
      if (method && combat?.getTarget?.() === target && !(combat.isAutoRetaliating?.() && toldLately(player))) refuse(player);
      return false;
    }
  }
  return new StrongholdSlayerCave(CAVE.map((bounds) => new Boundary(...bounds, 0)));
}

module.exports = {
  name: "StrongholdSlayerCave",
  description: "Stops anyone without a Slayer task for them from attacking the Stronghold Slayer Cave's monsters, with Nieve (or Steve after Monkey Madness II) warning them off.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    pluginApi.registerArea(createCave(pluginApi));
  },
  _test: { LINE, QUIET_TICKS, MONSTERS },
};
