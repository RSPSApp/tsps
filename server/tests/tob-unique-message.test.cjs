// Run after `yarn build`: node --test tests/tob-unique-message.test.cjs
// The party hears of a Theatre of Blood unique when its finder opens their own chest, not when the vault is built
// (227/01779 t8332-8334, 227/01837 t7059-7061: the opened chest a tick after the Open, the line a tick later;
// 227/01779 t10738: a teammate's unique reaches the others in the vault). Real Players, the native chest Open.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

// Assertions compare names, ids and booleans: printing a player or a raid that differs takes gigabytes.
let core, Raid, Parties, Rewards, next = 1900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3233, 4330);
  core.RegionManager.loadMapFiles(3667, 3219);
  PM.emitServerStartup({});
  Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
  Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  Rewards = require("../plugins/minigames/tob/Rewards.TheatreOfBlood");
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("uniqueqa" + next);
  p.setRegistered(true);
  p.setLocation(new core.Location(3667, 3219, 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (m) => { messages.push(m); return p.getPacketSender(); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    for (const npc of [...core.World.getNpcs()]) if (npc?.getOwner?.() === p) core.World.getNpcs().remove(npc);
  });
  return { p, c, messages };
}

function vault(t, group, mode = null) {
  const party = Parties.create(group[0].p);
  for (const f of group.slice(1)) { party.apply(f.p); assert.equal(party.accept(f.p), true); }
  const raid = new Raid.Raid(party);
  if (mode) { raid.mode = mode; raid.overallTicks = 0; }
  for (const f of group) raid.member(f.p).roomStats("VERZIK").damage = 100;
  t.mock.method(Math, "random", () => 0);
  const room = raid.buildRoom("REWARDS");
  for (const f of group) { raid.arrive(f.p, room); f.p.needsPlacement = false; f.p.getPacketSender().sendInterfaceRemoval(); }
  t.after(() => { if (Raid.raids.has(raid.id)) raid.dispose(); });
  return { raid, room };
}

const special = (f) => f.messages.filter((m) => m.includes("found something special"));
/** The roll puts the unique first in its finder's loot; the room knows whose chest glows. */
const finderOf = (v, a, b) => (v.room.slots.get(a.p) === v.room.uniqueSlot ? a : b);
const step = (f) => { core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process(); };

/** The native Open on a chest; returns the steps (ticks) at which the chest turned and the line arrived. */
async function open(f, room, slot, watch = f) {
  const chest = room.chests[slot], at = chest.getLocation(), closed = chest.getId();
  f.p.setLocation(new core.Location(at.getX(), at.getY() - 1, at.getZ()));
  f.p.needsPlacement = false;
  const before = special(watch).length;
  await f.c.dispatch([{ type: "object_option", id: closed, x: at.getX(), y: at.getY(), clickType: 1, action: "Open" }]);
  f.c.processTurnPackets();
  let opened = -1, heard = -1;
  for (let i = 0; i < 8; i++) {
    step(f);
    if (opened < 0 && room.chests[slot].getId() !== closed) opened = i;
    if (heard < 0 && special(watch).length > before) heard = i;
  }
  return { opened, heard };
}

test("the vault's build is silent; the finder's own Open tells the party a tick after the chest turns, once", async (t) => {
  const a = actor(t), b = actor(t), v = vault(t, [a, b]);
  const finder = finderOf(v, a, b), other = finder === a ? b : a;
  assert.ok(v.room.uniqueSlot >= 0, "the roll gives a unique");
  assert.equal(special(a).length + special(b).length, 0, "nobody hears of it as the vault is built");

  const otherSlot = v.room.slots.get(other.p), finderSlot = v.room.slots.get(finder.p);
  await open(other, v.room, otherSlot);
  assert.equal(special(a).length + special(b).length, 0, "a teammate opening their own chest says nothing of it");

  const timing = await open(finder, v.room, finderSlot);
  assert.ok(timing.opened >= 0 && timing.heard === timing.opened + 1, JSON.stringify(timing));
  const name = core.ItemDefinition.forId(Rewards.lootOf(finder.p)[0].id).getName();
  const line = `<col=ff0000>${finder.p.getDisplayName()}</col> found something special: <col=ff0000>${name}</col>`;
  for (const f of [finder, other]) assert.deepEqual(special(f), [line], "both in the vault get the captured line once");

  await open(finder, v.room, finderSlot);
  assert.equal(special(finder).length + special(other).length, 2, "reopening does not repeat it");
});

test("a unique left in the vault is announced to its finder alone at the Rewards Chest in Ver Sinhaza", async (t) => {
  const a = actor(t), b = actor(t), v = vault(t, [a, b]);
  const finder = finderOf(v, a, b), other = finder === a ? b : a;
  v.raid.dispose();
  finder.p.setLocation(new core.Location(3678, 3216, 0));
  finder.p.needsPlacement = false;
  const object = new core.GameObject(core.CacheDefinitions.getLocId("tob_rewards_chest_lobby_multi"), new core.Location(3678, 3217, 0), 10, 0);
  core.ObjectManager.register(object, true);
  t.after(() => core.ObjectManager.deregister(object, true));
  const display = core.ObjectDefinition.forPlayer(object.getId(), finder.p).id;
  await finder.c.dispatch([{ type: "object_option", id: display, x: 3678, y: 3217, clickType: 1, action: "Search" }]);
  finder.c.processTurnPackets();
  for (let i = 0; i < 8; i++) step(finder);
  assert.equal(special(finder).length, 1, "the finder hears of it on claiming it");
  assert.equal(special(other).length, 0, "the party is gone; nobody else is told");
});

// Hard Mode inside the target time rolls the dust and both ornament kits; Math.random 0 makes every roll hit.
const names = (ids) => ids.map((id) => core.ItemDefinition.forId(id).getName());
const toldOf = (f) => special(f).map((m) => m.replace(/<[^>]*>/g, "").replace(/^.*found something special: /, ""));

test("the ornament kits are told like a unique, after its line, once; the dust is not", async (t) => {
  const a = actor(t), b = actor(t), v = vault(t, [a, b], "hard");
  const finder = finderOf(v, a, b), other = finder === a ? b : a;
  const I = core.ItemIdentifiers;
  const loot = Rewards.lootOf(finder.p);
  for (const id of [I.SANGUINE_DUST, I.SANGUINE_ORNAMENT_KIT, I.HOLY_ORNAMENT_KIT]) assert.ok(loot.some((e) => e.id === id), "rolled " + id);
  await open(finder, v.room, v.room.slots.get(finder.p));
  const expected = names([loot[0].id, I.SANGUINE_ORNAMENT_KIT, I.HOLY_ORNAMENT_KIT]);
  assert.deepEqual(toldOf(finder), expected, "the unique, then each kit, to the finder");
  assert.deepEqual(toldOf(other), expected, "and to the party");
  await open(finder, v.room, v.room.slots.get(finder.p));
  assert.equal(special(finder).length, 3, "reopening repeats none");
});

/** Opens the finder's chest with the engine's custom events and the loot interface watched, tick by tick. */
async function openWatched(t, f, room, extra = () => {}) {
  const events = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => { if (name === "collection-log:obtain" && event?.player === f.p && event.itemId !== core.ItemIdentifiers.LIL_ZIK) events.push({ item: event.itemId, step }); return emit(name, event); });
  let step = 0, interfaceStep = -1;
  const sender = f.p.getPacketSender(), sendInterface = sender.sendInterface.bind(sender);
  t.mock.method(sender, "sendInterface", (id, ...rest) => { if (id === 23 && interfaceStep < 0) interfaceStep = step; return sendInterface(id, ...rest); });
  const slot = room.slots.get(f.p), chest = room.chests[slot], at = chest.getLocation();
  f.p.setLocation(new core.Location(at.getX(), at.getY() - 1, at.getZ())); f.p.needsPlacement = false;
  await f.c.dispatch([{ type: "object_option", id: chest.getId(), x: at.getX(), y: at.getY(), clickType: 1, action: "Open" }]);
  f.c.processTurnPackets();
  for (step = 0; step < 8; step++) { await extra(step, () => interfaceStep); step_(f); }
  return { events, interfaceStep: () => interfaceStep };
}
const step_ = step;

test("the collection log follows the loot interface by a tick", async (t) => {
  const a = actor(t), b = actor(t), v = vault(t, [a, b], "hard");
  const finder = finderOf(v, a, b);
  const r = await openWatched(t, finder, v.room);
  const logged = r.events;
  assert.ok(logged.length > 0, "the chest's items are logged");
  for (const e of logged) assert.equal(e.step, r.interfaceStep() + 1, "a tick after the interface opens");
  assert.equal(new Set(logged.map((e) => e.item)).size, logged.length, "each item once");
});

test("Take-all in the tick before the collection log still logs each item once", async (t) => {
  const a = actor(t), b = actor(t), v = vault(t, [a, b], "hard");
  const finder = finderOf(v, a, b);
  const rolled = Rewards.lootOf(finder.p).map((e) => e.id).filter((id) => id !== core.ItemIdentifiers.LIL_ZIK).sort((x, y) => x - y);
  let clicked = false;
  const r = await openWatched(t, finder, v.room, async (step, interfaceStep) => {
    if (!clicked && interfaceStep() >= 0) {
      clicked = true;
      await finder.c.dispatch([{ type: "widget_action", widgetId: (23 << 16) | 8, groupId: 23, childId: 8, buttonNum: 1 }]);
      finder.c.processTurnPackets();
    }
  });
  assert.ok(clicked, "the interface opened");
  assert.ok(finder.p.getInventory().getFreeSlots() < 28, "Take-all moved items into the inventory");
  assert.deepEqual(r.events.map((e) => e.item).sort((x, y) => x - y), rolled, "every item is logged, once");
});

test("a logout in the tick before the collection log still logs the chest once", async (t) => {
  const a = actor(t), b = actor(t), v = vault(t, [a, b], "hard");
  const finder = finderOf(v, a, b);
  const rolled = Rewards.lootOf(finder.p).map((e) => e.id).filter((id) => id !== core.ItemIdentifiers.LIL_ZIK).sort((x, y) => x - y);
  let out = false;
  const r = await openWatched(t, finder, v.room, async (step, interfaceStep) => {
    if (!out && interfaceStep() >= 0) { out = true; PM.emitPlayerLogout({ player: finder.p, username: finder.p.getUsername() }); }
  });
  assert.ok(out);
  assert.deepEqual(r.events.map((e) => e.item).sort((x, y) => x - y), rolled, "every item is logged once before the loot is lost");
  assert.equal(Rewards.lootOf(finder.p).length, 0, "the unclaimed loot is lost as ever");
});
