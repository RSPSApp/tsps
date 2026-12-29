// The Ironman rooms under the Queen's tunnel, with the real plugins, spawns and native clicks. Recorded in rsprox
// 227/00095 and 227/01864 (docs/kalphite-queen.md, "The Ironman rooms").
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const Rooms = require("../plugins/bosses/kalphitequeen/Ironman.KalphiteQueen");

const TOP = [3508, 9497, 2], TUNNEL = [3509, 9497, 2];
let core, next = 1500, rope;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(TOP[0], TOP[1]);
  if (core.NpcSpawnDefinition.all().length === 0) new NpcSpawnDefinitionLoader().load();
  PM.emitServerStartup({});
  rope = new core.GameObject(10230, new core.Location(...TUNNEL), 10, 0, null);
  core.ObjectManager.register(rope, true);
});
after(() => PM.emitServerShutdown({}));

function actor(t, mode = "none") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("kqiron" + next); p.setRegistered(true);
  p.setLocation(new core.Location(...TOP)); p.needsPlacement = false;
  const said = [], send = p.sendMessage.bind(p);
  p.sendMessage = (text) => { said.push(text); return send(text); };
  PM.emitCustomEvent("ironman:set-mode", { player: p, mode });
  t.after(() => { p.getPrivateArea()?.leave(p, true); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return { p, said };
}
/** A client's click on the tied rope: 1 and 2 are the ways down, 3 looks inside. */
function click(f, option) {
  let arrive;
  f.p.getMovementQueue().walkToObject = (_object, options) => { arrive = options.execute; return true; };
  new ObjectActionPacketListener().executeAction(f.p, rope.getId(), TUNNEL[0], TUNNEL[1], option);
  assert.equal(typeof arrive, "function", "the tunnel takes the click");
  arrive();
}
const npcsOf = (room) => [...room.getNpcs(), ...room.entities.filter((e) => e.isNpc?.())].filter((n, i, all) => all.indexOf(n) === i);
const varbit = (f, name) => f.p.getPacketSender().getVarbit(core.CacheDefinitions.getVarbitId(name));
const brazier = () => core.ObjectManager.objectsAt(new core.Location(3507, 9491, 2)).map((o) => core.CacheDefinitions.getLocNames().get(o.getId()));

test("only an Ironman's tunnel has the two ways down", (t) => {
  assert.equal(varbit(actor(t, "none"), "kalphite_chamber_entrance_rope") ?? 0, 0);
  const iron = actor(t, "ironman");
  assert.equal(varbit(iron, "kalphite_chamber_entrance_rope"), 1);
});

test("a private room is the Ironman's own: her, the guardians, the larvae and the cacti, new each time", (t) => {
  const f = actor(t, "ironman"), g = actor(t, "ironman");
  Rooms.enter(f.p, true); Rooms.enter(g.p, true);
  const room = f.p.getPrivateArea();
  assert.ok(room && g.p.getPrivateArea() && room !== g.p.getPrivateArea());
  assert.equal(String(f.p.getLocation()), String(new core.Location(3508, 9493, 0)));
  const ids = npcsOf(room).map((n) => n.getId()).sort();
  assert.equal(ids.filter((id) => id === 963).length, 1);
  assert.equal(ids.filter((id) => id === 962).length, 2);
  assert.equal(ids.filter((id) => id === 966).length, 6);
  assert.equal(core.World.getItems().filter((i) => i.getPrivateArea() === room).length, 5);
  f.p.moveTo(new core.Location(...TOP));
  AreaManager.process(f.p);
  assert.equal(room.isDestroyed(), true);
  Rooms.enter(f.p, true);
  assert.ok(f.p.getPrivateArea() !== room);
});

test("the normal way is one shared room; its braziers burn until five minutes after the last one leaves", (t) => {
  const f = actor(t, "ironman"), g = actor(t, "hardcore");
  assert.ok(brazier().includes("kalphite_ironman_brazier_multi_off"));
  Rooms.enter(f.p, false); Rooms.enter(g.p, false);
  const room = f.p.getPrivateArea();
  assert.equal(room === g.p.getPrivateArea(), true);
  assert.equal(Rooms.sharedCount(), 2);
  assert.ok(brazier().includes("kalphite_ironman_brazier_multi_on"));
  for (const x of [f, g]) { x.p.moveTo(new core.Location(...TOP)); AreaManager.process(x.p); }
  assert.equal(Rooms.sharedCount(), 0);
  for (let i = 0; i < Rooms.SHARED_LINGER - 2; i++) core.TaskManager.process();
  assert.equal(room.isDestroyed(), false);
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.equal(room.isDestroyed(), true);
  assert.ok(brazier().includes("kalphite_ironman_brazier_multi_off"));
});

test("one killed in the room comes back in it, and not after it has closed", (t) => {
  const f = actor(t, "ironman");
  Rooms.enter(f.p, true);
  const room = f.p.getPrivateArea();
  const larva = npcsOf(room).find((n) => n.getId() === 966);
  const count = () => npcsOf(room).filter((n) => n.getId() === 966).length;
  room.remove(larva); larva.setArea(room);
  PM.emitNpcDeath({ npc: larva, killer: f.p });
  assert.equal(count(), 5);
  for (let i = 0; i < larva.getDefinition().getRespawn() + 1; i++) core.TaskManager.process();
  assert.equal(count(), 6);
});

test("logging out inside puts the Ironman at the top of the tunnel, and so does a login from inside a lost room", (t) => {
  const f = actor(t, "ironman");
  Rooms.enter(f.p, true);
  f.p.getPrivateArea().leave(f.p, true);
  assert.equal(String(f.p.getLocation()), String(new core.Location(...TOP)));
  f.p.setLocation(new core.Location(3480, 9500, 0));
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  assert.equal(String(f.p.getLocation()), String(new core.Location(...TOP)));
});

test("client clicks: normal, private and Look-inside for an Ironman; the public chamber for anyone else", (t) => {
  const f = actor(t, "ironman"), g = actor(t, "ironman"), other = actor(t, "none");
  click(f, 1);
  assert.equal(Rooms.sharedCount(), 1);
  click(g, 3);
  assert.equal(g.said.at(-1), "You peek down and see one adventurer inside the lair.");
  click(g, 2);
  assert.ok(g.p.getPrivateArea() && g.p.getPrivateArea() !== f.p.getPrivateArea());
  assert.equal(Rooms.sharedCount(), 1);
  click(other, 1);
  assert.equal(String(other.p.getLocation()), String(new core.Location(3508, 9493, 0)));
  assert.equal(other.p.getPrivateArea() ?? null, null);
});
