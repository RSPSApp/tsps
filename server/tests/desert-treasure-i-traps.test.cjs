// The Ancient Pyramid's floor traps, with every plugin loaded and real moves (docs/quests/desert-treasure-i).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const createTraps = require("../plugins/quests/dt1/Traps.DesertTreasureI");

let core, index = 5700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [[2912, 4953], [2844, 4964], [2781, 4973], [3233, 2887], [3231, 9293]]) core.RegionManager.loadMapFiles(x, y);
});

function actor(t, x, y, z) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++); p.setUsername("dt1trap" + index); p.setRegistered(true);
  p.setLocation(new core.Location(x, y, z)); p.needsPlacement = false;
  p.getSkillManager().setCurrentLevels(core.Skill.AGILITY, 1);
  p.getSkillManager().setCurrentLevels(core.Skill.THIEVING, 1);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}
const OUTSIDE = "3233,2887,0";
const at = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()].join();
const move = (p, dx) => {
  const previous = p.getLocation().clone(), location = previous.clone().add ? new core.Location(previous.getX() + dx, previous.getY(), previous.getZ()) : previous;
  p.setLocation(location);
  PluginManager.emitPlayerLocationChange({ player: p, previous, location });
};
const ticks = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };

test("a trap on each of Levels 1-3 puts the player outside by the south side, unhurt", (t) => {
  t.mock.method(Math, "random", () => 0);
  for (const start of [[2912, 4953, 3], [2844, 4964, 2], [2781, 4973, 1]]) {
    const p = actor(t, ...start), hp = p.getHitpoints();
    move(p, 1);
    assert.notEqual(at(p), OUTSIDE);
    ticks(4);
    assert.equal(at(p), OUTSIDE);
    assert.equal(p.getHitpoints(), hp);
  }
  assert.equal(core.RegionManager.blocked(new core.Location(3233, 2887, 0), null), false);
});

test("none in the altar room, outside, on a teleport or ladder, or on a lucky step", (t) => {
  const roll = t.mock.method(Math, "random", () => 0);
  for (const [x, y, z, dx] of [[3231, 9293, 0, 1], [3240, 2900, 0, 1], [2900, 4953, 3, 9]]) {
    const p = actor(t, x, y, z);
    move(p, dx); ticks(4);
    assert.notEqual(at(p), OUTSIDE);
  }
  roll.mock.mockImplementation(() => 0.5);
  const p = actor(t, 2912, 4953, 3);
  move(p, 1); ticks(4);
  assert.equal(at(p), "2913,4953,3");
});

/** The Settings tab's House Options button, as the client sends it. */
function openHouseOptions(p) {
  const buttonId = core.CacheDefinitions.getComponentId("settings_side:houseoptions");
  PluginManager.emitInterfaceActionClick({ player: p, buttonId, groupId: buttonId >>> 16, childId: buttonId & 0xffff, action: 1, handled: false });
  assert.equal(p.getPacketSender().isSubInterfaceOpen(core.CacheDefinitions.getInterfaceId("poh_options")), true);
}

test("House Options holds the traps off until the player is hit or clicks to walk", async (t) => {
  const roll = t.mock.method(Math, "random", () => 0);
  const hit = (p) => {
    const strike = new core.PendingHit(new NPC(core.NpcIdentifiers.GUARD, p.getLocation().clone()), p, core.CombatFactory.MELEE_COMBAT, { delay: 0, handleAfterHitEffects: false });
    strike.setTotalDamage(1);
    core.CombatFactory.executeHit(strike);
  };
  const walk = async (p) => {
    const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
    connection.player = p;
    await connection.dispatch([{ type: "move", x: p.getLocation().getX() + 1, y: p.getLocation().getY() }]);
    connection.processTurnPackets();
  };
  for (const close of [hit, walk]) {
    const p = actor(t, 2912, 4953, 3);
    openHouseOptions(p);
    move(p, 1); move(p, 1); ticks(4);
    assert.equal(at(p), "2914,4953,3", "held");
    await close(p);
    move(p, 1); ticks(4);
    assert.equal(at(p), OUTSIDE, close.name);
  }
  roll.mock.restore();
});

test("a run is two steps, and 99 Agility and Thieving halve the chance", (t) => {
  let rolls = 0;
  const traps = createTraps(PluginManager.createApi("Dt1TrapsTest2"), () => { rolls++; return 0.9; });
  const p = actor(t, 2914, 4953, 3);
  traps.onMove({ player: p, previous: new core.Location(2912, 4953, 3), location: p.getLocation() });
  assert.equal(rolls, 2);
  const low = traps.chance(p);
  p.getSkillManager().setCurrentLevels(core.Skill.AGILITY, 99);
  const one = traps.chance(p);
  p.getSkillManager().setCurrentLevels(core.Skill.THIEVING, 99);
  assert.ok(low > one && one > traps.chance(p));
  assert.ok(Math.abs(low / traps.chance(p) - 2) < 1e-9);
});

test("one who dies as it opens is not carried off", (t) => {
  const roll = t.mock.method(Math, "random", () => 0);
  const p = actor(t, 2912, 4953, 3);
  move(p, 1);
  roll.mock.restore();
  p.setHitpoints(0);
  ticks(4);
  assert.notEqual(at(p), OUTSIDE);
});
