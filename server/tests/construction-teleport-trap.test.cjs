// Run after `yarn build`: node --test tests/construction-teleport-trap.test.cjs
// POH dungeon teleport traps in challenge mode (rsprox.net 2885 rev 230.1, world 367 flags 1:
// owner dodge ticks 2857, 3912, 5064 and 5069; fail ticks 4166-4172). Wiki: Teleport trap.
// Real engine: every plugin, real Players, a real house instance and the real occupant tick.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, C, House, Instance, Dungeon, Data;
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
  Dungeon = require("../plugins/skills/construction/Dungeon.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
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
  t.mock.method(p, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  t.mock.method(p, "performGraphic", (graphic) => { sent.push({ gfx: graphic.getId() }); });
  return { p, sent };
}

function trapHouse(t, { oubliette = true, extraOubliette = null, dungeon = { DUNGEON_TRAP_1: "TELEPORT_TRAP" } } = {}) {
  const owner = player(t, "telowner");
  const save = Instance.createDefaultHouseSave();
  save.rooms[0][4][5] = { roomKey: "DUNGEON_CORRIDOR", rotation: 0, furniture: { DUNGEON_TRAP_2: "TELEPORT_TRAP", ...dungeon } };
  if (oubliette) save.rooms[0][4][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: extraOubliette?.first ?? {} };
  if (extraOubliette) save.rooms[0][5][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: extraOubliette.second ?? {} };
  save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER" } };
  owner.p.setAttribute("construction:house", save);
  owner.p.moveTo(new core.Location(2954, 3224, 0));
  owner.p.setNeedsPlacement(false);
  t.after(() => House.releaseHouse(owner.p, true));
  assert.equal(House.enterHouse(owner.p, false), true);
  const house = House.houseFor(owner.p);
  t.after(() => core.TaskManager.cancelTasks(house));
  t.mock.method(House, "saveHouse", () => {});
  const traps = house.furnitureEntries().filter((entry) => entry.furniture.buildableKey === "TELEPORT_TRAP");
  assert.ok(traps.length, "the teleport trap is drawn");
  return { owner, house, traps };
}

function trapTiles(house, entry) {
  const def = C.getObject(house.furnitureObjectId(entry.room, entry.furniture))
    ?? core.ObjectDefinition.forId?.(house.furnitureObjectId(entry.room, entry.furniture));
  const sizeX = def?.sizeX ?? def?.getSizeX?.() ?? 1;
  const sizeY = def?.sizeY ?? def?.getSizeY?.() ?? 1;
  const width = (entry.face & 1) ? sizeY : sizeX;
  const height = (entry.face & 1) ? sizeX : sizeY;
  const tiles = [];
  for (let dx = 0; dx < width; dx++) for (let dy = 0; dy < height; dy++) {
    tiles.push(new core.Location(entry.location.getX() + dx, entry.location.getY() + dy, entry.location.getZ()));
  }
  return tiles;
}

function allTrapTiles(house, traps) {
  const drawn = house.furnitureObjects
    .filter((object) => object.getId() === C.getLocId("poh_trap_5") || object.getId() === C.getLocId("poh_trap_5_hidden"))
    .map((object) => object.getLocation());
  const covered = traps.flatMap((entry) => trapTiles(house, entry));
  const tiles = [];
  for (const tile of [...drawn, ...covered]) {
    if (!tiles.some((seen) => seen.getX() === tile.getX() && seen.getY() === tile.getY() && seen.getZ() === tile.getZ())) tiles.push(tile);
  }
  return tiles;
}

function stand(who, tile, from) {
  if (from) {
    who.p.moveTo(from);
    who.p.setNeedsPlacement(false);
    Dungeon.processOccupant(who.p, House.houseFor(who.p));
  }
  who.p.moveTo(tile);
  who.p.setNeedsPlacement(false);
}

function ticks(n) {
  for (let i = 0; i < n; i++) core.TaskManager.process();
}

function agilityXp(who) {
  return who.p.getSkillManager().getExperience(core.Skill.AGILITY);
}

function oublietteRooms(house) {
  const rooms = [];
  for (let x = 0; x < house.gridSize; x++) for (let y = 0; y < house.gridSize; y++) {
    const position = { plane: 0, x, y };
    if (house.getRoom(position)?.roomKey === "OUBLIETTE") rooms.push(position);
  }
  return rooms;
}

function inOubliette(house, player, position) {
  const at = house.getRoomPositionAt(player.getLocation());
  return !!at && at.plane === position.plane && at.x === position.x && at.y === position.y
    && house.getRoom(at)?.roomKey === "OUBLIETTE";
}

const messages = (who) => who.sent.filter((entry) => typeof entry === "string");
const seqs = (who) => who.sent.filter((entry) => entry.seq !== undefined).map((entry) => entry.seq);

test("outside challenge mode a teleport trap does not spring", (t) => {
  const { owner, house, traps } = trapHouse(t);
  const tile = trapTiles(house, traps[0])[0];
  const xp = agilityXp(owner);
  stand(owner, tile);
  Dungeon.processOccupant(owner.p, house);
  assert.equal(owner.p.getLocation().equals(tile), true);
  assert.equal(agilityXp(owner), xp);
  assert.equal(messages(owner).includes("You avoid the trap."), false);
  assert.equal(messages(owner).includes("You are teleported into the oubliette!"), false);
});

test("the owner springs a teleport trap in challenge mode", (t) => {
  t.mock.method(Math, "random", () => 0);
  t.mock.method(core.Misc, "getRandom", () => 0);
  const { owner, house, traps } = trapHouse(t);
  Dungeon.setChallengeMode(house, true);
  const tiles = trapTiles(house, traps[0]);
  const tile = tiles[0];
  const from = new core.Location(tile.getX(), tile.getY() + 1, tile.getZ());
  const xp = agilityXp(owner);
  stand(owner, tile, from);
  Dungeon.processOccupant(owner.p, house);
  assert.equal(agilityXp(owner), xp + 20, "a dodge gives 20 Agility experience");
  assert.equal(messages(owner).includes("You avoid the trap."), false);
  assert.equal(owner.p.getLocation().equals(tile), false, "a dodge jumps off the trap");
});

test("a dodge jumps to a side of the trap and plays the miss animation", (t) => {
  t.mock.method(Math, "random", () => 0);
  t.mock.method(core.Misc, "getRandom", () => 0);
  const { owner, house, traps } = trapHouse(t);
  Dungeon.setChallengeMode(house, true);
  const guest = player(t, "telguest");
  house.enter(guest.p);
  const tiles = trapTiles(house, traps[0]);
  const tile = tiles[0];
  const from = new core.Location(tile.getX(), tile.getY() + 1, tile.getZ());
  stand(guest, tile, from);
  Dungeon.processOccupant(guest.p, house);
  const landed = guest.p.getLocation();
  assert.equal(Math.abs(landed.getX() - tile.getX()) + Math.abs(landed.getY() - tile.getY()), 1);
  assert.equal(tiles.some((candidate) => candidate.equals(landed)), false);
  assert.ok(seqs(guest).includes(C.getSeqId("human_spike_trap_miss")));
  assert.equal(messages(guest).includes("You avoid the trap."), false);
});

test("the second tile of a two-tile teleport trap springs", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const { owner, house, traps } = trapHouse(t);
  Dungeon.setChallengeMode(house, true);
  const tiles = allTrapTiles(house, traps);
  assert.ok(tiles.length >= 2, "a trap hotspot draws two tiles");
  const guest = player(t, "telguest");
  house.enter(guest.p);
  stand(guest, tiles[1], tiles[0]);
  Dungeon.processOccupant(guest.p, house);
  ticks(4);
  const [oubliette] = oublietteRooms(house);
  assert.ok(oubliette && inOubliette(house, guest.p, oubliette), "failing on the second tile still sends the player to the oubliette");
});

test("failing with an oubliette falls in after the comedy hang, with no chat line", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const { owner, house, traps } = trapHouse(t, { oubliette: true, extraOubliette: { first: { OUBLIETTE_FLOOR_SPACE: "FLAME_PIT" } } });
  Dungeon.setChallengeMode(house, true);
  const guest = player(t, "telguest");
  house.enter(guest.p);
  const tile = trapTiles(house, traps[0])[0];
  stand(guest, tile, new core.Location(tile.getX(), tile.getY() + 1, tile.getZ()));
  Dungeon.processOccupant(guest.p, house);
  assert.equal(guest.p.getLocation().equals(tile), true, "the victim hangs on the trap");
  assert.ok(seqs(guest).includes(C.getSeqId("desert_comedy_fall")));
  assert.ok(guest.sent.some((entry) => entry.gfx === C.getSpotanimId("comedy_smoke_fall")));
  assert.equal(messages(guest).includes("You are teleported into the oubliette!"), false);
  ticks(4);
  const [oubliette] = oublietteRooms(house);
  assert.ok(oubliette && inOubliette(house, guest.p, oubliette));
  ticks(1);
  assert.ok(seqs(guest).includes(C.getSeqId("human_fall_from_sky")));
});

test("failing with no oubliette teleports the player off the trap", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const { owner, house, traps } = trapHouse(t, { oubliette: false });
  Dungeon.setChallengeMode(house, true);
  const guest = player(t, "telguest");
  house.enter(guest.p);
  const tile = trapTiles(house, traps[0])[0];
  stand(guest, tile, new core.Location(tile.getX(), tile.getY() + 1, tile.getZ()));
  Dungeon.processOccupant(guest.p, house);
  ticks(4);
  assert.equal(guest.p.getLocation().equals(tile), false, "the Wiki fallback moves the player");
  assert.equal(house.getRoom(house.getRoomPositionAt(guest.p.getLocation()))?.roomKey?.startsWith("DUNGEON"), true);
  const dx = Math.abs(guest.p.getLocation().getX() - tile.getX());
  const dy = Math.abs(guest.p.getLocation().getY() - tile.getY());
  assert.ok(Math.max(dx, dy) <= 20, "the fallback stays within twenty tiles");
  assert.equal(messages(guest).includes("You are teleported into the oubliette!"), false);
});

test("with two oubliettes a fail goes to the more expensive one", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const { owner, house, traps } = trapHouse(t, {
    oubliette: true,
    extraOubliette: { first: { OUBLIETTE_FLOOR_SPACE: "SPIKES" }, second: { OUBLIETTE_GUARD: "HELLHOUND" } },
  });
  Dungeon.setChallengeMode(house, true);
  const guest = player(t, "telguest");
  house.enter(guest.p);
  const tile = trapTiles(house, traps[0])[0];
  stand(guest, tile, new core.Location(tile.getX(), tile.getY() + 1, tile.getZ()));
  Dungeon.processOccupant(guest.p, house);
  ticks(4);
  const rich = house.furnitureEntries().find((entry) => entry.furniture.buildableKey === "HELLHOUND");
  const cheap = house.furnitureEntries().find((entry) => entry.furniture.buildableKey === "SPIKES");
  assert.ok(rich && cheap, "both oubliettes are furnished");
  assert.equal(inOubliette(house, guest.p, cheap.position), false, "the cheaper oubliette is not the destination");
  assert.ok(inOubliette(house, guest.p, rich.position), "the more expensive oubliette is the destination");
});

// #10269, Wiki Teleport trap: equal-cost oubliettes, the one built last. The rooms are built here, not written to the save.
function failInto(t, build) {
  t.mock.method(Math, "random", () => 0.99);
  const { owner, house, traps } = trapHouse(t, { oubliette: false });
  build(house, Data.ROOM_BY_KEY.get("OUBLIETTE"));
  // The order is the save's, so it has to survive one.
  house.save.rooms = JSON.parse(JSON.stringify(house.save.rooms));
  Dungeon.setChallengeMode(house, true);
  const tile = trapTiles(house, traps[0])[0];
  stand(owner, tile, new core.Location(tile.getX(), tile.getY() + 1, tile.getZ()));
  Dungeon.processOccupant(owner.p, house);
  ticks(4);
  const landed = oublietteRooms(house).filter((position) => inOubliette(house, owner.p, position));
  House.releaseHouse(owner.p, true);
  t.mock.restoreAll();
  return landed[0];
}
const EARLY = { plane: 0, x: 4, y: 6 };
const LATE = { plane: 0, x: 5, y: 6 };

test("two equal oubliettes: the one built last, wherever it is in the grid", (t) => {
  assert.deepEqual(failInto(t, (house, room) => { house.placeRoom(LATE, room); house.placeRoom(EARLY, room); }), EARLY);
});

test("two equal oubliettes: the later in the grid when it is the last built", (t) => {
  assert.deepEqual(failInto(t, (house, room) => { house.placeRoom(EARLY, room); house.placeRoom(LATE, room); }), LATE);
});

test("moving, rotating and furnishing an oubliette doesn't make it the last built", (t) => {
  const moved = { plane: 0, x: 6, y: 6 };
  assert.deepEqual(failInto(t, (house, room) => {
    house.placeRoom(LATE, room);
    house.placeRoom(EARLY, room);
    house.rotateRoom(LATE, 1);
    assert.equal(house.moveRoom(LATE, moved, 0), true);
  }), EARLY);
});

test("oubliettes from saves without a build order tie by the grid, and a new one comes after them", (t) => {
  const bare = () => ({ roomKey: "OUBLIETTE", rotation: 0, furniture: {} });
  const old = (house) => { house.save.rooms[0][LATE.x][LATE.y] = bare(); };
  assert.deepEqual(failInto(t, (house) => { old(house); house.save.rooms[0][EARLY.x][EARLY.y] = bare(); }), LATE);
  assert.deepEqual(failInto(t, (house, room) => { old(house); house.placeRoom(EARLY, room); }), EARLY);
});
