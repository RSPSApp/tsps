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
const { stations } = require("../plugins/world/data/canoes.json");

const champions = stations.find((station) => station.id === 2);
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
  core.RegionManager.loadMapFiles(...champions.tree, true);
  core.RegionManager.loadMapFiles(LUMBRIDGE[0], LUMBRIDGE[1], true);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

/** A canoeist at the Champions' Guild with `axes` in the inventory and the station in `state`. */
function canoeist(t, { at, axes, woodcutting = 42, state = 0 }) {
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
  f.varbit(champions.state, state);
  if (state) player.setAttribute("canoes:canoe", champions);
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

/** One tick in World.process order. */
function tick(f, count = 1) {
  for (let n = 0; n < count; n++) {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    AreaManager.process(f.player);
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}
/** Sends the packet and plays the tick that acts on it. */
async function send(f, packet) { await f.connection.dispatch([packet]); tick(f); }
const click = (f, action) => send(f, { type: "object_option", id: core.CacheDefinitions.getLocId(champions.loc), x: champions.tree[0], y: champions.tree[1], action });
const press = (f, button) => send(f, { type: "widget_action", widgetId: (SHAPE_INTERFACE << 16) | button, groupId: SHAPE_INTERFACE, childId: button, buttonNum: 1, opId: 1 });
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
  const edgeville = stations.find((station) => station.id === 4);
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
