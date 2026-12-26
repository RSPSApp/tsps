// After yarn build: node --test tests/canoes-packets.test.cjs
// What can happen between a click at a canoe station and its delayed result. Every plugin, the real map, player, tasks
// and movement; clicks go through the player's connection as packets. canoes.test.cjs has the recorded ticks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { stations } = require("../plugins/world/data/canoes.json");

const { XPDROPS_ENABLED_ATTRIBUTE, encodeVarbit, encodeWidgetOpenSub, encodeLocAddChange, encodeLocDel } = require("../dist/net/protocol/ClientProtocol");

const champions = stations.find((station) => station.id === 2);
const lumbridgeStation = stations.find((station) => station.id === 1);
const edgeville = stations.find((station) => station.id === 4);
const castleWars = stations.find((station) => station.id === 6);
const LUMBRIDGE = [3222, 3218, 0];
const SHAPE_INTERFACE = 416;
const STABLE_DUGOUT_BUTTON = 12;
const FELLED = 10;
const STABLE_DUGOUT = 3;
const INVENTORY = 149 << 16;
/** Stable dugout with a rune axe succeeds under 212/256 at 42 Woodcutting, with a bronze axe under 61/256. */
const BETWEEN_BRONZE_AND_RUNE = 0.5;

let core;
let I;
let next = 2100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const station of [champions, lumbridgeStation, edgeville, castleWars]) core.RegionManager.loadMapFiles(...station.tree, true);
  core.RegionManager.loadMapFiles(LUMBRIDGE[0], LUMBRIDGE[1], true);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

/** A canoeist at the Champions' Guild with `axes` in the inventory and the station in `state`. */
function canoeist(t, { at, axes, woodcutting = 42, state = 0, station = champions }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(`canoeist${next++}`);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at, 0));
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { player, connection, tick: 0, animations: [] };
  const perform = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { f.animations.push(animation.getId()); return perform(animation); };
  player.getSkillManager().setMaxLevel(core.Skill.WOODCUTTING, woodcutting);
  player.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, woodcutting, false);
  for (const id of axes) player.getInventory().add(new core.Item(id, 1), false);
  f.xp = () => player.getSkillManager().getExperience(core.Skill.WOODCUTTING);
  f.startXp = f.xp();
  f.varbit = (name, value) => {
    const id = core.CacheDefinitions.getVarbitId(name);
    if (value === undefined) return player.getPacketSender().getVarbit(id);
    player.getPacketSender().sendVarbit(id, value);
  };
  f.varbit(station.state, state);
  if (state) player.setAttribute("canoes:canoe", station);
  // Every packet for the client, as encoded.
  f.packets = [];
  const sendPacket = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { f.packets.push(Buffer.from(packet)); return sendPacket(packet); };
  f.leave = () => {
    if (!core.World.getPlayers().get(player.getIndex())) return;
    PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.World.getPlayers().remove(player);
  };
  t.after(f.leave);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  return f;
}

/** One tick in World.process order, for one or several players. */
function tickAll(fs, count = 1) {
  for (let n = 0; n < count; n++) {
    core.World.processCycle++;
    for (const f of fs) f.tick++;
    core.TaskManager.process();
    for (const f of fs) {
      f.connection.processTurnPackets();
      AreaManager.process(f.player);
      core.TaskManager.processWalkTo(f.player.getIndex());
      f.player.getMovementQueue().process();
    }
    for (const f of fs) {
      f.player.getSession().flushClient(core.World.processCycle);
      f.player.resetUpdating();
    }
  }
}
function tick(f, count = 1) { tickAll([f], count); }
/** Sends the packet and plays the tick that acts on it. */
async function send(f, packet) { await f.connection.dispatch([packet]); tick(f); }
const clickPacket = (action, station = champions) => ({ type: "object_option", id: core.CacheDefinitions.getLocId(station.loc), x: station.tree[0], y: station.tree[1], action });
const click = (f, action, station = champions) => send(f, clickPacket(action, station));
const pressPacket = (button, group = SHAPE_INTERFACE) => ({ type: "widget_action", widgetId: (group << 16) | button, groupId: group, childId: button, buttonNum: 1, opId: 1 });
const press = (f, button, group = SHAPE_INTERFACE) => send(f, pressPacket(button, group));
const item = (f, id, option) => {
  const slot = f.player.getInventory().getSlotForItemId(id);
  assert.ok(slot >= 0, `control: carries ${id}`);
  return send(f, { type: "inventory_action", slot, itemId: id, widgetId: INVENTORY, option });
};
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const swings = (f) => f.animations.filter((id) => id !== -1);
const held = (f) => f.player.getMovementQueue().isMovementBlocked();

/** On the shape tile, a stable dugout chosen: this tick is the choice's. */
async function carving(t, axes, roll) {
  const f = canoeist(t, { at: champions.shape, axes, state: FELLED });
  Math.random = () => roll;
  await click(f, "Shape-Canoe");
  assert.equal(f.player.getInterfaceId(), SHAPE_INTERFACE, "control: the menu is open");
  await press(f, STABLE_DUGOUT_BUTTON);
  assert.equal(held(f), true, "control: carving");
  return f;
}
function notCarved(f, state = FELLED) {
  assert.equal(f.varbit(champions.state), state);
  assert.equal(f.xp(), f.startXp);
}
function stoppedCarving(f, state) {
  notCarved(f, state);
  assert.equal(f.varbit("canoe_avoid_if"), 0);
}

const MAP_LUM = 953;
const MAP_DOUGNE = 952;
const MAIN_MODAL = (161 << 16) | 16;
const XP_DROPS = (161 << 16) | 9;
const READY = 10; // plus the canoe's type
const WAKA = 4;
const RIVER = [1817, 4515];
const xpDropsUp = (f) => f.player.getPacketSender().getSubInterfaceAt(XP_DROPS)?.groupId === 122;

/** A ready stable dugout (or `type`) at `station`, the Paddle Canoe click queued, not yet ticked. */
async function onMap(t, { station = champions, type = STABLE_DUGOUT, xpDrops = true } = {}) {
  const f = canoeist(t, { at: station.shape, axes: [], station, state: READY + type });
  f.player.setAttribute(XPDROPS_ENABLED_ATTRIBUTE, xpDrops);
  if (xpDrops) f.player.getPacketSender().sendSubInterface(XP_DROPS, 122, 1);
  await f.connection.dispatch([clickPacket("Paddle Canoe", station)]);
  return f;
}

/** A ready stable dugout (or `type`) at `station`, its map opened and `button` chosen: this tick is the choice's. */
async function riding(t, { station = champions, type = STABLE_DUGOUT, button = 17, xpDrops = true } = {}) {
  const f = await onMap(t, { station, type, xpDrops });
  tick(f); // the Paddle Canoe click opens the map
  const map = station.river ? MAP_DOUGNE : MAP_LUM;
  assert.equal(f.player.getInterfaceId(), map, "control: the map is open");
  await press(f, button, map);
  assert.equal(held(f), true, "control: the ride has begun");
  return f;
}

test("a refused Chop-down at one station leaves the canoe at another usable: Paddle opens the map on its own destinations", async (t) => {
  for (const [station, type, map, button] of [
    [edgeville, 1, MAP_LUM, 17], // to Barbarian Village
    [castleWars, WAKA, MAP_DOUGNE, 12], // the other river, to Tree Gnome Village
  ]) {
    const f = canoeist(t, { at: [3201, 3343], axes: [], station, state: READY + type });
    f.varbit("canoe_river", station.river);
    f.varbit("canoe_startfrom", station.id);
    await click(f, "Chop-down");
    tick(f, 10);
    assert.equal(f.varbit("canoe_startfrom"), champions.id, "control: the refused click selected the other station (rsprox 4045 tick 50)");
    assert.equal(f.varbit(station.state), READY + type);
    f.player.moveTo(new core.Location(...station.shape, 0));
    tick(f);
    f.packets.length = 0;
    await click(f, "Paddle Canoe", station); // a ready log canoe has this option too
    // What the client's map scripts read (3099: the river's names; 3104: destinations only for a ready canoe at that station).
    const at = (packet) => f.packets.findIndex((sent) => sent.equals(Buffer.from(packet)));
    const river = at(encodeVarbit(core.CacheDefinitions.getVarbitId("canoe_river"), station.river));
    const start = at(encodeVarbit(core.CacheDefinitions.getVarbitId("canoe_startfrom"), station.id));
    const opened = at(encodeWidgetOpenSub(MAIN_MODAL, map, 0, {}));
    assert.ok(river >= 0 && start >= 0 && opened > Math.max(river, start), `${station.name}: river ${river}, station ${start}, then the map ${opened}`);
    assert.equal(f.player.getInterfaceId(), map);
    assert.equal(f.varbit("canoe_river"), station.river);
    assert.equal(f.varbit("canoe_startfrom"), station.id);
    await press(f, button, map);
    tick(f, 2);
    assert.deepEqual(tile(f), RIVER, "the destination can be chosen");
    f.leave();
  }
});

test("the XP drops close 2 ticks after the destination and open again on the arrival (rsprox.com 9bb0c6e2 ticks 1160, 1162 and 1189)", async (t) => {
  const f = await riding(t);
  tick(f); assert.equal(xpDropsUp(f), true);
  tick(f); assert.equal(xpDropsUp(f), false);
  tick(f, 26); assert.equal(xpDropsUp(f), false, "28 ticks after the choice");
  tick(f); assert.equal(xpDropsUp(f), true);
  assert.equal(held(f), false);
  f.leave();
  const off = await riding(t, { xpDrops: false });
  tick(off, 29);
  assert.equal(held(off), false, "control: arrived");
  assert.equal(xpDropsUp(off), false, "a player who has them off gets none");
});

test("an arrival's sinking canoe is shown to nearby players and removed for them even if the traveller logs out (rsprox 1723 Lumbridge 3239,3240 ticks 9317-9320)", async (t) => {
  const f = await riding(t, { station: champions, type: 1, button: 7 });
  const near = canoeist(t, { at: [3231, 3238], axes: [], station: lumbridgeStation });
  const far = canoeist(t, { at: [3128, 3503], axes: [], station: edgeville });
  const sinkId = core.CacheDefinitions.getLocId("canoeing_log_sinking");
  const [x, y, face] = lumbridgeStation.sink;
  const added = Buffer.from(encodeLocAddChange(sinkId, x, y, 0, 10, face));
  const removed = Buffer.from(encodeLocDel(x, y, 0, 10, face));
  const has = (viewer, packet) => viewer.packets.some((sent) => sent.equals(packet));
  tickAll([f, near, far], 28);
  assert.equal(has(f, added), false, "control: the 28th tick is before the arrival");
  tickAll([f, near, far]); // the 29th tick after the choice: arrival
  assert.equal(has(f, added), true, "the traveller sees the sinking canoe");
  assert.equal(has(near, added), true, "a nearby player sees another player's canoe sink");
  assert.equal(has(far, added), false, "a player whose scene has no Lumbridge tile is not sent it");
  tickAll([f, near, far], 2);
  assert.equal(has(near, removed), false, "still sinking two ticks after the arrival");
  f.leave();
  tickAll([near, far]); // three ticks after the arrival
  assert.equal(has(near, removed), true, "removed three ticks after the arrival for the nearby player");
  assert.equal(has(far, removed), false);
});

test("a second arrival at the same station keeps its sinking canoe for its full three ticks, with no early or duplicate removal (same and different canoe type; same, one and two ticks apart)", async (t) => {
  for (const gap of [0, 1, 2]) for (const [firstType, secondType] of [[1, 1], [1, 2]]) {
    const sameType = firstType === secondType;
    const a = await onMap(t, { station: champions, type: firstType });
    const b = await onMap(t, { station: champions, type: secondType });
    const near = canoeist(t, { at: [3231, 3238], axes: [], station: lumbridgeStation });
    const sinkId = (type) => core.CacheDefinitions.getLocId(`canoeing_${["log", "dugout", "catamaran", "waka"][type - 1]}_sinking`);
    const [x, y, face] = lumbridgeStation.sink;
    const addedA = Buffer.from(encodeLocAddChange(sinkId(firstType), x, y, 0, 10, face));
    const addedB = Buffer.from(encodeLocAddChange(sinkId(secondType), x, y, 0, 10, face));
    const removed = Buffer.from(encodeLocDel(x, y, 0, 10, face));
    const count = (viewer, packet) => viewer.packets.filter((sent) => sent.equals(packet)).length;
    const sunkAtTile = () => core.World.getObjects().filter((object) => object.getLocation().getX() === x && object.getLocation().getY() === y && object.getType() === 10);
    tickAll([a, b, near]); // both maps open on the same tick
    assert.equal(a.player.getInterfaceId(), MAP_LUM, `control: the first map is open (gap ${gap})`);
    assert.equal(b.player.getInterfaceId(), MAP_LUM, `control: the second map is open (gap ${gap})`);
    // Choose the first destination now and the second `gap` ticks later (0 is the same tick).
    if (gap === 0) {
      await a.connection.dispatch([pressPacket(7, MAP_LUM)]);
      await b.connection.dispatch([pressPacket(7, MAP_LUM)]);
      tickAll([a, b, near]);
    } else {
      await a.connection.dispatch([pressPacket(7, MAP_LUM)]);
      tickAll([a, b, near]);
      for (let n = 1; n < gap; n++) tickAll([a, b, near]);
      await b.connection.dispatch([pressPacket(7, MAP_LUM)]);
      tickAll([a, b, near]);
    }
    assert.equal(held(a), true, `control: the first ride has begun (gap ${gap})`);
    assert.equal(held(b), true, `control: the second ride has begun (gap ${gap})`);
    tickAll([a, b, near], 28 - gap); // one tick before the first arrival
    assert.equal(count(near, addedA), 0, `control: before the first arrival (gap ${gap})`);
    assert.equal(count(near, removed), 0, `control: nothing removed before the first arrival (gap ${gap})`);
    tickAll([a, b, near]); // the first arrival
    assert.equal(count(near, addedA), gap === 0 && sameType ? 2 : 1, `the first arrival sends its sinking canoe (gap ${gap})`);
    if (gap === 0) {
      assert.equal(count(near, addedB), sameType ? 2 : 1, "both arrivals are sent on the same tick");
      const simultaneous = sunkAtTile();
      assert.equal(simultaneous.length, 1, "one sinking canoe in the world for same-tick arrivals");
      assert.equal(simultaneous[0].getId(), sinkId(secondType), "the later arrival in process order owns the same-tick loc");
    } else {
      assert.equal(count(near, addedB), sameType ? 1 : 0, `control: the second arrival is ${gap} ticks later`);
      const firstSinking = sunkAtTile();
      assert.equal(firstSinking.length, 1, `control: the first sinking canoe is in the world (gap ${gap})`);
      assert.equal(firstSinking[0].getId(), sinkId(firstType));
      for (let n = 1; n < gap; n++) {
        tickAll([a, b, near]);
        assert.equal(count(near, addedB), sameType ? 1 : 0, `one tick before the second arrival (gap ${gap})`);
        assert.equal(count(near, removed), 0, `nothing removed before the second arrival (gap ${gap})`);
      }
      const beforeSecond = count(near, addedB);
      tickAll([a, b, near]); // the second arrival
      assert.equal(count(near, addedB), beforeSecond + 1, `the second arrival replaces the first sinking canoe (gap ${gap})`);
      assert.equal(count(near, removed), 0, `the first canoe was replaced, not removed (gap ${gap})`);
      const secondSinking = sunkAtTile();
      assert.equal(secondSinking.length, 1, `one sinking canoe in the world (gap ${gap})`);
      assert.notEqual(secondSinking[0], firstSinking[0], `the later arrival owns the world object (gap ${gap})`);
      assert.equal(secondSinking[0].getId(), sinkId(secondType));
    }
    const secondSinking = sunkAtTile()[0];
    assert.equal(secondSinking.getId(), sinkId(secondType), `the second sinking canoe owns the tile (gap ${gap})`);
    // The first arrival's three-tick countdown is due 3-gap ticks after the second arrival.
    tickAll([a, b, near]);
    assert.equal(count(near, removed), 0, `no early removal one tick after the second arrival (gap ${gap})`);
    assert.equal(sunkAtTile()[0], secondSinking, `the second sinking canoe is still in the world (gap ${gap})`);
    tickAll([a, b, near]);
    assert.equal(count(near, removed), 0, `still sinking two ticks after the second arrival (gap ${gap})`);
    assert.equal(sunkAtTile()[0], secondSinking, `the second sinking canoe is still in the world (gap ${gap})`);
    tickAll([a, b, near]);
    assert.equal(count(near, removed), 1, `removed once, three ticks after the second arrival (gap ${gap})`);
    assert.equal(count(a, removed), 1, `the first traveller sees one removal (gap ${gap})`);
    assert.equal(count(b, removed), 1, `the second traveller sees one removal (gap ${gap})`);
    assert.equal(sunkAtTile().length, 0, `gone from the world (gap ${gap})`);
    a.leave(); b.leave(); near.leave();
  }
});

test("a nearby player who leaves before a dugout replaces a log and returns after it expires is sent the log's removal (log then dugout two ticks apart)", async (t) => {
  const first = await onMap(t, { station: champions, type: 1 });
  const second = await onMap(t, { station: champions, type: 2 });
  const near = canoeist(t, { at: [3231, 3238], axes: [], station: lumbridgeStation });
  const away = canoeist(t, { at: [3231, 3238], axes: [], station: lumbridgeStation });
  const sinkId = (type) => core.CacheDefinitions.getLocId(`canoeing_${["log", "dugout", "catamaran", "waka"][type - 1]}_sinking`);
  const [x, y, face] = lumbridgeStation.sink;
  const addedLog = Buffer.from(encodeLocAddChange(sinkId(1), x, y, 0, 10, face));
  const addedDugout = Buffer.from(encodeLocAddChange(sinkId(2), x, y, 0, 10, face));
  const removed = Buffer.from(encodeLocDel(x, y, 0, 10, face));
  const count = (viewer, packet) => viewer.packets.filter((sent) => sent.equals(packet)).length;
  tickAll([first, second, near, away]); // both maps open on the same tick
  assert.equal(first.player.getInterfaceId(), MAP_LUM, "control: the first map is open");
  assert.equal(second.player.getInterfaceId(), MAP_LUM, "control: the second map is open");
  await first.connection.dispatch([pressPacket(7, MAP_LUM)]);
  tickAll([first, second, near, away]);
  tickAll([first, second, near, away]); // one tick before the second choice
  await second.connection.dispatch([pressPacket(7, MAP_LUM)]);
  tickAll([first, second, near, away]);
  assert.equal(held(first), true, "control: the first ride has begun");
  assert.equal(held(second), true, "control: the second ride has begun");
  tickAll([first, second, near, away], 26); // one tick before the first arrival
  assert.equal(count(near, addedLog), 0, "control: before the first arrival");
  assert.equal(count(away, addedLog), 0, "control: before the first arrival");
  tickAll([first, second, near, away]); // the first arrival
  assert.equal(count(near, addedLog), 1, "the stationary observer sees the log sink");
  assert.equal(count(away, addedLog), 1, "the leaving observer sees the log sink before leaving");
  assert.equal(count(near, removed), 0, "nothing removed yet");
  assert.equal(count(away, removed), 0, "nothing removed yet");
  // The leaving observer moves out of the Lumbridge scene before the dugout arrives two ticks after the log.
  away.player.moveTo(new core.Location(3170, 3238, 0));
  tickAll([first, second, near, away]);
  assert.equal(count(away, addedDugout), 0, "the leaving observer is out of the scene for the dugout");
  tickAll([first, second, near, away]); // the second arrival, two ticks after the first
  assert.equal(count(near, addedDugout), 1, "the stationary observer sees the dugout replace the log");
  assert.equal(count(away, addedDugout), 0, "the leaving observer misses the dugout");
  tickAll([first, second, near, away], 3); // the dugout expires three ticks after its arrival
  assert.equal(count(near, removed), 1, "the stationary observer is sent one removal");
  assert.equal(count(away, removed), 0, "nothing reaches the leaving observer while away");
  away.packets.length = 0;
  away.player.moveTo(new core.Location(3231, 3238, 0));
  tickAll([first, second, near, away]); // return and flush the session
  assert.equal(count(away, removed), 1, "the returning observer is sent the expired log's removal");
  assert.equal(count(away, addedDugout), 0, "the expired dugout is not sent back either");
  first.leave(); second.leave(); near.leave(); away.leave();
});

test("a ride cut short gives everything back: rowing or already on the landing, by a death, a teleport or a logout", async (t) => {
  for (const [ticks, where] of [[10, "rowing"], [28, "on the landing"]]) for (const cut of ["moved", "death", "teleport", "logout"]) {
    if (cut === "death" && ticks === 10) continue; // the scene lets nothing hit the player; a death there moves them, as "moved" does
    const f = await riding(t);
    const name = `${cut}, ${where}`;
    tick(f, ticks);
    assert.equal(xpDropsUp(f), false, `control: ${name}`);
    if (cut === "moved") f.player.moveTo(new core.Location(...LUMBRIDGE));
    if (cut === "death") f.player.setHitpoints(0);
    if (cut === "teleport") TeleportHandler.teleport(f.player, new core.Location(...LUMBRIDGE), TeleportType.NORMAL, false);
    if (cut === "logout") {
      PluginManager.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      assert.deepEqual(tile(f), ticks === 28 ? stations.find((station) => station.id === 3).landing : champions.shape, name);
    }
    tick(f, 12);
    for (const varbit of ["fov_clamp", "draw_distance_max_override", "minimap_state", "cutscene_status", "busy"]) assert.equal(f.varbit(varbit), 0, `${name}: ${varbit}`);
    assert.equal(f.player.getPacketSender().getVarp(core.CacheDefinitions.getVarpId("areasounds_override")), 0, name);
    if (cut !== "logout") assert.equal(xpDropsUp(f), true, `${name}: the XP drops are back`);
    if (cut !== "death") assert.equal(held(f), false, `${name}: free to move`);
    f.leave();
  }
});

test("the first trip from Lumbridge sets steam_ride_lumbridge_canoe on the choice, and a login sends it again (rsprox.com 08ff605c tick 2122)", async (t) => {
  const elsewhere = await riding(t);
  tick(elsewhere, 29);
  assert.equal(elsewhere.varbit("steam_ride_lumbridge_canoe"), 0, "a trip from the Champions' Guild leaves it");
  elsewhere.leave();
  const f = canoeist(t, { at: lumbridgeStation.shape, axes: [], station: lumbridgeStation, state: READY + STABLE_DUGOUT });
  await click(f, "Paddle Canoe", lumbridgeStation);
  assert.equal(f.varbit("steam_ride_lumbridge_canoe"), 0, "not for opening the map");
  await press(f, 12, MAP_LUM);
  assert.equal(f.varbit("steam_ride_lumbridge_canoe"), 1);
  tick(f, 29);
  assert.equal(f.varbit("steam_ride_lumbridge_canoe"), 1);
  f.varbit("steam_ride_lumbridge_canoe", 0);
  assert.match(JSON.stringify(PlayerSave.fromPlayer(f.player)), /"canoes:lumbridge-ride":true/, "saved with the player");
  PluginManager.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.varbit("steam_ride_lumbridge_canoe"), 1);
});

// Pinning test: main already does this.
test("an axe dropped on the walk to the shape tile: the shaping menu stays closed", async (t) => {
  const f = canoeist(t, { at: champions.chop, axes: [I.STEEL_AXE], state: FELLED });
  await click(f, "Shape-Canoe");
  await item(f, I.STEEL_AXE, "Drop");
  tick(f, 6);
  assert.notEqual(f.player.getInterfaceId(), SHAPE_INTERFACE);
  assert.equal(held(f), false);
  assert.equal(f.varbit(champions.state), FELLED);
});

test("the station changed on the walk to the shape tile: the shaping menu stays closed", async (t) => {
  const f = canoeist(t, { at: champions.chop, axes: [I.STEEL_AXE], state: FELLED });
  await click(f, "Shape-Canoe");
  f.varbit(champions.state, 0);
  tick(f, 6);
  assert.notEqual(f.player.getInterfaceId(), SHAPE_INTERFACE);
  assert.equal(held(f), false);
});

test("Chop-down without an axe walks to the tree and refuses there, and leaves a canoe at another station alone", async (t) => {
  const f = canoeist(t, { at: [3201, 3343], axes: [] });
  const messages = [];
  const say = f.player.sendMessage.bind(f.player);
  f.player.sendMessage = (text, ...rest) => { if (/axe/.test(text)) messages.push(text); return say(text, ...rest); };
  f.player.setAttribute("canoes:canoe", edgeville);
  f.varbit(edgeville.state, STABLE_DUGOUT);
  await click(f, "Chop-down");
  assert.deepEqual(messages, []);
  tick(f, 10);
  assert.deepEqual(tile(f), champions.chop);
  assert.deepEqual(messages, ["You need an axe which you have the required Woodcutting level to use to be able to chop down this tree."]);
  assert.deepEqual(swings(f), []);
  assert.equal(held(f), false);
  assert.equal(f.varbit(edgeville.state), STABLE_DUGOUT);
});

test("an axe dropped, or a boost below 12 Woodcutting, on the walk to the chop tile: no swing", async (t) => {
  for (const change of ["drop", "boost"]) {
    const f = canoeist(t, { at: [3201, 3343], axes: [I.BRONZE_AXE], woodcutting: 12 });
    Math.random = () => 0;
    await click(f, "Chop-down");
    if (change === "drop") await item(f, I.BRONZE_AXE, "Drop");
    else { f.player.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, 11, false); tick(f); }
    assert.equal(held(f), true, "control: still walking");
    tick(f, 10);
    assert.deepEqual(swings(f), [], change);
    assert.equal(f.varbit(champions.state), 0);
    assert.equal(held(f), false);
    f.leave();
  }
});

test("a better axe dropped between the swing and its result: the tree is rolled with the axe that is left", async (t) => {
  const f = canoeist(t, { at: champions.chop, axes: [I.RUNE_AXE, I.BRONZE_AXE] });
  Math.random = () => 0.99; // fells it with a rune axe only
  await click(f, "Chop-down");
  tick(f, 2);
  await f.connection.dispatch([{ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(I.RUNE_AXE), itemId: I.RUNE_AXE, widgetId: INVENTORY, option: "Drop" }]);
  tick(f);
  assert.equal(swings(f).length, 1, "control: swung with the rune axe");
  tick(f);
  assert.equal(f.varbit(champions.state), 0);
});

// Pinning test: main already does this.
test("the only axe dropped while carving: no canoe, no XP, free to move", async (t) => {
  const f = await carving(t, [I.STEEL_AXE], 0);
  tick(f, 2);
  await item(f, I.STEEL_AXE, "Drop");
  tick(f, 6);
  stoppedCarving(f);
  assert.equal(held(f), false);
});

test("the better axe dropped while carving: the roll uses the axe held then", async (t) => {
  const dropped = await carving(t, [I.RUNE_AXE, I.BRONZE_AXE], BETWEEN_BRONZE_AND_RUNE);
  tick(dropped, 1);
  await item(dropped, I.RUNE_AXE, "Drop");
  tick(dropped, 3);
  notCarved(dropped);
  assert.equal(held(dropped), true, "the attempt failed; the next one follows");
  dropped.leave();
  const kept = await carving(t, [I.RUNE_AXE, I.BRONZE_AXE], BETWEEN_BRONZE_AND_RUNE);
  tick(kept, 5);
  assert.equal(kept.varbit(champions.state), STABLE_DUGOUT, "control: the rune axe carves it on the same roll");
});

test("the station changed while carving: nothing is carved", async (t) => {
  const f = await carving(t, [I.STEEL_AXE], 0);
  tick(f, 2);
  f.varbit(champions.state, 0);
  tick(f, 6);
  stoppedCarving(f, 0);
  assert.equal(held(f), false);
});

test("a teleport while carving: refused as the player's own, and a forced one ends the carving and keeps its hold until it lands", async (t) => {
  const f = await carving(t, [I.STEEL_AXE], 0);
  const lumbridge = new core.Location(...LUMBRIDGE);
  assert.equal(TeleportHandler.checkReqs(f.player, lumbridge), false);
  tick(f, 3);
  TeleportHandler.teleport(f.player, lumbridge, TeleportType.NORMAL, false);
  for (let n = 0; f.player.isTeleportingReturn(); n++) {
    assert.ok(n < 10, "the teleport lands");
    assert.equal(held(f), true, `held ${n} ticks into the teleport`);
    notCarved(f);
    tick(f);
  }
  assert.deepEqual(tile(f), LUMBRIDGE.slice(0, 2));
  tick(f, 8);
  stoppedCarving(f);
  assert.equal(held(f), false);
});

// Pinning test: main already does this.
test("a logout while carving: nothing is carved and the station is clear", async (t) => {
  const f = await carving(t, [I.STEEL_AXE], 0);
  tick(f, 2);
  await f.connection.dispatch([{ type: "logout" }]);
  // World.process answers the request and removes the player.
  core.World.process();
  assert.equal(core.World.getPlayers().get(f.player.getIndex()) ?? null, null, "control: left the world");
  for (let n = 0; n < 8; n++) core.TaskManager.process();
  stoppedCarving(f, 0);
  assert.equal(held(f), false);
});
