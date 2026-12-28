// Run after `yarn build`: node --test tests/construction-combat-rings.test.cjs
// Combat room rings and boxing gloves (docs/construction.md, "Combat room").
// rsprox.net recs 2770-2773 (rev 229.1, world 367, 30 Mar 2025): Climb-over teleports onto the
// destination with exactmove delays 30/69 and seq delay 30 (2770 ticks 2035, 8174, 8198; 2772
// ticks 3224, 3234, 3239). Worn boxing gloves play human_get_over_combatring_redgloves (3689);
// gloves in the pack still play nogloves (3688, 2770 tick 8174). Wearing 7671 sets ready 3677
// and walk 3680 (2770 tick 8177). Inside a boxing ring, Wear of anything else says "You can't
// equip any item other than the boxing gloves in the boxing ring." (2770 tick 7062). A teleport
// inside a combat ring says "You can't teleport while in a combat ring." (2772 tick 3243, 2773
// tick 706). Extra weapons rack: "Wooden sword" (2773). Real house instance and client packets.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");

const POSITION = { plane: 1, x: 4, y: 6 };
const RED_GLOVES = 7671, BLUE_GLOVES = 7673, LEATHER_GLOVES = 1059, BRONZE_SCIMITAR = 1321;
let core, House, Instance;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi(); core.RegionManager.init(); core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});
after(() => PM.emitServerShutdown({}));

let index = 0;
function owner(t, furniture) {
  const ch = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(ch)), conn = new ClientConnection(ch); conn.player = p;
  p.setUsername(`ring${++index}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute("bot-skip-persistence", true);
  const save = Instance.createDefaultHouseSave(); save.location = 6;
  save.rooms[POSITION.plane][POSITION.x][POSITION.y] = { roomKey: "COMBAT_ROOM", rotation: 0, furniture };
  p.setAttribute("construction:house", save);
  assert.equal(core.World.getPlayers().add(p), true);
  let house;
  t.after(() => {
    try { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); }
    finally { House.releaseHouse(p, true); core.World.getPlayers().remove(p); core.TaskManager.cancelTasks(p); if (house) core.TaskManager.cancelTasks(house); }
  });
  assert.equal(House.enterHouse(p, false), true);
  house = House.houseFor(p); assert.equal(house.buildingMode, false);
  const messages = [];
  const message = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", text => { messages.push(String(text)); return message(text); });
  return { p, conn, house, messages };
}

function turn(f) {
  f.p.resetUpdating(); core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
  core.TaskManager.process(); f.conn.processTurnPackets();
  const q = f.p.getMovementQueue(); q.beginCycle(); q.processEntityPursuit(); if (q.hasPendingWork()) q.process();
  core.TaskManager.processWalkTo(f.p.getIndex());
}

async function act(f, packet, until) {
  await f.conn.dispatch([packet]);
  for (let i = 0; i < 16 && !until(); i++) turn(f);
}

function waitUntilClear(f) {
  for (let i = 0; i < 24 && (f.p.getForceMovement() || f.p.busy()); i++) turn(f);
}

function ropeOf(house, ids) {
  const object = house.furnitureObjects.find(entry => ids.includes(entry.getId()) && entry.getType() === 0);
  assert.ok(object, `the ring draws a straight rope among ${ids}`);
  return object;
}

function standOutside(f, rope) {
  const at = rope.getLocation();
  const face = rope.getFace() & 3;
  const [dx, dy] = [[0, -1], [-1, 0], [0, 1], [1, 0]][face] ?? [-1, 0];
  f.p.moveTo(new core.Location(at.getX() + dx, at.getY() + dy, POSITION.plane));
  f.p.setNeedsPlacement(false);
  return { x: at.getX(), y: at.getY() };
}

function climbPacket(rope) {
  const at = rope.getLocation();
  return { type: "object_option", id: rope.getId(), x: at.getX(), y: at.getY(), action: "Climb-over" };
}

/** The angle PlayerSession writes: direction indices 0-3 become 1024, 1536, 0, 512. */
function sentAngle(move) {
  return [1024, 1536, 0, 512][move.getDirection()] ?? move.getDirection();
}

function wear(player, id) {
  player.getInventory().add(new core.Item(id, 1), false);
  EquipPacketListener.equip(player, id, player.getInventory().getSlotForItemId(id), Inventory.INTERFACE_ID);
}

test("Climb-over into and out of a boxing ring uses the captured exactmove", async t => {
  const f = owner(t, { COMBAT_RING: "BOXING_RING", RACK: "GLOVE_RACK" });
  const rope = ropeOf(f.house, [13129, 13130, 13131, 13132]);
  const tile = standOutside(f, rope);
  await act(f, climbPacket(rope), () => f.p.getForceMovement() || f.p.getLocation().getX() !== tile.x && f.p.getLocation().getY() !== tile.y);
  const move = f.p.getForceMovement();
  assert.ok(move, "Climb-over exactmove (rsprox.net 2770 tick 2035)");
  assert.equal(move.getSpeed(), 30);
  assert.equal(move.getReverseSpeed(), 69);
  assert.equal(f.p.getAnimation()?.getId(), 3688);
  assert.equal(f.p.getAnimation()?.getDelay(), 30);
  const inside = f.house.furnitureObjects.some(object => {
    const at = object.getLocation();
    return [13126, 13127, 13128].includes(object.getId())
      && at.getX() === f.p.getLocation().getX() && at.getY() === f.p.getLocation().getY();
  });
  assert.equal(inside, true, "landed on a boxing mat");

  waitUntilClear(f);
  await act(f, climbPacket(rope), () => f.p.getForceMovement());
  assert.ok(f.p.getForceMovement(), "exit exactmove");
  assert.equal(f.p.getForceMovement().getSpeed(), 30);
  assert.equal(f.p.getForceMovement().getReverseSpeed(), 69);
  const ropeAt = rope.getLocation();
  assert.equal(f.p.getLocation().getX(), ropeAt.getX());
  assert.equal(f.p.getLocation().getY(), ropeAt.getY(), "exit lands on the rope (rsprox.net 2770 tick 8198)");
});

test("worn red boxing gloves play the red climb animation", async t => {
  const f = owner(t, { COMBAT_RING: "BOXING_RING", RACK: "GLOVE_RACK" });
  const rope = ropeOf(f.house, [13129, 13130, 13131, 13132]);
  standOutside(f, rope);
  wear(f.p, RED_GLOVES);
  assert.equal(f.p.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId(), RED_GLOVES);
  let climbSeq = null;
  await act(f, climbPacket(rope), () => {
    climbSeq = f.p.getAnimation()?.getId() ?? climbSeq;
    return climbSeq === 3689 || f.p.getForceMovement();
  });
  assert.equal(climbSeq, 3689, "human_get_over_combatring_redgloves (rsprox.net 2770 tick 8198)");
});

test("boxing gloves take the boxing stance and push leather gloves off the hands", t => {
  const f = owner(t, { COMBAT_RING: "BOXING_RING" });
  const def = core.ItemDefinition.forId(RED_GLOVES);
  assert.equal(def.getStandAnim(), 3677);
  assert.equal(def.getWalkAnim(), 3680);
  assert.equal(def.getAttackAnim(), 3678, "human_boxing_jab (rsprox.net 2770 ticks 9738, 9761)");
  assert.equal(def.getBlockAnim(), 3679, "human_boxing_block (rsprox.net 2770 tick 9719)");
  assert.equal(core.ItemDefinition.forId(BLUE_GLOVES).getStandAnim(), 3677);
  assert.equal(core.ItemDefinition.forId(BLUE_GLOVES).getAttackAnim(), 3678);
  assert.equal(core.ItemDefinition.forId(BLUE_GLOVES).getBlockAnim(), 3679);
  wear(f.p, LEATHER_GLOVES);
  assert.equal(f.p.getEquipment().getItems()[Equipment.HANDS_SLOT]?.getId(), LEATHER_GLOVES);
  wear(f.p, RED_GLOVES);
  assert.equal(f.p.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId(), RED_GLOVES);
  assert.equal(f.p.getEquipment().getItems()[Equipment.HANDS_SLOT]?.getId() ?? -1, -1,
    "hands empty while boxing gloves are worn (rsprox.net 2770 tick 8177 identKit)");
  assert.equal(f.p.getInventory().contains(LEATHER_GLOVES), true);
  assert.equal(f.p.getAttackAnim(), 3678);
  assert.equal(f.p.getBlockAnim(), 3679);
});

test("a north or south Climb-over faces the ring, then jumps with the captured angle", async t => {
  const f = owner(t, { COMBAT_RING: "BOXING_RING", RACK: "GLOVE_RACK" });
  const mats = new Set(f.house.furnitureObjects
    .filter(object => [13126, 13127, 13128].includes(object.getId()))
    .map(object => `${object.getLocation().getX()},${object.getLocation().getY()}`));
  const rope = f.house.furnitureObjects.find(object => {
    if (![13129, 13130, 13131, 13132].includes(object.getId())) return false;
    const at = object.getLocation();
    return mats.has(`${at.getX()},${at.getY() - 1}`) && !mats.has(`${at.getX()},${at.getY() + 1}`);
  });
  assert.ok(rope, "a north boxing rope");
  const ropeAt = rope.getLocation();
  f.p.moveTo(new core.Location(ropeAt.getX(), ropeAt.getY() + 1, POSITION.plane));
  f.p.setNeedsPlacement(false);
  f.p.setPositionToFace(new core.Location(ropeAt.getX() + 1, ropeAt.getY() + 1, POSITION.plane));
  await f.conn.dispatch([climbPacket(rope)]);
  turn(f);
  assert.equal(f.p.getForceMovement() ?? null, null, "the jump waits until the player faces the ring");
  assert.equal(f.p.getFacingAngle() & 2047, 0, "faces south into the ring (rsprox.net 2772 tick 1253)");
  for (let i = 0; i < 8 && !f.p.getForceMovement(); i++) turn(f);
  const enter = f.p.getForceMovement();
  assert.ok(enter, "south entry exactmove");
  assert.equal(sentAngle(enter), 0, "south exactmove angle 0 (rsprox.net 2772 tick 1253)");
  waitUntilClear(f);
  f.p.setPositionToFace(new core.Location(f.p.getLocation().getX() + 1, f.p.getLocation().getY(), POSITION.plane));
  await f.conn.dispatch([climbPacket(rope)]);
  turn(f);
  assert.equal(f.p.getForceMovement() ?? null, null, "the exit waits until the player faces the ring");
  assert.equal(f.p.getFacingAngle() & 2047, 1024, "faces north out of the ring (rsprox.net 2772 tick 1243)");
  for (let i = 0; i < 8 && !f.p.getForceMovement(); i++) turn(f);
  assert.equal(sentAngle(f.p.getForceMovement()), 1024, "north exactmove angle 1024 (rsprox.net 2772 tick 1244)");
  assert.equal(f.p.getLocation().getY(), ropeAt.getY(), "exit lands on the north rope");
});

test("a combat ring climb in from the north and out to the south sends the captured angles", async t => {
  const f = owner(t, { COMBAT_RING: "COMBAT_RING" });
  const mats = new Set(f.house.furnitureObjects
    .filter(object => [13138, 13139, 13140].includes(object.getId()))
    .map(object => `${object.getLocation().getX()},${object.getLocation().getY()}`));
  const ropeOn = (north) => f.house.furnitureObjects.find(object => {
    if (object.getId() !== 13137 || object.getType() !== 0) return false;
    const at = object.getLocation();
    return north
      ? mats.has(`${at.getX()},${at.getY() - 1}`) && !mats.has(`${at.getX()},${at.getY() + 1}`)
      : mats.has(`${at.getX()},${at.getY() + 1}`) && !mats.has(`${at.getX()},${at.getY() - 1}`);
  });
  const north = ropeOn(true), south = ropeOn(false);
  assert.ok(north, "a north combat-ring rope");
  assert.ok(south, "a south combat-ring rope");

  const northAt = north.getLocation();
  f.p.moveTo(new core.Location(northAt.getX(), northAt.getY() + 1, POSITION.plane));
  f.p.setNeedsPlacement(false);
  await f.conn.dispatch([climbPacket(north)]);
  for (let i = 0; i < 8 && !f.p.getForceMovement(); i++) turn(f);
  assert.ok(f.p.getForceMovement(), "north entry exactmove");
  assert.equal(f.p.getLocation().getY(), northAt.getY() - 1, "lands on the mat south of the north rope");
  assert.equal(sentAngle(f.p.getForceMovement()), 0, "entering from the north sends south angle 0");
  waitUntilClear(f);

  f.p.moveTo(new core.Location(south.getLocation().getX(), south.getLocation().getY() + 1, POSITION.plane));
  f.p.setNeedsPlacement(false);
  await f.conn.dispatch([climbPacket(south)]);
  for (let i = 0; i < 8 && !f.p.getForceMovement(); i++) turn(f);
  assert.ok(f.p.getForceMovement(), "south exit exactmove");
  assert.equal(f.p.getLocation().getY(), south.getLocation().getY(), "exit lands on the south rope");
  assert.equal(sentAngle(f.p.getForceMovement()), 0, "exiting to the south sends south angle 0");
});

test("inside a boxing ring only boxing gloves may be worn", async t => {
  const f = owner(t, { COMBAT_RING: "BOXING_RING", RACK: "GLOVE_RACK" });
  const rope = ropeOf(f.house, [13129, 13130, 13131, 13132]);
  standOutside(f, rope);
  await act(f, climbPacket(rope), () => [13126, 13127, 13128].some(id => f.house.furnitureObjects.some(object => {
    const at = object.getLocation();
    return object.getId() === id && at.getX() === f.p.getLocation().getX() && at.getY() === f.p.getLocation().getY();
  })));
  wear(f.p, RED_GLOVES);
  f.messages.length = 0;
  wear(f.p, BRONZE_SCIMITAR);
  assert.equal(f.p.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId(), RED_GLOVES);
  assert.deepEqual(f.messages, ["You can't equip any item other than the boxing gloves in the boxing ring."]);
});

test("the extra weapons rack offers Wooden sword", async t => {
  const f = owner(t, { COMBAT_RING: "BOXING_RING", RACK: "EXTRA_WEAPONS_RACK" });
  const rack = f.house.furnitureObjects.find(object => object.getId() === 13383);
  assert.ok(rack, "extra weapons rack is drawn");
  const at = rack.getLocation();
  f.p.moveTo(new core.Location(at.getX() - 1, at.getY(), POSITION.plane)); f.p.setNeedsPlacement(false);
  await act(f, { type: "object_option", id: rack.getId(), x: at.getX(), y: at.getY(), action: "Search" },
    () => MultiChatboxPrompt.getPending(f.p));
  const pending = MultiChatboxPrompt.getPending(f.p);
  assert.ok(pending, "What do you want to take?");
  assert.deepEqual(pending.options, ["Red boxing gloves", "Blue boxing gloves", "Wooden sword", "Wooden shield", "Pugel stick"]);
});

test("climbing into a combat ring shows Attack on the Attack slot, and climbing out clears it (rsprox.net 2772 ticks 3224 and 3234)", async t => {
  const f = owner(t, { COMBAT_RING: "COMBAT_RING" });
  const options = [];
  const sender = f.p.getPacketSender();
  const send = sender.sendPlayerOption.bind(sender);
  t.mock.method(sender, "sendPlayerOption", (id, op, ...rest) => { options.push([id, op]); return send(id, op, ...rest); });
  const rope = ropeOf(f.house, [13137, 13138, 13139, 13140]);
  standOutside(f, rope);
  await act(f, climbPacket(rope), () => f.house.furnitureObjects.some(object => {
    const at = object.getLocation();
    return [13138, 13139, 13140].includes(object.getId())
      && at.getX() === f.p.getLocation().getX() && at.getY() === f.p.getLocation().getY();
  }));
  waitUntilClear(f);
  // Live sends option 2. This client attacks on slot 1 and trades on slot 2, so Attack is slot 1.
  assert.ok(options.some(([id, op]) => id === 1 && op === "Attack"), JSON.stringify(options));
  assert.equal(options.some(([id, op]) => id === 2 && op === "Attack"), false, JSON.stringify(options));
  options.length = 0;
  await act(f, climbPacket(rope), () => f.p.getLocation().getX() === rope.getLocation().getX()
    && f.p.getLocation().getY() === rope.getLocation().getY());
  waitUntilClear(f);
  assert.ok(options.some(([id, op]) => id === 1 && op === ""), JSON.stringify(options));
});

test("a combat ring refuses a teleport", async t => {
  const f = owner(t, { COMBAT_RING: "COMBAT_RING" });
  const rope = ropeOf(f.house, [13137, 13138, 13139, 13140]);
  standOutside(f, rope);
  await act(f, climbPacket(rope), () => f.house.furnitureObjects.some(object => {
    const at = object.getLocation();
    return [13138, 13139, 13140].includes(object.getId())
      && at.getX() === f.p.getLocation().getX() && at.getY() === f.p.getLocation().getY();
  }));
  const inside = f.house.furnitureObjects.find(object => {
    const at = object.getLocation();
    return at.getX() === f.p.getLocation().getX() && at.getY() === f.p.getLocation().getY()
      && [13138, 13139, 13140].includes(object.getId());
  });
  assert.ok(inside, `entered the combat ring at ${f.p.getLocation().getX()},${f.p.getLocation().getY()}`);
  waitUntilClear(f);
  f.messages.length = 0;
  const allowed = core.TeleportHandler.checkReqs(f.p, new core.Location(3213, 3424, 0), 20);
  assert.equal(allowed, false);
  assert.ok(f.messages.includes("You can't teleport while in a combat ring."), f.messages.join(" | "));
});

test("dying in a combat ring plays human_death and respawns in the house seven ticks later", async t => {
  const f = owner(t, { COMBAT_RING: "COMBAT_RING" });
  const rope = ropeOf(f.house, [13137, 13138, 13139, 13140]);
  standOutside(f, rope);
  await act(f, climbPacket(rope), () => f.house.furnitureObjects.some(object => {
    const at = object.getLocation();
    return [13138, 13139, 13140].includes(object.getId())
      && at.getX() === f.p.getLocation().getX() && at.getY() === f.p.getLocation().getY();
  }));
  waitUntilClear(f);
  const deathTile = [f.p.getLocation().getX(), f.p.getLocation().getY()];
  const anims = [];
  const animate = f.p.performAnimation.bind(f.p);
  f.p.performAnimation = (animation) => { anims.push(animation.getId()); return animate(animation); };
  const jingles = [];
  const sender = f.p.getPacketSender();
  const jingle = sender.sendJingle.bind(sender);
  t.mock.method(sender, "sendJingle", (id) => { jingles.push(id); return jingle(id); });
  f.messages.length = 0;
  f.p.setHitpoints(0);
  assert.equal(f.p.getHitpoints(), 0);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], deathTile);
  assert.equal(anims.includes(836), false);
  assert.equal(House.houseFor(f.p), f.house);
  turn(f);
  turn(f);
  assert.equal(anims.includes(836), false, "human_death waits, as an ordinary death does");
  turn(f);
  assert.equal(anims.includes(836), true, "combat-ring death plays the ordinary death animation");
  for (let tick = 0; tick < 3; tick++) turn(f);
  assert.equal(f.p.getHitpoints(), 0, "still down before the seventh tick");
  turn(f);
  // Respawn timing follows rsprox.net 2773 tick 8623. The animation is the ordinary death one.
  assert.equal(f.messages.includes("Oh dear, you are dead!"), true, f.messages.join(" | "));
  assert.equal(f.messages.includes("You have been defeated. Better luck next time!"), false);
  assert.ok(jingles.includes(90), JSON.stringify(jingles));
  assert.equal(anims.includes(836), true);
  assert.equal(f.p.getHitpoints(), f.p.getSkillManager().getMaxLevel(core.Skill.HITPOINTS));
  assert.equal(House.houseFor(f.p), f.house);
  const stillInside = f.house.furnitureObjects.some(object => {
    const at = object.getLocation();
    return [13138, 13139, 13140].includes(object.getId())
      && at.getX() === f.p.getLocation().getX() && at.getY() === f.p.getLocation().getY();
  });
  assert.equal(stillInside, false, "moved off the ring mat");
});
