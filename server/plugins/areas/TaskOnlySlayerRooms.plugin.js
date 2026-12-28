/**
 * Three rooms whose monsters may only be fought on a Slayer task, each with the guard who stops
 * anyone else (docs/task-only-slayer-rooms.md): the kurasks of the Fremennik Slayer Dungeon (Jelly),
 * the skeletal wyverns of the Asgarnian Ice Dungeon (Steve, or Pieve after Monkey Madness II) and the
 * metal dragons of the Brimhaven Dungeon (Hieve). Their ways in and out are rows of loc-teleports.json.
 */
const ON_TASK_EVENT = "slayer:on-task";
const QUEST_EVENT = "quest:is-complete";

/**
 * The guards' lines. Steve's, his head's chatang2 and the game message that goes with each are captured (rsprox
 * 4066, a Leagues world, t1138: as Steve 6798, who keeps the Stronghold Slayer Cave; Pieve has his line but for
 * two words, so his head too). Other guards' refusals look the same in ordinary worlds (1077, 1510, 3038). The others' lines are the Wiki's transcripts (Jelly, revision 14381967; Pieve, 14304845; Hieve, 14293959).
 * Pieve is 6801: the 1427 spawned in the cave is a form that the client draws as Steve until varbit 5037 is set.
 */
const GUARDS = Object.freeze({
  jelly: { id: 7518, name: "Jelly", line: "Naughty human! You not hunting the Kurask! Jelly's Kurasks only for people on Slayer tasks." },
  steve: { id: 6799, name: "Steve", line: "That's not your assigned Slayer target. In my cave, I expect people to focus on their Slayer training.", expression: "chatang2" },
  pieve: { id: 6801, name: "Pieve", line: "That's not your assigned Slayer target. Up here, I expect people to focus on their Slayer training.", expression: "chatang2" },
  hieve: { id: 7667, name: "Hieve", line: "I'm sure that's not what you're meant to be slaying." },
});

/**
 * The rooms: minX, maxX, minY, maxY on plane 0, from the walkable tiles the map joins to each way in.
 * The rectangles hold every such tile and none that is walked to from outside.
 */
const ROOMS = Object.freeze([
  { name: "Kurask task room", guard: () => GUARDS.jelly, monsters: ["Kurask", "King kurask"], tiles: [[2692, 2721, 9954, 9988], [2692, 2712, 9989, 9989]] },
  {
    name: "Skeletal Wyvern task cave",
    // Wiki (Pieve): she takes over from Steve here after the events of Monkey Madness II.
    guard: (player) => (questComplete(player, "monkey_madness_ii") ? GUARDS.pieve : GUARDS.steve),
    monsters: ["Skeletal Wyvern"],
    // It winds round the ordinary ice dungeon (from the north) and the open wyvern cave (from the south).
    tiles: [
      [3068, 3081, 9571, 9591], [3066, 3081, 9569, 9570], [3064, 3081, 9565, 9568], [3063, 3081, 9562, 9564],
      [3038, 3044, 9563, 9572], [3038, 3050, 9562, 9562], [3038, 3081, 9559, 9561], [3066, 3081, 9557, 9558],
      [3056, 3062, 9557, 9558], [3068, 3081, 9552, 9556], [3069, 3081, 9551, 9551],
    ],
  },
  { name: "Metal dragon task room", guard: () => GUARDS.hieve, monsters: ["Bronze dragon", "Iron dragon", "Steel dragon"], tiles: [[2628, 2684, 9413, 9466]] },
]);

/** A guard stays quiet after a refusal, to a click or a swing back, for QUIET_TICKS (world/GuardRefusals.js). */
const { QUIET_TICKS, toldLately, noteRefusal } = require("../world/GuardRefusals");

let api = null;

function questComplete(player, key) {
  const request = { player, key, complete: null };
  api.emitCustomEvent(QUEST_EVENT, request);
  return request.complete === true;
}

/** Whether the player's Slayer task (or content counting every Slayer monster) covers this monster. */
function onTask(player, npc) {
  const request = { player, npc, onTask: false };
  api.emitCustomEvent(ON_TASK_EVENT, request);
  return request.onTask === true;
}

/** The guard's refusal: the game message and the line over the guard's head, together (captured for Steve). */
function refuse(player, { id, name, line, expression }) {
  const { CacheDefinitions, DialogueChainBuilder, NpcDialogue, World } = api.core;
  noteRefusal(player, name, World.getProcessCycle());
  player.sendMessage(`${name} wants you to stick to your Slayer assignments.`);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, id, line, name, expression ? CacheDefinitions.getSeqId(expression) : undefined)));
}

function createRoom(pluginApi, room) {
  const { Area, Boundary } = pluginApi.core;
  const monsters = new Set(room.monsters);
  class TaskOnlyRoom extends Area {
    getName() {
      return room.name;
    }

    /** `slayer:task-only` (Tasks.Slayer.js): what canAttack refuses for want of a task, asked without a word to the player. */
    refusesOffTask(player, npc) {
      const name = (npc.getCurrentDefinition?.() ?? npc.getDefinition?.())?.getName?.();
      return monsters.has(name) && !onTask(player, npc);
    }

    canAttack(attacker, target, method) {
      if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return null;
      const player = attacker.getAsPlayer?.() ?? attacker;
      if (!this.refusesOffTask(player, target)) return null;
      // canAttack is also a permission probe (minions, target scans, the dwarf cannon, the agent MCP), which
      // must stay silent: only combat itself names the method.
      if (method && player.getCombat?.()?.getTarget?.() === target && !toldLately(player, room.guard(player).name, api.core.World.getProcessCycle())) refuse(player, room.guard(player));
      return false;
    }
  }
  return new TaskOnlyRoom(room.tiles.map((tiles) => new Boundary(...tiles, 0)));
}

module.exports = {
  name: "TaskOnlySlayerRooms",
  description: "Stops anyone without the right Slayer task from attacking the kurasks, skeletal wyverns and metal dragons kept for tasks, with each room's guard warning them off.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    for (const room of ROOMS) pluginApi.registerArea(createRoom(pluginApi, room));
  },
  _test: { ROOMS, GUARDS, QUIET_TICKS },
};
