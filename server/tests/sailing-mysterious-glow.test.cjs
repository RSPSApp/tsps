// Run after `yarn build`: node --test tests/sailing-mysterious-glow.test.cjs
// The mysterious glow (Wiki: Mysterious glow, Ocean encounters; rsprox recordings rev 231-238): a chain of glows for
// doubling Sailing experience, then a gem on the deck, against the recorded ticks.
const assert = require("node:assert/strict");
const { before, beforeEach, afterEach, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
before(() => CachePipeline.initialize());

const { BoatMoveMode } = require("../dist/game/content/sailing/Boat");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { Animation } = require("../dist/game/model/Animation");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");
const { Skill } = require("../dist/game/model/Skill");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { World } = require("../dist/game/World");
const encounters = require("../plugins/skills/sailing/ClueTurtle.Sailing");
const glow = require("../plugins/skills/sailing/MysteriousGlow.Sailing");
const { boatType } = require("../plugins/skills/sailing/SailingContent.Sailing");
const { runs: trialRuns } = require("../plugins/skills/sailing/barracudatrials/Common.BarracudaTrials");

const INDEX = 7;
const NORTH = 1024;
const TILE = 100;
const GLOW = 15115;
const APPEAR = 13559;
const FADE = 13560;

const real = {};
let boat;
let player;
let npcs;
let sailable;
let now;
let level;
let aboard;
/** `[tick, sound]`, `[tick, experience]` for the player. */
let sounds;
let experience;

/** A repeatable stand-in for Math.random. */
function seeded(seed = 1) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function launch(type) {
  if (boat) BoatManager.dispose(boat);
  boat = BoatManager.spawn(INDEX, { ...boatType(type), stats: { baseSpeed: 320, speedCap: 384, speedBoostDuration: 30 } },
    { fineX: TILE * 128 + 64, fineY: TILE * 128 + 64, level: 0, angle: NORTH });
  boat.helmPlayerId = INDEX;
  boat.moveMode = BoatMoveMode.Full;
}

beforeEach(() => {
  glow.glows.clear();
  npcs = [];
  sounds = [];
  experience = [];
  now = 0;
  level = 77;
  aboard = true;
  sailable = () => true;
  World.getItems().length = 0;
  player = {
    registered: true,
    getIndex: () => INDEX,
    getUsername: () => "Sailor",
    getArea: () => null,
    getPrivateArea: () => null,
    getLocation: () => new Location(boat.deckBaseX + 3, boat.deckBaseY + 4, 1),
    isRegistered: () => player.registered,
    sendMessage: (text) => assert.fail(`no message is recorded, but got: ${text}`),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => (skill === Skill.SAILING ? level : 1),
      addExperiences: (skill, amount) => { assert.equal(skill, Skill.SAILING); experience.push([now, amount]); },
    }),
    getPacketSender: () => ({ sendSoundEffect: (id) => sounds.push([now, id]) }),
  };
  Object.assign(real, {
    getPlayers: World.getPlayers, getPlayerByName: World.getPlayerByName,
    instanceAboard: Sailing.instanceAboard, activeBoat: Sailing.activeBoat,
  });
  World.getPlayers = () => ({ get: (index) => (index === INDEX ? player : undefined) });
  World.getPlayerByName = () => null;
  Sailing.instanceAboard = (who) => (who === player && aboard ? boat : undefined);
  Sailing.activeBoat = () => undefined;
  launch("skiff");
  encounters.attach({
    core: {
      Sailing, Animation, BoatMoveMode, Item, ItemIdentifiers, ItemOnGroundManager, Location, Skill,
      BoatManager: {
        all: () => [boat],
        getSpec: (of) => BoatManager.getSpec(of),
        isSailable: (x, y) => sailable(x, y),
      },
      World: { getPlayers: () => World.getPlayers(), getRemoveNPCQueue: () => ({ push: (npc) => { npc.gone = now; } }) },
    },
    spawnNpc: (definition) => {
      const npc = {
        ...definition, born: now, animations: [],
        getSize: () => 1,
        getLocation: () => new Location(definition.x, definition.y, definition.z),
        isRegistered: () => npc.gone === undefined,
        performAnimation: (animation) => npc.animations.push([now, animation.getId()]),
      };
      npcs.push(npc);
      return npc;
    },
  });
});

afterEach(() => {
  trialRuns.delete(player);
  World.getPlayers = real.getPlayers;
  World.getPlayerByName = real.getPlayerByName;
  Sailing.instanceAboard = real.instanceAboard;
  Sailing.activeBoat = real.activeBoat;
  World.getItems().length = 0;
  BoatManager.dispose(boat);
  boat = undefined;
});

const roll = seeded();

/** Runs ticks `now`..`last`, doing `actions[tick]` before its tick. */
function play(last, actions = {}) {
  for (; now <= last; now++) {
    actions[now]?.();
    glow.onTick(roll);
  }
}

/** Puts the boat's middle on a tile. */
function sailTo({ x, y }) {
  boat.fineX = x * 128 + 64;
  boat.fineY = y * 128 + 64;
}

const latest = () => npcs[npcs.length - 1];
const far = () => ({ x: boat.tileX, y: boat.tileY + 25, z: 0 });

/** Sails onto every glow of a chain, one each 5 ticks. */
function finish() {
  now = 0;
  glow.spawn(player, far());
  for (let i = 0; i < 20 && glow.glows.size; i++) play(now + 4, { [now + 4]: () => sailTo(latest()) });
}

test("the recorded chain: 8 experience doubling to 512, a new glow with each, then a gem (rsprox 235/944 t7273)", () => {
  // The ticks its glows were reached on, from the first glow's spawn at t7273.
  const reached = [11, 18, 24, 29, 34, 37, 44];
  glow.spawn(player, far());
  assert.deepEqual(npcs.map((npc) => [npc.id, npc.animations]), [[GLOW, [[0, APPEAR]]]]);
  play(46, Object.fromEntries(reached.map((tick) => [tick, () => sailTo(latest())])));
  assert.deepEqual(experience, reached.map((tick, i) => [tick, 8 * 2 ** i]));
  assert.deepEqual(sounds, [[0, 10969], ...reached.slice(0, -1).map((tick) => [tick, 10970]), [44, 2655]]);
  assert.deepEqual(npcs.map((npc) => npc.born), [0, ...reached.slice(0, -1)], "the next comes as the last is reached");
  assert.deepEqual(npcs.map((npc) => npc.animations), npcs.map((npc, i) => [[npc.born, APPEAR], [reached[i], FADE]]));
  assert.deepEqual(npcs.map((npc) => npc.gone), reached.map((tick) => tick + 1), "gone the tick after it is reached");
  assert.equal(glow.glows.size, 0);
  assert.equal(World.getItems().length, 1);
  const [gem] = World.getItems();
  assert.equal(gem.getItem().getAmount(), 1);
  assert.equal(gem.getOwner(), "Sailor");
  const timing = ItemOnGroundManager.getTiming(gem);
  assert.equal(timing.privateUntilTick - timing.createdTick, 100);
  assert.equal(timing.expiresTick - timing.createdTick, 200);
});

test("a glow one tile from the deck is reached and one two tiles off is not, as recorded", () => {
  // The boat's recorded place on the tick before a glow was reached and on the tick it was.
  for (const [type, glowAt, places] of [
    ["skiff", [2992, 2881], [[2993.75, 2884.25, 256], [2991.5, 2882, 256]]], // 235/3837 t8319-8320
    ["sloop", [1535, 2850], [[1532.75, 2848.25, 1024], [1533.75, 2850.5, 1152]]], // 235/944 t7301-7302
  ]) {
    launch(type);
    glow.glows.clear();
    experience.length = 0;
    now = 0;
    glow.spawn(player, { x: glowAt[0], y: glowAt[1], z: 0 });
    const lie = ([x, y, angle]) => () => Object.assign(boat, { fineX: x * 128, fineY: y * 128, angle });
    play(0, { 0: lie(places[0]) });
    assert.deepEqual(experience, [], `${type}: two tiles off`);
    play(1, { 1: lie(places[1]) });
    assert.deepEqual(experience, [[1, 8]], `${type}: a tile off`);
  }
});

test("the number of glows grows with the Sailing level (Wiki; recorded at 45, 53, 55 and 77)", () => {
  for (const [at, last] of [[1, 64], [23, 64], [40, 64], [41, 128], [45, 128], [55, 128], [60, 128], [61, 256], [70, 256],
    [71, 512], [77, 512], [80, 512], [81, 1024], [90, 1024], [91, 2048], [99, 2048]]) {
    level = at;
    experience.length = 0;
    World.getItems().length = 0;
    finish();
    const amounts = experience.map(([, amount]) => amount);
    assert.equal(amounts[0], 8);
    assert.equal(amounts[amounts.length - 1], last, `level ${at}`);
    assert.equal(amounts.reduce((sum, amount) => sum + amount, 0), 2 * last - 8, "the Wiki's total");
    assert.equal(World.getItems().length, 1);
  }
});

test("the gem lands on a tile of the deck's front row, on a skiff and on a sloop (8 recorded)", () => {
  for (const [type, row, columns] of [["skiff", 2, [3, 4]], ["sloop", 5, [2, 3, 4]], ["raft", 2, [3]]]) {
    launch(type);
    World.getItems().length = 0;
    for (let i = 0; i < 30; i++) finish();
    const at = World.getItems().map((item) => item.getPosition());
    assert.equal(at.length, 30);
    assert.ok(at.every((tile) => tile.getY() - boat.deckBaseY === row && tile.getZ() === 1), type);
    assert.deepEqual([...new Set(at.map((tile) => tile.getX() - boat.deckBaseX))].sort(), columns, type);
  }
});

test("the gems recorded at a level can come at it, and dragonstones only at the highest", () => {
  const gems = (at) => {
    const random = seeded(5);
    return new Set(Array.from({ length: 2000 }, () => glow.rollGem(at, random)));
  };
  const { UNCUT_SAPPHIRE, UNCUT_OPAL, UNCUT_RUBY, UNCUT_RED_TOPAZ, UNCUT_DRAGONSTONE } = ItemIdentifiers;
  for (const at of [45, 53, 55]) assert.ok(gems(at).has(UNCUT_SAPPHIRE) && gems(at).has(UNCUT_OPAL));
  assert.ok(gems(77).has(UNCUT_RUBY) && gems(77).has(UNCUT_RED_TOPAZ));
  assert.ok(!gems(90).has(UNCUT_DRAGONSTONE));
  assert.ok(gems(91).has(UNCUT_DRAGONSTONE));
  assert.equal(new Set([1, 77, 85, 99].flatMap((at) => [...gems(at)])).size, 7, "all seven gems");
});

test("the next glow is 7 to 15 tiles from the last, ahead of the boat whichever way it faces, and clear of it", () => {
  for (const [angle, ahead] of [[0, [0, -1]], [512, [-1, 0]], [NORTH, [0, 1]], [1536, [1, 0]]]) {
    boat.angle = angle;
    for (let i = 0; i < 50; i++) {
      glow.glows.clear();
      glow.spawn(player, { x: boat.tileX, y: boat.tileY, z: 0 });
      const first = latest();
      play(now);
      const next = latest();
      assert.notEqual(next, first);
      const dx = next.x - first.x;
      const dy = next.y - first.y;
      const distance = Math.hypot(dx, dy);
      assert.ok(distance >= 6 && distance <= 16, `${distance} tiles`);
      assert.ok(dx * ahead[0] + dy * ahead[1] >= -1, `${dx},${dy} at angle ${angle}`);
      play(now);
      assert.equal(latest(), next, "not reached where the boat lies");
    }
  }
});

test("with no open water for the next glow the chain ends there, gem and all", () => {
  glow.spawn(player, far());
  sailable = () => false;
  play(6, { 4: () => sailTo(latest()) });
  assert.deepEqual(experience, [[4, 8]]);
  assert.deepEqual(sounds, [[0, 10969], [4, 2655]]);
  assert.equal(npcs.length, 1);
  assert.equal(World.getItems().length, 1);
});

test("the first glow waits 100 ticks and the next ones 17, then go without a fade or a gem", () => {
  glow.spawn(player, far()); // after tick 0's onTick, as the encounter timers do
  now = 1;
  play(99);
  assert.equal(npcs[0].gone, undefined);
  play(101);
  assert.equal(npcs[0].gone, 100);
  now = 0;
  glow.spawn(player, far());
  now = 1;
  play(30, { 4: () => sailTo(latest()) });
  assert.equal(npcs.length, 3);
  assert.equal(npcs[2].gone, 21);
  assert.deepEqual([npcs[0], npcs[2]].map((npc) => npc.animations.map(([, id]) => id)), [[APPEAR], [APPEAR]]);
  assert.equal(World.getItems().length, 0);
  assert.equal(glow.glows.size, 0);
});

test("only the boat reaches it, on its own level, with its player aboard and registered", () => {
  const under = () => ({ x: boat.tileX, y: boat.tileY, z: 0 });
  glow.spawn(player, { ...under(), x: boat.tileX + 5 });
  glow.spawn(player, { ...under(), z: 1 });
  play(5);
  assert.deepEqual(experience, []);
  aboard = false;
  glow.spawn(player, under());
  play(10);
  assert.deepEqual(experience, []);
  aboard = true;
  player.registered = false;
  play(11);
  assert.deepEqual(experience, []);
  assert.equal(glow.glows.size, 0, "a player who logs out loses them");
  assert.ok(npcs.every((npc) => npc.gone === 11));
});

test("an encounter brings a glow ahead of a moving boat, but not in a Barracuda Trial", () => {
  const rolls = () => {
    // The timer's 1/6 roll, then the glow's share of the list (60% to 72%), then where it appears.
    const values = [0, 0.65];
    return () => values.shift() ?? 0.5;
  };
  encounters.timers.delete(player);
  let random = rolls();
  for (let i = 0; i < 120; i++) encounters.onTick(random);
  assert.equal(glow.glows.size, 1);
  assert.equal(latest().id, GLOW);
  assert.ok(latest().y - boat.tileY >= 21 && latest().y - boat.tileY <= 29);
  glow.glows.clear();
  trialRuns.set(player, {});
  random = rolls();
  for (let i = 0; i < 120; i++) encounters.onTick(random);
  assert.equal(glow.glows.size, 0);
  glow.spawn(player, { x: boat.tileX, y: boat.tileY, z: 0 });
  play(3);
  assert.deepEqual(experience, [], "one met before the trial isn't reached in it");
});

test("the glows are real NPCs in the world and are removed from it", () => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  new NpcDefinitionLoader().load();
  const sea = { x: 2990, y: 3000, z: 0 };
  RegionManager.init();
  for (const x of [2944, 3008]) for (const y of [2944, 3008]) RegionManager.loadMapFiles(x, y);
  encounters.attach(PluginManager.createApi("MysteriousGlowTest"));
  sailTo({ x: sea.x, y: sea.y - 25 });
  glow.spawn(player, sea);
  const queue = World.getRemoveNPCQueue();
  const removed = queue.length;
  const seen = new Set();
  for (let i = 0; i < 20 && glow.glows.size; i++) {
    const [[npc]] = [...glow.glows].slice(-1);
    seen.add(npc);
    assert.equal(npc.getId(), GLOW);
    sailTo({ x: npc.getLocation().getX(), y: npc.getLocation().getY() });
    glow.onTick(roll);
  }
  assert.deepEqual(experience.map(([, amount]) => amount), [8, 16, 32, 64, 128, 256, 512]);
  assert.equal(seen.size, 7);
  assert.equal(queue.length - removed, 7);
  assert.equal(World.getItems().length, 1);
  for (const npc of seen) World.getNpcs().remove(npc);
  queue.length = removed;
});
