// Run after `yarn build`: node --test tests/wilderness-slayer-cave-task.test.cjs
// Wiki: the cave's abyssal demons, dust devils, nechryaels and jellies can only be attacked on a
// Slayer task; Peeve refuses everyone else, with a game message and a line over his chat head.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");
const plugin = require("../plugins/areas/WildernessSlayerCave.plugin");

const { refuseOffTask, PEEVE, REFUSAL_MESSAGE, PEEVE_LINE, GHOSTLY_LINE } = plugin._test;
const CAVE_IDS = [11238, 11239, 11240, 11241, 11242, 11243, 11244, 11245];

const handlers = [];
const custom = {};
let task = null;

before(() => {
  plugin.register({
    core: {
      World: { getProcessCycle: () => 1000 },
      Equipment, ItemIdentifiers, NpcIdentifiers,
      DialogueChainBuilder: class { add(entry) { this.entry = entry; return this; } },
      NpcDialogue: class { constructor(index, npcId, line, name) { Object.assign(this, { npcId, line, name }); } },
    },
    onCanAttack: (handler) => handlers.push(handler),
    onCustomEvent: (name, handler) => { custom[name] = handler; },
    emitCustomEvent: (name, request) => {
      if (name === "slayer:on-task") request.onTask = task === request.npc.getId();
    },
  });
});

const npc = (id) => ({ isNpc: () => true, isPlayer: () => false, getId: () => id });

/** `attacking` is the player's combat target; `said` collects what they are told, in order. */
function player(worn = {}, { attacking = null, retaliating = false } = {}) {
  const said = [];
  return {
    said,
    getCombat: () => ({ getTarget: () => attacking, isAutoRetaliating: () => retaliating }),
    sendMessage: (message) => said.push(message),
    getDialogueManager: () => ({ startDialogues: ({ entry }) => said.push({ npcId: entry.npcId, line: entry.line, name: entry.name }) }),
    isNpc: () => false,
    isPlayer: () => true,
    getEquipment: () => ({ get: (slot) => (slot in worn ? { getId: () => worn[slot] } : undefined) }),
  };
}

function attempt(attacker, target) {
  const event = { attacker, target, allow: null };
  refuseOffTask(event);
  return event;
}

test("the plugin gates attacks on the cave's task-only ids", () => {
  assert.deepEqual(handlers, [refuseOffTask]);
  task = null;
  for (const id of CAVE_IDS) assert.equal(attempt(player(), npc(id)).allow, false, String(id));
});

test("a matching task lets the player attack, a task for something else does not", () => {
  task = 11241;
  assert.equal(attempt(player(), npc(11241)).allow, null);
  assert.equal(attempt(player(), npc(11241)).message, undefined);
  assert.equal(attempt(player(), npc(11239)).allow, false);
});

test("slayer:task-only: an off-task player is refused the cave's monsters, silently", () => {
  task = 11241;
  const attacker = player({}, { attacking: npc(11239) });
  const refused = (id) => {
    const request = { player: attacker, npc: npc(id), refused: false };
    custom["slayer:task-only"](request);
    return request.refused;
  };
  assert.equal(refused(11239), true);
  assert.equal(refused(11241), false, "on task");
  assert.equal(refused(415), false, "not one of the cave's");
  assert.deepEqual(attacker.said, []);
});

test("an off-task attack gets the guardian's game message and Peeve's line over his chat head", () => {
  task = null;
  const cases = [
    [{}, GHOSTLY_LINE],
    [{ [Equipment.AMULET_SLOT]: ItemIdentifiers.GHOSTSPEAK_AMULET }, PEEVE_LINE],
    [{ [Equipment.LEG_SLOT]: ItemIdentifiers.MORYTANIA_LEGS_2 }, PEEVE_LINE],
  ];
  for (const [worn, line] of cases) {
    const target = npc(11239);
    const attacker = player(worn, { attacking: target });
    assert.equal(attempt(attacker, target).message, undefined, "the core is given no second line");
    assert.deepEqual(attacker.said, [REFUSAL_MESSAGE, { npcId: PEEVE, line, name: "Peeve" }]);
  }
});

test("a permission check on a monster the player is not attacking says nothing", () => {
  task = null;
  const attacker = player();
  assert.equal(attempt(attacker, npc(11239)).allow, false);
  assert.deepEqual(attacker.said, []);
});

test("auto-retaliation off task is refused without a word", () => {
  task = null;
  const target = npc(11239);
  const attacker = player({}, { attacking: target, retaliating: true });
  const event = attempt(attacker, target);
  assert.equal(event.allow, false);
  assert.deepEqual(attacker.said, []);
});

test("the ordinary monsters, the cave's other monsters and NPC attackers are left alone", () => {
  task = null;
  // 415, 423, 7278, 437: the same monsters elsewhere. 7861, 7864: the cave's black dragon and ankou.
  for (const id of [415, 423, 7278, 437, 7861, 7864]) assert.equal(attempt(player(), npc(id)).allow, null, String(id));
  assert.equal(attempt(npc(11239), player()).allow, null);
  assert.equal(attempt(npc(10), npc(11239)).allow, null);
});
