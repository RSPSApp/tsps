// Run after `yarn build`: node --test tests/poh-servant-load.test.cjs
// House entry places the hired servant on a random open tile of a built room that has a step
// to a neighbour, including the basement and the upper floor. The load pick chooses a room
// and then a tile of that room. Wander radius is the house width. Real engine: every plugin,
// a real Player and a real house.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NPCMovementCoordinator } = require("../dist/game/entity/impl/npc/NPCMovementCoordinator");

let core, House, Instance, Servants;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Servants = require("../plugins/skills/construction/Servants.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 8810;
function player(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.getSession().setPlayer?.(p);
  p.setUsername("servantload" + nextIndex++);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => { core.TaskManager.cancelTasks(p); core.World.getPlayers().remove(p); });
  return p;
}

function servantSave() {
  const save = Instance.createDefaultHouseSave();
  save.owned = true;
  save.location = 1;
  save.rooms[0][2][2] = { roomKey: "DUNGEON_CORRIDOR", rotation: 0, furniture: {} };
  save.rooms[1][3][4] = { roomKey: "BEDROOM", rotation: 0, furniture: { BED: "WOODEN_BED" } };
  save.rooms[1][3][5] = { roomKey: "BEDROOM", rotation: 0, furniture: { BED: "WOODEN_BED" } };
  save.rooms[1][5][4] = { roomKey: "DINING_ROOM", rotation: 0, furniture: { BELL_PULL: "BELL_PULL" } };
  save.rooms[2][4][4] = { roomKey: "BEDROOM", rotation: 0, furniture: {} };
  save.servant = { id: Servants.SERVANTS[0].id, pay: 16 };
  return save;
}

function enter(t, owner) {
  owner.moveTo(new core.Location(2954, 3224, 0));
  owner.setNeedsPlacement(false);
  assert.equal(House.enterHouse(owner, false), true);
  const house = House.houseFor(owner);
  t.after(() => core.TaskManager.cancelTasks(house));
  return house;
}

function servantHouse(t) {
  const owner = player(t);
  owner.setAttribute("construction:house", servantSave());
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  return { owner, house: enter(t, owner) };
}

function servantOf(house) {
  const npc = house.getNpcs().find(n => n.isRegistered() && n.getId() === Servants.SERVANTS[0].id);
  assert.ok(npc, "the hired servant is in the house");
  return npc;
}

function builtRooms(house) {
  const rooms = [];
  for (let plane = 0; plane < house.save.rooms.length; plane++) {
    for (let x = 0; x < house.save.rooms[plane].length; x++) {
      for (let y = 0; y < house.save.rooms[plane][x].length; y++) {
        if (house.save.rooms[plane][x][y]) rooms.push({ x, y, plane });
      }
    }
  }
  return rooms;
}

const LOAD_STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function canStepFrom(house, tile) {
  if (core.RegionManager.blocked(tile, house)) return false;
  for (const [sx, sy] of LOAD_STEPS) {
    const next = new core.Location(tile.getX() + sx, tile.getY() + sy, tile.getZ());
    if (core.RegionManager.canMovestart(tile, next, 1, 1, house)) return true;
  }
  return false;
}

function openOffset(house, room) {
  const corner = house.roomCorner(room);
  for (let dx = 0; dx < 8; dx++) for (let dy = 0; dy < 8; dy++) {
    const tile = new core.Location(corner.getX() + dx, corner.getY() + dy, corner.getZ());
    if (canStepFrom(house, tile)) return { dx, dy };
  }
  assert.fail(`no open tile with a step in room ${room.x},${room.y},${room.plane}`);
}

function inBuiltRoom(house, location) {
  const position = house.getRoomPositionAt(location);
  return Boolean(position && house.getRoom(position));
}

test("house entry places the servant on an open tile of a built room", (t) => {
  const { house } = servantHouse(t);
  const npc = servantOf(house);
  const at = npc.getLocation();
  assert.equal(inBuiltRoom(house, at), true);
  assert.equal(core.RegionManager.blocked(at, house), false);
  assert.equal(canStepFrom(house, at), true);
  assert.equal(npc.getMovementCoordinator().getRadius(), house.gridSize * 8);
});

test("a forced room pick can place the servant in the basement or upstairs", (t) => {
  const { owner, house } = servantHouse(t);
  const rooms = builtRooms(house);
  const picks = [0, 2].map(plane => {
    const index = rooms.findIndex(room => room.plane === plane);
    assert.ok(index >= 0);
    return { plane, index, offset: openOffset(house, rooms[index]) };
  });
  House.releaseHouse(owner, true);
  const rolls = [];
  t.mock.method(Math, "random", () => rolls.shift() ?? 0);
  for (const pick of picks) {
    rolls.push(pick.index / rooms.length, (pick.offset.dx + 0.1) / 8, (pick.offset.dy + 0.1) / 8);
    const again = enter(t, owner);
    const npc = servantOf(again);
    assert.equal(npc.getLocation().getZ(), pick.plane);
    assert.equal(inBuiltRoom(again, npc.getLocation()), true);
    assert.equal(core.RegionManager.blocked(npc.getLocation(), again), false);
    assert.equal(canStepFrom(again, npc.getLocation()), true);
    House.releaseHouse(owner, true);
  }
});

test("repeated house entries do not keep the servant on one tile", (t) => {
  const { owner } = servantHouse(t);
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    House.releaseHouse(owner, true);
    const house = enter(t, owner);
    const at = servantOf(house).getLocation();
    seen.add(`${at.getX()},${at.getY()},${at.getZ()}`);
  }
  assert.ok(seen.size > 1, `expected more than one load tile, got ${[...seen]}`);
});

test("calling the servant places them on the player and wander continues from there", (t) => {
  const { owner, house } = servantHouse(t);
  Servants.callServant(owner);
  const npc = servantOf(house);
  const playerAt = owner.getLocation();
  assert.equal(npc.getLocation().getX(), playerAt.getX());
  assert.equal(npc.getLocation().getY(), playerAt.getY());
  assert.equal(npc.getLocation().getZ(), playerAt.getZ());
  assert.equal(npc.getSpawnPosition().getX(), playerAt.getX());
  assert.equal(npc.getSpawnPosition().getY(), playerAt.getY());
  assert.equal(npc.getSpawnPosition().getZ(), playerAt.getZ());
  assert.equal(npc.getMovementCoordinator().getRadius(), house.gridSize * 8);
});

function gardenSave() {
  const save = servantSave();
  // A garden on the edge of the built rooms, with unbuilt filler beside it.
  save.rooms[1][2][4] = { roomKey: "GARDEN", rotation: 0, furniture: { CENTERPIECE: "EXIT_PORTAL" } };
  return save;
}

function gardenHouse(t) {
  const owner = player(t);
  owner.setAttribute("construction:house", gardenSave());
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  return { owner, house: enter(t, owner) };
}

test("a wandering servant stays in built rooms of a house with a garden", (t) => {
  const previous = NPCMovementCoordinator.WANDER_CHANCE;
  NPCMovementCoordinator.WANDER_CHANCE = 1;
  t.after(() => { NPCMovementCoordinator.WANDER_CHANCE = previous; });
  const { owner, house: first } = gardenHouse(t);
  const rooms = builtRooms(first);
  const index = rooms.findIndex(room => first.getRoom(room)?.roomKey === "GARDEN" && room.x === 2);
  assert.ok(index >= 0, "the extra garden is a built room");
  const offset = openOffset(first, rooms[index]);
  House.releaseHouse(owner, true);
  const rolls = [index / rooms.length, (offset.dx + 0.1) / 8, (offset.dy + 0.1) / 8];
  const random = t.mock.method(Math, "random", () => rolls.shift() ?? 0);
  const house = enter(t, owner);
  random.mock.restore();
  const npc = servantOf(house);
  assert.equal(npc.getLocation().getZ(), rooms[index].plane);
  assert.equal(house.getRoom(house.getRoomPositionAt(npc.getLocation()))?.roomKey, "GARDEN");
  assert.equal(canStepFrom(house, npc.getLocation()), true);
  const seen = new Set();
  let before = npc.getLocation().clone();
  for (let tick = 0; tick < 400; tick++) {
    core.World.process();
    const at = npc.getLocation().clone();
    seen.add(`${at.getX()},${at.getY()},${at.getZ()}`);
    assert.equal(inBuiltRoom(house, at), true, `tick ${tick} left a built room at ${at.getX()},${at.getY()},${at.getZ()}`);
    assert.equal(core.RegionManager.blocked(at, house), false);
    const stepped = Math.max(Math.abs(at.getX() - before.getX()), Math.abs(at.getY() - before.getY()));
    assert.equal(at.getZ(), before.getZ());
    assert.ok(stepped <= 1, `tick ${tick} jumped ${stepped} tiles`);
    before = at;
  }
  assert.ok(seen.size > 1, "the servant walked");
});

test("removing the room the servant stands in puts them back in a built room", (t) => {
  const { owner, house } = servantHouse(t);
  const npc = servantOf(house);
  const upstairs = builtRooms(house).find(room => room.plane === 2);
  assert.ok(upstairs);
  const corner = house.roomCorner(upstairs);
  const offset = openOffset(house, upstairs);
  npc.moveTo(new core.Location(corner.getX() + offset.dx, corner.getY() + offset.dy, 2));
  house.removeRoom(upstairs);
  assert.equal(house.rebuild(owner, true), true);
  const at = npc.getLocation();
  assert.equal(npc.isRegistered(), true);
  assert.equal(inBuiltRoom(house, at), true);
  assert.equal(core.RegionManager.blocked(at, house), false);
});

test("Call Servant from a chair leaves the servant on the seated owner", (t) => {
  const owner = player(t);
  const save = servantSave();
  save.rooms[1][4][5].furniture.CHAIR_1 = "OAK_CHAIR";
  owner.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  const house = enter(t, owner);
  const chair = house.furnitureObjects.find(object => {
    const at = object.getLocation();
    return house.getFurnitureAt({ x: at.getX(), y: at.getY(), z: at.getZ() }, object.getId(), object.getType())?.buildableKey === "OAK_CHAIR";
  });
  assert.ok(chair, "the chair was built in the parlour");
  const [dx, dy] = [[0, -1], [-1, 0], [0, 1], [1, 0]][chair.getFace() & 3];
  const seat = chair.getLocation();
  owner.moveTo(seat.transform(dx, dy));
  owner.setNeedsPlacement(false);
  assert.equal(House.sitOnChair({ player: owner, object: chair, objectId: chair.getId(), location: { x: seat.getX(), y: seat.getY(), z: seat.getZ() } }), true);
  assert.equal(owner.getLocation().getX(), seat.getX());
  assert.equal(owner.getLocation().getY(), seat.getY());
  assert.equal(core.RegionManager.blocked(owner.getLocation(), house), true, "the chair tile is blocked");
  assert.equal(Servants.callServantFromOptions(owner), true);
  const npc = servantOf(house);
  assert.equal(npc.getLocation().getX(), owner.getLocation().getX());
  assert.equal(npc.getLocation().getY(), owner.getLocation().getY());
  assert.equal(npc.getLocation().getZ(), owner.getLocation().getZ());
  let before = npc.getLocation().clone();
  for (let tick = 0; tick < 8; tick++) {
    core.World.process();
    const at = npc.getLocation().clone();
    assert.equal(at.getZ(), before.getZ(), `tick ${tick} changed floor`);
    const stepped = Math.max(Math.abs(at.getX() - before.getX()), Math.abs(at.getY() - before.getY()));
    assert.ok(stepped <= 1, `tick ${tick} jumped ${stepped} tiles`);
    before = at;
  }
});

function superiorGardenSave() {
  const save = servantSave();
  save.rooms[1][2][4] = {
    roomKey: "SUPERIOR_GARDEN", rotation: 0,
    furniture: {
      TELEPORT_SPACE: "SPIRIT_TREE",
      TOPIARY_SPACE: "TOPIARY_BUSH",
      POOL_SPACE: "ORNATE_REJUVENATION_POOL",
      THEME_SPACE: "ZEN_THEME",
      FENCE_SPACE: "REDWOOD_FENCE",
      GARDEN_BENCH_1: "TEAK_GARDEN_BENCH",
      GARDEN_BENCH_2: "TEAK_GARDEN_BENCH",
    },
  };
  return save;
}

test("house entry does not leave the servant on an enclosed garden tile", (t) => {
  const owner = player(t);
  owner.setAttribute("construction:house", superiorGardenSave());
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  const first = enter(t, owner);
  const rooms = builtRooms(first);
  const index = rooms.findIndex(room => first.getRoom(room)?.roomKey === "SUPERIOR_GARDEN");
  assert.ok(index >= 0);
  const corner = first.roomCorner(rooms[index]);
  let enclosed = null;
  for (let dx = 0; dx < 8 && !enclosed; dx++) for (let dy = 0; dy < 8 && !enclosed; dy++) {
    const tile = new core.Location(corner.getX() + dx, corner.getY() + dy, corner.getZ());
    if (!core.RegionManager.blocked(tile, first) && !canStepFrom(first, tile)) enclosed = { dx, dy };
  }
  assert.ok(enclosed, "the furnished superior garden has an open tile with no step out");
  House.releaseHouse(owner, true);
  const rolls = [index / rooms.length, (enclosed.dx + 0.1) / 8, (enclosed.dy + 0.1) / 8];
  t.mock.method(Math, "random", () => rolls.shift() ?? 0);
  const house = enter(t, owner);
  const at = servantOf(house).getLocation();
  assert.equal(inBuiltRoom(house, at), true);
  assert.equal(canStepFrom(house, at), true, `loaded on ${at.getX()},${at.getY()},${at.getZ()} with no step out`);
});

function chat(t, p) {
  const log = [];
  let chainEnd = null, choices = null;
  t.mock.method(p.getDialogueManager(), "startDialogues", (builder) => {
    for (const d of builder.getDialogues().values()) {
      const kind = d.constructor.name;
      if (kind === "NpcDialogue") log.push({ npc: d.npcId, text: d.text });
      else if (kind === "PlayerDialogue") log.push({ player: d.text });
      else if (kind === "ActionDialogue") chainEnd = d;
    }
  });
  const Core = require("../plugins/skills/construction/Core.Construction");
  t.mock.method(Core.api, "sendMultiChatboxPrompt", (player, title, ...pairs) => {
    if (player !== p) return true;
    log.push({ menu: title, options: pairs.filter(x => typeof x === "string") });
    choices = pairs.filter(x => typeof x === "function");
    return true;
  });
  return {
    log,
    next() { const end = chainEnd; chainEnd = null; assert.ok(end, "a chain waits for a continue"); end.send(p); },
    choose(n) { const list = choices; choices = null; assert.ok(list, "a menu is open"); list[n - 1](p, n - 1, ""); },
    clear() { log.length = 0; },
  };
}

function demonGuestHouse(t) {
  const owner = player(t);
  const save = servantSave();
  save.servant = { id: Servants.SERVANTS.find(servant => servant.id === core.NpcIdentifiers.DEMON_BUTLER).id, pay: 16 };
  save.doorMode = 1;
  owner.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  const house = enter(t, owner);
  const parlour = builtRooms(house).find(room => house.getRoom(room)?.roomKey === "PARLOUR");
  const offset = openOffset(house, parlour);
  const corner = house.roomCorner(parlour);
  owner.moveTo(new core.Location(corner.getX() + offset.dx, corner.getY() + offset.dy, corner.getZ()));
  owner.setNeedsPlacement(false);
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  assert.equal(House.houseFor(guest), house, "the guest entered the house");
  const npc = house.getNpcs().find(n => n.isRegistered() && n.getId() === save.servant.id);
  assert.ok(npc, "the demon butler is in the house");
  guest.moveTo(npc.getLocation().clone());
  guest.setNeedsPlacement(false);
  return { owner, guest, house, npc, talk: chat(t, guest) };
}

test("a guest asks the demon butler to lead them to the owner", (t) => {
  const { owner, guest, house, npc, talk } = demonGuestHouse(t);
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  assert.equal(talk.log[0].text, `<col=000080>Greetings. My Lord ${owner.getDisplayName()} is in his parlour. Shall I take thee to him?`);
  talk.next();
  assert.deepEqual(talk.log.at(-1).options, ["Lead on.", "I'll find my own way.", "Can you show me out?"]);
  talk.clear();
  talk.choose(1);
  assert.deepEqual(talk.log.map(line => line.player ?? line.text), ["Lead on!", "<col=000080>May the great powers smile upon you, honoured guest!"]);
  talk.next();
  assert.equal(guest.getLocation().getX(), owner.getLocation().getX());
  assert.equal(guest.getLocation().getY(), owner.getLocation().getY());
  assert.equal(guest.getLocation().getZ(), owner.getLocation().getZ());
  assert.deepEqual(talk.log.at(-1).options, ["Thank you", "Can you show me out?"]);
  talk.clear();
  talk.choose(1);
  assert.deepEqual(talk.log.map(line => line.player ?? line.text), ["Thank you.", "<col=000080>May the great powers smile upon you, honoured guest!"]);
  talk.next();
  assert.deepEqual(talk.log.at(-1).options, ["Thank you", "Can you show me out?"]);
  assert.equal(House.houseFor(guest), house);
});

test("a guest can have the demon butler show them out", (t) => {
  const { guest, npc, talk } = demonGuestHouse(t);
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  talk.next();
  talk.clear();
  talk.choose(3);
  assert.deepEqual(talk.log.map(line => line.player ?? line.text), ["Can you show me out?", "<col=000080>I shall use my demonic powers to transport thee to the edge of this realm."]);
  talk.next();
  assert.equal(House.houseFor(guest), null);
  assert.equal(guest.getLocation().getX(), 2954);
  assert.equal(guest.getLocation().getY(), 3224);
});

test("a guest who finds their own way stays in the house", (t) => {
  const { guest, house, npc, talk } = demonGuestHouse(t);
  const before = guest.getLocation().clone();
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  talk.next();
  talk.clear();
  talk.choose(2);
  assert.deepEqual(talk.log.map(line => line.player ?? line.text), ["I'll find my own way.", "<col=000080>May the dark gods speed you on your noble quest!"]);
  assert.equal(House.houseFor(guest), house);
  assert.equal(guest.getLocation().getX(), before.getX());
  assert.equal(guest.getLocation().getY(), before.getY());
});

test("the demon butler tells a guest when the host has left", (t) => {
  const { owner, guest, house, npc, talk } = demonGuestHouse(t);
  house.exitHouse(owner, new core.Location(2954, 3224, 0));
  assert.equal(House.houseFor(guest), house);
  assert.equal(npc.isRegistered(), true, "the servant stays with the guest");
  guest.moveTo(npc.getLocation().clone());
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  assert.deepEqual(talk.log.map(line => line.text), [
    "<col=000080>It seems that your host has left the house, sir.",
    `<col=000080>I regret that my Lord ${owner.getDisplayName()} is currently away from home.`,
  ]);
});

test("a walk guide still reaches the owner when the servant wanders every tick", (t) => {
  const previous = NPCMovementCoordinator.WANDER_CHANCE;
  NPCMovementCoordinator.WANDER_CHANCE = 1;
  t.after(() => { NPCMovementCoordinator.WANDER_CHANCE = previous; });
  const owner = player(t);
  const save = servantSave();
  save.doorMode = 1;
  owner.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  const house = enter(t, owner);
  const parlour = builtRooms(house).find(room => house.getRoom(room)?.roomKey === "PARLOUR");
  const offset = openOffset(house, parlour);
  const corner = house.roomCorner(parlour);
  owner.moveTo(new core.Location(corner.getX() + offset.dx, corner.getY() + offset.dy, corner.getZ()));
  owner.setNeedsPlacement(false);
  Servants.callServant(owner);
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  assert.equal(House.houseFor(guest), house);
  const npc = servantOf(house);
  guest.moveTo(house.getEntryLocation().clone());
  guest.setNeedsPlacement(false);
  npc.moveTo(guest.getLocation().clone());
  const talk = chat(t, guest);
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  assert.deepEqual(talk.log.at(-1).options, ["Take me to the owner", "Show me the way out", "Nothing, thanks"]);
  talk.choose(1);
  assert.equal(npc.isScriptedMovement(), true);
  let arrived = 0;
  for (let tick = 1; tick <= 15 && !arrived; tick++) {
    core.World.process();
    if (guest.getFollowing() == null && npc.getLocation().getDistance(owner.getLocation()) <= 1
      && guest.getLocation().getDistance(npc.getLocation()) <= 2) arrived = tick;
  }
  assert.ok(arrived > 0 && arrived <= 15, `the guest reached the owner in ${arrived} ticks`);
  assert.equal(npc.isScriptedMovement(), false);
});

function rickGuestHouse(t) {
  const owner = player(t);
  const save = servantSave();
  save.doorMode = 1;
  owner.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  const house = enter(t, owner);
  const parlour = builtRooms(house).find(room => house.getRoom(room)?.roomKey === "PARLOUR");
  const offset = openOffset(house, parlour);
  const corner = house.roomCorner(parlour);
  owner.moveTo(new core.Location(corner.getX() + offset.dx, corner.getY() + offset.dy, corner.getZ()));
  owner.setNeedsPlacement(false);
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  assert.equal(House.houseFor(guest), house);
  const npc = servantOf(house);
  guest.moveTo(house.getEntryLocation().clone());
  guest.setNeedsPlacement(false);
  npc.moveTo(guest.getLocation().clone());
  return { owner, guest, house, npc, talk: chat(t, guest) };
}

test("a walk guide ends when the owner leaves the house", (t) => {
  const { owner, guest, house, npc, talk } = rickGuestHouse(t);
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  talk.choose(1);
  assert.equal(npc.isScriptedMovement(), true);
  house.exitHouse(owner, new core.Location(2954, 3224, 0));
  assert.equal(House.houseFor(guest), house);
  assert.equal(npc.isScriptedMovement(), false, "the walk ends when the owner leaves");
  assert.equal(guest.getFollowing() ?? null, null);
  assert.equal(npc.isRegistered(), true, "the servant stays with the guest");
});

test("a guest can still be shown out after the owner has left", (t) => {
  const { owner, guest, house, npc, talk } = rickGuestHouse(t);
  house.exitHouse(owner, new core.Location(2954, 3224, 0));
  guest.moveTo(npc.getLocation().clone());
  guest.setNeedsPlacement(false);
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  assert.deepEqual(talk.log.at(-1).options, ["Take me to the owner", "Show me the way out", "Nothing, thanks"]);
  talk.clear();
  talk.choose(1);
  assert.equal(talk.log.at(-1).text, "Sorry mate, the guv'nor ain't here.");
  assert.equal(guest.getFollowing() ?? null, null);
  talk.clear();
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  talk.choose(2);
  assert.equal(npc.isScriptedMovement(), true);
  let left = false;
  for (let tick = 1; tick <= 40 && !left; tick++) {
    core.World.process();
    left = House.houseFor(guest) == null;
  }
  assert.equal(left, true, "the guest was shown out after the owner left");
});

test("the servant banks held goods when the owner leaves and a guest stays", (t) => {
  const { owner, house } = servantHouse(t);
  owner.getBank(0);
  owner.getInventory().add(new core.Item(core.ItemIdentifiers.PLANK, 5), false);
  assert.equal(Servants.startServantTask(owner, { kind: "bank", itemId: core.ItemIdentifiers.PLANK, amount: 5 }), true);
  assert.equal(owner.getBank(0).getAmount(core.ItemIdentifiers.PLANK), 0);
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  assert.equal(House.houseFor(guest), house);
  house.exitHouse(owner, new core.Location(2954, 3224, 0));
  assert.equal(House.houseFor(guest), house);
  assert.equal(owner.getBank(0).getAmount(core.ItemIdentifiers.PLANK), 5, "the planks reach the bank when the owner leaves");
  assert.equal(house.save.servant?.cargo, undefined);
  const npc = house.getNpcs().find(n => n.isRegistered() && n.getId() === Servants.SERVANTS[0].id);
  assert.ok(npc, "the servant stays with the guest");
});

test("house drinks stay when the owner visits another house", (t) => {
  const { owner, house } = servantHouse(t);
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  house.exitHouse(owner, new core.Location(2954, 3224, 0));
  const host = player(t);
  const hostSave = Instance.createDefaultHouseSave();
  hostSave.owned = true;
  hostSave.location = 1;
  host.setAttribute("construction:house", hostSave);
  t.after(() => House.releaseHouse(host, true));
  t.mock.method(House, "saveHouse", () => {});
  enter(t, host);
  House.visitHouse(owner, host.getUsername(), 1);
  assert.equal(House.houseFor(owner), House.houseFor(host));
  owner.getInventory().add(new core.Item(core.ItemIdentifiers.BEER_3, 1), false);
  core.World.process();
  assert.equal(owner.getInventory().getAmount(core.ItemIdentifiers.BEER_3), 1, "a beer taken in another house stays");
});

test("the demon butler lands a guest outside a boxing ring", (t) => {
  const owner = player(t);
  const save = servantSave();
  save.servant = { id: Servants.SERVANTS.find(servant => servant.id === core.NpcIdentifiers.DEMON_BUTLER).id, pay: 16 };
  save.doorMode = 1;
  save.rooms[1][4][6] = { roomKey: "COMBAT_ROOM", rotation: 0, furniture: { COMBAT_RING: "BOXING_RING" } };
  owner.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  const house = enter(t, owner);
  const CombatRings = require("../plugins/skills/construction/CombatRings.Construction");
  const mat = house.furnitureObjects.find(object => [13126, 13127, 13128].includes(object.getId()));
  assert.ok(mat, "the boxing ring is drawn");
  owner.moveTo(mat.getLocation().clone());
  owner.setNeedsPlacement(false);
  assert.ok(CombatRings.fightTileAt(house, owner.getLocation()), "the owner stands in the ring");
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  guest.getEquipment().setItem?.(4, new core.Item(core.ItemIdentifiers.RUNE_PLATEBODY, 1));
  if (!guest.getEquipment().getItems()[4] || guest.getEquipment().getItems()[4].getId() !== core.ItemIdentifiers.RUNE_PLATEBODY) {
    guest.getInventory().add(new core.Item(core.ItemIdentifiers.RUNE_PLATEBODY, 1), false);
  }
  const npc = house.getNpcs().find(n => n.isRegistered() && n.getId() === save.servant.id);
  guest.moveTo(npc.getLocation().clone());
  const talk = chat(t, guest);
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  talk.next();
  talk.choose(1);
  talk.next();
  assert.equal(CombatRings.fightTileAt(house, guest.getLocation()), null, "the guest lands outside the ring");
  assert.notEqual(house.canAttack(guest, owner), true);
});

test("the demon butler refuses to move a guest held in a steel cage", (t) => {
  const owner = player(t);
  const save = servantSave();
  save.servant = { id: Servants.SERVANTS.find(servant => servant.id === core.NpcIdentifiers.DEMON_BUTLER).id, pay: 16 };
  save.rooms[0][4][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: {} };
  save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER", FLOOR_SPACE: "STEEL_CAGE_TRAP" } };
  owner.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  const house = enter(t, owner);
  const Data = require("../plugins/skills/construction/Data.Construction");
  const Construction = require("../plugins/skills/construction/Core.Construction");
  const lever = house.furnitureObjects.find(object => Data.BUILDABLE_BY_KEY.get("OAK_LEVER").objectIds.includes(object.getId()));
  const floor = house.furnitureEntries().filter(entry => entry.furniture.hotspotKey === "FLOOR_SPACE");
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  guest.moveTo(floor[0].location.clone());
  guest.setNeedsPlacement(false);
  const npc = house.getNpcs().find(n => n.isRegistered() && n.getId() === save.servant.id);
  npc.moveTo(guest.getLocation().clone());
  const prompts = [];
  t.mock.method(Construction.api, "sendMultiChatboxPrompt", (who, title, ...pairs) => {
    if (who === owner) prompts.push({ title, pairs });
    return true;
  });
  const at = lever.getLocation();
  PM.emitObjectInteraction({ player: owner, object: lever, objectId: lever.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  assert.equal(guest.getMovementQueue().isMovementBlocked(), true);
  const cancel = prompts.at(-1);
  cancel.pairs[cancel.pairs.indexOf("Cancel") + 1]();
  const talk = chat(t, guest);
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  if (talk.log.at(-1)?.options) talk.choose(1);
  else { talk.next(); talk.choose(1); }
  assert.equal(guest.getLocation().getX(), floor[0].location.getX());
  assert.equal(guest.getLocation().getY(), floor[0].location.getY());
  assert.equal(guest.getMovementQueue().isMovementBlocked(), true, "Lead on does not free the cage");
  talk.clear();
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  if (talk.log.at(-1)?.options) talk.choose(3);
  else { talk.next(); talk.choose(3); }
  if (talk.log.some(line => line.player === "Can you show me out?")) talk.next();
  assert.equal(House.houseFor(guest), house, "show me out does not take a caged guest out");
});

test("the demon butler refuses to move a guest the trapdoor holds", (t) => {
  const owner = player(t);
  const save = servantSave();
  save.servant = { id: Servants.SERVANTS.find(servant => servant.id === core.NpcIdentifiers.DEMON_BUTLER).id, pay: 16 };
  save.rooms[0][4][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: {} };
  save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER", FLOOR_SPACE: "TRAP_TRAPDOOR" } };
  owner.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  const house = enter(t, owner);
  const Data = require("../plugins/skills/construction/Data.Construction");
  const lever = house.furnitureObjects.find(object => Data.BUILDABLE_BY_KEY.get("OAK_LEVER").objectIds.includes(object.getId()));
  const floor = house.furnitureEntries().filter(entry => entry.furniture.hotspotKey === "FLOOR_SPACE");
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  guest.moveTo(floor[0].location.clone());
  guest.setNeedsPlacement(false);
  const npc = house.getNpcs().find(n => n.isRegistered() && n.getId() === save.servant.id);
  npc.moveTo(guest.getLocation().clone());
  const at = lever.getLocation();
  PM.emitObjectInteraction({ player: owner, object: lever, objectId: lever.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  assert.equal(guest.getMovementQueue().isMovementBlocked(), true);
  const before = guest.getLocation().clone();
  const talk = chat(t, guest);
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  if (talk.log.at(-1)?.options) talk.choose(1);
  else { talk.next(); talk.choose(1); }
  assert.equal(guest.getLocation().getX(), before.getX());
  assert.equal(guest.getLocation().getY(), before.getY());
  assert.equal(guest.getLocation().getZ(), before.getZ());
  talk.clear();
  Servants.talk({ player: guest, npc, npcId: npc.getId() });
  if (talk.log.at(-1)?.options) talk.choose(3);
  else { talk.next(); talk.choose(3); }
  assert.equal(House.houseFor(guest), house, "show me out does not take a falling guest out");
});
