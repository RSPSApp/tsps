"use strict";
// Run after `yarn build`: node --test tests/gaps19-recorded-timings.test.cjs
// Walk-up bone offerings (docs/bone-altars.md): a use clicked from out of reach executes the
// tick after the step into reach, and live's first offering is one tick after that execution
// tick, then every 4 ticks from it (rsprox.com 97d45a9e481944b6 t424 click, t425 step, t427
// first offering, t430, t434; 01341c27 t18720 step, t18722, t18725, t18729; house altar
// rsprox 2850 t4015 step, t4017, t4020, t4024). An adjacent click offers on the click tick
// (97d45a9e t12; rsprox 2850 t240), and a direct emit with no click route offers at once.
// Modelled on bone-altars.test.cjs's harness: real Prayer and BoneAltars plugins registered
// on a stub api, driven through their registered item-on-object and object-route hooks.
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

// The click's route, as walkToObject emits it at the click cycle.
function clickRoute(player, object, objectId, itemId, from) {
  const event = {
    player, object, objectId, itemId, clickType: 0, destination: null,
    sourceLocation: { x: from.x, y: from.y, z: from.z },
  };
  for (const hook of routeHooks) hook(event);
}

// The use executing: every registered item-on-object hook sees it, as the engine dispatch does.
function useOnChaosAltar(player, bone) {
  const object = chaosObject();
  const boneId = CacheDefinitions.getObjId(bone);
  const event = {
    player, object, objectId: altarId(), itemId: boneId,
    itemSlot: player.inventory.indexOf(boneId), handled: false,
    location: { x: CHAOS_ALTAR.x, y: CHAOS_ALTAR.y, z: 0 },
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
