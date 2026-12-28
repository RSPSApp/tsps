// Run after `yarn build`: node --test tests/stronghold-slayer-cave.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");

const Cave = require("../plugins/areas/StrongholdSlayerCave.plugin");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const { LINE, QUIET_TICKS, MONSTERS } = Cave._test;
const NIEVE_MESSAGE = "Nieve wants you to stick to your Slayer assignments.";
/** Combat always names the method it attacks with; a permission probe names none. */
const METHOD = {};
let core;
let area;
let now = 1000;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = { ...PluginManager.getCoreApi(), World: { getProcessCycle: () => now } };
  Cave.register({
    core,
    emitCustomEvent: (name, payload) => {
      if (name === "slayer:on-task") payload.onTask = payload.player.onTask === true;
      if (name === "quest:is-complete") payload.complete = payload.key === "monkey_madness_ii" && payload.player.finishedMm2 === true;
    },
    registerArea: (registered) => { area = registered; },
  });
});

function fakePlayer({ onTask = false, finishedMm2 = false, retaliating = false, target = null } = {}) {
  const player = {
    onTask,
    finishedMm2,
    retaliating,
    target,
    messages: [],
    chains: [],
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer: () => player,
    sendMessage: (text) => player.messages.push(text),
    getCombat: () => ({ isAutoRetaliating: () => player.retaliating, getTarget: () => player.target }),
    getDialogueManager: () => ({ startDialogues: (chain) => player.chains.push(chain) }),
  };
  return player;
}

function fakeNpc(name) {
  return { isPlayer: () => false, isNpc: () => true, getDefinition: () => ({ getName: () => name }) };
}

const inside = (x, y, z = 0) => area.getBoundaries().some((boundary) => boundary.inside(new core.Location(x, y, z)));

test("the Area holds every monster of the cave and none of Brimstail's cave", () => {
  const spawns = (SPAWNS.spawns ?? SPAWNS).filter((spawn) => spawn.level === 0 && MONSTERS.has(spawn.name)
    && spawn.x >= 2370 && spawn.x <= 2510 && spawn.y >= 9744 && spawn.y <= 9850);
  assert.equal(spawns.length, 58);
  for (const spawn of spawns) assert.ok(inside(spawn.x, spawn.y), `${spawn.name} at ${spawn.x},${spawn.y}`);
  assert.ok(inside(2429, 9824), "where the entrance lands");
  assert.ok(!inside(2409, 9812), "where Brimstail's entrance lands");
  assert.ok(!inside(2409, 9817), "Brimstail");
  assert.ok(!inside(2464, 9897), "the Grand Tree's tunnels");
});

test("an attack without a task is refused with Nieve's recorded message, line and chat head", () => {
  for (const name of MONSTERS) {
    const npc = fakeNpc(name);
    const player = fakePlayer({ target: npc });
    assert.equal(area.canAttack(player, npc, METHOD), false, name);
    assert.deepEqual(player.messages, [NIEVE_MESSAGE]);
    assert.equal(player.chains.length, 1);
    const said = player.chains[0].getDialogues().get(0);
    assert.equal(said.getNpcId(), 6797);
    assert.equal(said.getText(), LINE);
    assert.equal(core.CacheDefinitions.getSeqId("chatang2"), 615, "the recorded chat head animation");
  }
});

test("Steve has taken over after Monkey Madness II", () => {
  const npc = fakeNpc("Hellhound");
  const player = fakePlayer({ target: npc, finishedMm2: true });
  assert.equal(area.canAttack(player, npc, METHOD), false);
  assert.deepEqual(player.messages, ["Steve wants you to stick to your Slayer assignments."]);
  assert.equal(player.chains[0].getDialogues().get(0).getNpcId(), 6798);
});

test("a task for the monster, or a target the cave doesn't guard, is left alone", () => {
  const hound = fakeNpc("Hellhound");
  const onTask = fakePlayer({ onTask: true, target: hound });
  assert.equal(area.canAttack(onTask, hound, METHOD), null);
  assert.equal(area.refusesOffTask(onTask, hound), false);
  assert.deepEqual(onTask.messages, []);
  assert.equal(area.canAttack(fakePlayer(), fakeNpc("Rat")), null);
  assert.equal(area.canAttack(hound, fakePlayer()), null, "the monsters may attack");
});

test("hitting back is refused aloud once, then silently until it has been quiet long enough (rsprox.com 77f662f5, 448f01bb)", () => {
  const npc = fakeNpc("Aberrant spectre");
  const player = fakePlayer({ retaliating: true, target: npc });
  const start = now;
  const attackAt = (offset) => {
    now = start + offset;
    assert.equal(area.canAttack(player, npc, METHOD), false);
    return player.messages.length;
  };
  assert.equal(attackAt(0), 1, "the first is spoken");
  for (const offset of [3, 7, 11, 15, 19, 23, 27, 31, 35]) assert.equal(attackAt(offset), 1, `+${offset}`);
  assert.equal(attackAt(QUIET_TICKS - 1), 1);
  assert.equal(attackAt(156), 2, "spoken again, as recorded");
  assert.equal(player.chains.length, 2);
});

test("the player's own click is answered, then not again until it has been quiet long enough", () => {
  const npc = fakeNpc("Fire giant");
  const player = fakePlayer({ target: npc });
  const start = now;
  const clickAt = (offset) => {
    now = start + offset;
    assert.equal(area.canAttack(player, npc, METHOD), false, "the attack is refused every time");
    return player.messages.length;
  };
  assert.equal(clickAt(0), 1);
  for (const offset of [1, 4, 16, 56, QUIET_TICKS - 1]) assert.equal(clickAt(offset), 1, `+${offset}`);
  assert.equal(clickAt(QUIET_TICKS), 2);
});

test("a permission probe is refused in silence, also about the monster the player is attacking", () => {
  const npc = fakeNpc("Bloodveld");
  const probes = [[npc, undefined], [null, METHOD], [fakeNpc("Bloodveld"), METHOD]];
  for (const [target, method] of probes) {
    const player = fakePlayer({ target });
    assert.equal(area.canAttack(player, npc, method), false);
    assert.equal(area.refusesOffTask(player, npc), true);
    assert.deepEqual(player.messages, []);
    assert.equal(player.chains.length, 0);
  }
});
