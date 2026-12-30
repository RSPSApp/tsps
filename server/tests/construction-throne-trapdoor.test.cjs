// Run after `yarn build`: node --test tests/construction-throne-trapdoor.test.cjs
// Throne-room trapdoor: empty Pull still opens the pit; a guest on it hangs, then falls
// (rsprox.net 2858 ticks 1431-1439 and 2152-2161; 2873 ticks 1142-1151; rev 230).
// Wiki: Trapdoor. Real engine: every plugin, real Players, a real house instance.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, C, House, Instance, Data;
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
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 7601;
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
  t.mock.method(p, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  t.mock.method(p, "performGraphic", (graphic) => { sent.push({ gfx: graphic.getId() }); });
  return { p, sent };
}

function throneHouse(t, { oubliette = true } = {}) {
  const owner = player(t, "trapowner");
  const save = Instance.createDefaultHouseSave();
  if (oubliette) save.rooms[0][4][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: {} };
  save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER", FLOOR_SPACE: "TRAP_TRAPDOOR" } };
  owner.p.setAttribute("construction:house", save);
  owner.p.moveTo(new core.Location(2954, 3224, 0));
  owner.p.setNeedsPlacement(false);
  t.after(() => House.releaseHouse(owner.p, true));
  assert.equal(House.enterHouse(owner.p, false), true);
  const house = House.houseFor(owner.p);
  t.after(() => core.TaskManager.cancelTasks(house));
  t.mock.method(House, "saveHouse", () => {});
  const lever = house.furnitureObjects.find((object) => Data.BUILDABLE_BY_KEY.get("OAK_LEVER").objectIds.includes(object.getId()));
  const floor = house.furnitureEntries().filter((entry) => entry.furniture.hotspotKey === "FLOOR_SPACE");
  assert.ok(lever, "the lever is drawn");
  assert.ok(floor.length, "the trapdoor floor is drawn");
  return { owner, house, lever, floor };
}

function click(who, object) {
  const at = object.getLocation();
  PM.emitObjectInteraction({ player: who.p, object, objectId: object.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
}

function ticks(n) {
  for (let i = 0; i < n; i++) core.TaskManager.process();
}

const pitfall = () => C.getLocId("deserttreasure_pitfall");
const messages = (who) => who.sent.filter((entry) => typeof entry === "string");
const seqs = (who) => who.sent.filter((entry) => entry.seq !== undefined).map((entry) => entry.seq);

test("Pull with nobody on the trapdoor still opens the pit", (t) => {
  const { owner, house, lever } = throneHouse(t);
  click(owner, lever);
  assert.deepEqual(messages(owner).slice(-1), ["The trapdoor opens!"]);
  assert.ok(seqs(owner).includes(C.getSeqId("human_pull_lever")));
  assert.ok(house.furnitureObjects.some((object) => object.getId() === pitfall()), "the floor becomes the pit");
  ticks(7);
  assert.equal(house.furnitureObjects.some((object) => object.getId() === pitfall()), false, "the floor comes back");
});

test("Pull with no oubliette refuses and leaves the floor shut", (t) => {
  const { owner, house, lever } = throneHouse(t, { oubliette: false });
  click(owner, lever);
  assert.deepEqual(messages(owner).slice(-1), ["You must build an oubliette below your throne room for the trapdoor to function."]);
  assert.equal(house.furnitureObjects.some((object) => object.getId() === pitfall()), false);
  assert.equal(seqs(owner).includes(C.getSeqId("human_pull_lever")), false);
});

test("leaving while the pit is open does not save it, and re-entry draws the floor shut", (t) => {
  const owner = player(t, "trapowner");
  const save = Instance.createDefaultHouseSave();
  save.rooms[0][4][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: {} };
  save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER", FLOOR_SPACE: "TRAP_TRAPDOOR" } };
  owner.p.setAttribute("construction:house", save);
  owner.p.moveTo(new core.Location(2954, 3224, 0));
  owner.p.setNeedsPlacement(false);
  t.after(() => House.releaseHouse(owner.p, true));
  assert.equal(House.enterHouse(owner.p, false), true);
  let house = House.houseFor(owner.p);
  t.after(() => core.TaskManager.cancelTasks(house));
  const lever = house.furnitureObjects.find((object) => Data.BUILDABLE_BY_KEY.get("OAK_LEVER").objectIds.includes(object.getId()));
  click(owner, lever);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === pitfall()), "the floor becomes the pit");
  House.releaseHouse(owner.p, true);
  const stored = owner.p.getAttribute("construction:house");
  const pitIds = stored.rooms.flat(2).flatMap((room) => Object.values(room?.furnitureByLocation ?? {})).map((furniture) => furniture.displayObjectId);
  assert.equal(pitIds.includes(pitfall()), false, "the save does not keep the open pit");
  assert.equal(JSON.stringify(stored).includes(`"displayObjectId":${pitfall()}`), false, "a JSON save skips the open pit");
  owner.p.moveTo(new core.Location(2954, 3224, 0));
  owner.p.setNeedsPlacement(false);
  assert.equal(House.enterHouse(owner.p, false), true);
  house = House.houseFor(owner.p);
  t.after(() => core.TaskManager.cancelTasks(house));
  assert.equal(house.furnitureObjects.some((object) => object.getId() === pitfall()), false, "re-entry draws the floor shut");
});

test("a guest on the trapdoor hangs, then falls into the oubliette", (t) => {
  const { owner, house, lever, floor } = throneHouse(t);
  const guest = player(t, "trapguest");
  house.enter(guest.p);
  const tile = floor[0].location;
  guest.p.moveTo(tile);
  guest.p.setNeedsPlacement(false);
  const thronePlane = tile.getZ();
  click(owner, lever);
  assert.deepEqual(messages(owner).slice(-1), ["The trapdoor opens!"]);
  assert.ok(seqs(guest).includes(C.getSeqId("desert_comedy_fall")));
  assert.ok(guest.sent.some((entry) => entry.gfx === C.getSpotanimId("comedy_smoke_fall")));
  assert.equal(guest.p.getLocation().getZ(), thronePlane, "the guest is still upstairs while hanging");
  ticks(6);
  assert.equal(guest.p.getLocation().getZ(), thronePlane - 1, "the guest drops into the oubliette");
  ticks(3);
  assert.ok(seqs(guest).includes(C.getSeqId("human_fall_from_sky")));
  ticks(1);
  assert.equal(house.furnitureObjects.some((object) => object.getId() === pitfall()), false);
});

test("a guest who falls through the trapdoor is told so (rsprox 2530 tick 1904)", (t) => {
  const { owner, house, lever, floor } = throneHouse(t);
  const guest = player(t, "trapguest");
  house.enter(guest.p);
  guest.p.moveTo(floor[0].location);
  guest.p.setNeedsPlacement(false);
  const typed = [];
  t.mock.method(guest.p.getPacketSender(), "sendTypedMessage", (type, text) => { typed.push([type, text]); });
  click(owner, lever);
  assert.ok(typed.some(([, text]) => text === "You fall through the trapdoor!"), "the falling guest gets the spam line");
  ticks(10);
});
