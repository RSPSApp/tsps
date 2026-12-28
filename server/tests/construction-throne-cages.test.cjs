// Run after `yarn build`: node --test tests/construction-throne-cages.test.cjs
// Throne-room cages: Pull raises the steel cage or magic circle even with nobody on the
// floor, and Drop / Expel leave a magic circle up until Release (rsprox.net 2873 ticks
// 1139-1142, 1207-1209 and 1247-1254; 2859 ticks 2269 and 2320; 2857 tick 1659).
// Wiki: Greater magic cage, Lesser magic cage. Real engine: every plugin, real Players,
// a real house instance.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, C, House, Instance, Data, Construction;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  Construction = require("../plugins/skills/construction/Core.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 7701;
function player(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.getSession().setPlayer?.(p);
  p.setUsername(`${name}${nextIndex++}`);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => { core.TaskManager.cancelTasks(p); core.World.getPlayers().remove(p); });
  const sent = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (text) => { sent.push(text); });
  t.mock.method(p.getPacketSender(), "sendAreaSound", (id) => { sent.push({ sound: id }); });
  t.mock.method(p, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  t.mock.method(p, "performGraphic", (graphic) => { sent.push({ gfx: graphic.getId() }); });
  return { p, sent };
}

function throneHouse(t, floor, { oubliette = true, rotation = 0, extraRooms = {} } = {}) {
  const owner = player(t, "cageowner");
  const save = Instance.createDefaultHouseSave();
  if (oubliette) save.rooms[0][4][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: {} };
  save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation, furniture: { LEVER: "OAK_LEVER", FLOOR_SPACE: floor } };
  for (const [key, room] of Object.entries(extraRooms)) {
    const [x, y] = key.split(",").map(Number);
    save.rooms[1][x][y] = room;
  }
  owner.p.setAttribute("construction:house", save);
  owner.p.moveTo(new core.Location(2954, 3224, 0));
  owner.p.setNeedsPlacement(false);
  t.after(() => House.releaseHouse(owner.p, true));
  assert.equal(House.enterHouse(owner.p, false), true);
  const house = House.houseFor(owner.p);
  t.after(() => core.TaskManager.cancelTasks(house));
  t.mock.method(House, "saveHouse", () => {});
  const prompts = [];
  t.mock.method(Construction.api, "sendMultiChatboxPrompt", (who, title, ...pairs) => { prompts.push({ title, pairs }); });
  const lever = house.furnitureObjects.find((object) => Data.BUILDABLE_BY_KEY.get("OAK_LEVER").objectIds.includes(object.getId()));
  const tiles = house.furnitureEntries().filter((entry) => entry.furniture.hotspotKey === "FLOOR_SPACE");
  assert.ok(lever, "the lever is drawn");
  assert.equal(tiles.length, 4, "the floor trap is 2x2");
  return { owner, house, lever, floor: tiles, prompts };
}

function click(who, object) {
  const at = object.getLocation();
  PM.emitObjectInteraction({ player: who.p, object, objectId: object.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
}

function choose(prompts, option) {
  const prompt = prompts.at(-1);
  assert.ok(prompt, "the owner is asked what to do");
  const index = prompt.pairs.indexOf(option);
  assert.ok(index >= 0, `${option} is on the menu`);
  prompt.pairs[index + 1]();
}

function ticks(n) {
  for (let i = 0; i < n; i++) core.TaskManager.process();
}

const extras = (house, name) => house.extraObjects.filter((object) => object.getId() === C.getLocId(name));
const pitfall = () => C.getLocId("deserttreasure_pitfall");

function floorSw(floor) {
  return floor.map((entry) => entry.location).sort((a, b) => a.getX() - b.getX() || a.getY() - b.getY())[0];
}

test("Pull with nobody on the greater magic cage still raises the circle and the menu", (t) => {
  for (const rotation of [0, 1]) {
    const { owner, house, lever, floor, prompts } = throneHouse(t, "GREATER_MAGIC_CAGE", { rotation });
    click(owner, lever);
    const circle = extras(house, "poh_magic_cage_greater");
    assert.equal(circle.length, 1);
    assert.equal(circle[0].getLocation().getX(), floorSw(floor).getX());
    assert.equal(circle[0].getLocation().getY(), floorSw(floor).getY());
    assert.equal(extras(house, "poh_inviswall_active").length, 4);
    assert.deepEqual(prompts.at(-1).pairs.filter((_, i) => i % 2 === 0), ["Release", "Drop into oubliette", "Expel from house", "Teleport to..."]);
  }
});

test("a raised cage blocks every step on and off its floor, and Release opens the way again", (t) => {
  for (const floorKey of ["GREATER_MAGIC_CAGE", "LESSER_MAGIC_CAGE", "STEEL_CAGE_TRAP"]) {
    const { owner, house, lever, floor, prompts } = throneHouse(t, floorKey);
    const tiles = floor.map((entry) => entry.location);
    const inside = new Set(tiles.map((tile) => `${tile.getX()},${tile.getY()}`));
    const z = tiles[0].getZ();
    const outer = [];
    for (const tile of tiles) {
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const nx = tile.getX() + dx, ny = tile.getY() + dy;
        if (!inside.has(`${nx},${ny}`)) outer.push([tile.getX(), tile.getY(), nx, ny]);
      }
    }
    const openBefore = outer.filter(([x, y, nx, ny]) => core.RegionManager.canMove(x, y, nx, ny, z, 1, 1, house));
    assert.ok(openBefore.length > 0, `${floorKey}: the floor can be walked onto before the cage rises`);
    click(owner, lever);
    for (const [x, y, nx, ny] of outer) {
      assert.equal(core.RegionManager.canMove(x, y, nx, ny, z, 1, 1, house), false, `${floorKey}: cannot leave ${x},${y} for ${nx},${ny}`);
      assert.equal(core.RegionManager.canMove(nx, ny, x, y, z, 1, 1, house), false, `${floorKey}: cannot enter ${x},${y} from ${nx},${ny}`);
    }
    choose(prompts, "Release");
    for (const [x, y, nx, ny] of openBefore) {
      assert.equal(core.RegionManager.canMove(x, y, nx, ny, z, 1, 1, house), true, `${floorKey}: Release reopens ${x},${y} to ${nx},${ny}`);
    }
  }
});

test("Drop into oubliette and Expel leave the magic circle up; Release takes it off", (t) => {
  const { owner, house, lever, floor, prompts } = throneHouse(t, "GREATER_MAGIC_CAGE");
  const guest = player(t, "cageguest");
  house.enter(guest.p);
  guest.p.moveTo(floor[0].location);
  guest.p.setNeedsPlacement(false);

  click(owner, lever);
  owner.sent.length = 0;
  choose(prompts, "Drop into oubliette");
  assert.ok(owner.sent.some((entry) => entry.seq === C.getSeqId("human_pull_lever")), "drop pulls the lever again");
  assert.equal(extras(house, "poh_magic_cage_greater").length, 1, "the circle stays after the drop");
  assert.equal(extras(house, "poh_inviswall_active").length, 4);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === pitfall()), "the pit opens");
  ticks(6);
  assert.equal(guest.p.getLocation().getZ(), floor[0].location.getZ() - 1, "the guest drops into the oubliette");
  ticks(4);

  guest.p.moveTo(floor[0].location);
  guest.p.setNeedsPlacement(false);
  click(owner, lever);
  owner.sent.length = 0;
  choose(prompts, "Expel from house");
  assert.ok(owner.sent.some((entry) => entry.seq === C.getSeqId("human_pull_lever")), "expel pulls the lever again");
  assert.ok(owner.sent.some((entry) => entry.sound === 984), "expel plays the house portal sound");
  assert.equal(extras(house, "poh_magic_cage_greater").length, 1, "the circle stays after the expel");
  assert.equal(extras(house, "poh_inviswall_active").length, 4);
  assert.equal(guest.p.getPrivateArea() === house, false, "the guest is expelled");

  click(owner, lever);
  owner.sent.length = 0;
  choose(prompts, "Release");
  assert.ok(owner.sent.some((entry) => entry.seq === C.getSeqId("human_pull_lever")), "release pulls the lever again");
  assert.equal(extras(house, "poh_magic_cage_greater").length, 0);
  assert.equal(extras(house, "poh_inviswall_active").length, 0);
});

test("Pull with nobody on the steel cage still raises the cage", (t) => {
  const { owner, house, lever, prompts } = throneHouse(t, "STEEL_CAGE_TRAP");
  click(owner, lever);
  assert.equal(extras(house, "poh_cage_throneroom").length, 4);
  assert.equal(extras(house, "poh_inviswall_active").length, 4);
  assert.deepEqual(prompts.at(-1).pairs.filter((_, i) => i % 2 === 0), ["Release", "Cancel"]);
  owner.sent.length = 0;
  choose(prompts, "Cancel");
  assert.equal(owner.sent.some((entry) => entry.seq === C.getSeqId("human_pull_lever")), false, "cancel does not pull the lever");
  assert.equal(extras(house, "poh_cage_throneroom").length, 4, "the cage stays after Cancel");
  assert.equal(extras(house, "poh_inviswall_active").length, 4);
});

test("Cancel leaves a held guest in the steel cage", (t) => {
  const { owner, house, lever, floor, prompts } = throneHouse(t, "STEEL_CAGE_TRAP");
  const guest = player(t, "cageguest");
  house.enter(guest.p);
  guest.p.moveTo(floor[0].location);
  guest.p.setNeedsPlacement(false);
  click(owner, lever);
  assert.equal(guest.p.getMovementQueue().isMovementBlocked(), true);
  choose(prompts, "Cancel");
  assert.equal(extras(house, "poh_cage_throneroom").length, 4);
  assert.equal(guest.p.getMovementQueue().isMovementBlocked(), true, "Cancel keeps the hold");
  assert.equal(guest.p.getPrivateArea() === house, true);
});

test("the owner leaving frees a caged guest", (t) => {
  const { owner, house, lever, floor } = throneHouse(t, "STEEL_CAGE_TRAP");
  const guest = player(t, "cageguest");
  house.enter(guest.p);
  guest.p.moveTo(floor[0].location);
  guest.p.setNeedsPlacement(false);
  click(owner, lever);
  assert.equal(guest.p.getMovementQueue().isMovementBlocked(), true);
  House.releaseHouse(owner.p, true);
  assert.equal(guest.p.getPrivateArea() === house, false, "the guest is moved out");
  assert.equal(guest.p.getMovementQueue().isMovementBlocked(), false, "the guest can walk again");
});

test("a caged guest who leaves the house can walk again", (t) => {
  const { owner, house, lever, floor } = throneHouse(t, "STEEL_CAGE_TRAP");
  const guest = player(t, "cageguest");
  house.enter(guest.p);
  guest.p.moveTo(floor[0].location);
  guest.p.setNeedsPlacement(false);
  click(owner, lever);
  assert.equal(guest.p.getMovementQueue().isMovementBlocked(), true);
  house.exitHouse(guest.p, new core.Location(2954, 3224, 0));
  assert.equal(guest.p.getMovementQueue().isMovementBlocked(), false, "leaving frees the guest");
});

test("Teleport to... lists portal destinations; Previous returns; a pick sends the guest", (t) => {
  const Menu = require("../plugins/skills/construction/Menu.Construction");
  const Portals = require("../plugins/skills/construction/Portals.Construction");
  const { owner, house, lever, floor, prompts } = throneHouse(t, "GREATER_MAGIC_CAGE", {
    extraRooms: { "3,6": { roomKey: "PORTAL_CHAMBER", rotation: 0, furniture: { PORTAL_1: "MARBLE_PORTAL_FRAME", PORTAL_2: "TEAK_PORTAL_FRAME", TELEPORT_FOCUS: "TELEPORT_FOCUS" } } },
  });
  const frames = house.furnitureEntries().filter((entry) => entry.furniture.buildableKey.endsWith("_PORTAL_FRAME"));
  frames.find((entry) => entry.furniture.hotspotKey === "PORTAL_1").furniture.destinations = ["camelot teleport"];
  frames.find((entry) => entry.furniture.hotspotKey === "PORTAL_2").furniture.destinations = ["varrock teleport"];
  const menus = [];
  t.mock.method(Menu, "openMenu", (who, title, labels, choose) => { menus.push({ title, labels, choose }); });
  const guest = player(t, "cageguest");
  house.enter(guest.p);
  guest.p.moveTo(floor[0].location);
  guest.p.setNeedsPlacement(false);
  click(owner, lever);
  owner.sent.length = 0;
  choose(prompts, "Teleport to...");
  assert.equal(owner.sent.some((entry) => entry.seq === C.getSeqId("human_pull_lever")), false, "opening the list does not pull");
  assert.equal(menus.at(-1).title, "Teleport to...");
  assert.deepEqual(menus.at(-1).labels, ["(Previous)", "Varrock", "Camelot"]);
  menus.at(-1).choose(0);
  assert.deepEqual(prompts.at(-1).pairs.filter((_, i) => i % 2 === 0), ["Release", "Drop into oubliette", "Expel from house", "Teleport to..."]);
  choose(prompts, "Teleport to...");
  owner.sent.length = 0;
  menus.at(-1).choose(1);
  assert.ok(owner.sent.some((entry) => entry.seq === C.getSeqId("human_pull_lever")), "a destination pulls the lever");
  assert.ok(owner.sent.some((entry) => entry.sound === 984), "a destination plays the house portal sound");
  assert.equal(extras(house, "poh_magic_cage_greater").length, 0, "the circle comes off");
  assert.equal(guest.p.getPrivateArea() === house, false, "the guest leaves the house");
  const varrock = Portals.houseDestinations().find((destination) => destination.name === "varrock teleport");
  assert.ok(Math.abs(guest.p.getLocation().getX() - varrock.destination.getX()) <= 4);
  assert.ok(Math.abs(guest.p.getLocation().getY() - varrock.destination.getY()) <= 4);
});

test("Teleport to... lists a nexus destination that is not a house portal spell", (t) => {
  const Menu = require("../plugins/skills/construction/Menu.Construction");
  const Nexus = require("../plugins/skills/construction/Nexus.Construction");
  const { owner, house, lever, floor, prompts } = throneHouse(t, "GREATER_MAGIC_CAGE", {
    extraRooms: { "3,6": { roomKey: "PORTAL_NEXUS", rotation: 0, furniture: { PORTAL_NEXUS: "MARBLE_PORTAL_NEXUS" } } },
  });
  owner.p.setAttribute(Nexus.STATE_ATTRIBUTE, { slots: [15], left: 0 });
  const menus = [];
  t.mock.method(Menu, "openMenu", (who, title, labels, choose) => { menus.push({ title, labels, choose }); });
  const guest = player(t, "cageguest");
  house.enter(guest.p);
  guest.p.moveTo(floor[0].location);
  guest.p.setNeedsPlacement(false);
  click(owner, lever);
  choose(prompts, "Teleport to...");
  assert.deepEqual(menus.at(-1).labels, ["(Previous)", "Troll Stronghold"]);
  menus.at(-1).choose(1);
  assert.equal(guest.p.getPrivateArea() === house, false, "the guest leaves the house");
  const tile = Nexus.destinations().get(15).tile;
  assert.ok(tile, "Troll Stronghold has a nexus landing");
  assert.ok(Math.abs(guest.p.getLocation().getX() - tile.getX()) <= 4);
  assert.ok(Math.abs(guest.p.getLocation().getY() - tile.getY()) <= 4);
});

test("Teleport to... lists Wilderness destinations struck through and refuses the pick", (t) => {
  const Menu = require("../plugins/skills/construction/Menu.Construction");
  const Nexus = require("../plugins/skills/construction/Nexus.Construction");
  const { owner, house, lever, floor, prompts } = throneHouse(t, "GREATER_MAGIC_CAGE", {
    extraRooms: { "3,6": { roomKey: "PORTAL_NEXUS", rotation: 0, furniture: { PORTAL_NEXUS: "MARBLE_PORTAL_NEXUS" } } },
  });
  owner.p.setAttribute(Nexus.STATE_ATTRIBUTE, { slots: [1, 28], left: 0 });
  const menus = [];
  t.mock.method(Menu, "openMenu", (who, title, labels, choose) => { menus.push({ title, labels, choose }); });
  const messages = [];
  t.mock.method(owner.p, "sendMessage", (text) => { messages.push(text); });
  const guest = player(t, "cageguest");
  house.enter(guest.p);
  guest.p.moveTo(floor[0].location);
  guest.p.setNeedsPlacement(false);
  click(owner, lever);
  choose(prompts, "Teleport to...");
  assert.deepEqual(menus.at(-1).labels, ["(Previous)", "Varrock", "<str>Cemetery</str>"]);
  owner.sent.length = 0;
  menus.at(-1).choose(2);
  assert.deepEqual(messages, ["You can't teleport people to the Wilderness.", "It's not polite."]);
  assert.equal(owner.sent.some((entry) => entry.seq === C.getSeqId("human_pull_lever")), false, "the refusal does not pull");
  assert.equal(extras(house, "poh_magic_cage_greater").length, 1, "the circle stays");
  assert.equal(guest.p.getPrivateArea() === house, true, "the guest stays held");
  assert.deepEqual(menus.at(-1).labels, ["(Previous)", "Varrock", "<str>Cemetery</str>"]);
});
