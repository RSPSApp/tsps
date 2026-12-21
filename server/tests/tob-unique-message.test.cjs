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

function vault(t, group) {
  const party = Parties.create(group[0].p);
  for (const f of group.slice(1)) { party.apply(f.p); assert.equal(party.accept(f.p), true); }
  const raid = new Raid.Raid(party);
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
