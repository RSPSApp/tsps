"use strict";
// Run after `yarn build`: node --test tests/transport-deaths.test.cjs
// A player who dies on a trip stays where they fell: the canoe's ride and the free-for-all portal.
// Real logins, client packets, World.process ticks, venom and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("transport-deaths");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const Ironman = require("../plugins/modes/ironman/Common.Ironman");
const Grave = require("../plugins/world/gravestones/Grave.Gravestones");
const { stations } = require("../plugins/world/data/canoes.json");

const [EDGEVILLE, FEROX] = [4, 5].map((id) => stations.find((station) => station.id === id));
const RIVER_MAP = 953;
const TO_EDGEVILLE = 22, TO_POND = 28; // the map's buttons
const WAKA_READY = 14;
const LUMBRIDGE = [3222, 3218, 0];
const PORTAL = 26645, BESIDE_PORTAL = [3127, 3627, 0];
let core, I, portal;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (const [x, y] of [FEROX.shape, EDGEVILLE.shape, FEROX.landing, [3133, 3796], [1845, 4492], BESIDE_PORTAL, [3327, 4751], LUMBRIDGE]) {
    core.RegionManager.loadMapFiles(x, y, true);
  }
  portal = [...MapObjects.mapObjects.values()].flat().find((object) => object.getId() === PORTAL).getLocation();
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send: () => true, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const nameOf = (id) => core.CacheDefinitions.getItem(id).name;

async function enter(t, tile, { marked = false, account } = {}) {
  const name = `tripdeath${next++}`;
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x",
    save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.WOODCUTTING]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  if (account) Ironman.setMode(player, account);
  player.moveTo(new core.Location(...tile));
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  if (marked) {
    player.setSkullType(core.SkullType.WHITE_SKULL);
    player.setSkullTimer(5000);
  }
  const f = { name, socket, connection, player, send: (packet) => connection.dispatch([packet]) };
  t.after(() => { socket.close(); ticks(1); });
  ticks(2);
  return f;
}

/** Tradeables, untradeables that break, one kept, a stack and a pet. */
function pack(f) {
  for (const [id, amount] of [[I.FIRE_CAPE, 1], [I.INFERNAL_CAPE, 1], [I.DHAROKS_HELM, 1], [I.ABYSSAL_WHIP, 1], [I.DRAGON_LONGSWORD, 1],
    [I.RUNE_PLATEBODY, 1], [I.COINS, 1234], [I.SHARK, 1], [I.BABY_MOLE, 1]]) f.player.getInventory().addItem(new core.Item(id, amount));
}

/** The canoe of `station`, ready, its map opened and `button` chosen; the player is held for the ride. */
async function board(f, station, button) {
  f.player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(station.state), WAKA_READY);
  f.player.setAttribute("canoes:canoe", station);
  await f.send({ type: "object_option", id: core.CacheDefinitions.getLocId(station.loc), x: station.tree[0], y: station.tree[1], clickType: 1 });
  for (let i = 0; i < 4 && f.player.getInterfaceId() !== RIVER_MAP; i++) ticks(1);
  assert.equal(f.player.getInterfaceId(), RIVER_MAP, "control: the map is open");
  await f.send({ type: "widget_action", widgetId: (RIVER_MAP << 16) | button, groupId: RIVER_MAP, childId: button, buttonNum: 1, opId: 1 });
  ticks(1);
  if (button === TO_POND) {
    await f.send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
    ticks(1);
  }
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "control: the trip has begun");
}

/** Everything the death left, and where. */
function outcome(f, other) {
  const names = new Map([[f.name, "own"], ...(other ? [[other.name, "other"]] : [])]);
  const grave = f.player.getAttribute("gravestones:grave");
  return {
    respawn: at(f),
    free: !f.player.getMovementQueue().isMovementBlocked() && !f.player.getPrivateArea(),
    account: Ironman.modeOf(f.player),
    held: [...f.player.getInventory().getValidItems(), ...f.player.getEquipment().getValidItems()].map((item) => `${nameOf(item.getId())} x${item.getAmount()}`).sort(),
    grave: grave ? { tile: [grave.x, grave.y, grave.z], items: grave.items.map((item) => `${nameOf(item.id)} x${item.amount}`).sort() } : null,
    floor: World.getItems().filter((entry) => names.has(entry.getOwner()) && !entry.isPendingRemoval()).map((entry) => {
      const tile = entry.getPosition();
      return `${names.get(entry.getOwner())}: ${nameOf(entry.getItem().getId())} x${entry.getItem().getAmount()} at ${tile.getX()},${tile.getY()},${tile.getZ()}${entry.getPrivateArea() ? " (private)" : ""}`;
    }).sort(),
  };
}

const POISONED = 30; // ticks from the venom to its first damage

/** Venom kills `f` on the dock, or in the middle of the ride when `button` is given. */
async function diesOfVenom(t, station, button, { fought = false, wait = 0, ...options } = {}) {
  const dock = [...station.shape, 0];
  const f = await enter(t, dock, options);
  const other = fought ? await enter(t, dock) : null;
  pack(f);
  if (other) {
    f.player.getCombat().getHitQueue().addPendingHit(new PendingHit(other.player, f.player, CombatFactory.MELEE_COMBAT,
      { delay: 0, damage: 50, rollAccuracy: false }), World.getProcessCycle() + 1);
    ticks(1 + wait);
  }
  CombatFactory.poisonEntity(f.player, 20, 2);
  const start = World.getProcessCycle();
  f.player.setHitpoints(3);
  if (button) {
    ticks(18);
    await board(f, station, button);
    ticks(3);
    assert.notEqual(f.player.getPrivateArea(), null, "control: rowing");
  }
  for (let i = 0; i < POISONED + 2 && !f.player.isFinishingDeath(); i++) ticks(1);
  assert.equal(f.player.isFinishingDeath(), true, "control: the venom killed");
  assert.ok(World.getProcessCycle() - start <= POISONED + 1, "control: on its first damage");
  assert.deepEqual(at(f), dock, "dies on the dock");
  for (let i = 0; i < 12 && f.player.isFinishingDeath(); i++) {
    assert.deepEqual(at(f), dock, "and stays there");
    ticks(1);
  }
  ticks(30); // past the ride's end
  return { f, other, left: outcome(f, other) };
}

// The cases vary the account type and the earlier fight: a death while rowing comes out as the same death on the dock.
for (const [name, station, button] of [["Ferox Enclave", FEROX, TO_EDGEVILLE], ["Edgeville", EDGEVILLE, TO_POND]]) {
  for (const [i, options] of [
    {}, { marked: true }, { fought: true }, { fought: true, marked: true }, { fought: true, wait: 40 },
    { account: "hardcore" }, { account: "hardcore", fought: true }, { account: "ultimate" },
  ].entries()) {
    test(`a death while rowing from ${name} is a death on its dock, case ${i + 1}`, async (t) => {
      const { left: onDock } = await diesOfVenom(t, station, null, options);
      const { left: rowing } = await diesOfVenom(t, station, button, options);
      assert.deepEqual(rowing, onDock);
      assert.deepEqual(rowing.respawn, LUMBRIDGE);
      assert.equal(rowing.free, true);
      assert.ok(rowing.floor.length > 0 && rowing.floor.every((row) => row.includes(` at ${station.shape.join()},0`)), rowing.floor.join("; "));
      if (rowing.grave) assert.deepEqual(rowing.grave.tile, [...station.shape, 0]);
      if (options.account === "hardcore") assert.equal(rowing.account, "ironman");
    });
  }
}

test("another player can take the items from the dock, once", async (t) => {
  const { other, left } = await diesOfVenom(t, FEROX, TO_EDGEVILLE, { fought: true, marked: true });
  assert.equal(left.floor.filter((row) => row.includes("Abyssal whip")).length, 1, left.floor.join("; "));
  const take = () => other.send({ type: "ground_item_action", itemId: I.ABYSSAL_WHIP, x: FEROX.shape[0], y: FEROX.shape[1], option: "Take" });
  await take();
  ticks(3);
  await take();
  ticks(3);
  assert.equal(other.player.getInventory().getAmount(I.ABYSSAL_WHIP), 1);
});

test("the owner can take the grave on the dock", async (t) => {
  const { f, left } = await diesOfVenom(t, EDGEVILLE, TO_POND);
  assert.ok(left.grave.items.length > 0);
  f.player.moveTo(new core.Location(EDGEVILLE.shape[0], EDGEVILLE.shape[1], 0));
  f.player.needsPlacement = false;
  ticks(2);
  PM.emitCustomEvent("gravestones:coffer-adjust", { player: f.player, amount: 1_000_000, ok: false }); // Death's fee
  const npc = Grave.npcOf(f.player);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], EDGEVILLE.shape, "the gravestone stands on the dock");
  const held = f.player.getInventory().getValidItems().length;
  await f.send({ type: "npc_option", index: npc.getIndex(), clickType: 3 }); // Loot
  ticks(3);
  if (MultiChatboxPrompt.getPending(f.player)) await f.send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
  ticks(3);
  assert.equal(f.player.getAttribute("gravestones:grave") == null, true, "emptied");
  assert.equal(f.player.getInventory().getValidItems().length, held + left.grave.items.length);
});

test("control: a ride nobody dies on arrives", async (t) => {
  const f = await enter(t, [...FEROX.shape, 0]);
  pack(f);
  await board(f, FEROX, TO_EDGEVILLE);
  ticks(30);
  assert.deepEqual(at(f), [...EDGEVILLE.landing, 0]);
  assert.equal(f.player.getInventory().getValidItems().length, 9);
});

test("the free-for-all portal doesn't take a player who has died", async (t) => {
  const click = (f) => f.send({ type: "object_option", id: PORTAL, x: portal.getX(), y: portal.getY(), clickType: 1 });
  const live = await enter(t, BESIDE_PORTAL);
  await click(live);
  ticks(2);
  assert.notDeepEqual(at(live), BESIDE_PORTAL, "control: it takes a living one");
  for (const after of [0, 1]) {
    const f = await enter(t, BESIDE_PORTAL, { marked: true });
    pack(f);
    await click(f);
    ticks(after);
    assert.deepEqual(at(f), BESIDE_PORTAL, "control: still there");
    f.player.setHitpoints(0);
    for (let i = 0; i < 12 && f.player.isFinishingDeath(); i++) {
      assert.deepEqual(at(f), BESIDE_PORTAL, `${after} ticks after the click, ${i} after the death`);
      ticks(1);
    }
    ticks(3);
    const left = outcome(f);
    assert.deepEqual(left.respawn, LUMBRIDGE);
    assert.deepEqual(left.grave.tile, BESIDE_PORTAL);
  }
});
