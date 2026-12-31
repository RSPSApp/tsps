"use strict";
// Run after `yarn build`: node --test tests/gaps19-recorded-timings.test.cjs
// Walk-up bone offerings (docs/bone-altars.md): a use clicked from out of reach executes the
// tick after the step into reach, and live's first offering is one tick after that execution
// tick, then every 4 ticks from it (rsprox.com 97d45a9e481944b6 t424 click, t425 step, t427
// first offering, t430, t434; 01341c27 t18720 step, t18722, t18725, t18729; house altar
// rsprox 2850 t4015 step, t4017, t4020, t4024). An adjacent click offers on the click tick
// (97d45a9e t12; rsprox 2850 t240), and a direct emit with no click route offers at once.
// Modelled on bone-altars.test.cjs's harness: real Prayer and BoneAltars plugins registered
// on a stub api, driven through their registered item-on-object and object-route hooks. The
// last test instead runs the real engine (every plugin loaded, a real Player, the queued
// item_on_object packet processed inside the turn, real World cycle increments): adjacent
// offers on the click's own cycle, a walk-up at step+2 then step+5, with no stubbed cycle.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, afterEach } = require("node:test");

require("./helpers/isolated-plugin-runtime.cjs")("gaps19-recorded-timings");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { Location } = require("../dist/game/model/Location");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const BoneAltars = require("../plugins/skills/BoneAltars.plugin");
const { PluginManager } = require("../dist/plugins/PluginManager");

const submitted = [];
const handlers = new Map();
const itemOnObjectHooks = [];
const routeHooks = [];
const api = {
  core: { ...PluginManager.getCoreApi(), TaskManager: { submit: (task) => { task.setRunning(true); submitted.push(task); } } },
  emitCustomEvent: (name, payload) => (handlers.get(name) ?? []).forEach((handler) => handler(payload)),
  onCustomEvent: (name, handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
  persistAttribute() {},
  onGroundItemPickup() {},
  onGroundItemClick() {},
  onItemFirstAction() {},
  onItemOnObject(handler) { itemOnObjectHooks.push(handler); },
  onObjectRoute(handler) { routeHooks.push(handler); },
  onCanUseItem() {},
  onPlayerLogout() {},
  onPlayerDisconnect() {},
  onPlayerDeath() {},
};
const CHAOS_ALTAR = { x: 2947, y: 3820, z: 0 };
const random = Math.random;

before(async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/skills/Prayer.plugin").register(api);
  BoneAltars.register(api);
  require("../plugins/skills/construction/Core.Construction").init(api);
});

afterEach(() => {
  Math.random = random;
  submitted.length = 0;
});

// A tick also moves the game cycle on, as World.process does: offerings are one a tick.
let cycle = 0;
api.core.World = Object.assign(Object.create(api.core.World), { getProcessCycle: () => cycle });
const runTicks = (ticks) => { for (let i = 0; i < ticks; i++) { cycle++; submitted.forEach((task) => task.tick()); } };

function altarPlayer(bones) {
  const inventory = bones.map((name) => CacheDefinitions.getObjId(name));
  const sent = { messages: [], xp: [], animations: 0 };
  const packets = {
    sendTypedMessage: (_type, message) => sent.messages.push(message),
    sendSound: () => packets,
    sendGlobalGraphic: () => packets,
  };
  const player = {
    sent,
    inventory,
    getPrivateArea: () => null,
    getIndex: () => 1,
    isRegistered: () => true,
    getHitpoints: () => 10,
    getLocation: () => new Location(CHAOS_ALTAR.x + 1, CHAOS_ALTAR.y, 0),
    setPositionToFace() {},
    performAnimation: () => sent.animations++,
    sendMessage: (message) => sent.messages.push(message),
    getPacketSender: () => packets,
    getEquipment: () => ({ getItems: () => [] }),
    getInventory: () => ({
      getSlotForItemId: (id) => inventory.indexOf(id),
      deleteAtSlot: (slot) => inventory.splice(slot, 1),
      getItems: () => inventory.map((id) => ({ getId: () => id })),
      getAmount: (id) => inventory.filter((item) => item === id).length,
      delete: (id) => inventory.splice(inventory.indexOf(id), 1),
    }),
    getSkillManager: () => ({ getMaxLevel: () => 99, addExperiences: (_skill, xp) => sent.xp.push(xp) }),
  };
  return player;
}

const altarId = () => CacheDefinitions.getLocId("chaosaltar");
const chaosObject = () => ({
  getId: () => altarId(),
  getLocation: () => new Location(CHAOS_ALTAR.x, CHAOS_ALTAR.y, 0),
  getDefinition: () => ({ sizeX: 2, sizeY: 1 }),
  getFace: () => 0,
  getType: () => 10,
});

// The click's route, as walkToObject emits it at the click cycle. `action` is the click's
// pending action, as the engine now puts it on the route event.
function clickRoute(player, object, objectId, itemId, from, action = undefined) {
  const event = {
    player, object, objectId, itemId, clickType: 0, destination: null,
    sourceLocation: { x: from.x, y: from.y, z: from.z }, action,
  };
  for (const hook of routeHooks) hook(event);
}

// The use executing: every registered item-on-object hook sees it, as the engine dispatch does.
function useOnChaosAltar(player, bone, action = undefined) {
  const object = chaosObject();
  const boneId = CacheDefinitions.getObjId(bone);
  const event = {
    player, object, objectId: altarId(), itemId: boneId,
    itemSlot: player.inventory.indexOf(boneId), handled: false,
    location: { x: CHAOS_ALTAR.x, y: CHAOS_ALTAR.y, z: 0 }, action,
  };
  for (const hook of itemOnObjectHooks) hook(event);
  return event.handled;
}

test("a walk-up to the Chaos altar offers first one tick after execution, then every 4 ticks from it", () => {
  Math.random = () => 0.99; // unspared: every offering takes its bone
  const player = altarPlayer(["bones", "bones", "bones", "bones", "bones"]);
  const boneId = CacheDefinitions.getObjId("bones");
  cycle = 100;
  clickRoute(player, chaosObject(), altarId(), boneId, { x: 2945, y: 3820, z: 0 });
  cycle = 102; // the step into reach was cycle 101; execution is the tick after it
  assert.equal(useOnChaosAltar(player, "bones"), true);
  assert.deepEqual(player.sent.xp, [], "no offering on the execution tick");
  runTicks(1); // 103: step+2, as captured
  assert.deepEqual(player.sent.xp, [15.75]);
  runTicks(2); // 105
  assert.deepEqual(player.sent.xp, [15.75]);
  runTicks(1); // 106: execution+4 (step+5)
  assert.deepEqual(player.sent.xp, [15.75, 15.75]);
  runTicks(4); // 110: execution+8 (step+9)
  assert.deepEqual(player.sent.xp, [15.75, 15.75, 15.75]);
  assert.equal(player.inventory.length, 2);
});

test("an adjacent click on the Chaos altar still offers on the click tick, then every 4 ticks", () => {
  Math.random = () => 0.99;
  const player = altarPlayer(["bones", "bones", "bones"]);
  const boneId = CacheDefinitions.getObjId("bones");
  cycle = 200;
  clickRoute(player, chaosObject(), altarId(), boneId, { x: 2948, y: 3820, z: 0 });
  assert.equal(useOnChaosAltar(player, "bones"), true);
  assert.deepEqual(player.sent.xp, [15.75], "the first offering is immediate when adjacent");
  runTicks(3);
  assert.deepEqual(player.sent.xp, [15.75]);
  runTicks(1);
  assert.deepEqual(player.sent.xp, [15.75, 15.75]);
});

test("a use with no click route (a direct emit, as bots send) offers at once", () => {
  Math.random = () => 0.99;
  const player = altarPlayer(["bones", "bones"]);
  cycle = 300;
  assert.equal(useOnChaosAltar(player, "bones"), true);
  assert.deepEqual(player.sent.xp, [15.75]);
});

// A house whose room holds a gilded altar (bone-altars.test.cjs's fixture, trimmed).
function houseWithGildedAltar() {
  const Instance = require("../plugins/skills/construction/Instance.Construction");
  const house = Object.create(Instance.PlayerHouseInstance.prototype);
  house.litBurners = new Map();
  house.room = { furnitureByLocation: { a: { buildableKey: "GILDED_ALTAR" } } };
  house.getFurnitureAt = () => house.room.furnitureByLocation.a;
  house.getRoomPositionAt = () => ({ x: 1, y: 1, plane: 0 });
  house.getRoom = () => house.room;
  return house;
}

test("a walk-up to a house altar offers first one tick after execution, as captured (rsprox 2850)", () => {
  Math.random = () => 0.99;
  const Altars = require("../plugins/skills/construction/Altars.Construction");
  const house = houseWithGildedAltar();
  const player = altarPlayer(["bones", "bones", "bones"]);
  player.getPrivateArea = () => house;
  player.getLocation = () => new Location(100, 101, 0);
  const object = {
    getLocation: () => new Location(100, 100, 0),
    getDefinition: () => ({ sizeX: 2, sizeY: 1 }),
    getFace: () => 0,
    getType: () => 10,
  };
  const boneId = CacheDefinitions.getObjId("bones");
  cycle = 400;
  clickRoute(player, object, 13197, boneId, { x: 100, y: 103, z: 0 });
  cycle = 402; // execution, the tick after the step into reach
  const used = Altars.offerHouseBones({
    player, object, objectId: 13197, location: object.getLocation(),
    itemId: boneId, itemSlot: player.inventory.indexOf(boneId),
  });
  assert.equal(used, true);
  assert.deepEqual(player.sent.xp, [], "no offering on the execution tick");
  runTicks(1); // 403
  assert.deepEqual(player.sent.xp, [11.25]);
  runTicks(2); // 405
  assert.deepEqual(player.sent.xp, [11.25]);
  runTicks(1); // 406: execution+4
  assert.deepEqual(player.sent.xp, [11.25, 11.25]);
});

test("a cancelled walk-up's noted route does not delay a later direct use of the same bone and altar", () => {
  Math.random = () => 0.99;
  const player = altarPlayer(["bones", "bones"]);
  const boneId = CacheDefinitions.getObjId("bones");
  const cancelledAction = { execute() {} };
  cycle = 500;
  clickRoute(player, chaosObject(), altarId(), boneId, { x: 2950, y: 3820, z: 0 }, cancelledAction);
  // The walk was cancelled before its action ran (movement, a teleport, ...). A later direct
  // use carries no pending action, so it cannot be that click's walk-up.
  cycle = 502;
  assert.equal(useOnChaosAltar(player, "bones"), true);
  assert.deepEqual(player.sent.xp, [15.75], "the direct use offers on its own tick, not a tick later");
  assert.equal(player.inventory.length, 1);
});

test("a use arriving through a different pending action is not the noted walk-up either", () => {
  Math.random = () => 0.99;
  const player = altarPlayer(["bones", "bones"]);
  const boneId = CacheDefinitions.getObjId("bones");
  cycle = 600;
  clickRoute(player, chaosObject(), altarId(), boneId, { x: 2950, y: 3820, z: 0 }, { execute() {} });
  cycle = 602;
  assert.equal(useOnChaosAltar(player, "bones", { execute() {} }), true);
  assert.deepEqual(player.sent.xp, [15.75], "only the noted click's own action claims the walk-up delay");
});

test("a bound walk-up (route and execution carry the same pending action) still delays its first offering", () => {
  Math.random = () => 0.99;
  const player = altarPlayer(["bones", "bones"]);
  const boneId = CacheDefinitions.getObjId("bones");
  const action = { execute() {} };
  cycle = 700;
  clickRoute(player, chaosObject(), altarId(), boneId, { x: 2950, y: 3820, z: 0 }, action);
  cycle = 702; // execution tick, after the step into reach
  assert.equal(useOnChaosAltar(player, "bones", action), true);
  assert.deepEqual(player.sent.xp, [], "no offering on the execution tick");
  runTicks(1);
  assert.deepEqual(player.sent.xp, [15.75]);
});

test("bone-altars:offer delays a walked-up first offering only when the caller opts in", () => {
  Math.random = () => 0.99;
  const boneId = CacheDefinitions.getObjId("bones");
  const altar = { zealot: false, blessing: (bone) => ({ experience: bone.xp, message: null }) };
  // No opt-in (the Forthos burner's shape): the noted walk-up does not move the first offering.
  const plain = altarPlayer(["bones", "bones"]);
  const plainAction = { execute() {} };
  cycle = 800;
  clickRoute(plain, chaosObject(), altarId(), boneId, { x: 2950, y: 3820, z: 0 }, plainAction);
  cycle = 802;
  const plainRequest = { player: plain, object: chaosObject(), itemId: boneId, altar, action: plainAction, handled: false };
  api.emitCustomEvent("bone-altars:offer", plainRequest);
  assert.equal(plainRequest.handled, true);
  assert.equal(plain.inventory.length, 1, "without the opt-in the first bone is offered on the execution tick");
  assert.equal(plain.sent.xp.length, 1);
  // Opt-in (the house altars' shape): the same walked route delays it one tick.
  const opted = altarPlayer(["bones", "bones"]);
  const optedAction = { execute() {} };
  cycle = 810;
  clickRoute(opted, chaosObject(), altarId(), boneId, { x: 2950, y: 3820, z: 0 }, optedAction);
  cycle = 812;
  const optedRequest = { player: opted, object: chaosObject(), itemId: boneId, altar, action: optedAction, delayWalkedOffering: true, handled: false };
  api.emitCustomEvent("bone-altars:offer", optedRequest);
  assert.equal(optedRequest.handled, true);
  assert.equal(opted.inventory.length, 2, "with the opt-in no bone is offered on the execution tick");
  assert.deepEqual(opted.sent.xp, []);
  runTicks(1);
  assert.equal(opted.inventory.length, 1, "the first offering lands one tick after execution");
});

// Real engine: every plugin loaded, a real Player at the Chaos altar, the bone use queued as
// the item_on_object packet and processed inside the turn (TaskManager.process, packets,
// movement, processWalkTo — bone-altars.test.cjs's native turn driver), the real World cycle
// incremented per turn. This pins walkedUp()'s classification itself: an adjacent use
// executes on its click cycle, a walked-up use on the cycle after the step into reach.
test("native altar offerings land on the recorded ticks (adjacent on the click cycle, walk-up at step+2)", async (t) => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  const core = PluginManager.getCoreApi();
  assert.equal(core.WorldDefinition.isMembersWorld(), true);
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(CHAOS_ALTAR.x, CHAOS_ALTAR.y);
  PluginManager.emitServerStartup({});
  t.after(() => PluginManager.emitServerShutdown({}));
  const boneId = CacheDefinitions.getObjId("bones");
  const altarId = CacheDefinitions.getLocId("chaosaltar");
  let index = 1770;

  function seededPlayer(t, x, y) {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
      send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel));
    player.setIndex(index++);
    player.setUsername("recordedtimings" + index);
    player.setRegistered(true);
    player.setLocation(new core.Location(x, y, 0));
    player.needsPlacement = false;
    const connection = new ClientConnection(channel);
    connection.player = player;
    t.after(() => {
      PluginManager.emitPlayerDisconnect({ player, username: player.getUsername() });
      PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
      player.setRegistered(false);
      core.TaskManager.cancelTasks(player.getIndex());
      core.TaskManager.cancelTasks(player);
      assert.equal(core.TaskManager.hasActiveTask(player.getIndex()), false);
      assert.equal(core.TaskManager.hasActiveTask(player), false);
    });
    const skills = player.getSkillManager();
    skills.setCurrentLevel(core.Skill.PRAYER, 99, false).setMaxLevels(core.Skill.PRAYER, 99, false);
    skills.setExperience(core.Skill.PRAYER, core.SkillManager.getExperienceForLevel(99));
    const gains = [];
    const add = skills.addExperiences.bind(skills);
    t.mock.method(skills, "addExperiences", (skill, amount) => {
      if (skill === core.Skill.PRAYER) gains.push(amount);
      return add(skill, amount);
    });
    for (let i = 0; i < 8; i++) player.getInventory().add(new core.Item(boneId, 1), false);
    const altar = core.MapObjects.getPrivateArea(player, altarId, new core.Location(CHAOS_ALTAR.x, CHAOS_ALTAR.y, 0));
    assert.ok(altar, "the active map supplies the lawful Chaos altar");
    let turns = 0;
    const turn = () => {
      assert.ok(++turns <= 40, "bounded selected engine turns");
      player.resetUpdating();
      core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process();
      connection.processTurnPackets();
      const movement = player.getMovementQueue();
      movement.beginCycle();
      movement.processEntityPursuit();
      if (movement.hasPendingWork()) movement.process();
      core.TaskManager.processWalkTo(player.getIndex());
    };
    const clickBones = () => connection.dispatch([{ type: "item_on_object", objectId: altarId,
      x: CHAOS_ALTAR.x, y: CHAOS_ALTAR.y, itemId: boneId,
      slot: player.getInventory().getSlotForItemId(boneId), widgetId: 149 << 16 }]);
    return { player, gains, turn, clickBones };
  }

  await t.test("adjacent: the first offering lands on the click's own cycle", async (t) => {
    Math.random = () => 0.99;
    const f = seededPlayer(t, CHAOS_ALTAR.x - 1, CHAOS_ALTAR.y);
    await f.clickBones();
    f.turn();
    assert.deepEqual(f.gains, [15.75], "adjacent offers on the click cycle, not a cycle later");
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [CHAOS_ALTAR.x - 1, CHAOS_ALTAR.y]);
    assert.equal(f.player.getMovementQueue().size(), 0);
    for (let i = 0; i < 3; i++) f.turn();
    assert.deepEqual(f.gains, [15.75]);
    f.turn();
    assert.deepEqual(f.gains, [15.75, 15.75], "the repeat cadence stays 4 ticks from the click");
  });

  await t.test("walk-up: first offering at step+2, then step+5 (no offering on the execution tick)", async (t) => {
    Math.random = () => 0.99;
    // Two tiles east of the altar's origin: one step into reach (the west side has no route).
    const start = [CHAOS_ALTAR.x + 2, CHAOS_ALTAR.y];
    const f = seededPlayer(t, start[0], start[1]);
    await f.clickBones();
    const seen = [];
    for (let i = 0; i < 20 && f.gains.length < 3; i++) {
      f.turn();
      seen.push({
        turn: i + 1,
        cycle: core.World.getProcessCycle(),
        tile: [f.player.getLocation().getX(), f.player.getLocation().getY()],
        gains: f.gains.length,
      });
    }
    assert.deepEqual(f.gains, [15.75, 15.75, 15.75], `three offerings recorded: ${JSON.stringify(seen)}`);
    const gainTurn = (n) => seen.find((s) => s.gains >= n).turn;
    const movedTurns = seen.filter((s, i) => {
      const before = i === 0 ? start : seen[i - 1].tile;
      return s.tile[0] !== before[0] || s.tile[1] !== before[1];
    }).map((s) => s.turn);
    const stepTurn = Math.max(...movedTurns.filter((turn) => turn < gainTurn(1)));
    assert.equal(seen.find((s) => s.turn === stepTurn + 1).gains, 0,
      `no offering on the execution tick (step+1): ${JSON.stringify(seen)}`);
    assert.equal(gainTurn(1), stepTurn + 2, `first offering at step+2: ${JSON.stringify(seen)}`);
    assert.equal(gainTurn(2), stepTurn + 5, `second offering at step+5: ${JSON.stringify(seen)}`);
    assert.equal(gainTurn(3), stepTurn + 9, `third offering at step+9: ${JSON.stringify(seen)}`);
  });
});
