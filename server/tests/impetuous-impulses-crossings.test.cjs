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
function start(wheat) {
  const tile = wheat ? new Location(2565, 4300) : new Location(2427, 4446);
  const player = new Player(null, tile.clone());
  player.setIndex(index++);
  player.setUsername("crossing" + index);
  player.setRegistered(true);
  player.getSession = () => ({ sendClientPacket: () => true, write() {}, isTileInScene: () => false, getChannel: () => null });
  player.saveLast = () => {};
  player.getSkillManager().setMaxLevel(core.Skill.HUNTER, 17, false);
  if (wheat) Wheat.pushThrough({ player, object: { getLocation: () => tile.transform(1, 0) }, random: () => 1 });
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
