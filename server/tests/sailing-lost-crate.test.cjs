// Run after `yarn build`: node --test tests/sailing-lost-crate.test.cjs
// Lost crates (Wiki: Lost crate, Ocean encounters; rsprox recordings rev 231-242): the tiers and their loot, and
// Retrieve from the deck, picked up beside the boat or netted and dragged in, against the recorded ticks.
const assert = require("node:assert/strict");
const { before, beforeEach, afterEach, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
before(() => CachePipeline.initialize());

const { BoatMoveMode } = require("../dist/game/content/sailing/Boat");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { Animation } = require("../dist/game/model/Animation");
const { Graphic } = require("../dist/game/model/Graphic");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");
const { Skill } = require("../dist/game/model/Skill");
const { Task } = require("../dist/game/task/Task");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { World } = require("../dist/game/World");
const encounters = require("../plugins/skills/sailing/ClueTurtle.Sailing");
const crate = require("../plugins/skills/sailing/LostCrate.Sailing");
const { boatType } = require("../plugins/skills/sailing/SailingContent.Sailing");
const { runs: trialRuns } = require("../plugins/skills/sailing/barracudatrials/Common.BarracudaTrials");

const INDEX = 7;
const NORTH = 1024;
const TILE = 100;
const NET = 13273;
const PICK_UP = 827;

const real = {};
let boat;
let player;
let npcs;
let projectiles;
let now;
let level;
let room;
let questDone;
let handlers;
/** `[tick, what, value]` as it happens. */
let log;

function clearTasks() {
  while (TaskManager.pendingTasks.shift() != null);
  TaskManager.activeTasks.length = 0;
}

/** A player on the boat's deck who walks a tile a tick along the route they are given. */
function sailor(name, deckX, deckY) {
  let at = new Location(boat.deckBaseX + deckX, boat.deckBaseY + deckY, 1);
  const who = {
    name, registered: true, aboard: true, route: [], items: [], boxes: [], messages: [],
    getIndex: () => INDEX,
    isRegistered: () => who.registered,
    getArea: () => (who.aboard ? BoatManager.getDeck(boat) : null),
    getPrivateArea: () => null,
    getLocation: () => at,
    getSize: () => 1,
    step() { if (who.route.length) at = who.route.shift(); },
    walkTo(x, y) {
      who.route = [];
      let [cx, cy] = [at.getX(), at.getY()];
      while (cx !== x || cy !== y) {
        cx += Math.sign(x - cx);
        cy += Math.sign(y - cy);
        who.route.push(new Location(cx, cy, 1));
      }
    },
    getMovementQueue: () => ({ reset: () => { who.route = []; }, isMovings: () => who.route.length > 0, size: () => who.route.length }),
    setPositionToFace: (tile) => { who.facing = [tile.getX(), tile.getY()]; },
    sendMessage: (text) => who.messages.push(text),
    performAnimation: (animation) => log.push([now, "player", animation.getId()]),
    performGraphicInSlot: (slot, graphic) => log.push([now, `player slot ${slot}`, graphic.getId()]),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => (skill === Skill.SAILING ? level : 1),
      addExperiences: (skill, amount) => { assert.equal(skill, Skill.SAILING); log.push([now, "experience", amount]); },
    }),
    getInventory: () => ({
      canTake: () => room,
      forceAdd: (_player, item) => { who.items.push([item.getId(), item.getAmount()]); log.push([now, "item", item.getId()]); },
    }),
    getDialogueManager: () => ({ startDialogues: (chain) => who.boxes.push(chain.entry) }),
    getPacketSender: () => ({ sendSoundEffect: (id) => log.push([now, "sound", id]) }),
  };
  return who;
}

beforeEach(() => {
  clearTasks();
  crate.crates.clear();
  npcs = [];
  projectiles = [];
  log = [];
  now = 0;
  level = 55;
  room = true;
  questDone = true;
  handlers = {};
  const skiff = boatType("skiff");
  boat = BoatManager.spawn(INDEX, { ...skiff, stats: { baseSpeed: 320, speedCap: 384, speedBoostDuration: 30 } },
    { fineX: TILE * 128 + 64, fineY: TILE * 128 + 64, level: 0, angle: NORTH });
  boat.helmPlayerId = INDEX;
  boat.moveMode = BoatMoveMode.Full;
  player = sailor("owner", 4, 5); // at the helm
  Object.assign(real, { getPlayers: World.getPlayers, instanceAboard: Sailing.instanceAboard, activeBoat: Sailing.activeBoat });
  World.getPlayers = () => ({ get: (index) => (index === INDEX ? player : undefined) });
  Sailing.instanceAboard = (who) => (who === player ? boat : undefined);
  Sailing.activeBoat = () => undefined;
  encounters.register({
    core: {
      Sailing, Animation, Graphic, BoatMoveMode, Item, ItemIdentifiers, Location, Skill, Task, TaskManager,
      Projectile: class {
        static centreOf(npc) { return npc.getLocation(); }
        constructor(from, to, target, id, start, end) { this.shot = [now, id, start, end]; }
        withAngle() { return this; }
        withProgress() { return this; }
        sendProjectile() { projectiles.push(this.shot); }
      },
      PathFinder: { calculateWalkRoute: (who, x, y) => who.walkTo(x, y) },
      DialogueChainBuilder: class { add(entry) { this.entry = entry; return this; } },
      ItemStatementDialogue: class { constructor(_index, itemId, text) { Object.assign(this, { itemId, text }); } },
      PlayerRights: { DEVELOPER: 1 },
      PluginManager: { emitCustomEvent: (name, request) => { if (name === "quest:is-complete" && request.key !== undefined) request.complete = questDone; } },
      BoatManager: {
        all: () => [boat],
        getSpec: (of) => BoatManager.getSpec(of),
        getBoatAboard: (who) => BoatManager.getBoatAboard(who),
        rootLocation: (who) => BoatManager.rootLocation(who),
        deckTileToward: (who, npc) => BoatManager.deckTileToward(who, npc),
        isSailable: () => true,
        isUnderHull: (of, x, y) => BoatManager.isUnderHull(of, x, y),
      },
      World: { getPlayers: () => World.getPlayers(), getRemoveNPCQueue: () => ({ push: (npc) => { npc.gone = now; } }) },
    },
    spawnNpc: (definition) => {
      let at = new Location(definition.x, definition.y, definition.z);
      const npc = {
        id: definition.id, steps: [],
        getId: () => definition.id,
        getSize: () => 1,
        getLocation: () => at,
        isRegistered: () => npc.gone === undefined,
        performGraphicInSlot: (slot, graphic) => log.push([now, `crate slot ${slot}`, graphic.getId()]),
        setScriptedMovement() {}, setFlag() {},
        getMovementQueue: () => ({ reset() {}, walkStep: (dx, dy) => { npc.steps.push(now); at = new Location(at.getX() + dx, at.getY() + dy, 0); } }),
      };
      npcs.push(npc);
      return npc;
    },
    emitCustomEvent: (name) => { if (name === "sailing:leave-helm") log.push([now, "leaves the helm", 0]); },
    onServerStartup() {}, onCustomEvent() {}, onPlayerLogout() {}, onPlayerLogin() {}, onItemOnNpc() {}, persistAttribute() {},
    registerCommand: (name, run) => { handlers[name] = run; },
    onNpcRoute: (run) => { handlers.route = run; },
    onNpcInteraction() {},
    onAnyNpcInteraction: ({ Retrieve }) => { handlers.retrieve = Retrieve; },
  });
});

afterEach(() => {
  trialRuns.delete(player);
  World.getPlayers = real.getPlayers;
  Sailing.instanceAboard = real.instanceAboard;
  Sailing.activeBoat = real.activeBoat;
  BoatManager.dispose(boat);
  clearTasks();
});

/** A repeatable stand-in for Math.random. */
function seeded(seed = 1) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Runs ticks up to `last` as the world does: tasks, then the player's turn (a click, then a step). */
function play(last, actions = {}) {
  for (; now <= last; now++) {
    TaskManager.process();
    actions[now]?.();
    player.step();
  }
}

const tier = (key) => crate.TIERS.find((candidate) => candidate.key === key);
/** The sea tile under the front of the deck, where the player ends up for a crate ahead. */
const bow = () => boat.deckTileToWorld(boat.deckBaseX + 4, boat.deckBaseY + 2);

/** A crate `ahead` tiles past the deck's front row. */
function crateAhead(ahead, key = "oak", kind = "runes", owner = player) {
  const at = bow();
  const npc = crate.spawn(owner, { x: at.x, y: at.y + ahead, z: 0 }, seeded(), tier(key));
  crate.crates.get(npc).kind = kind;
  log.length = 0;
  return npc;
}

const click = (npc, who = player) => handlers.retrieve({ player: who, npc, handled: false });
const at = (what) => log.filter(([, kind]) => kind === what).map(([tick, , value]) => [tick, value]);

test("a netted crate, as recorded (rsprox 235/907 t5207): thrown on arrival, dragged in 4 tiles, picked up, looted", () => {
  const npc = crateAhead(4);
  play(12, { 0: () => assert.equal(click(npc), true) });
  assert.deepEqual(at("leaves the helm"), [[0, 0]]);
  assert.deepEqual(at("player"), [[3, NET], [10, PICK_UP]]);
  assert.deepEqual(at("player slot 1"), [[3, 3519]]);
  assert.deepEqual(projectiles, [[3, 3520, 30, 90]]);
  assert.deepEqual(at("crate slot 5"), [[6, 3521], [7, 3522], [8, 3522], [9, 3522], [10, 3523]]);
  assert.deepEqual(npc.steps, [7, 8, 9, 10]);
  assert.deepEqual(at("item"), [[11, ItemIdentifiers.LAW_RUNE]]);
  assert.deepEqual(player.items, [[563, 10]]);
  assert.deepEqual(at("experience"), [[11, 50]]);
  assert.deepEqual(player.boxes.map((box) => [box.itemId, box.text]),
    [[563, "This appears to have been a shipment of runes. You take what's left of them."]]);
  assert.equal(npc.gone, 11);
  assert.equal(crate.crates.size, 0);
  assert.deepEqual(player.messages, []);
});

test("a crate two tiles off is dragged two (944 t2047)", () => {
  const npc = crateAhead(2);
  play(12, { 0: () => click(npc) });
  assert.deepEqual(npc.steps, [7, 8]);
  assert.deepEqual(at("player"), [[3, NET], [8, PICK_UP]]);
  assert.deepEqual(at("item").map(([tick]) => tick), [9]);
});

/** Puts the player on a deck tile of a sloop lying as recorded. */
function aboardSloop([x, y, angle], deckX, deckY) {
  BoatManager.dispose(boat);
  boat = BoatManager.spawn(INDEX, { ...boatType("sloop"), stats: { baseSpeed: 320, speedCap: 384, speedBoostDuration: 30 } },
    { fineX: x * 128, fineY: y * 128, level: 0, angle });
  player = sailor("owner", deckX, deckY);
}
const crateAt = (x, y) => {
  const npc = crate.spawn(player, { x, y, z: 0 }, seeded(), tier("wooden"));
  crate.crates.get(npc).kind = "runes";
  log.length = 0;
  return npc;
};

test("a crate under the deck's edge is picked up without the net (940 t423-428)", () => {
  aboardSloop([2856, 2267.75, 512], 3, 9);
  const npc = crateAt(2857, 2266);
  play(12, { 0: () => click(npc) });
  assert.deepEqual(player.messages, []);
  const [[picked]] = at("player");
  assert.deepEqual(at("player"), [[picked, PICK_UP]]);
  assert.deepEqual(projectiles, []);
  assert.deepEqual(npc.steps, []);
  assert.deepEqual(player.items, [[558, 80]]);
  assert.deepEqual(at("experience"), [[picked + 1, 25]]);
  assert.equal(npc.gone, picked + 1);
});

test("what live calls under the boat, and what it doesn't, by the boat's recorded position", () => {
  const cases = [
    ["940 t2649, off the bow", [2675.25, 3191.25, 768], 2672, 3195, true],
    ["940 t5380, at the side", [2708.25, 2630.75, 1536], 2707, 2632, true],
    ["940 t9958, off the bow", [2329.5, 2176.75, 384], 2325, 2173, true],
    ["940 t428, the deck's outer row", [2856, 2267.75, 512], 2857, 2266, false],
    ["940 t5390, past the stern", [2711.25, 2630.75, 1536], 2707, 2632, false],
    ["944 t1029, beside", [1778.5, 2695.25, 1024], 1780, 2696, false],
    ["944 t2047, beside", [2294.5, 2759.75, 1536], 2292, 2756, false],
  ];
  for (const [name, position, x, y, under] of cases) {
    aboardSloop(position, 3, 9);
    assert.equal(encounters.underTheBoat(player, crateAt(x, y)), under, name);
  }
});

test("each tier's crate, level, experience and loot are the Wiki's, and exist in the cache", () => {
  const strip = (name) => String(name).replace(/<[^>]*>/g, "");
  assert.deepEqual(crate.TIERS.map(({ npc, level: from, xp }) => [strip(CacheDefinitions.getNpc(npc).name), from, xp]), [
    ["Lost wooden crate", 5, 25], ["Lost oak crate", 26, 50], ["Lost teak crate", 51, 150],
    ["Lost mahogany crate", 71, 235], ["Lost camphor crate", 86, 335], ["Lost ironwood crate", 95, 450]]);
  const loot = crate.TIERS.map((entry) => Object.keys(crate.KINDS).map((kind) => {
    const [name, amount = 1] = entry.loot[kind];
    const id = ItemIdentifiers[name];
    assert.ok(Number.isInteger(id), name);
    assert.equal(ItemDefinition.forId(id).isNoted(), false, name);
    if (amount > 1) assert.equal(ItemDefinition.forId(id).isStackable(), true, name);
    return `${amount} ${CacheDefinitions.getItem?.(id)?.name ?? ItemDefinition.forId(id).getName()}`;
  }));
  assert.deepEqual(loot, [
    ["40 Steel arrow", "20 Sawmill coupon (wood plank)", "6 Sweetcorn seed", "1 Strength potion(4)", "1 Leather", "1 Steel scimitar", "1 Silver bar", "80 Mind rune"],
    ["40 Mithril arrow", "12 Sawmill coupon (oak plank)", "2 Willow seed", "1 Superantipoison(2)", "1 Snakeskin", "1 Black warhammer", "1 Gold bar", "10 Law rune"],
    ["40 Adamant arrow", "1 Teak plank", "2 Ranarr seed", "1 Prayer potion(4)", "1 Green dragon leather", "1 Adamant scimitar", "1 Mithril bar", "100 Chaos rune"],
    ["30 Rune arrow", "1 Mahogany plank", "6 Watermelon seed", "1 Stamina potion(2)", "1 Red dragon leather", "1 Rune dagger", "1 Adamantite bar", "100 Nature rune"],
    ["25 Amethyst arrow", "1 Camphor plank", "1 Yew seed", "1 Super combat potion(2)", "1 Black dragon leather", "1 Rune battleaxe", "1 Runite bar", "85 Blood rune"],
    ["20 Dragon arrow", "1 Ironwood plank", "1 Spirit seed", "1 Prayer regeneration potion(1)", "1 Mixed hide base", "1 Dragon shortsword", "1 Dragon metal sheet", "20 Wrath rune"],
  ]);
});

test("every tier the level allows can come, each kind of loot as often as another", () => {
  const random = seeded(3);
  const tiers = (from) => new Set(Array.from({ length: 300 }, () => crate.rollTier(from, random)?.key));
  assert.deepEqual([...tiers(4)], [undefined]);
  assert.deepEqual([...tiers(25)], ["wooden"]);
  assert.deepEqual([...tiers(51)].sort(), ["oak", "teak", "wooden"]);
  assert.equal(tiers(94).size, 5);
  assert.equal(tiers(99).size, 6);
  const kinds = {};
  for (let i = 0; i < 4000; i++) {
    const npc = crate.spawn(player, { x: 1, y: 1, z: 0 }, random);
    const { kind } = crate.crates.get(npc);
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  assert.equal(Object.keys(kinds).length, 8);
  assert.ok(Object.values(kinds).every((count) => count > 400 && count < 600), JSON.stringify(kinds));
});

test("a crate floats for 100 ticks, longer only while it's being retrieved", () => {
  const left = crateAhead(5);
  for (let i = 0; i < 99; i++) crate.onTick();
  assert.equal(left.gone, undefined);
  crate.onTick();
  assert.notEqual(left.gone, undefined);
  const taken = crateAhead(4);
  play(4, { 0: () => click(taken) });
  for (let i = 0; i < 200; i++) crate.onTick();
  assert.equal(taken.gone, undefined);
  play(12);
  assert.equal(taken.gone, 11);
});

test("Retrieve reaches 8 tiles from the deck, not a crate under the boat", () => {
  const npc = crateAhead(5);
  const route = { npc, range: 1 };
  handlers.route(route);
  assert.deepEqual([route.range, route.ignoreProjectileClip], [8, true]);
  const under = crateAhead(1);
  play(12, { 0: () => click(under) });
  assert.deepEqual(player.messages, ["You can't interact with something under the boat!"]);
  assert.deepEqual(player.items, []);
  assert.equal(under.gone, undefined);
});

test("a full inventory or another player leaves the crate be; it can be tried again", () => {
  const npc = crateAhead(4);
  room = false;
  play(5, { 0: () => click(npc) });
  assert.deepEqual(player.messages, ["You don't have enough inventory space."]);
  assert.equal(npc.steps.length, 0);
  const friend = sailor("friend", 4, 2);
  room = true;
  click(npc, friend);
  assert.deepEqual(friend.messages, ["That isn't yours to retrieve."]);
  assert.equal(crate.crates.get(npc).retrieving, false);
  log = [];
  play(20, { 6: () => click(npc), 8: () => click(npc) });
  assert.equal(player.items.length, 1, "a second click takes nothing more");
  assert.deepEqual(at("leaves the helm").map(([tick]) => tick), [6], "nor does it start over");
  assert.equal(npc.gone, 14);
});

test("a player who is gone before the crate is in gets nothing, and the crate goes", () => {
  const npc = crateAhead(4);
  play(12, { 0: () => click(npc), 10: () => { player.aboard = false; } });
  assert.deepEqual(player.items, []);
  assert.deepEqual(at("experience"), []);
  assert.equal(npc.gone, 11);
});

test("an encounter brings a crate after Pandemonium, from level 5, but not in a Barracuda Trial", () => {
  const sail = () => {
    crate.crates.clear();
    encounters.timers.delete(player);
    // The timer's 1/6 roll, then the crates' share of the list (72% to 84%), then where and which.
    const values = [0, 0.75];
    for (let i = 0; i < 120; i++) encounters.onTick(() => values.shift() ?? 0.5);
    return crate.crates.size;
  };
  assert.equal(sail(), 1);
  assert.deepEqual(at("sound"), [[0, 10969]]);
  const { y } = npcs[npcs.length - 1].getLocation();
  assert.ok(y - boat.tileY >= 21 && y - boat.tileY <= 29);
  questDone = false;
  assert.equal(sail(), 0);
  questDone = true;
  level = 4;
  assert.equal(sail(), 0);
  level = 5;
  assert.equal(sail(), 1);
  trialRuns.set(player, {});
  assert.equal(sail(), 0);
});

test("::lostcrate puts one ahead, of the tier asked for", () => {
  handlers.lostcrate({ player, parts: ["lostcrate", "ironwood"] });
  assert.equal(npcs[0].id, 15130);
  level = 5;
  handlers.lostcrate({ player, parts: ["lostcrate"] });
  assert.equal(npcs[1].id, 15125);
});
