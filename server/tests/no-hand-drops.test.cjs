// Run after `yarn build`: node --test tests/no-hand-drops.test.cjs
// Where a player can't drop an item by hand: their house in building mode ("You cannot drop items while in building
// mode.", rsprox.net 254 ticks 17-18) or on a seat in it (Wiki: "As with all workbenches, the player cannot drop items
// while sitting"), and the Fishing Trawler's wreck (Wiki: Ava's device). A step outside each, the drop goes through,
// and what reaches the ground there without the Drop option still does. The sea floor off Fossil Island takes a drop
// (3299 tick 21378). Real engine: every plugin loaded, real Players, the client's own Drop.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");

const INVENTORY = 3214;
const DROP_ITEM = 2739; // Sound.DROP_ITEM
const DESTROY = 584;
const BUILDING = "You cannot drop items while in building mode.";
const SEATED = "You cannot drop items while sitting down.";
const WRECK = "You cannot drop items in this area.";
const TRAWLER = require("../plugins/minigames/data/fishing-trawler.json");
const SEA_FLOOR = [3766, 10245, 1]; // 3299 tick 21378

let core, House, Instance, Workbench, Data, Items;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  Items = core.ItemIdentifiers;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Workbench = require("../plugins/skills/construction/Workbench.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
});
after(() => PM.emitServerShutdown({}));

let next = 9400;
function actor(t, at = [2954, 3224, 0]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("nodrop" + next++);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("construction:house", Instance.createDefaultHouseSave());
  p.setLocation(new core.Location(...at));
  p.setNeedsPlacement(false);
  assert.equal(core.World.getPlayers().add(p), true);
  p.setRegistered(true);
  t.after(() => {
    const taskIndex = p.getIndex();
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally {
      try { House.releaseHouse(p, true); } finally { core.World.getPlayers().remove(p); }
      core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(taskIndex);
    }
  });
  const messages = [], sounds = [], floor = [];
  const send = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (...args) => { messages.push(args[0]); return send(...args); });
  const sender = p.getPacketSender();
  const sound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (...args) => { sounds.push(args[0]); return sound(...args); });
  const register = core.ItemOnGroundManager.registerLocation;
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, ...rest) => {
    if (owner === p) floor.push([item.getId(), item.getAmount()]);
    return register.call(core.ItemOnGroundManager, owner, item, ...rest);
  });
  return { t, p, messages, sounds, floor };
}

/** The client's click on Drop, or Destroy where the item has no Drop, on slot 0 holding a fresh `id`. */
function drop(f, id = Items.BONES) {
  f.messages.length = 0; f.sounds.length = 0; f.floor.length = 0;
  f.p.getInventory().setItem(0, new core.Item(id, 1));
  ClientConnection.prototype.inventoryAction.call({ player: f.p }, { type: "inventory_action", widgetId: INVENTORY, slot: 0, itemId: id,
    option: core.CacheDefinitions.getItem(id).inventoryActions.find((option) => /^(Drop|Destroy)$/.test(option)) });
}
const slot0 = (f) => f.p.getInventory().getItems()[0]?.getId() ?? -1;

function refused(f, message, id = Items.BONES) {
  drop(f, id);
  assert.deepEqual(f.messages, [message]);
  assert.equal(slot0(f), id, "the item stays in its slot");
  assert.deepEqual(f.floor, [], "nothing on the ground");
  assert.ok(!f.sounds.includes(DROP_ITEM), "no drop sound");
}

function dropped(f) {
  drop(f);
  assert.deepEqual(f.floor, [[Items.BONES, 1]], `on the ground (${f.messages.join(" | ")})`);
  assert.equal(slot0(f), -1, "the slot is empty");
  assert.ok(f.sounds.includes(DROP_ITEM), "the drop sound");
  assert.ok(!f.messages.some((line) => /cannot drop/.test(line)), f.messages.join(" | "));
}

/** The owner in their house, with `room` east of the parlour and `furniture` in it. */
function inHouse(f, room, furniture, building = false) {
  f.p.getAttribute("construction:house").rooms[1][4][6] = { roomKey: room, rotation: 0, furniture };
  assert.equal(House.enterHouse(f.p, building), true);
  return House.houseFor(f.p);
}

function piece(house, key) {
  const object = house.furnitureObjects.find((drawn) => {
    const at = drawn.getLocation();
    return house.getFurnitureAt({ x: at.getX(), y: at.getY(), z: at.getZ() }, drawn.getId(), drawn.getType())?.buildableKey === key;
  });
  assert.ok(object, `${key} is drawn`);
  return object;
}

/** Sit-on from the seat's front: south at rotation 0, dining benches from the north-east diagonal. */
function sit(f, house, key) {
  const seat = piece(house, key), at = seat.getLocation();
  const dining = ["WOODEN_BENCH", "OAK_BENCH", "CARVED_OAK_BENCH", "TEAK_BENCH", "CARVED_TEAK_BENCH", "MAHOGANY_BENCH", "GILDED_BENCH"].includes(key);
  const [dx, dy] = (dining ? [[1, 1], [1, -1], [-1, -1], [-1, 1]] : [[0, -1], [-1, 0], [0, 1], [1, 0]])[seat.getFace() & 3];
  const front = at.transform(dx, dy);
  f.p.moveTo(front); f.p.setNeedsPlacement(false);
  const definition = ObjectDefinition.forPlayer(seat.getId(), f.p) ?? ObjectDefinition.forId(seat.getId());
  const option = definition.getInteractions().findIndex((o) => o?.toLowerCase() === "sit-on");
  assert.ok(option >= 0, `${key} has Sit-on`);
  PM.emitObjectInteraction({ player: f.p, object: seat, objectId: seat.getId(), definition, clickType: option + 1,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, sourceLocation: f.p.getLocation(), handled: false });
  assert.ok(f.p.getLocation().equals(at), `sat down on ${key}`);
  // The sit exactmove blocks walking until the next tick clears it.
  const cycle = core.World.getProcessCycle();
  const clock = f.t.mock.method(core.World, "getProcessCycle", () => cycle + 1);
  House.processOccupant(f.p, house);
  clock.mock.restore();
  return front;
}

/** A flatpack made at the oak workbench, which sits its maker on the stool. */
function sitAtWorkbench(f) {
  const house = inHouse(f, "WORKSHOP", { WORKBENCH: "OAK_WORKBENCH" });
  const stool = house.furnitureObjects.find((drawn) => drawn.getId() === core.CacheDefinitions.getLocId("poh_stool_2"));
  assert.ok(stool, "the bench's stool is drawn");
  const bench = piece(house, "OAK_WORKBENCH").getLocation(), beside = stool.getLocation().transform(1, 0);
  f.p.moveTo(beside); f.p.setNeedsPlacement(false);
  const [key] = [...Workbench._test.FLATPACK_OF.entries()].find(([k]) => House.nailsOf(Data.BUILDABLE_BY_KEY.get(k)) === 0
    && Data.BUILDABLE_BY_KEY.get(k).materials.every((m) => m.itemId != null));
  const buildable = Data.BUILDABLE_BY_KEY.get(key);
  f.p.getSkillManager().setCurrentLevels(core.Skill.CONSTRUCTION, 99, false);
  f.p.getSkillManager().setMaxLevel(core.Skill.CONSTRUCTION, 99, false);
  buildable.materials.forEach((m, i) => f.p.getInventory().setItem(20 + i, new core.Item(m.itemId, m.amount)));
  for (const [i, id] of [Items.HAMMER, Items.SAW].entries()) f.p.getInventory().setItem(10 + i, new core.Item(id, 1));
  Workbench._test.makeFlatpack(f.p, { house, limit: 99, key: "OAK_WORKBENCH",
    location: { x: bench.getX(), y: bench.getY(), z: bench.getZ() } }, buildable);
  assert.ok(f.p.getLocation().equals(stool.getLocation()), `on the stool (${f.messages.join(" | ")})`);
  return { house, beside };
}

test("building mode: the drop is refused, and goes through once it is off", (t) => {
  const f = actor(t);
  dropped(f); // outside the portal
  assert.equal(House.enterHouse(f.p, true), true);
  assert.equal(House.isBuildingMode(f.p), true);
  refused(f, BUILDING);
  assert.equal(House.enterHouse(f.p, false), true);
  assert.equal(House.isBuildingMode(f.p), false);
  dropped(f);
});

test("items that answer Drop themselves are refused too, and stay (Wiki: Pet)", async (t) => {
  for (const [name, go] of Object.entries(SPOTS)) {
    await t.test(name, (t) => {
      const f = actor(t);
      go(f);
      const npcs = () => [...core.World.getNpcs()].filter(Boolean).length;
      const before = npcs(), hitpoints = f.p.getHitpoints();
      // A pet, Fluffs' kitten and the spooky chair follow; nitroglycerin explodes.
      for (const id of [Items.ROCKY, 1554, 31225, Items.NITROGLYCERIN]) refused(f, { "the wreck": WRECK, "building mode": BUILDING }[name] ?? SEATED, id);
      assert.equal(npcs(), before, "nothing follows");
      assert.equal(f.p.getHitpoints(), hitpoints, "nothing explodes");
    });
  }
});

test("a table takes no item in building mode; using one from a bench gets the player up first", (t) => {
  const dine = (building) => {
    const f = actor(t);
    return { f, house: inHouse(f, "DINING_ROOM", { DINING_TABLE: "OAK_DINING_TABLE", SEATING_SPACE_1: "WOODEN_BENCH" }, building) };
  };
  const put = ({ f, house }) => {
    const table = piece(house, "OAK_DINING_TABLE"), at = table.getLocation();
    f.messages.length = 0;
    f.p.getInventory().setItem(0, new core.Item(Items.BONES, 1));
    f.p.setNeedsPlacement(false);
    UseItemPacketListener.itemOnObject(f.p, INVENTORY, table.getId(), Items.BONES, 0, at.getX(), at.getY());
    for (let tick = 0; tick < 8; tick++) {
      const cycle = core.World.getProcessCycle();
      const clock = f.t.mock.method(core.World, "getProcessCycle", () => cycle + 1);
      House.processOccupant(f.p, house);
      clock.mock.restore();
      f.p.setNeedsPlacement(false);
      f.p.getMovementQueue().process(); core.TaskManager.processWalkTo(f.p.getIndex()); core.TaskManager.process();
    }
    return [f.messages, slot0(f)];
  };
  for (const [building, outcome] of [[true, [[BUILDING], Items.BONES]], [false, [[], -1]]]) {
    const seated = dine(building);
    sit(seated.f, seated.house, "WOODEN_BENCH");
    assert.deepEqual(put(seated), outcome);
  }
});

test("a chair, a dining bench and a throne: the drop is refused until the player gets up", async (t) => {
  for (const [room, slot, key] of [["PARLOUR", "CHAIR_1", "OAK_CHAIR"], ["DINING_ROOM", "SEATING_SPACE_1", "WOODEN_BENCH"], ["THRONE_ROOM", "THRONE", "OAK_THRONE"]]) {
    await t.test(key, (t) => {
      const f = actor(t);
      const house = inHouse(f, room, { [slot]: key });
      dropped(f);
      const front = sit(f, house, key);
      refused(f, SEATED);
      assert.ok(!f.p.getLocation().equals(front), "still on the seat");
      f.p.moveTo(front); f.p.setNeedsPlacement(false);
      House.processOccupant(f.p, house);
      dropped(f);
    });
  }
});

test("a workbench's stool: the drop is refused until the player gets up", (t) => {
  const f = actor(t);
  const { house, beside } = sitAtWorkbench(f);
  refused(f, SEATED);
  f.p.moveTo(beside); f.p.setNeedsPlacement(false);
  House.processOccupant(f.p, house);
  dropped(f);
});

test("sitting in building mode gives building mode's line", (t) => {
  const f = actor(t);
  const house = inHouse(f, "PARLOUR", { CHAIR_1: "OAK_CHAIR" }, true);
  sit(f, house, "OAK_CHAIR");
  refused(f, BUILDING);
});

test("the trawler's wreck refuses a drop; its deck at sea, the lobby deck and the shore take one", (t) => {
  const [minX, maxX, minY, maxY] = TRAWLER.wreck.bounds;
  const f = actor(t, TRAWLER.wreck.arrive);
  for (const at of [TRAWLER.wreck.arrive, [minX, minY, 0], [maxX, maxY, 0]]) {
    f.p.setLocation(new core.Location(...at));
    refused(f, WRECK);
  }
  for (const at of [TRAWLER.boat.arrive, [2665, 3170, 1], TRAWLER.shore, [minX - 1, minY, 0], [maxX, maxY + 1, 0]]) {
    f.p.setLocation(new core.Location(...at));
    dropped(f);
  }
});

test("the sea floor off Fossil Island takes a drop: 3299 tick 21378", (t) => {
  dropped(actor(t, SEA_FLOOR));
});

/** Each refused spot, with the player in it. */
const SPOTS = {
  "building mode": (f) => assert.equal(House.enterHouse(f.p, true), true),
  "a chair": (f) => sit(f, inHouse(f, "PARLOUR", { CHAIR_1: "OAK_CHAIR" }), "OAK_CHAIR"),
  "a workbench's stool": (f) => sitAtWorkbench(f),
  "the wreck": (f) => f.p.setLocation(new core.Location(...TRAWLER.wreck.arrive)),
};

test("Destroy still asks and destroys in each spot: it leaves nothing on the ground", async (t) => {
  for (const [name, go] of Object.entries(SPOTS)) {
    await t.test(name, (t) => {
      const f = actor(t);
      go(f);
      const id = Items.LUNAR_HELM;
      assert.equal(new core.Item(id, 1).isDropable(), false, "an item with Destroy");
      drop(f, id);
      assert.deepEqual(f.messages, []);
      assert.equal(slot0(f), id, "asked first");
      assert.equal(f.p.getPacketSender().isChatboxInterface(DESTROY), true, "the destroy box is open");
      PM.emitInterfaceActionClick({ player: f.p, buttonId: DESTROY << 16, groupId: DESTROY, childId: 0, action: 1, handled: false });
      assert.equal(slot0(f), -1, "destroyed");
      assert.deepEqual(f.floor, []);
    });
  }
});

test("an item that doesn't fit the pack still falls to the ground in each spot", async (t) => {
  for (const [name, go] of Object.entries(SPOTS)) {
    await t.test(name, (t) => {
      const f = actor(t);
      go(f);
      for (let slot = 0; slot < 28; slot++) f.p.getInventory().setItem(slot, new core.Item(Items.SHARK, 1));
      f.floor.length = 0; f.messages.length = 0;
      f.p.getInventory().forceAdd(f.p, new core.Item(Items.BONES, 1));
      assert.deepEqual(f.floor, [[Items.BONES, 1]]);
      assert.ok(!f.messages.some((line) => /cannot drop/.test(line)), f.messages.join(" | "));
    });
  }
});

test("what a death loses is not a drop: the same items leave the player in each spot as outside it", async (t) => {
  const die = (f) => {
    const killer = actor(f.t);
    killer.p.setLocation(f.p.getLocation().clone());
    core.CombatFactory.skull(f.p, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
    f.p.getInventory().clear?.();
    [Items.BONES, Items.SHARK, Items.RUNE_PLATELEGS].forEach((id, slot) => f.p.getInventory().setItem(slot, new core.Item(id, 1)));
    f.messages.length = 0;
    const kept = PlayerDeathTask.dropItems(f.p, killer.p, f.p.getLocation()).map((item) => item.getId());
    return { kept, carried: f.p.getInventory().getValidItems().length, refused: f.messages.filter((line) => /cannot drop/.test(line)) };
  };
  const outside = die(actor(t));
  assert.deepEqual(outside, { kept: [], carried: 0, refused: [] });
  for (const [name, go] of Object.entries(SPOTS)) {
    await t.test(name, (t) => {
      const f = actor(t);
      go(f);
      assert.deepEqual(die(f), outside);
    });
  }
});
