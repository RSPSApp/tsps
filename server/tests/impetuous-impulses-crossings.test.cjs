const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const Entry = require("../plugins/minigames/impetuousimpulses/Entry.ImpetuousImpulses");
const Wheat = require("../plugins/minigames/impetuousimpulses/Wheat.ImpetuousImpulses");
const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
const core = PM.getCoreApi();
const { Location, TaskManager } = core;
const tick = n => { for (let i = 0; i < n; i++) TaskManager.process(); };
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core.RegionManager.init();
  const api = PM.createApi("Crossings");
  Entry(api);
  Wheat(api);
  runner.init(api);
});

let index = 300;
function start(wheat, random = () => 1) {
  const tile = wheat ? new Location(2565, 4300) : new Location(2427, 4446);
  const player = new Player(null, tile.clone());
  player.setIndex(index++);
  player.setUsername("crossing" + index);
  player.setRegistered(true);
  player.getSession = () => ({ sendClientPacket: () => true, write() {}, isTileInScene: () => false, getChannel: () => null });
  player.saveLast = () => {};
  player.getSkillManager().setMaxLevel(core.Skill.HUNTER, 17, false);
  player.getSkillManager().setCurrentLevels(core.Skill.STRENGTH, 50);
  if (wheat) Wheat.pushThrough({ player, object: { getLocation: () => tile.transform(1, 0) }, random });
  else Entry.enterCropCircle({ player, object: { getLocation: () => tile } });
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  return player;
}

for (const wheat of [false, true]) {
  const name = wheat ? "wheat" : "entry";
  const duration = wheat ? 9 : 12;
  test(name + " releases only its own hold on displacement, force, death and logout", () => {
    for (const action of ["same", "force", "death", "logout"]) {
      const p = start(wheat);
      const here = p.getLocation().clone();
      const force = new core.ForceMovement(here, new Location(1, 0), 0, 90, 1, 819);
      if (action === "same") p.moveTo(here);
      if (action === "force") p.setForceMovement(force);
      if (action === "death") p.setHitpoints(0);
      if (action === "logout") p.onLogout();
      tick(1);
      if (action === "death") { assert.ok(!Wheat.pushes.has(p)); continue; }
      assert.equal(p.getMovementQueue().isMovementBlocked(), false, action);
      if (action === "force") assert.equal(p.getForceMovement(), force);
      tick(duration);
      assert.ok(p.getLocation().equals(here));
    }
  });

  test(name + " yields to a movement-only obstacle", () => {
    const p = start(wheat);
    runner.run({ player: p }, [{ wait: 16 }], { busyVarbit: false });
    tick(duration);
    assert.ok(p.getMovementQueue().isMovementBlocked());
    assert.equal(p.getPacketSender().getVarbit(12393), 0);
    tick(10);
    assert.ok(!p.getMovementQueue().isMovementBlocked());
  });

  test(name + " yields to all ten teleport types", () => {
    for (const key of ["NORMAL", "ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "LADDER_DOWN", "TELE_TAB", "TELE_SCROLL", "PURO_PURO"]) {
      const p = start(wheat);
      const target = new Location(3200, 3200);
      core.TeleportHandler.teleport(p, target, core.TeleportType[key], false);
      assert.ok(p.isTeleportingReturn(), key);
      const generation = p.getMovementQueue().getBlockMovementGeneration();
      tick(1);
      if (p.isTeleportingReturn()) assert.equal(p.getMovementQueue().getBlockMovementGeneration(), generation, key);
      assert.equal(Wheat.pushes.has(p), false);
      tick(16);
      assert.ok(p.getLocation().equals(target), key);
    }
  });

  test(name + " shutdown at every held tick leaves both players free to continue", () => {
    for (let i = 0; i < duration; i++) {
      const a = start(wheat), b = start(wheat);
      tick(i);
      PM.emitServerShutdown({ stopCalledOff: true });
      for (const p of [a, b]) {
        assert.ok(!p.getMovementQueue().isMovementBlocked(), String(i));
        assert.ok(p.getForceMovement() == null);
        assert.ok(!Wheat.pushes.has(p));
      }
      tick(duration);
      assert.notEqual(a.getLocation().getX(), 2591);
    }
  });

  test(name + " continues through unrelated UI", () => {
    const p = start(wheat);
    p.getPacketSender().sendInterface(540);
    tick(duration);
    assert.ok(!p.getMovementQueue().isMovementBlocked());
    assert.equal(p.getLocation().getX(), wheat ? 2567 : 2591);
  });
}

function exitMaze(p) {
  Entry.portalOption({ player: p, object: { getLocation: () => new Location(2592, 4320) },
    definition: { getInteractions: () => ["Exit"] }, clickType: 1 });
}

test("world 510: busy begins on the step, the minimap stays hidden until exit tick ten", () => {
  const p = start(false), s = p.getPacketSender();
  assert.equal(s.getVarbit(12393), 0);
  tick(1);
  assert.equal(s.getVarbit(12393), 1);
  tick(10);
  assert.equal(s.getVarbit(6719), 0);
  tick(1);
  assert.equal(s.getVarbit(12393), 0);
  assert.equal(s.getVarbit(6719), 2);
  exitMaze(p);
  tick(1);
  assert.equal(s.getVarbit(12393), 1);
  tick(8);
  assert.equal(p.getLocation().getX(), 2591);
  assert.equal(s.getVarbit(6719), 2);
  tick(1);
  assert.ok(p.getLocation().equals(new Location(2426, 4445)));
  assert.equal(s.getVarbit(12393), 0);
  assert.equal(s.getVarbit(6719), 0);
});

test("wheat holds busy from tick one through the recorded fast, medium and slow slides", () => {
  for (const duration of [5, 7, 9]) {
    let first = true;
    const p = start(true, () => {
      if (first) { first = false; return duration === 5 ? 0 : 1; }
      return duration === 7 ? 0 : 1;
    });
    const s = p.getPacketSender();
    assert.equal(s.getVarbit(12393), 0);
    tick(1);
    assert.equal(s.getVarbit(12393), 1);
    tick(duration - 2);
    assert.equal(s.getVarbit(12393), 1);
    tick(1);
    assert.equal(s.getVarbit(12393), 0);
  }
});

test("direct and packed writes before and during a crossing keep their busy and minimap state", () => {
  for (const packed of [false, true]) for (const when of [0, 1, 12]) {
    const p = start(false), s = p.getPacketSender();
    tick(when);
    if (when === 1) assert.equal(s.getVarbit(12393), 1);
    if (when === 12) { exitMaze(p); tick(1); }
    s.sendSubInterface((161 << 16) | 1, 174, 1);
    const fade = s.getSubInterfaceAt((161 << 16) | 1);
    if (packed) {
      s.sendConfig(3077, s.getVarp(3077) | (1 << 16));
      s.sendConfig(1021, s.getVarp(1021) | (2 << 13));
    } else {
      s.sendVarbit(12393, 1);
      s.sendVarbit(6719, 2);
    }
    const writes = [s.getBusyWrites(), s.getMinimapStateWrites()];
    tick(12);
    assert.deepEqual([s.getBusyWrites(), s.getMinimapStateWrites()], writes);
    assert.equal(s.getVarbit(12393), 1);
    assert.equal(s.getVarbit(6719), 2);
    assert.equal(s.getSubInterfaceAt((161 << 16) | 1), fade);
    assert.ok(fade);
  }
});

test("exit yields to death, cancelled shutdown, force movement, obstacles and teleports", () => {
  for (const kind of ["death", "force", false, true, "ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO",
    ...Array.from({ length: 10 }, (_, i) => i)]) {
    const p = start(false);
    tick(12);
    exitMaze(p);
    assert.ok(p.getMovementQueue().isMovementBlocked());
    tick(typeof kind === "number" ? kind : 1);
    if (typeof kind === "number") PM.emitServerShutdown({ stopCalledOff: true });
    else if (kind === "death") { p.setHitpoints(0); p.appendDeath(); }
    else if (kind === "force") {
      const task = new core.ForceMovementTask(p, 4, new core.ForceMovement(p.getLocation(), new Location(1, 0), 0, 90, 1, -1));
      TaskManager.submit(task);
      tick(1);
      task.stop();
    } else if (typeof kind === "boolean") runner.run({ player: p }, [{ wait: 16 }], { busyVarbit: kind });
    else core.TeleportHandler.teleport(p, new Location(3200, 3200), core.TeleportType[kind], false);
    tick(10);
    assert.notEqual(p.getLocation().getX(), 2426, String(kind));
    if (typeof kind === "boolean") {
      assert.ok(p.getMovementQueue().isMovementBlocked());
      assert.equal(p.getPacketSender().getVarbit(12393), Number(kind));
    }
    tick(10);
    if (kind !== "death") assert.ok(!p.getMovementQueue().isMovementBlocked(), String(kind));
  }
});

for (const exit of [false, true]) {
  test((exit ? "exit" : "entry") + " yields to a force stopped before the landing tick", () => {
    for (const replace of [false, true]) {
      const p = start(false), sender = p.getPacketSender(), queue = p.getMovementQueue();
      if (exit) { tick(12); exitMaze(p); }
      tick(exit ? 9 : 11);
      const here = p.getLocation().clone();
      const force = new core.ForceMovementTask(p, 4, new core.ForceMovement(here, new Location(1, 0), 0, 90, 1, -1));
      TaskManager.submit(force);
      force.stop();
      if (replace) {
        queue.setBlockMovement(true);
        sender.sendVarbit(6719, 1);
      }
      const writes = sender.getMinimapStateWrites();
      tick(5);
      assert.ok(p.getLocation().equals(here));
      assert.equal(queue.isMovementBlocked(), replace);
      assert.equal(sender.getMinimapStateWrites(), writes);
      assert.equal(sender.getVarbit(12393), 0);
    }
  });
}
