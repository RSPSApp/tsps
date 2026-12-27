// Run after `yarn build`: node --test tests/construction-chapel-lamps-house.test.cjs
//
// Lit chapel torches and candlesticks in a real house (docs/construction.md, "Chapel lamps"): they go out 262 ticks
// after lighting, and turning building mode on puts them out at once (rsprox 230/02850: a wooden torch lit at tick
// 6128, a steel candlestick at 6195 and a gold one at 6313 are unlit again at 6165, 6282 and 6386, a tick or two
// after building mode went on). Incense burners are left as they were. Real engine: every plugin loaded, real
// players, a real house, clicks through the real dispatcher and the house's own per-tick processing.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const STEEL_TORCH = 13202, STEEL_TORCH_LIT = 13203, BURNER = 13208, BURNER_LIT = 13209;
let core, C, House, Instance;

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
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 7200;
let cycle = 1000;

function newPlayer(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`${name}${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  player.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, 60, false).setCurrentLevels(core.Skill.FIREMAKING, 60, false);
  player.getInventory().add(new core.Item(C.getObjId("tinderbox"), 1), false);
  player.getInventory().add(new core.Item(C.getObjId("marentill"), 4), false);
  return player;
}

/** The click delay is real time; the tests light several lamps in a row. */
function noClickDelay(t, player) {
  t.mock.method(player.getClickDelay(), "elapsedTime", () => true);
}

function ownerWith(t, rooms) {
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const owner = newPlayer(t, "lampowner");
  noClickDelay(t, owner);
  const save = Instance.createDefaultHouseSave();
  Object.assign(save, { owned: true, location: 1, style: 0, locked: false });
  for (const [x, y, lamp] of rooms) save.rooms[1][x][y] = { roomKey: "CHAPEL", rotation: 0, furniture: { LAMP: lamp } };
  owner.setAttribute("construction:house", save);
  owner.moveTo(new core.Location(2954, 3224, 0));
  owner.setNeedsPlacement(false);
  assert.equal(House.enterHouse(owner, false), true);
  return { owner, house: House.houseFor(owner), save };
}

function guestIn(t, owner, house) {
  const guest = newPlayer(t, "lampguest");
  noClickDelay(t, guest);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  assert.equal(House.canVisitHouse(guest, house), true);
  House.visitHouse(guest, owner.getUsername(), 1);
  assert.equal(House.houseFor(guest), house);
  return guest;
}

function drawn(house, id) {
  return house.furnitureObjects.filter((object) => object.getId() === id);
}

function click(player, object, clickType = 1) {
  const at = object.getLocation();
  const event = { player, object, objectId: object.getId(), clickType, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event);
  return event;
}

function lightAll(player, house, unlitId) {
  for (const object of drawn(house, unlitId)) assert.equal(click(player, object).handled, true);
}

/** One game tick of the house itself: what runs for each player inside. */
function tick(house, player, ticks = 1) {
  for (let i = 0; i < ticks; i++) { cycle++; house.process(player); }
}

function toggleBuildingMode(owner, on) {
  assert.equal(House.enterHouse(owner, on, null, "options"), true); // what the House Options buttons call
}

test("a lit torch goes out after 262 ticks, with a guest lighting it, and lights again for its full time", (t) => {
  const { owner, house } = ownerWith(t, [[4, 6, "STEEL_TORCHES"]]);
  const guest = guestIn(t, owner, house);
  assert.equal(drawn(house, STEEL_TORCH).length, 2);
  lightAll(guest, house, STEEL_TORCH);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 2, "both torches are lit");
  tick(house, owner, 261);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 2, "still lit one tick before");
  tick(house, owner, 1);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 0, "out after 262 ticks");
  assert.equal(drawn(house, STEEL_TORCH).length, 2);
  lightAll(owner, house, STEEL_TORCH);
  tick(house, guest, 261);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 2, "the second lighting burns its full time");
  tick(house, guest, 1);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 0);
});

test("two houses burn on their own clocks", (t) => {
  const a = ownerWith(t, [[4, 6, "STEEL_TORCHES"]]);
  cycle += 100;
  const b = ownerWith(t, [[4, 6, "STEEL_TORCHES"]]);
  assert.notEqual(a.house, b.house);
  lightAll(a.owner, a.house, STEEL_TORCH);
  tick(a.house, a.owner, 100);
  lightAll(b.owner, b.house, STEEL_TORCH);
  tick(a.house, a.owner, 162);
  assert.equal(drawn(a.house, STEEL_TORCH_LIT).length, 0, "the first house's torches are out");
  assert.equal(drawn(b.house, STEEL_TORCH_LIT).length, 2, "the second house's are not");
});

test("building mode puts the torches a guest lit out, and the next lighting burns its full time", (t) => {
  const { owner, house } = ownerWith(t, [[4, 6, "STEEL_TORCHES"]]);
  const guest = guestIn(t, owner, house);
  lightAll(guest, house, STEEL_TORCH);
  tick(house, owner, 100);
  // Building mode is refused while anyone else is inside, so the guest has to leave first.
  toggleBuildingMode(owner, true);
  assert.equal(house.buildingMode, false, "refused with a guest inside");
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 2, "and nothing is put out by the refusal");
  House.releaseHouse(guest, true);
  assert.equal(House.houseFor(guest), null);
  toggleBuildingMode(owner, true);
  assert.equal(house.buildingMode, true);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 0, "no lit torch is drawn in building mode");
  assert.equal(house.litBurners.size, 0, "no timer is left");
  toggleBuildingMode(owner, false);
  assert.equal(drawn(house, STEEL_TORCH).length, 2, "unlit again after building mode is off");
  lightAll(owner, house, STEEL_TORCH);
  tick(house, owner, 261);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 2, "the old timer does not put it out early");
  tick(house, owner, 1);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 0);
});

test("an incense burner lit at the same moment is left as it was", (t) => {
  const { owner, house } = ownerWith(t, [[4, 6, "STEEL_TORCHES"], [4, 5, "INCENSE_BURNER"]]);
  lightAll(owner, house, STEEL_TORCH);
  lightAll(owner, house, BURNER);
  const until = [...house.litBurners.entries()].filter(([furniture]) => furniture.buildableKey === "INCENSE_BURNER").map(([, end]) => end);
  assert.equal(until.length, 2);
  toggleBuildingMode(owner, true);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 0);
  const kept = [...house.litBurners.entries()].filter(([furniture]) => furniture.buildableKey === "INCENSE_BURNER").map(([, end]) => end);
  assert.deepEqual(kept.sort(), until.sort(), "the burners keep their own times");
  assert.equal(drawn(house, BURNER_LIT).length, 2, "and stay drawn lit");
});

test("the room moved or removed after the torches were lit leaves nothing lit or stale behind", (t) => {
  const { owner, house, save } = ownerWith(t, [[4, 6, "STEEL_TORCHES"]]);
  lightAll(owner, house, STEEL_TORCH);
  toggleBuildingMode(owner, true);
  // Move the room one place over, keeping the same room object, as moving a room does.
  save.rooms[1][3][6] = save.rooms[1][4][6];
  save.rooms[1][4][6] = null;
  house.rebuild(owner, true);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 0);
  toggleBuildingMode(owner, false);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 0, "nothing is lit by an old timer");
  assert.equal(house.litBurners.size, 0);
  lightAll(owner, house, STEEL_TORCH);
  tick(house, owner, 261);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 2);
  tick(house, owner, 1);
  assert.equal(drawn(house, STEEL_TORCH_LIT).length, 0);
  // Remove the furniture while it burns out of building mode's reach: the stale key is dropped quietly.
  lightAll(owner, house, STEEL_TORCH);
  save.rooms[1][3][6] = null;
  house.rebuild(owner, false);
  tick(house, owner, 262);
  assert.equal(house.litBurners.size, 0);
});
