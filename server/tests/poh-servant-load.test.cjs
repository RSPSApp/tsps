// Run after `yarn build`: node --test tests/poh-servant-load.test.cjs
// House entry places the hired servant on a random open tile of a built room that has a step
// to a neighbour, including the basement and the upper floor. The load pick chooses a room
// and then a tile of that room. Wander radius is the house width. Real engine: every plugin,
// a real Player and a real house.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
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
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, PvpMode: false, TutorialIsland: false, WorldAdmin: false } };
  });
  try { PM.loadFromDirectory(path.resolve(__dirname, "../plugins")); }
  finally { noAdmin.mock.restore(); }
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

test("a guest entering leaves a called servant on the seated owner", (t) => {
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
  assert.equal(Servants.callServantFromOptions(owner), true);
  const npc = servantOf(house);
  assert.equal(npc.getLocation().getX(), owner.getLocation().getX());
  assert.equal(npc.getLocation().getY(), owner.getLocation().getY());
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  assert.ok(House.houseFor(guest) === house, "the guest is in the house");
  assert.equal(npc.getLocation().getX(), owner.getLocation().getX(), "the guest's entry moved the servant off the chair");
  assert.equal(npc.getLocation().getY(), owner.getLocation().getY());
  assert.equal(npc.getLocation().getZ(), owner.getLocation().getZ());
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

/** A house whose owner stands in the parlour, with the servant numbered `which`, and a guest at the entrance. */
function visit(t, which, { greet = false, entrance = true, edit = () => {} } = {}) {
  const owner = player(t), save = servantSave();
  save.doorMode = 1;
  save.servant = { id: Servants.SERVANTS[which].id, pay: 16, greet };
  edit(save);
  owner.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(owner, true));
  t.mock.method(House, "saveHouse", () => {});
  const house = enter(t, owner);
  const parlour = builtRooms(house).find(room => house.getRoom(room)?.roomKey === "PARLOUR");
  const offset = openOffset(house, parlour), corner = house.roomCorner(parlour);
  owner.moveTo(new core.Location(corner.getX() + offset.dx, corner.getY() + offset.dy, corner.getZ()));
  owner.setNeedsPlacement(false);
  const npc = house.getNpcs().find(n => n.isRegistered() && n.getId() === save.servant.id);
  const post = house.getEntryLocation();
  npc.moveTo(new core.Location(post.getX() + (entrance ? 1 : 3), post.getY(), post.getZ()));
  npc.getMovementCoordinator().setRadius(0);
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  const said = [], fades = [], bows = [], ownerPrompts = [];
  let choices = null;
  const Core = require("../plugins/skills/construction/Core.Construction");
  t.mock.method(Core.api, "sendMultiChatboxPrompt", (p, title, ...pairs) => {
    if (p === owner) { ownerPrompts.push({ title, pairs }); return true; }
    if (p !== guest) return true;
    said.push(pairs.filter(x => typeof x === "string").join("|"));
    choices = pairs.filter(x => typeof x === "function");
    return true;
  });
  const { PlayerDialogue, NpcDialogue } = Core;
  for (const Kind of [PlayerDialogue, NpcDialogue]) {
    const { send } = Kind.prototype;
    t.mock.method(Kind.prototype, "send", function (p) { if (p === guest) said.push(this.getText().replaceAll("<col=000080>", "")); return send.call(this, p); });
  }
  const sender = guest.getPacketSender(), open = sender.sendSubInterface.bind(sender);
  t.mock.method(sender, "sendSubInterface", (uid, id, ...rest) => { if (id === 174) fades.push([tick, rest[1].postScripts[0].args[1] === 255 ? "out" : "in"]); return open(uid, id, ...rest); });
  t.mock.method(npc, "performAnimation", (animation) => bows.push([tick, animation.getId()]));
  let tick = 0;
  House.visitHouse(guest, owner.getUsername(), 1);
  assert.ok(House.houseFor(guest) === house, "the guest is in the house");
  guest.setNeedsPlacement(false);
  return {
    owner, house, npc, guest, said, fades, bows, post, ownerPrompts,
    tick() { tick++; core.World.process(); },
    now: () => tick,
    talk() { Servants.talk({ player: guest, npc, npcId: npc.getId() }); },
    next() { guest.getDialogueManager().advance(); },
    choose(n) { const list = choices; choices = null; assert.ok(list, "a menu is open"); list[n - 1](guest, n - 1, ""); },
  };
}

// rsprox 230/911211 (Rick), 911214 (Maid), 911215 (Cook), 911216 (Butler) and 911217 (Demon butler, owner in the same room).
const GUEST_TALKS = [
  ["'Allo mate! Shall I take you to the guvner?", "Lead on.|I'll find my own way.|Can you show me out?", "All right, mate."],
  ["Good day, sir!", "Thank you|Can you show me out?", "Do come back soon."],
  ["Good day, sir.", "Thank you|Can you show me out?", "This house not good enough for you? All right, follow me."],
  ["Good day, sir.", "Thank you|Can you show me out?", "Certainly. I do hope sir's visit was enjoyable."],
  ["May the great powers smile upon you, honoured guest!", "Thank you|Can you show me out?", "I shall use my demonic powers to transport thee to the edge of this realm."],
];
for (const [which, [greeting, options, farewell]] of GUEST_TALKS.entries()) {
  test(`a guest talks to servant ${which} in its own words and is shown out through black`, (t) => {
    const f = visit(t, which);
    if (which === 4) {
      f.owner.moveTo(f.post.clone());
      f.owner.setNeedsPlacement(false);
    }
    f.talk();
    f.next();
    assert.deepEqual(f.said, [greeting, options]);
    assert.deepEqual(f.bows, [[0, 858]]);
    f.choose(options.split("|").length);
    f.next();
    assert.deepEqual(f.said.slice(2), ["Can you show me out?", farewell]);
    f.next();
    for (let i = 0; i < 6 && House.houseFor(f.guest); i++) f.tick();
    assert.ok(!House.houseFor(f.guest), "outside");
    assert.deepEqual(f.fades.map(([at, way]) => [at - f.fades[0][0], way]), [[0, "out"], [2, "in"]]);
  });
}

test("a servant told to greet guests walks up to one, and Rick leads them to the owner (rsprox 230/911210 ticks 14-44)", (t) => {
  const f = visit(t, 0, { greet: true, entrance: false });
  for (let i = 0; i < 12 && !f.said.length; i++) f.tick();
  assert.deepEqual(f.said, [GUEST_TALKS[0][0]]);
  assert.ok(f.npc.getLocation().getDistance(f.guest.getLocation()) <= 1);
  assert.equal(f.bows.length, 1);
  f.next();
  f.choose(1);
  assert.equal(f.said.at(-1), "Lead on!");
  f.next();
  while (f.guest.getLocation().getDistance(f.owner.getLocation()) > 1 && f.now() < 40) f.tick();
  assert.equal(f.guest.getLocation().getDistance(f.owner.getLocation()), 1);
  assert.ok(f.npc.getLocation().getDistance(f.owner.getLocation()) <= 1);
  assert.equal(f.bows.length, 2);
  const led = f.now();
  while (f.npc.getLocation().getDistance(f.post) > 1 && f.now() < led + 20) f.tick();
  assert.equal(f.now() - led, 6, "back at his post");
  assert.equal(f.npc.isScriptedMovement(), false);
});

test("a guest led to an owner beside a wall is set down on the owner's side of it", (t) => {
  const f = visit(t, 0, { edit: (save) => { save.rooms[1][5][5] = { roomKey: "PARLOUR", rotation: 0, furniture: {} }; } });
  const corner = f.house.roomCorner({ x: 4, y: 5, plane: 1 });
  const beside = Array.from({ length: 8 }, (_, dy) => new core.Location(corner.getX() + 7, corner.getY() + dy, corner.getZ()))
    .find((at) => {
      const east = at.transform(1, 0);
      return canStepFrom(f.house, at) && inBuiltRoom(f.house, east) && canStepFrom(f.house, east) && !core.RegionManager.canMovestart(at, east, 1, 1, f.house);
    });
  assert.ok(beside, "a tile with a wall to the east and an open tile behind it");
  f.owner.moveTo(beside);
  f.owner.setNeedsPlacement(false);
  f.talk();
  f.next();
  f.choose(1);
  f.next();
  for (let i = 0; i < 6; i++) f.tick();
  const led = f.guest.getLocation();
  assert.equal(led.getDistance(f.owner.getLocation()), 1);
  assert.equal(core.RegionManager.canMovestart(f.owner.getLocation(), led, 1, 1, f.house), true, "no wall between them");
});

/** Nothing of a talk is left on `p`'s screen, and none is running. */
function assertTalkOver(p, message) {
  assert.equal(p.getPacketSender().getChatboxGroupId(), -1, message);
  assert.equal(p.getDialogueManager().isActive(), false, message);
}

test("a talk that ends without another line closes the chatbox", (t) => {
  const f = visit(t, 0);
  // No tile to be led to.
  const ring = t.mock.method(require("../plugins/skills/construction/CombatRings.Construction"), "inRing", () => true);
  f.talk();
  f.next();
  f.choose(1);
  assert.notEqual(f.guest.getPacketSender().getChatboxGroupId(), -1, "Lead on! is up");
  f.next();
  assertTalkOver(f.guest, "an owner in a combat ring");
  assert.deepEqual(f.fades, []);
  ring.mock.restore();
  // The way there and the way out are black with no line left up.
  f.talk();
  f.next();
  f.choose(1);
  f.next();
  assertTalkOver(f.guest, "led to the owner");
  assert.equal(f.fades.length, 1);
  for (let i = 0; i < 12; i++) f.tick();
  // The servant is dismissed while a line is up.
  f.talk();
  assert.equal(Servants.fireServant(f.owner), true);
  f.next();
  assertTalkOver(f.guest, "the servant left");
});

test("a servant with no order to greet waits to be spoken to; an item used on it, or a guest's own way, is only a talk", (t) => {
  const f = visit(t, 0);
  for (let i = 0; i < 8; i++) f.tick();
  assert.deepEqual(f.said, []);
  f.guest.getInventory().add(new core.Item(core.ItemIdentifiers.DEATH_RUNE, 1));
  const event = { player: f.guest, target: f.npc, slot: 0, itemId: core.ItemIdentifiers.DEATH_RUNE };
  Servants.itemOnServant(event);
  assert.equal(event.handled, true);
  f.next();
  f.choose(2);
  f.next();
  assert.deepEqual(f.said.slice(2), ["I'll find my own way.", "All right, mate, see you later!"]);
  assert.equal(f.guest.getInventory().getAmount(core.ItemIdentifiers.DEATH_RUNE), 1);
  f.next();
  assert.ok(House.houseFor(f.guest) === f.house);
  assert.deepEqual(f.fades, []);
});


test("closing an owner's empty house preserves drinks in the house they are visiting", (t) => {
  const f = visit(t, 0);
  const host = servantHouse(t);
  host.house.save.doorMode = 1;
  House.visitHouse(f.owner, host.owner.getUsername(), 1);
  assert.ok(House.houseFor(f.owner) === host.house);
  assert.equal(f.house.isDestroyed(), false, "the guest keeps the first house open");
  const inventory = f.owner.getInventory();
  inventory.add(new core.Item(core.ItemIdentifiers.BEER_3, 1));
  inventory.add(new core.Item(core.ItemIdentifiers.BEER, 1));
  f.house.exitHouse(f.guest, new core.Location(2954, 3224, 0));
  assert.equal(f.house.isDestroyed(), true, "the last guest closed the first house");
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BEER_3), 1, "the drink stays in the visited house");
  assert.ok(House.houseFor(f.owner) === host.house);
  host.house.exitHouse(f.owner, new core.Location(2954, 3224, 0));
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BEER_3), 0, "the actual departure removes the house drink");
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BEER), 1, "an ordinary beer stays");
});

test("a guest who talks before their arrival turn is not greeted a second time", (t) => {
  const f = visit(t, 0, { greet: true });
  const second = player(t);
  second.moveTo(new core.Location(2954, 3224, 0));
  second.setNeedsPlacement(false);
  House.visitHouse(second, f.owner.getUsername(), 1);
  assert.ok(House.houseFor(second) === f.house);
  second.setNeedsPlacement(false);
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const option = f.npc.getCurrentDefinition(second).getActions().indexOf("Talk-to") + 1;
  assert.ok(option > 0, "the cache exposes Talk-to");
  new NPCOptionPacketListener().executeOption(second, f.npc.getIndex(), option);
  for (let i = 0; i < 8 && !second.getDialogueManager().isActive(); i++) {
    core.TaskManager.processWalkTo(second.getIndex());
    second.getMovementQueue().process();
    core.TaskManager.process();
  }
  assert.equal(second.getDialogueManager().getCurrent()?.getText(), GUEST_TALKS[0][0], "the native NPC click reached the servant");
  second.closeInterruptibleInterfaces();
  assert.equal(second.getDialogueManager().isActive(), false);
  for (let i = 0; i < 12; i++) f.tick();
  assert.equal(f.guest.getDialogueManager().getCurrent()?.getText(), GUEST_TALKS[0][0], "the first arrival is still greeted");
  assert.equal(second.getDialogueManager().isActive(), false, "the completed manual greeting consumed the second arrival");
  assert.equal(f.bows.length, 2, "one bow per arrival");
});


test("talking to an approaching servant releases the completed arrival's movement", (t) => {
  const f = visit(t, 0, { greet: true, entrance: false });
  for (let i = 0; i < 4 && !f.npc.isScriptedMovement(); i++) f.tick();
  assert.equal(f.npc.isScriptedMovement(), true, "the arrival approach started");
  const at = f.npc.getLocation();
  const tile = LOAD_STEPS.map(([dx, dy]) => at.transform(dx, dy)).find(tile => canStepFrom(f.house, tile)
    && core.RegionManager.canMovestart(at, tile, 1, 1, f.house));
  assert.ok(tile, "an adjacent reachable guest tile");
  f.guest.moveTo(tile);
  f.guest.setNeedsPlacement(false);
  const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
  const option = f.npc.getCurrentDefinition(f.guest).getActions().indexOf("Talk-to") + 1;
  assert.ok(option > 0);
  new NPCOptionPacketListener().executeOption(f.guest, f.npc.getIndex(), option);
  for (let i = 0; i < 8 && !f.guest.getDialogueManager().isActive(); i++) {
    core.TaskManager.processWalkTo(f.guest.getIndex());
    f.guest.getMovementQueue().process();
    core.TaskManager.process();
  }
  assert.equal(f.guest.getDialogueManager().getCurrent()?.getText(), GUEST_TALKS[0][0]);
  f.guest.closeInterruptibleInterfaces();
  for (let i = 0; i < 4; i++) f.tick();
  assert.equal(f.npc.isScriptedMovement(), false, "no approach is left without an arrival");
  assert.equal(f.bows.length, 1, "the arrival was greeted once");
});

test("when the owner is in another room, the Demon butler names the room and leads the guest there", (t) => {
  const f = visit(t, 4);
  f.talk();
  f.next();
  assert.deepEqual(f.said, [
    `Greetings. My Lord ${f.owner.getDisplayName()} is in his parlour. Shall I take thee to him?`,
    "Lead on.|I'll find my own way.|Can you show me out?",
  ]);
  assert.deepEqual(f.bows, [[0, 858]]);
  f.choose(1);
  assert.equal(f.said.at(-1), "Lead on!");
  f.next();
  for (let i = 0; i < 6; i++) f.tick();
  assert.equal(f.guest.getLocation().getDistance(f.owner.getLocation()), 1, "guest landed beside the owner");
  assert.equal(core.RegionManager.canMovestart(f.owner.getLocation(), f.guest.getLocation(), 1, 1, f.house), true);
  assert.deepEqual(f.fades.map(([at, way]) => [at - f.fades[0][0], way]), [[0, "out"], [2, "in"]]);
  assert.equal(House.houseFor(f.guest), f.house);
  // Now in the same room as the owner: the 911217 same-room greeting applies.
  f.said.length = 0;
  f.talk();
  f.next();
  assert.deepEqual(f.said, ["May the great powers smile upon you, honoured guest!", "Thank you|Can you show me out?"]);
});

test("the Demon butler uses Lady/her for a female owner, lets a guest find their own way, and shows them out", (t) => {
  const f = visit(t, 4);
  f.owner.getAppearance().look[0] = 1;
  const before = f.guest.getLocation().clone();
  f.talk();
  f.next();
  assert.equal(f.said[0], `Greetings. My Lady ${f.owner.getDisplayName()} is in her parlour. Shall I take thee to her?`);
  f.choose(2);
  f.next();
  assert.deepEqual(f.said.slice(2), ["I'll find my own way.", "May the dark gods speed you on your noble quest!"]);
  f.next();
  assertTalkOver(f.guest, "own way closes the chatbox");
  assert.equal(House.houseFor(f.guest), f.house);
  assert.equal(f.guest.getLocation().getX(), before.getX());
  assert.equal(f.guest.getLocation().getY(), before.getY());
  assert.deepEqual(f.fades, []);
  f.said.length = 0;
  f.talk();
  f.next();
  f.choose(3);
  f.next();
  assert.deepEqual(f.said.slice(2), ["Can you show me out?", "I shall use my demonic powers to transport thee to the edge of this realm."]);
  f.next();
  for (let i = 0; i < 6 && House.houseFor(f.guest); i++) f.tick();
  assert.equal(House.houseFor(f.guest), null, "guest shown out to house portal");
  assert.equal(f.guest.getLocation().getX(), 2954);
  assert.equal(f.guest.getLocation().getY(), 3224);
});

test("the Demon butler lands a guest outside a boxing ring using fightTileAt", (t) => {
  const f = visit(t, 4, {
    edit: (save) => { save.rooms[1][4][6] = { roomKey: "COMBAT_ROOM", rotation: 0, furniture: { COMBAT_RING: "BOXING_RING" } }; },
  });
  const CombatRings = require("../plugins/skills/construction/CombatRings.Construction");
  const mat = f.house.furnitureObjects.find(object => CombatRings.fightTileAt(f.house, object.getLocation()));
  assert.ok(mat, "the boxing ring has fight tiles");
  f.owner.moveTo(mat.getLocation().clone());
  f.owner.setNeedsPlacement(false);
  assert.ok(CombatRings.fightTileAt(f.house, f.owner.getLocation()), "the owner stands in the ring");
  f.talk();
  f.next();
  assert.equal(f.said[0], `Greetings. My Lord ${f.owner.getDisplayName()} is in his combat room. Shall I take thee to him?`);
  f.choose(1);
  f.next();
  for (let i = 0; i < 6; i++) f.tick();
  const landed = f.guest.getLocation();
  const landedRoom = f.house.getRoomPositionAt(landed);
  assert.equal(f.house.getRoom(landedRoom)?.roomKey, "COMBAT_ROOM", "guest lands in the combat room");
  assert.equal(CombatRings.fightTileAt(f.house, landed), null, "guest lands outside the ring");
  assert.equal(CombatRings.fightTileAt(f.house, f.npc.getLocation()), null, "butler stays outside the ring");
  assert.notEqual(f.house.canAttack(f.guest, f.owner), true);
});

test("the Demon butler refuses Lead on and Show me out while a steel cage holds the guest", (t) => {
  const f = visit(t, 4, {
    edit: (save) => {
      save.rooms[0][4][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: {} };
      save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER", FLOOR_SPACE: "STEEL_CAGE_TRAP" } };
    },
  });
  const Data = require("../plugins/skills/construction/Data.Construction");
  const ThroneRoom = require("../plugins/skills/construction/ThroneRoom.Construction");
  const lever = f.house.furnitureObjects.find(object => Data.BUILDABLE_BY_KEY.get("OAK_LEVER").objectIds.includes(object.getId()));
  const floor = f.house.furnitureEntries().filter(entry => entry.furniture.hotspotKey === "FLOOR_SPACE");
  assert.ok(lever && floor.length);
  f.guest.moveTo(floor[0].location.clone());
  f.guest.setNeedsPlacement(false);
  f.npc.moveTo(f.guest.getLocation().clone());
  const at = lever.getLocation();
  PM.emitObjectInteraction({ player: f.owner, object: lever, objectId: lever.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  assert.equal(ThroneRoom.holdsPlayer(f.guest), true);
  assert.equal(f.guest.getMovementQueue().isMovementBlocked(), true);
  const cancel = f.ownerPrompts.at(-1);
  cancel.pairs[cancel.pairs.indexOf("Cancel") + 1]();
  // Owner is still in the parlour (different room), so all three Demon butler options appear.
  f.talk();
  f.next();
  assert.equal(f.said.at(-1), "Lead on.|I'll find my own way.|Can you show me out?");
  f.choose(1);
  for (let i = 0; i < 6; i++) f.tick();
  assert.equal(f.guest.getLocation().getX(), floor[0].location.getX());
  assert.equal(f.guest.getLocation().getY(), floor[0].location.getY());
  assert.equal(f.guest.getMovementQueue().isMovementBlocked(), true, "Lead on does not free a caged guest");
  assert.deepEqual(f.fades, []);
  f.said.length = 0;
  f.talk();
  f.next();
  f.choose(3);
  for (let i = 0; i < 6; i++) f.tick();
  assert.equal(House.houseFor(f.guest), f.house, "Show me out does not free a caged guest");
  assert.equal(f.guest.getMovementQueue().isMovementBlocked(), true);
  assert.deepEqual(f.fades, []);
});

test("the Demon butler refuses Lead on and Show me out while the throne-room trapdoor holds the guest", (t) => {
  const f = visit(t, 4, {
    edit: (save) => {
      save.rooms[0][4][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: {} };
      save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER", FLOOR_SPACE: "TRAP_TRAPDOOR" } };
    },
  });
  const Data = require("../plugins/skills/construction/Data.Construction");
  const ThroneRoom = require("../plugins/skills/construction/ThroneRoom.Construction");
  const lever = f.house.furnitureObjects.find(object => Data.BUILDABLE_BY_KEY.get("OAK_LEVER").objectIds.includes(object.getId()));
  const floor = f.house.furnitureEntries().filter(entry => entry.furniture.hotspotKey === "FLOOR_SPACE");
  assert.ok(lever && floor.length);
  f.guest.moveTo(floor[0].location.clone());
  f.guest.setNeedsPlacement(false);
  f.npc.moveTo(f.guest.getLocation().clone());
  const at = lever.getLocation();
  PM.emitObjectInteraction({ player: f.owner, object: lever, objectId: lever.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  assert.equal(ThroneRoom.holdsPlayer(f.guest), true);
  assert.equal(f.guest.getMovementQueue().isMovementBlocked(), true);
  const before = f.guest.getLocation().clone();
  f.talk();
  f.next();
  f.choose(1);
  assert.equal(f.guest.getLocation().getX(), before.getX());
  assert.equal(f.guest.getLocation().getY(), before.getY());
  assert.equal(f.guest.getLocation().getZ(), before.getZ());
  assert.deepEqual(f.fades, []);
  f.said.length = 0;
  f.talk();
  f.next();
  f.choose(3);
  assert.equal(House.houseFor(f.guest), f.house, "Show me out does not take a falling guest out");
  assert.deepEqual(f.fades, []);
});

test("a steel cage pulled during the show-me-out fade still holds the guest inside", (t) => {
  const f = visit(t, 4, {
    edit: (save) => {
      save.rooms[0][4][6] = { roomKey: "OUBLIETTE", rotation: 0, furniture: {} };
      save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER", FLOOR_SPACE: "STEEL_CAGE_TRAP" } };
    },
  });
  const Data = require("../plugins/skills/construction/Data.Construction");
  const ThroneRoom = require("../plugins/skills/construction/ThroneRoom.Construction");
  const lever = f.house.furnitureObjects.find(object => Data.BUILDABLE_BY_KEY.get("OAK_LEVER").objectIds.includes(object.getId()));
  const floor = f.house.furnitureEntries().filter(entry => entry.furniture.hotspotKey === "FLOOR_SPACE");
  f.guest.moveTo(floor[0].location.clone());
  f.guest.setNeedsPlacement(false);
  f.npc.moveTo(f.guest.getLocation().clone());
  f.talk();
  f.next();
  f.choose(3);
  f.next();
  f.next();
  assert.equal(f.fades.length, 1, "fade out started before the cage rose");
  const at = lever.getLocation();
  PM.emitObjectInteraction({ player: f.owner, object: lever, objectId: lever.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  assert.equal(ThroneRoom.holdsPlayer(f.guest), true);
  const cancel = f.ownerPrompts.at(-1);
  cancel.pairs[cancel.pairs.indexOf("Cancel") + 1]();
  for (let i = 0; i < 6; i++) f.tick();
  assert.equal(House.houseFor(f.guest), f.house, "caged guest stays inside after fade finishes");
  assert.equal(f.guest.getMovementQueue().isMovementBlocked(), true, "fade release does not clear the cage hold");
});

const AWAY_LINES = [
  ["Sorry mate, the guv'nor ain't here."],
  ["Oh! I'm sorry, sir, but the owner has left the house."],
  ["The owner isn't here."],
  ["I regret that the owner is not at home, sir."],
  [(owner) => "It seems that your host has left the house, sir.", (owner) => `I regret that my Lord ${owner} is currently away from home.`],
];

test("when the owner walks out, guests and the servant stay; leaving cleans up once the last guest goes", (t) => {
  const f = visit(t, 0);
  const portal = f.house.furnitureObjects.find((drawn) => drawn.getId() === 4525);
  assert.ok(portal, "the garden draws the exit portal");
  const at = portal.getLocation();
  const click = { player: f.owner, object: portal, objectId: portal.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  assert.equal(PM.emitObjectInteraction(click), true);
  assert.equal(House.houseFor(f.owner), null, "owner left via the exit portal");
  assert.equal(House.houseFor(f.guest), f.house, "guest remains in the house");
  assert.equal(f.house.isDestroyed(), false);
  assert.equal(f.npc.isRegistered(), true, "the servant stays with the remaining guest");
  // Re-entering while the guest is still there keeps the same servant instead of spawning a second one.
  assert.equal(House.enterHouse(f.owner, false), true);
  assert.equal(f.house.getNpcs().filter(n => n.isRegistered() && n.getId() === f.npc.getId()).length, 1);
  f.house.exitHouse(f.owner, new core.Location(2954, 3224, 0));
  assert.equal(f.npc.isRegistered(), true);
  f.house.exitHouse(f.guest, new core.Location(2954, 3224, 0));
  assert.equal(f.house.isDestroyed(), true, "the house closes when the last guest leaves");
  assert.equal(f.npc.isRegistered(), false, "the servant is cleaned up when the last guest leaves");
});

test("when the owner leaves while guests stay, held goods go to the bank and an erranding servant returns for guests", (t) => {
  const { owner, house } = servantHouse(t);
  owner.getBank(0);
  owner.getInventory().add(new core.Item(core.ItemIdentifiers.PLANK, 5), false);
  assert.equal(Servants.startServantTask(owner, { kind: "bank", itemId: core.ItemIdentifiers.PLANK, amount: 5 }), true);
  assert.equal(owner.getBank(0).getAmount(core.ItemIdentifiers.PLANK), 0);
  assert.equal(house.getNpcs().filter(n => n.isRegistered() && n.getId() === Servants.SERVANTS[0].id).length, 0, "servant is away on the errand");
  const guest = player(t);
  guest.moveTo(new core.Location(2954, 3224, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  assert.equal(House.houseFor(guest), house);
  house.exitHouse(owner, new core.Location(2954, 3224, 0));
  assert.equal(House.houseFor(guest), house);
  assert.equal(owner.getBank(0).getAmount(core.ItemIdentifiers.PLANK), 5, "held planks reach the owner's bank");
  assert.equal(house.save.servant?.cargo, undefined);
  const npc = servantOf(house);
  assert.equal(inBuiltRoom(house, npc.getLocation()), true, "the erranding servant returns inside the house for the guest");
  house.exitHouse(guest, new core.Location(2954, 3224, 0));
  assert.equal(house.isDestroyed(), true);
  assert.equal(npc.isRegistered(), false);
});

for (const [which, expected] of AWAY_LINES.entries()) {
  test(`after the owner leaves, servant ${which} tells the guest the host is away and can still show them out`, (t) => {
    const f = visit(t, which);
    f.house.exitHouse(f.owner, new core.Location(2954, 3224, 0));
    assert.equal(f.npc.isRegistered(), true, "servant stays after owner leaves");
    f.talk();
    const lines = expected.map(line => typeof line === "function" ? line(f.owner.getDisplayName()) : line);
    for (let i = 0; i < lines.length; i++) f.next();
    assert.deepEqual(f.said, [...lines, "Thank you|Can you show me out?"]);
    assert.deepEqual(f.bows, [[0, 858]]);
    f.choose(2);
    f.next();
    assert.deepEqual(f.said.slice(lines.length + 1), ["Can you show me out?", GUEST_TALKS[which][2]]);
    f.next();
    for (let i = 0; i < 6 && House.houseFor(f.guest); i++) f.tick();
    assert.equal(House.houseFor(f.guest), null, "guest shown out after owner left");
    assert.equal(f.house.isDestroyed(), true, "house destroyed once last guest is shown out");
    assert.equal(f.npc.isRegistered(), false, "servant removed once last guest is shown out");
    assert.deepEqual(f.fades.map(([at, way]) => [at - f.fades[0][0], way]), [[0, "out"], [2, "in"]]);
  });
}

test("Rick refuses Lead on if the owner leaves before or during the fade-out", (t) => {
  // Owner leaves while Rick's menu is open, before the guest picks Lead on.
  const a = visit(t, 0);
  a.talk();
  a.next();
  assert.equal(a.said.at(-1), "Lead on.|I'll find my own way.|Can you show me out?");
  a.house.exitHouse(a.owner, new core.Location(2954, 3224, 0));
  a.choose(1);
  assert.equal(a.said.at(-1), "Lead on!");
  a.next();
  assert.equal(a.said.at(-1), "Sorry mate, the guv'nor ain't here.");
  assert.deepEqual(a.fades, [], "no fade when owner already left");
  assert.equal(House.houseFor(a.guest), a.house);

  // Owner leaves during the 2-tick fade-out of Lead on.
  const b = visit(t, 0);
  const start = b.guest.getLocation().clone();
  b.talk();
  b.next();
  b.choose(1);
  b.next();
  assert.deepEqual(b.fades, [[0, "out"]], "fade-out started");
  b.tick();
  b.house.exitHouse(b.owner, new core.Location(2954, 3224, 0));
  for (let i = 0; i < 6; i++) b.tick();
  assert.equal(House.houseFor(b.guest), b.house, "guest remains in the house");
  assert.equal(b.guest.getLocation().getX(), start.getX(), "guest was not moved to the departed owner");
  assert.equal(b.guest.getLocation().getY(), start.getY());
  assert.equal(b.npc.isScriptedMovement(), false);
  assert.deepEqual(b.fades.map(([at, way]) => [at - b.fades[0][0], way]), [[0, "out"], [2, "in"]], "fade-in completed cleanly");
  assert.equal(b.said.at(-1), "Sorry mate, the guv'nor ain't here.");
});

test("an active arrival greeting walk finishes while the owner is away and tells the guest the host left", (t) => {
  const f = visit(t, 0, { greet: true, entrance: false });
  for (let i = 0; i < 4 && !f.npc.isScriptedMovement(); i++) f.tick();
  assert.equal(f.npc.isScriptedMovement(), true, "approach walk started");
  f.house.exitHouse(f.owner, new core.Location(2954, 3224, 0));
  assert.equal(f.npc.isRegistered(), true);
  for (let i = 0; i < 16 && !f.said.length; i++) f.tick();
  assert.deepEqual(f.said, ["Sorry mate, the guv'nor ain't here."]);
  assert.equal(f.npc.isScriptedMovement(), false, "approach ended cleanly while owner was away");
  f.next();
  assert.equal(f.said.at(-1), "Thank you|Can you show me out?");
});

test("visiting another house while the first house still stands preserves drinks across ticks and house close", (t) => {
  const f = visit(t, 0);
  f.house.exitHouse(f.owner, new core.Location(2954, 3224, 0));
  assert.equal(f.npc.isRegistered(), true, "first house servant stays with guest");
  const host = servantHouse(t);
  host.house.save.doorMode = 1;
  House.visitHouse(f.owner, host.owner.getUsername(), 1);
  assert.ok(House.houseFor(f.owner) === host.house);
  const inventory = f.owner.getInventory();
  inventory.add(new core.Item(core.ItemIdentifiers.BEER_3, 1), false);
  for (let i = 0; i < 5; i++) core.World.process();
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BEER_3), 1, "visited house drink stays while first house stands");
  assert.equal(f.npc.isRegistered(), true, "first house servant still stands with guest");
  f.house.exitHouse(f.guest, new core.Location(2954, 3224, 0));
  assert.equal(f.house.isDestroyed(), true);
  assert.equal(f.npc.isRegistered(), false);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BEER_3), 1, "closing first house preserves visited house drink");
  host.house.exitHouse(f.owner, new core.Location(2954, 3224, 0));
  assert.equal(inventory.getAmount(core.ItemIdentifiers.BEER_3), 0, "leaving visited house strips its drink");
});

test("owner logout after walking out still kicks remaining guests and cleans up the servant", (t) => {
  const f = visit(t, 0);
  f.house.exitHouse(f.owner, new core.Location(2954, 3224, 0));
  assert.equal(House.houseFor(f.guest), f.house);
  assert.equal(f.npc.isRegistered(), true);
  f.owner.onLogout();
  assert.equal(House.houseFor(f.guest), null, "guest kicked on owner logout");
  assert.equal(f.house.isDestroyed(), true, "house destroyed on owner logout");
  assert.equal(f.npc.isRegistered(), false, "servant cleaned up on owner logout");
});

test("the Demon butler refuses Lead on if the owner leaves before or during the fade, and a caged guest stays put", (t) => {
  const away = (f) => [`It seems that your host has left the house, sir.`, `I regret that my Lord ${f.owner.getDisplayName()} is currently away from home.`];
  const menuOpen = visit(t, 4);
  menuOpen.talk();
  menuOpen.next();
  assert.equal(menuOpen.said.at(-1), "Lead on.|I'll find my own way.|Can you show me out?");
  menuOpen.house.exitHouse(menuOpen.owner, new core.Location(2954, 3224, 0));
  menuOpen.choose(1);
  menuOpen.next();
  menuOpen.next();
  assert.deepEqual(menuOpen.said.slice(-2), away(menuOpen));
  assert.deepEqual(menuOpen.fades, [], "no fade when the owner already left");

  const midFade = visit(t, 4);
  const start = midFade.guest.getLocation().clone();
  midFade.talk();
  midFade.next();
  midFade.choose(1);
  midFade.next();
  midFade.tick();
  midFade.house.exitHouse(midFade.owner, new core.Location(2954, 3224, 0));
  for (let i = 0; i < 6; i++) midFade.tick();
  assert.deepEqual([midFade.guest.getLocation().getX(), midFade.guest.getLocation().getY()], [start.getX(), start.getY()]);
  assert.equal(midFade.said.at(-1), away(midFade)[0]);
  assert.deepEqual(midFade.fades.map(([at, way]) => [at - midFade.fades[0][0], way]), [[0, "out"], [2, "in"]]);

  const caged = visit(t, 4);
  const ThroneRoom = require("../plugins/skills/construction/ThroneRoom.Construction");
  t.mock.method(ThroneRoom, "holdsPlayer", (player) => player === caged.guest);
  caged.house.exitHouse(caged.owner, new core.Location(2954, 3224, 0));
  caged.talk();
  caged.next();
  caged.next();
  assert.equal(caged.said.at(-1), "Thank you|Can you show me out?");
  caged.choose(2);
  for (let i = 0; i < 6; i++) caged.tick();
  assert.equal(House.houseFor(caged.guest), caged.house, "held, so not shown out");
});
