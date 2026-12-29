// Run after `yarn build`: node --test tests/construction-poh-sitting.test.cjs
// POH Sit-on: parlour chairs, dining benches, thrones, throne-room benches and garden benches.
// Live sit teleports onto the seat with chair_sit delay 17 and an exactmove, then the next tick
// plays the ready pose and swaps the seat to its invisible loc for every occupant (rsprox.net 257, 262, 275, 2860, 3951, 4276).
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
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

let core, House, Instance, C;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  C = core.CacheDefinitions;
});
after(() => PM.emitServerShutdown({}));

let next = 8810;
function actor(t, rooms) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("pohsit" + next++); p.setAttribute("bot-skip-persistence", true);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setLocation(new core.Location(2954, 3224, 0)); p.setNeedsPlacement(false);
  const save = Instance.createDefaultHouseSave();
  Object.assign(save.rooms[1][4][5].furniture, rooms.parlour ?? {});
  if (rooms.dining) save.rooms[1][3][5] = { roomKey: "DINING_ROOM", rotation: 0, furniture: rooms.dining };
  if (rooms.throne) save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: rooms.throne };
  if (rooms.garden) save.rooms[1][5][5] = { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: rooms.garden };
  p.setAttribute("construction:house", save);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => {
    try { House.releaseHouse(p, true); } finally { core.World.getPlayers().remove(p); }
    core.TaskManager.cancelTasks(p);
  });
  assert.equal(House.enterHouse(p, false), true);
  const house = House.houseFor(p);
  t.after(() => core.TaskManager.cancelTasks(house));
  const sent = [];
  t.mock.method(p.getPacketSender(), "sendObject", (object) => { sent.push({ add: object.getId() }); });
  t.mock.method(p.getPacketSender(), "sendObjectRemoval", (object) => { sent.push({ del: object.getLocation().getX() }); });
  t.mock.method(p, "sendMessage", (text) => { sent.push(text); });
  return { p, house, sent };
}

function seatOf(house, key, id) {
  return house.furnitureObjects.find(object => {
    const at = object.getLocation();
    return house.getFurnitureAt({ x: at.getX(), y: at.getY(), z: at.getZ() }, object.getId(), object.getType())?.buildableKey === key
      && (id == null || object.getId() === id);
  });
}

// World-space exactmove deltas: south of the seat at rotation 0, turning clockwise; a dining bench
// from its north-east diagonal (rsprox.net 257, 275, 2860, 2884 and 4276).
function frontOf(object, family) {
  const face = object.getFace() & 3;
  const [dx, dy] = family === "dining" ? [[1, 1], [1, -1], [-1, -1], [-1, 1]][face]
    : [[0, -1], [-1, 0], [0, 1], [1, 0]][face];
  return object.getLocation().transform(dx, dy);
}

function assertGlideOntoSeat(who, seat) {
  const move = who.p.getForceMovement();
  assert.ok(move, "sit exactmove");
  const end = move.getStart().transform(move.getEnd().getX(), move.getEnd().getY());
  assert.ok(end.equals(seat.getLocation()), `the glide ends on the seat, not ${end.getX()},${end.getY()}`);
}

function sit(who, object) {
  const at = object.getLocation();
  const definition = ObjectDefinition.forPlayer(object.getId(), who.p) ?? ObjectDefinition.forId(object.getId());
  const option = definition.getInteractions().findIndex(o => o?.toLowerCase() === "sit-on");
  assert.ok(option >= 0, "Sit-on");
  PM.emitObjectInteraction({ player: who.p, object, objectId: object.getId(), definition, clickType: option + 1,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, sourceLocation: who.p.getLocation(), handled: false });
}

function settle(who) {
  const cycle = core.World.getProcessCycle();
  who.cycle = (who.cycle ?? cycle) + 1;
  const mock = who.cycleMock ?? (who.cycleMock = core.World.getProcessCycle.bind(core.World));
  core.World.getProcessCycle = () => who.cycle;
  House.processOccupant(who.p, who.house);
}

function tick(who) {
  settle(who);
  who.p.setNeedsPlacement(false);
  who.p.getMovementQueue().process();
  core.TaskManager.processWalkTo(who.p.getIndex());
  core.TaskManager.process();
}

function clickLoc(who, object, optionName) {
  const at = object.getLocation();
  const definition = ObjectDefinition.forPlayer(object.getId(), who.p) ?? ObjectDefinition.forId(object.getId());
  const option = definition.getInteractions().findIndex(o => o?.toLowerCase() === optionName);
  assert.ok(option >= 0, `${optionName} on ${object.getId()}`);
  new ObjectActionPacketListener().executeAction(who.p, object.getId(), at.getX(), at.getY(), option + 1);
}

test("a rocking chair sits from its front, then swaps to the invisible chair", (t) => {
  const who = actor(t, { parlour: { CHAIR_3: "ROCKING_CHAIR" } });
  const chair = seatOf(who.house, "ROCKING_CHAIR");
  assert.ok(chair, "the rocking chair is drawn");
  who.p.moveTo(frontOf(chair, "parlour")); who.p.setNeedsPlacement(false);
  sit(who, chair);
  assert.ok(who.p.getLocation().equals(chair.getLocation()), "teleported onto the chair");
  assert.equal(who.p.getAnimation()?.getId(), C.getSeqId(chair.getType() === 11 ? "chair_sit_diagonal_right" : "chair_sit"));
  assert.equal(who.p.getAnimation()?.getDelay(), 17);
  assert.ok(who.p.getForceMovement(), "exactmove sit glide");
  House.processOccupant(who.p, who.house);
  assert.ok(who.p.getForceMovement(), "sit exactmove still set for this tick's update (rsprox.net 257 tick 526)");
  assert.equal(who.p.getForceMovement().getDirection(), chair.getFace() === 0 ? 2 : (chair.getFace() & 3) * 512, "exactmove angle");
  settle(who);
  assert.equal(who.p.getSkillAnimation(), C.getSeqId(chair.getType() === 11 ? "chair_ready_diagonal_rocking_chair3" : "chair_sit_ready_rocking_chair3"));
  assert.ok(who.sent.some(entry => entry.add === C.getLocId("poh_invisible_chair3")), "invisible chair");
});

test("a diagonal oak chair uses the diagonal sit sequence", (t) => {
  const who = actor(t, { parlour: { CHAIR_1: "OAK_CHAIR" } });
  const chair = seatOf(who.house, "OAK_CHAIR");
  assert.equal(chair.getType(), 11);
  who.p.moveTo(frontOf(chair, "parlour")); who.p.setNeedsPlacement(false);
  sit(who, chair);
  assert.equal(who.p.getAnimation()?.getId(), C.getSeqId("chair_sit_diagonal_right"));
  settle(who);
  assert.equal(who.p.getSkillAnimation(), C.getSeqId("chair_ready_diagonal_chair4"));
});

test("a dining bench sits from the diagonal tile and draws the inactive half", (t) => {
  const who = actor(t, { dining: { SEATING_SPACE_1: "WOODEN_BENCH", DINING_TABLE: "WOOD_DINING_TABLE" } });
  const bench = seatOf(who.house, "WOODEN_BENCH");
  who.p.moveTo(frontOf(bench, "dining")); who.p.setNeedsPlacement(false);
  sit(who, bench);
  assert.ok(who.p.getLocation().equals(bench.getLocation()));
  assert.equal(who.p.getForceMovement().getDirection(), bench.getFace() === 0 ? 2 : (bench.getFace() & 3) * 512, "dining exactmove angle");
  assert.ok(who.sent.some(entry => entry.add === C.getLocId("poh_invisible_diningchair1")));
  assert.ok(who.sent.some(entry => entry.add === C.getLocId("poh_diningchairs_1_inactive")));
  settle(who);
  assert.equal(who.p.getSkillAnimation(), C.getSeqId("chair_sit_ready_diningchairs_1"));
});

test("an oak throne sits from the throne-room front and uses the throne ready pose", (t) => {
  const who = actor(t, { throne: { THRONE: "OAK_THRONE" } });
  const throne = seatOf(who.house, "OAK_THRONE");
  who.p.moveTo(frontOf(throne, "throne")); who.p.setNeedsPlacement(false);
  sit(who, throne);
  assert.ok(who.p.getLocation().equals(throne.getLocation()));
  assertGlideOntoSeat(who, throne);
  settle(who);
  assert.equal(who.p.getSkillAnimation(), C.getSeqId("chair_sit_ready_throne_1"));
  assert.ok(who.sent.some(entry => entry.add === C.getLocId("poh_invisible_throne_1")));
});

test("a throne-room bench sits and uses the dining ready pose live records", (t) => {
  const who = actor(t, { throne: { THRONE_ROOM_SEATING_SPACE_1: "CARVED_TEAK_BENCH_2" } });
  const bench = seatOf(who.house, "CARVED_TEAK_BENCH_2");
  const front = frontOf(bench, "throne-bench");
  assert.ok(!who.house.furnitureObjects.some(object => object.getLocation().equals(front)),
    "the bench is sat on from the floor, not from the next bench tile");
  who.p.moveTo(front); who.p.setNeedsPlacement(false);
  sit(who, bench);
  assert.ok(who.p.getLocation().equals(bench.getLocation()), "seated on the bench");
  assertGlideOntoSeat(who, bench);
  settle(who);
  assert.equal(who.p.getSkillAnimation(), C.getSeqId("chair_sit_ready_diningchairs_5"));
  assert.ok(who.sent.some(entry => entry.add === C.getLocId("poh_invisible_throneroom_bench_1")));
});

test("a teak garden bench sits on the clicked half", (t) => {
  const who = actor(t, { garden: { GARDEN_BENCH_1: "TEAK_GARDEN_BENCH" } });
  const bench = seatOf(who.house, "TEAK_GARDEN_BENCH", C.getLocId("poh_garden_bench_teak_right"));
  assert.ok(bench, "the right half is drawn");
  who.p.moveTo(frontOf(bench, "garden")); who.p.setNeedsPlacement(false);
  sit(who, bench);
  assert.ok(who.p.getLocation().equals(bench.getLocation()), "seated on the bench");
  assertGlideOntoSeat(who, bench);
  settle(who);
  assert.equal(who.p.getSkillAnimation(), C.getSeqId("chair_sit_ready_garden_bench_teak_right"));
  assert.ok(who.sent.some(entry => entry.add === C.getLocId("poh_invisible_garden_bench_teak_right")));
});

test("a walk click stands the player up off the chair (rsprox.net 257 tick 584)", (t) => {
  const who = actor(t, { parlour: { CHAIR_3: "ROCKING_CHAIR" } });
  const chair = seatOf(who.house, "ROCKING_CHAIR");
  const front = frontOf(chair, "parlour");
  who.p.moveTo(front); who.p.setNeedsPlacement(false);
  sit(who, chair);
  settle(who);
  who.p.setNeedsPlacement(false);
  who.p.getMovementQueue().requestWalk(front, false);
  assert.ok(who.p.getLocation().equals(front), "stood up onto the front tile");
  assert.equal(who.p.getAnimation()?.getId(), C.getSeqId("chair_get_up"));
  assert.ok(who.p.getForceMovement(), "get-up exactmove");
});

test("Sit-on while seated on that chair gets the player up and leaves them standing", (t) => {
  const who = actor(t, { parlour: { CHAIR_1: "OAK_CHAIR" } });
  const chair = seatOf(who.house, "OAK_CHAIR");
  const at = chair.getLocation();
  who.p.moveTo(frontOf(chair, "parlour")); who.p.setNeedsPlacement(false);
  sit(who, chair);
  settle(who);
  const definition = ObjectDefinition.forPlayer(chair.getId(), who.p) ?? ObjectDefinition.forId(chair.getId());
  const option = definition.getInteractions().findIndex(o => o?.toLowerCase() === "sit-on");
  const event = { player: who.p, object: chair, objectId: chair.getId(), definition, clickType: option + 1,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, sourceLocation: who.p.getLocation(), handled: false };
  PM.emitObjectRoute(event);
  PM.emitObjectInteraction(event);
  const corner = [[-1, -1], [-1, 1], [1, 1], [1, -1]][chair.getFace() & 3];
  const getUp = chair.getType() === 11 ? at.transform(corner[0], corner[1]) : frontOf(chair, "parlour");
  assert.ok(who.p.getLocation().equals(getUp), "stood up off the chair");
  assert.equal(who.p.getAnimation()?.getId(), C.getSeqId(chair.getType() === 11 ? "chair_get_up_diagonal_right" : "chair_get_up"));
});

test("a later exactmove drops an ordinary loc click; the click that stood the player up still walks", (t) => {
  const ordinary = actor(t, { dining: { DINING_TABLE: "WOOD_DINING_TABLE" } });
  const table = seatOf(ordinary.house, "WOOD_DINING_TABLE");
  const tableAt = table.getLocation();
  const tableOption = (ObjectDefinition.forPlayer(table.getId(), ordinary.p) ?? ObjectDefinition.forId(table.getId()))
    .getInteractions().find(o => o).toLowerCase();
  ordinary.p.moveTo(tableAt.transform(0, -4)); ordinary.p.setNeedsPlacement(false);
  clickLoc(ordinary, table, tableOption);
  tick(ordinary);
  const drag = new core.ForceMovement(ordinary.p.getLocation().clone(), new core.Location(1, 0, 0), 0, 30, 2, -1);
  const dragTask = new core.ForceMovementTask(ordinary.p, 4, drag);
  core.TaskManager.submit(dragTask);
  t.after(() => dragTask.stop());
  for (let i = 0; i < 6; i++) tick(ordinary);
  assert.equal(dragTask.isRunning(), false, "the drag finished");
  const afterDrag = ordinary.p.getLocation().clone();
  for (let i = 0; i < 12; i++) tick(ordinary);
  assert.ok(ordinary.p.getLocation().equals(afterDrag), "the later exactmove dropped the table click");

  const seated = actor(t, { dining: { SEATING_SPACE_1: "WOODEN_BENCH", DINING_TABLE: "WOOD_DINING_TABLE" } });
  const bench = seatOf(seated.house, "WOODEN_BENCH");
  const seatedTable = seatOf(seated.house, "WOOD_DINING_TABLE");
  seated.p.moveTo(frontOf(bench, "dining")); seated.p.setNeedsPlacement(false);
  sit(seated, bench);
  settle(seated);
  seated.p.setNeedsPlacement(false);
  const seatedOption = (ObjectDefinition.forPlayer(seatedTable.getId(), seated.p) ?? ObjectDefinition.forId(seatedTable.getId()))
    .getInteractions().find(o => o);
  clickLoc(seated, seatedTable, seatedOption.toLowerCase());
  for (let i = 0; i < 10; i++) tick(seated);
  assert.ok(!seated.p.getLocation().equals(bench.getLocation()), "the seated click stood the player up");
  assert.ok(seated.p.getLocation().getDistance(seatedTable.getLocation()) <= 1, "and walked to the table");
});

test("a snowball hit does not stand someone up from a POH chair", (t) => {
  const Pelt = require("../plugins/items/holidaytoys/Pelt.HolidayToys.js");
  const who = actor(t, { parlour: { CHAIR_1: "OAK_CHAIR" } });
  Object.assign(who.p.getAttribute("construction:house"), { owned: true, location: 1, style: 0, locked: false });
  const chair = seatOf(who.house, "OAK_CHAIR");
  who.p.moveTo(frontOf(chair, "parlour"));
  who.p.setNeedsPlacement(false);
  sit(who, chair);
  settle(who);
  const ready = who.p.getSkillAnimation();
  assert.ok(House.isSittingOnChair(who.p), "seated on the chair");

  const guestChannel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const guest = new Player(new PlayerSession(guestChannel));
  guest.setUsername("pohsnowguest");
  guest.setAttribute("bot-skip-persistence", true);
  guest.setLongUsername(core.Misc.stringToLongBigInt(guest.getUsername()));
  guest.setLocation(who.p.getLocation().transform(-3, 0));
  guest.setNeedsPlacement(false);
  assert.equal(core.World.getPlayers().add(guest), true);
  t.after(() => {
    try { House.releaseHouse(guest, true); } finally { core.World.getPlayers().remove(guest); }
    core.TaskManager.cancelTasks(guest);
  });
  assert.equal(House.canVisitHouse(guest, who.house), true);
  House.visitHouse(guest, who.p.getUsername(), 1);
  assert.equal(House.houseFor(guest), who.house);
  Pelt.register(PM.createApi("PeltSitTest"));
  Pelt.setSittingOnChairCheck(House.isSittingOnChair);
  guest.setRegistered(true);
  guest.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(C.getObjId("gublinch_snowball"), 3));
  t.mock.method(Math, "random", () => 0);
  const flinch = [];
  t.mock.method(who.p, "performAnimation", (animation) => { flinch.push(animation.getId()); });
  Pelt._test.throwAt(guest, who.p);
  assert.deepEqual(flinch, [], "no block flinch while seated");
  tick(who);
  assert.ok(House.isSittingOnChair(who.p), "still seated after processChair");
  assert.equal(who.p.getSkillAnimation(), ready, "ready pose unchanged");
  assert.ok(who.p.getLocation().equals(chair.getLocation()), "still on the chair tile");
});

test("a guest sees the occupied chair hidden, including on enter and redraw, and Sit-on is refused", (t) => {
  const who = actor(t, { parlour: { CHAIR_1: "OAK_CHAIR" } });
  Object.assign(who.p.getAttribute("construction:house"), { owned: true, location: 1, style: 0, locked: false });
  const chair = seatOf(who.house, "OAK_CHAIR");
  const guestChannel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const guest = new Player(new PlayerSession(guestChannel));
  guest.setUsername("pohsitguest"); guest.setAttribute("bot-skip-persistence", true);
  guest.setLongUsername(core.Misc.stringToLongBigInt(guest.getUsername()));
  guest.setLocation(new core.Location(2954, 3224, 0)); guest.setNeedsPlacement(false);
  assert.equal(core.World.getPlayers().add(guest), true);
  t.after(() => {
    try { House.releaseHouse(guest, true); } finally { core.World.getPlayers().remove(guest); }
    core.TaskManager.cancelTasks(guest);
  });
  assert.equal(House.canVisitHouse(guest, who.house), true);
  House.visitHouse(guest, who.p.getUsername(), 1);
  assert.equal(House.houseFor(guest), who.house);
  const seen = [];
  t.mock.method(guest.getPacketSender(), "sendObject", (object) => {
    if (object.getLocation().equals(chair.getLocation())) seen.push(object.getId());
  });
  const said = [];
  t.mock.method(guest, "sendMessage", (text) => { said.push(text); });

  who.p.moveTo(frontOf(chair, "parlour")); who.p.setNeedsPlacement(false);
  sit(who, chair);
  settle(who);
  const hidden = C.getLocId("poh_invisible_chair4");
  assert.equal(seen.at(-1), hidden, "the guest is sent the invisible chair (rsprox.net 257 tick 5675)");
  assert.equal(who.house.standIns.size, 1);
  const hiddenDef = ObjectDefinition.forId(hidden);
  assert.ok(!(hiddenDef.getInteractions() ?? []).some(op => op?.toLowerCase() === "sit-on"),
    "the invisible chair has no Sit-on");

  guest.moveTo(frontOf(chair, "parlour")); guest.setNeedsPlacement(false);
  assert.equal(House.sitOnChair({ player: guest, object: chair, objectId: chair.getId(),
    location: { x: chair.getLocation().getX(), y: chair.getLocation().getY(), z: chair.getLocation().getZ() } }), true);
  assert.ok(said.includes("Someone is already sitting there!"), "an occupied chair refuses the click");
  assert.ok(!guest.getLocation().equals(chair.getLocation()), "the guest stays off the occupied chair");
  assert.ok(House.isSittingOnChair(who.p), "the sitter stays seated");

  const drawn = [];
  const lateChannel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const late = new Player(new PlayerSession(lateChannel));
  late.setUsername("pohsitlate"); late.setAttribute("bot-skip-persistence", true);
  late.setLongUsername(core.Misc.stringToLongBigInt(late.getUsername()));
  late.setLocation(new core.Location(2954, 3224, 0)); late.setNeedsPlacement(false);
  assert.equal(core.World.getPlayers().add(late), true);
  t.after(() => {
    try { House.releaseHouse(late, true); } finally { core.World.getPlayers().remove(late); }
    core.TaskManager.cancelTasks(late);
  });
  t.mock.method(late.getPacketSender(), "sendObject", (object) => {
    if (object.getLocation().getX() === chair.getLocation().getX() && object.getLocation().getY() === chair.getLocation().getY()) drawn.push(object.getId());
  });
  House.visitHouse(late, who.p.getUsername(), 1);
  assert.equal(House.houseFor(late), who.house);
  assert.equal(drawn.at(-1), hidden, "the entering player is sent the invisible chair after the real one");

  seen.length = 0;
  const sitterSeen = [];
  t.mock.method(who.p.getPacketSender(), "sendObject", (object) => {
    if (object.getLocation().equals(chair.getLocation())) sitterSeen.push(object.getId());
  });
  who.house.redrawFurniture();
  assert.equal(seen.at(-1), hidden, "a redraw leaves the guest on the invisible chair");
  assert.equal(sitterSeen.at(-1), hidden, "a redraw leaves the sitter on the invisible chair");

  who.p.setNeedsPlacement(false);
  who.p.getMovementQueue().requestWalk(frontOf(seatOf(who.house, "OAK_CHAIR"), "parlour"), false);
  settle(who);
  assert.equal(who.house.standIns.size, 0);
  assert.equal(seen.at(-1), chair.getId(), "the guest sees the real chair again after the sitter stands");
});
