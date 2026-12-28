// Run after `yarn build`: node --test tests/fairy-ring-house.test.cjs
// Code DIQ, the fairy ring in the player's own house (docs/fairy-rings.md): rsprox 230/02879 ticks 6479-6487 with a
// ring built, 237/01098 ticks 16203-16210 without one.
const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const FairyRings = require("../plugins/world/FairyRings.plugin");
const T = FairyRings._test;

const DRAMEN_STAFF = 772;
const BUSY = 12393;
const NO_RING = "No suitable ring could be found at the destination.";
const HARDLY_MOVED = "Wow, fairy magic sure is useful, I hardly moved at all!";
const DIQ_LOG = "text 381:110";
/** Edgeville's ring. */
const EDGEVILLE = { x: 3129, y: 3496, z: 0 };
let core, House, Instance;
let events = [];
const visitors = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  const api = PluginManager.createApi("FairyRingHouseTest");
  require("../plugins/skills/construction/Core.Construction").init(api);
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  House.attach(api);
  FairyRings.register(api);
  for (const name of ["teleport:landed", "fairy-rings:travelled", "fairy-rings:invalid"]) {
    api.onCustomEvent(name, (event) => events.push({ name, event }));
  }
});

afterEach(() => {
  for (const player of visitors.splice(0)) House.releaseHouse(player, false);
  core.TaskManager.cancelTasks?.();
  events = [];
});

/** A player at Edgeville's ring; `ring` furnishes their superior garden's teleport space with that piece. */
function traveller({ owned = true, location = 6, ring = "FAIRY_RING", building = false } = {}) {
  const player = new Player(null);
  player.setUsername(`diq${visitors.length}${Date.now() % 10000}`);
  visitors.push(player);
  player.setIndex(visitors.length); // a house keeps its players by index
  const saved = Instance.createDefaultHouseSave();
  Object.assign(saved, { owned, location, defaultBuildingMode: building });
  saved.rooms[1][4][5] = { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: ring ? { TELEPORT_SPACE: ring } : {} };
  player.setAttribute("construction:house", saved);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(DRAMEN_STAFF, 1));
  const ticks = [[]];
  const varbits = new Map();
  const log = (entry) => ticks[ticks.length - 1].push(entry);
  const logged = {
    sendVarbit: (id, value) => { varbits.set(id, value); log(`varbit ${id}=${value}`); },
    sendConfig: (id, value) => log(`varp ${id}=${value}`),
    sendSubInterface: (_uid, id) => log(`open ${id}`),
    closeSubInterface: (uid) => log(`close ${uid >>> 16}:${uid & 0xffff}`),
    sendString: (text, uid) => log(`text ${uid >>> 16}:${uid & 0xffff} ${text}`),
    sendJingle: (id) => log(`jingle ${id}`),
  };
  const sender = new Proxy({}, {
    get: (_target, key) => {
      if (key === "getVarbit") return (id) => varbits.get(id) ?? 0;
      if (key === "getVarp") return () => 0;
      return (...args) => { logged[key]?.(...args); return sender; };
    },
  });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.isRegistered = () => true;
  player.sendMessage = (text) => log(`message ${text}`);
  player.performAnimation = (animation) => log(`anim ${animation.getId()}`);
  player.performGraphic = (graphic) => log(`gfx ${graphic.getId()}`);
  player.getDialogueManager().startDialogues = (chain) => {
    for (const entry of chain.getDialogues().values()) log(`box ${entry.text}`);
  };
  player.setLocation(new core.Location(EDGEVILLE.x, EDGEVILLE.y, EDGEVILLE.z));
  return { player, ticks, varbits };
}

function run({ player, ticks }, count) {
  for (let i = 0; i < count; i++) {
    ticks.push([]);
    core.TaskManager.process();
    player.setNeedsPlacement(false); // the tick's player update does
  }
}

/** Configure at a ring, DIQ on the dials, Confirm; tick 0 is Confirm's. */
function confirm(visit, at = EDGEVILLE) {
  visit.player.setNeedsPlacement(false);
  T.openDial({ player: visit.player, location: at });
  T.setDials(visit.player, "DIQ");
  visit.ticks.splice(0, visit.ticks.length, []);
  T.confirmDial(visit.player);
}

const tile = (location) => [location.getX(), location.getY(), location.getZ()];

/** The tile beside the house's ring, as recorded: the ring at 1963,5699 and the player at 1965,5700. */
function besideRing(owner) {
  const entry = House.houseFor(owner).furnitureEntries().find(({ furniture }) => /FAIRY_RING/.test(furniture.buildableKey));
  return [entry.location.getX() + 2, entry.location.getY() + 1, entry.location.getZ()];
}

const logLine = (visit) => {
  T.openDial({ player: visit.player, location: EDGEVILLE });
  return visit.ticks.flat().filter((line) => line.startsWith(DIQ_LOG)).pop().slice(DIQ_LOG.length + 1);
};

for (const ring of ["FAIRY_RING", "SPIRIT_TREE_AND_FAIRY_RING"]) {
  test(`DIQ with a ${ring}: into the player's house beside it, on the recorded ticks`, () => {
    const visit = traveller({ ring });
    const { player, ticks, varbits } = visit;
    confirm(visit);
    assert.ok(ticks[0].includes("varp 817=103") && ticks[0].includes("varbit 5374=19"), "the last destination");
    run(visit, 3);
    assert.ok(ticks[1].includes("gfx 569") && ticks[1].includes("anim 3265"), "the flowers a tick later");
    assert.ok(House.houseFor(player) === null, "still at the ring on tick 3");
    run(visit, 1);
    const house = House.houseFor(player);
    assert.ok(house?.owner === player, "in the house on tick 4");
    assert.ok(ticks[4].includes("open 71") && ticks[4].some((line) => line.startsWith("jingle ")), "its loading screen and jingle");
    assert.ok(!ticks.flat().includes("anim 3266"), "no appear animation");
    assert.deepEqual(tile(player.getLocation()), besideRing(player));
    run(visit, 2);
    assert.ok(ticks[6].includes("close 161:1"), "the loading screen lifts two ticks later");
    assert.equal(varbits.get(BUSY), 0);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(house.buildingMode, false);
    const landed = events.filter(({ name }) => name === "teleport:landed").map(({ event }) => event);
    assert.equal(landed.length, 1);
    assert.deepEqual([tile(landed[0].from), landed[0].fromInstance, tile(landed[0].to)], [[3129, 3496, 0], false, besideRing(player)]);
    assert.deepEqual(events.filter(({ name }) => name !== "teleport:landed").map(({ name, event }) => [name, event.code]), [["fairy-rings:travelled", "DIQ"]]);
  });
}

for (const [what, options] of [["a house without a ring", { ring: null }], ["a house with only a spirit tree", { ring: "SPIRIT_TREE" }], ["no house", { owned: false, ring: null }]]) {
  test(`DIQ with ${what}: back onto the ring, then the recorded line`, () => {
    const visit = traveller(options);
    const { player, ticks, varbits } = visit;
    confirm(visit);
    assert.ok(ticks[0].includes("varp 817=103") && ticks[0].includes("varbit 5374=19"), "the last destination all the same");
    run(visit, 6);
    assert.ok(ticks[1].includes("gfx 569"));
    assert.ok(ticks[4].includes("anim 3266"), "the appear animation");
    assert.ok(ticks[5].includes(`box ${NO_RING}`), "the line a tick later");
    assert.deepEqual(tile(player.getLocation()), [3129, 3496, 0]);
    assert.ok(House.houseFor(player) === null);
    assert.equal(varbits.get(BUSY), 0);
    assert.deepEqual(events.map(({ name }) => name), ["fairy-rings:invalid"]);
  });
}

test("the travel log names the town of the player's house once DIQ has been used", () => {
  const visit = traveller({ location: 6 });
  assert.equal(logLine(visit), "", "not used yet");
  confirm(visit);
  run(visit, 6);
  assert.equal(logLine(visit), "<br>Kandarin: Yanille house portal");
  const texts = { 1: "Asgarnia: Rimmington", 3: "Kharidian Desert: Pollnivneach", 4: "Kandarin: Rellekka", 5: "Karamja: Brimhaven", 13: "Varlamore: Aldarin" };
  for (const [id, text] of Object.entries(texts)) {
    visit.player.getAttribute("construction:house").location = Number(id);
    assert.equal(logLine(visit), `<br>${text} house portal`);
  }
  const homeless = traveller({ owned: false, ring: null });
  confirm(homeless);
  run(homeless, 6);
  assert.equal(logLine(homeless), "<br>Unknown POH portal");
});

test("a house that opens in building mode, and one it can't open so with a guest inside", () => {
  const visit = traveller({ building: true });
  confirm(visit);
  run(visit, 6);
  const house = House.houseFor(visit.player);
  assert.equal(house.buildingMode, true);
  assert.deepEqual(tile(visit.player.getLocation()), besideRing(visit.player));

  const guest = traveller();
  house.enterHouse(guest.player, false);
  house.exitHouse(visit.player, new core.Location(EDGEVILLE.x, EDGEVILLE.y, 0));
  assert.ok(house.getPlayers().includes(guest.player), "the guest is in it");
  events = [];
  confirm(visit);
  run(visit, 6);
  assert.ok(visit.ticks[4].includes("message You cannot enter building mode if there are other players in the house."));
  assert.deepEqual(tile(visit.player.getLocation()), [3129, 3496, 0]);
  assert.equal(visit.varbits.get(BUSY), 0);
  assert.equal(visit.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(events.length, 0);
});

test("from their own house's ring they hardly move; from another player's they go to their own", () => {
  const host = traveller();
  confirm(host);
  run(host, 6);
  const house = House.houseFor(host.player);
  const [x, y, z] = besideRing(host.player);
  const ring = { x: x - 2, y: y - 1, z };
  confirm(host, ring);
  run(host, 6);
  assert.ok(host.ticks.flat().includes(`box ${HARDLY_MOVED}`));
  assert.ok(House.houseFor(host.player) === house);
  assert.deepEqual(tile(host.player.getLocation()), [x, y, z]);

  const guest = traveller();
  house.enterHouse(guest.player, false);
  guest.player.moveTo(new core.Location(x, y, z));
  confirm(guest, ring);
  run(guest, 6);
  assert.ok(House.houseFor(guest.player)?.owner === guest.player, "their own house, not the host's");
  assert.deepEqual(tile(guest.player.getLocation()), besideRing(guest.player));
});

test("the teleport checks still apply, asked about the house's portal", () => {
  const { TeleportHandler } = core;
  const checkReqs = TeleportHandler.checkReqs;
  const asked = [];
  TeleportHandler.checkReqs = (_player, destination, level) => { asked.push([...tile(destination), level]); return false; };
  try {
    const visit = traveller();
    confirm(visit);
    run(visit, 6);
    assert.deepEqual(asked, [[2544, 3096, 0, 20]]);
    assert.ok(House.houseFor(visit.player) === null);
    assert.equal(visit.varbits.get(BUSY), 0);
    assert.ok(!visit.ticks.flat().includes("gfx 569"));
  } finally {
    TeleportHandler.checkReqs = checkReqs;
  }
});

test("Last-destination goes back to the house", () => {
  const visit = traveller();
  visit.player.setAttribute(T.LAST_CODE_ATTRIBUTE, "DIQ");
  T.lastDestination({ player: visit.player, location: EDGEVILLE });
  run(visit, 5);
  assert.ok(House.houseFor(visit.player)?.owner === visit.player);
  assert.deepEqual(tile(visit.player.getLocation()), besideRing(visit.player));
});

test("the fairy mushroom's dials go there too, and its last destination is the house's portal", () => {
  const visit = traveller();
  let chosen = null;
  T.openDial({ player: visit.player, location: null, relic: { active: () => true, refuse: () => null, wildernessLevel: 99, chosen: (ring) => { chosen = ring; } } });
  T.setDials(visit.player, "DIQ");
  T.confirmDial(visit.player);
  run(visit, 6);
  assert.deepEqual(tile(visit.player.getLocation()), besideRing(visit.player));
  assert.deepEqual([chosen.code, ...tile(chosen.destination)], ["DIQ", 2544, 3096, 0]);
});
