// Raging Echoes and Demonic Pacts: the rocks and trees recorded in league recordings respawn in their recorded ticks, everything else 3x as fast
// (Wiki, Raging_Echoes_League). The trees are really chopped and the NPC really dies.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");

let core;
let next = 2400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  PM.emitServerStartup({});
});

function character(t, profile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`rsp${next}`);
  player.setProfile(profile);
  player.setRegistered(true);
  player.setLocation(new core.Location(2475, 5144, 0));
  player.needsPlacement = false;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}
after(() => PM.emitServerShutdown({}));


function worldLeague(t, type) {
  const getConfig = PM.getPluginConfig.bind(PM);
  t.mock.method(PM, "getPluginConfig", (key, fallback) => key === "league:type" ? type : getConfig(key, fallback));
}

/** A real tree felled by the Woodcutting plugin's own `depleteTree`; the delay of the TreeRespawnTask it queued. */
function stumpWait(t, treeName, at) {
  const Woodcutting = require("../plugins/skills/Woodcutting.plugin");
  const row = Woodcutting._test.TREES.find((tree) => tree.name === treeName);
  const player = character(t, "main");
  const object = new core.GameObject(row.objectIds[0], new core.Location(at.x + 1, at.y, 0), 10, 0, null);
  core.ObjectManager.register(object, true);
  t.after(() => core.ObjectManager.deregister(object, true));
  const submit = core.TaskManager.submit.bind(core.TaskManager);
  let wait = null;
  t.mock.method(core.TaskManager, "submit", (task) => {
    if (task.constructor.name === "TreeRespawnTask") wait = task.delay;
    return submit(task);
  });
  assert.equal(Woodcutting._test.depleteTree(player, object, row), true, "the tree fell");
  return wait;
}

/** The NPC really dies (`NPCDeathTask.remove`); the delay of the NPCRespawnTask it queued. */
function npcWait(t, id) {
  const npc = new NPC(id, new core.Location(3200, 3203, 0));
  const submit = core.TaskManager.submit.bind(core.TaskManager);
  let wait = null;
  t.mock.method(core.TaskManager, "submit", (task) => {
    if (task.constructor.name === "NPCRespawnTask") wait = task.getDelay?.() ?? task.delay ?? task.getTicks?.();
    return submit(task);
  });
  new NPCDeathTask(npc).remove();
  return [wait, npc.getDefinition().getRespawn()];
}

test("a chopped oak and normal tree return in their recorded ticks on league 5 and 6 worlds only; others keep the main game's", (t) => {
  const AT = { x: 3222, y: 3218 };
  worldLeague(t, 5);
  assert.equal(stumpWait(t, "oak", AT), 2, "league 5: oak 2");
  let roll = 0;
  t.mock.method(Math, "random", () => roll);
  const waits = [0, 0.3, 0.5, 0.999].map((value) => (roll = value, stumpWait(t, "normal tree", AT)));
  assert.deepEqual(waits, [14, 17, 19, 19], "normal tree 14 to 19, the upper half of the main roll all 19");
});

test("teak, mahogany, maple, yew and magic trees return in their recorded ticks on league 5 and 6 worlds only", (t) => {
  const waits = () => ["teak", "mahogany", "maple", "yew", "magic"].map((name) => stumpWait(t, name, { x: 3222, y: 3218 }));
  for (const type of [5, 6]) {
    worldLeague(t, type);
    assert.deepEqual(waits(), [2, 2, 14, 19, 19], `league ${type}`);
  }
  for (const type of [4, 0]) {
    worldLeague(t, type);
    assert.deepEqual(waits(), [15, 14, 59, 99, 199], `type ${type}: the main game's`);
  }
});

/** A grown, checked `crop` on a farming tree patch, felled by the same `depleteTree`; the ticks until the patch shows the tree again. */
function patchWait(t, player, crop, treeName) {
  const Data = require("../plugins/skills/farming/Data.Farming");
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const Woodcutting = require("../plugins/skills/Woodcutting.plugin");
  const patch = Data.CACHE.patches.find((entry) => entry.type === "TREE");
  const state = Patches.stateFor(player, patch);
  Object.assign(state, { crop, stage: Data.CROPS.get(crop).stages, status: "grown", checked: true, stump: false, weeds: 0, lives: 1,
    nextAt: Number.MAX_SAFE_INTEGER, plantExperiencePending: false });
  const object = new core.GameObject(patch.id, new core.Location(patch.x, patch.y, patch.z), 10, 0, null);
  const row = Woodcutting._test.TREES.find((tree) => tree.name === treeName);
  assert.equal(Woodcutting._test.depleteTree(player, object, row), true, `${crop} fell`);
  assert.equal(state.stump, true, `${crop}: the patch shows its stump`);
  return (state.nextAt - Date.now()) / 600;
}

// rsprox 910435 (Leagues V) ticks 4324-4420: a magic patch's stump stands at least 96 ticks; a wild magic tree returns in 19.
test("a tree felled on a farming patch keeps the main game's time on league worlds", (t) => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const player = character(t, "main");
  for (const type of [0, 4, 5, 6]) {
    worldLeague(t, type);
    const waits = ["oak", "willow", "maple", "yew", "magic"].map((name) => patchWait(t, player, name.toUpperCase(), name));
    assert.deepEqual(waits, [14, 14, 59, 99, 199], `type ${type}`);
  }
});

test("trees keep their own times on Trailblazer Reloaded and the ordinary world", (t) => {
  const { TREES } = require("../plugins/skills/Woodcutting.plugin")._test;
  const normal = TREES.find((tree) => tree.name === "normal tree");
  for (const type of [4, 0]) {
    worldLeague(t, type);
    assert.equal(stumpWait(t, "oak", { x: 3222, y: 3218 }), 14, `type ${type}: oak`);
    const wait = stumpWait(t, "normal tree", { x: 3222, y: 3218 });
    assert.ok(wait >= normal.respawnTicks && wait <= (normal.respawnTicksMax ?? normal.respawnTicks), `type ${type}: normal tree ${wait}`);
  }
});

test("a real NPC death returns after a third of its whole cycle on league 5 and 6, a tick longer than its wait", (t) => {
  worldLeague(t, 5);
  const [fast, base] = npcWait(t, 2098);
  assert.ok(base > 3, "a respawning NPC");
  assert.equal(fast, Math.floor((base + 1) / 3) - 1);
});

test("the NPC keeps its respawn on Trailblazer Reloaded", (t) => {
  worldLeague(t, 4);
  const [wait, base] = npcWait(t, 2098);
  assert.equal(wait, base);
});

test("the recorded rock times, and a third for rocks with no recording", (t) => {
  const rock = (name, ticks) => {
    const request = { object: { getId: () => 1, getLocation: () => new core.Location(3200, 3200, 0) }, rock: name, ticks };
    PM.emitCustomEvent("mining:respawn-ticks", request);
    return request.ticks;
  };
  worldLeague(t, 6);
  assert.deepEqual(["Copper rocks", "Iron rocks", "Clay rocks", "Coal rocks", "Gold rocks", "Mithril rocks"].map((name) => rock(name, 200)), [2, 2, 2, 11, 19, 19]);
  assert.equal(rock("Adamantite rocks", 300), 100);
});

/** A real rock mined out by clicking it, until it goes; the delay of the RockRespawnTask it queued. */
function rockWait(t, rockId, x, y) {
  const player = character(t, "main");
  player.setLocation(new core.Location(x, y, 0));
  player.getSkillManager().setMaxLevels(core.Skill.MINING, 99, false).setCurrentLevel(core.Skill.MINING, 99, false);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.RUNE_PICKAXE, 1), false);
  const object = new core.GameObject(rockId, new core.Location(x + 1, y, 0), 10, 0, null);
  core.ObjectManager.register(object, true);
  t.after(() => core.ObjectManager.deregister(object, true));
  const submit = core.TaskManager.submit.bind(core.TaskManager);
  let wait = null;
  t.mock.method(core.TaskManager, "submit", (task) => {
    if (task.constructor.name === "RockRespawnTask") wait = task.delay;
    return submit(task);
  });
  t.mock.method(Math, "random", () => 0);
  assert.equal(PM.emitObjectInteraction({ player, object, objectId: rockId, location: { x: x + 1, y, z: 0 }, clickType: 1, handled: false }), true);
  for (let tick = 0; tick < 40 && wait === null; tick++) core.TaskManager.process();
  return wait;
}

// Coal is 50 ticks in the main game, 11 as recorded; the Mining Guild halves whatever reaches it first.
test("a mined coal rock returns in the recorded ticks, and the Mining Guild's halving comes first", (t) => {
  worldLeague(t, 6);
  assert.equal(rockWait(t, 11366, 3200, 3203), 11);
  assert.equal(rockWait(t, 11366, 3030, 9710), 11);
});
