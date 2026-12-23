// Run after `yarn build`: node --test tests/gryphon-caves.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");

const GryphonCaves = require("../plugins/areas/GryphonCaves.plugin");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const T = GryphonCaves._test;
let core;
let events;
let area;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  events = [];
  const api = {
    core,
    emitCustomEvent: (name, payload) => {
      events.push(name);
      if (name === "slayer:on-task") payload.onTask = payload.player.onTask === true;
    },
    registerArea: (registered) => { area = registered; },
  };
  GryphonCaves.register(api);
});

function fakePlayer({ onTask = false, retaliating = false, target = null } = {}) {
  const player = {
    onTask,
    target,
    messages: [],
    chains: [],
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer: () => player,
    sendMessage: (text) => player.messages.push(text),
    getCombat: () => ({ isAutoRetaliating: () => retaliating, getTarget: () => player.target ?? null }),
    getDialogueManager: () => ({ startDialogues: (chain) => player.chains.push(chain) }),
  };
  return player;
}

function fakeNpc(name) {
  return { isPlayer: () => false, isNpc: () => true, getDefinition: () => ({ getName: () => name }) };
}

test("the task cave is an Area that covers its own gryphons and none of the other caves'", () => {
  const spawns = (SPAWNS.spawns ?? SPAWNS).filter((spawn) => [14857, 14858, 14860].includes(spawn.id) && spawn.y > 8000);
  const inside = (spawn) => area.getBoundaries().some((b) => b.inside(new core.Location(spawn.x, spawn.y, spawn.level)));
  assert.ok(spawns.some(inside) && !spawns.every(inside), "gryphons in both caves");
  // The caves stand apart on the map: the north-western one ends well short of x 3200.
  for (const spawn of spawns) assert.equal(inside(spawn), spawn.id !== 14860 && spawn.x > 3200, `${spawn.id} at ${spawn.x},${spawn.y}`);
  assert.ok(inside({ x: 3237, y: 8882, level: 0 }), "the way in lands inside");
});

test("an attack on a gryphon without a task is refused with Elder Kelmo's message and line", () => {
  for (const name of ["Gryphon", "Dire gryphon"]) {
    const npc = fakeNpc(name);
    const player = fakePlayer({ target: npc });
    assert.equal(area.canAttack(player, npc), false, name);
    assert.deepEqual(player.messages, [T.KELMO_MESSAGE]);
    const line = player.chains[0].getDialogues().get(0);
    assert.equal(line.getNpcId(), core.NpcIdentifiers.ELDER_KELMO);
    assert.equal(line.getText(), T.KELMO_LINE);
  }
});

test("a player whose Slayer task covers gryphons, or any other target, is left alone", () => {
  assert.equal(area.canAttack(fakePlayer({ onTask: true }), fakeNpc("Gryphon")), null);
  assert.equal(area.canAttack(fakePlayer(), fakeNpc("Ice spider")), null);
});

test("auto-retaliation and permission probes are refused in silence", () => {
  const npc = fakeNpc("Gryphon");
  for (const player of [fakePlayer({ retaliating: true, target: npc }), fakePlayer({ target: fakeNpc("Gryphon") }), fakePlayer()]) {
    assert.equal(area.canAttack(player, npc), false);
    assert.deepEqual(player.messages, []);
    assert.equal(player.chains.length, 0);
  }
});
