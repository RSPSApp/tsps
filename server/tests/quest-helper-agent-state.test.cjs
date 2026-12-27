// Run after `yarn build`: node --test tests/quest-helper-agent-state.test.cjs
//
// What the headless snapshot gives the guide about the player and the NPCs: the guide's own name for Runecraft, what each
// NPC faces (players and NPCs are numbered apart), and the player's gender and combat level.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const QuestHelper = require("../plugins/quests/QuestHelper.plugin");
const { scene } = require("../plugins/agent/mcp/WorldLists.AgentMcp");
const registerQuestHelperTools = require("../plugins/agent/mcp/QuestHelper.AgentMcp");
const { collectQuestHelperSnapshot } = require("../plugins/quests/questhelper/Snapshot.QuestHelper");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
});

const container = () => ({ getItems: () => [] });
const player = ({ index = 7, combat = 87, look = 1 } = {}) => ({
  getUsername: () => "Fixture", getIndex: () => index,
  getLocation: () => ({ getX: () => 3206, getY: () => 3213, getZ: () => 0 }),
  getInventory: container, getEquipment: container,
  getAppearance: () => ({ getLook: () => [look] }),
  getSkillManager: () => ({
    getCombatLevel: () => combat, getCurrentLevel: () => 50, getMaxLevel: () => 40, getExperience: () => 1000,
  }),
});
const deps = (npcs) => ({ nearby: () => ({ npcs, objects: [], groundItems: [] }), items: () => [], skills: () => ({}),
  tick: () => 1, interfaceLooks: () => [] });
const npcFacing = (index, target, interactingPlayer = false) =>
  ({ index, id: 1, x: 3206, y: 3214, z: 0, interactingIndex: target, interactingPlayer });

test("the snapshot carries the player's gender and combat level", () => {
  const { localPlayer } = collectQuestHelperSnapshot(deps([]), player(), { radius: 8 });
  assert.equal(localPlayer.gender, 1);
  assert.equal(localPlayer.combatLevel, 87);
  assert.equal(collectQuestHelperSnapshot(deps([]), player({ look: 0 }), { radius: 8 }).localPlayer.gender, 0);
});

test("an NPC's target is told apart by kind where a player and an NPC share an index", () => {
  const npcs = [
    npcFacing(7, -1),
    npcFacing(20, 7, true), // this player, whose index NPC 7 shares
    npcFacing(21, 7), // NPC 7
    npcFacing(22, 8, true), // another player
    npcFacing(23, 20, true), // another player, whose index NPC 20 shares
    npcFacing(24, 999), // an NPC out of view
  ];
  const snapshot = collectQuestHelperSnapshot(deps(npcs), player({ index: 7 }), { radius: 8 });
  assert.deepEqual(snapshot.npcs.map((npc) => npc.interactingIndex), [-1, 65536 + 7, 7, -1, -1, -1]);

  const unseen = collectQuestHelperSnapshot(deps([npcFacing(20, 7)]), player({ index: 7 }), { radius: 8 });
  assert.equal(unseen.npcs[0].interactingIndex, -1, "an NPC out of view is not this player, though they share an index");
});

test("the agent's scene says whether an NPC faces a player or an NPC", () => {
  const location = { getX: () => 3206, getY: () => 3214, getZ: () => 0 };
  const faced = (isPlayer) => ({ getIndex: () => 7, isPlayer: () => isPlayer });
  const npc = (index, target) => ({
    getIndex: () => index, getId: () => 1, getLocation: () => location, getCurrentDefinition: () => undefined,
    getHitpoints: () => 1, getMaxHitpoints: () => 1, getInteractingMobile: () => target,
  });
  const world = { npcs: [npc(20, faced(true)), npc(21, faced(false)), npc(22, null)] };
  const core = { World: { getNpcsNear: () => world.npcs, getRemovedObjects: () => [] }, MapObjects: { mapObjects: new Map(), getHash: () => 0 } };
  const { npcs } = scene(core, { getLocation: () => location, getPacketSender: () => ({}) }, 8, { players: false });
  assert.deepEqual(npcs.map((seen) => [seen.interactingIndex, seen.interactingPlayer]), [[7, true], [7, false], [-1, false]]);
});

test("the agent tool sends Runecraft under the guide's name", async (t) => {
  let snapshot;
  t.mock.method(QuestHelper, "getRuntime", () => ({
    quests: () => [{ key: "a_quest", name: "A Quest" }],
    describe: () => null,
    evaluateHeadless: async (_player, options) => { snapshot = options.snapshot; return { questKey: "a_quest" }; },
  }));
  const tools = new Map();
  registerQuestHelperTools({
    core, z: require("zod").z, tool: (name, _description, _schema, handler) => tools.set(name, handler),
    player: null, find: () => player(), items: () => [],
    nearby: () => ({ npcs: [], objects: [], groundItems: [] }),
  });
  await tools.get("quest_helper")({ player: "Fixture", quest: "a_quest", radius: 8 });
  assert.deepEqual(snapshot.skills.RUNECRAFT, snapshot.skills.RUNECRAFTING);
  assert.ok(snapshot.skills.RUNECRAFT);
});
