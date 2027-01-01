// An Abyssal demon's own teleport through the real engine: every plugin, the Catacombs map and World.process() ticks.
// Live, the fight goes on across it (rsprox 231/03023: see plugins/items/TeleportAnchoringScroll.plugin.js).
//
// Run after `yarn build`: node --test tests/abyssal-demon-jump-fight.test.cjs
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const anchoring = require("../plugins/items/TeleportAnchoringScroll.plugin");

const DEMON = 7241, BESIDE = [1675, 10062], SPAWN = [1675, 10061];
let core, serial = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...SPAWN);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fighter(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const name = `demonjump${++serial}`;
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute("bot-skip-persistence", true);
  p.setAutoRetaliate(false);
  p.getSession().setPlayer(p);
  assert.equal(core.World.getPlayers().add(p), true);
  for (const skill of Object.values({ h: core.Skill.HITPOINTS, a: core.Skill.ATTACK, d: core.Skill.DEFENCE, s: core.Skill.SLAYER })) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  p.setHitpoints(99);
  p.moveTo(new core.Location(...BESIDE, 0));
  p.setNeedsPlacement(false);
  t.after(() => {
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  });
  return p;
}

test("the fight goes on for both sides across the demon's own teleport", (t) => {
  // No teleport but the one this test starts.
  const getRandom = core.Misc.getRandom;
  let jump = false;
  t.mock.method(core.Misc, "getRandom", (max) => max === 5 ? (jump ? 0 : 1) : max === 2 ? 1 : getRandom.call(core.Misc, max));
  const p = fighter(t);
  const npc = PM.spawnNpc({ id: DEMON, x: SPAWN[0], y: SPAWN[1], z: 0, wanderRadius: 0 });
  t.after(() => PM.removeNpc(npc));
  const swings = { player: [], demon: [] }, moved = [];
  let tick = 0;
  const run = (count) => {
    for (let i = 0; i < count; i++, tick++) {
      const from = npc.getLocation().clone();
      core.World.process();
      p.setHitpoints(99);
      npc.setHitpoints(150);
      if (p.getCombat().ticksSinceSwing() === 0) swings.player.push(tick);
      if (npc.getCombat().ticksSinceSwing() === 0) swings.demon.push(tick);
      if (!npc.getLocation().equals(from)) moved.push(tick);
    }
  };
  run(1);
  p.getCombat().attack(npc);
  npc.getCombat().attack(p);
  run(9);
  assert.ok(swings.player.length >= 2 && swings.demon.length >= 2, "both fight before it");
  assert.deepEqual(moved, []);

  jump = true;
  anchoring._test.onHitResolved({ attacker: p, target: npc, hit: { isAccurate: () => true } });
  jump = false;
  run(16);

  assert.equal(moved[0], 11, "it jumped, two ticks after the hit");
  assert.ok(p.getCombat().getTarget() === npc, "the player still attacks it");
  assert.ok(npc.getCombat().getTarget() === p, "it still attacks the player");
  for (const [side, ticks] of Object.entries(swings)) {
    assert.ok(ticks.filter((at) => at > moved[0]).length >= 2, `the ${side} attacks after the jump (${ticks})`);
  }
});

test("only a telejump in a fight leaves the demon in reach on its tick", () => {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { CombatFactory } = core;
  const npc = new NPC(DEMON, new core.Location(...SPAWN, 0));
  npc.telejump(new core.Location(1676, 10062, 0));
  assert.equal(CombatFactory.beingPlaced(npc), true);
  npc.resetUpdating();
  npc.telejumpInFight(new core.Location(...SPAWN, 0));
  assert.deepEqual([npc.isTelejumping(), CombatFactory.beingPlaced(npc)], [true, false]);
  npc.resetUpdating();
  assert.equal(npc.isTelejumpingInFight(), false);
});
