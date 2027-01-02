// An Abyssal demon's own teleport through the real engine: every plugin, the Catacombs map and World.process() ticks.
// Live, the demon fights on across it and the player stops (see plugins/items/TeleportAnchoringScroll.plugin.js).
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

function fighter(t, autoRetaliate) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  const name = `demonjump${++serial}`;
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute("bot-skip-persistence", true);
  p.setAutoRetaliate(autoRetaliate);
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

/** Fights a demon through one teleport of its own: the tick it moved on, and both sides' swings from then on. */
function fightThroughJump(t, autoRetaliate) {
  // No teleport but the one this test starts.
  const getRandom = core.Misc.getRandom;
  let jump = false;
  t.mock.method(core.Misc, "getRandom", (max) => max === 5 ? (jump ? 0 : 1) : max === 2 ? 1 : getRandom.call(core.Misc, max));
  const p = fighter(t, autoRetaliate);
  const npc = PM.spawnNpc({ id: DEMON, x: SPAWN[0], y: SPAWN[1], z: 0, wanderRadius: 0 });
  t.after(() => PM.removeNpc(npc));
  const swings = { player: [], demon: [] }, moved = [];
  let targetAfterJump;
  let tick = 0;
  const run = (count) => {
    for (let i = 0; i < count; i++, tick++) {
      const from = npc.getLocation().clone();
      core.World.process();
      p.setHitpoints(99);
      npc.setHitpoints(150);
      if (p.getCombat().ticksSinceSwing() === 0) swings.player.push(tick);
      if (npc.getCombat().ticksSinceSwing() === 0) swings.demon.push(tick);
      if (!npc.getLocation().equals(from)) {
        if (!moved.length) targetAfterJump = p.getCombat().getTarget();
        moved.push(tick);
      }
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
  assert.ok(npc.getCombat().getTarget() === p, "it still attacks the player");
  const since = (ticks) => ticks.filter((at) => at >= moved[0]);
  const demon = since(swings.demon), player = since(swings.player);
  assert.ok(demon.length >= 3, `the demon attacks on after the jump (${swings.demon})`);
  return { p, npc, demon, player, targetAfterJump };
}

test("the demon fights on across its own teleport; the player stops until they click it", (t) => {
  const { p, npc, player, targetAfterJump } = fightThroughJump(t, false);
  assert.ok(targetAfterJump === null, "the jump drops the player's target");
  assert.ok(p.getCombat().getTarget() === null, "and nothing picks it up again");
  assert.deepEqual(player, []);

  p.getCombat().attack(npc);
  for (let i = 0; i < 6; i++) core.World.process();
  assert.ok(p.getCombat().getTarget() === npc, "a click resumes the fight");
});

test("with Auto Retaliate on, the demon's next hit brings the player back into the fight", (t) => {
  const { p, npc, demon, player } = fightThroughJump(t, true);
  assert.ok(p.getCombat().getTarget() === npc, "the player attacks it again");
  assert.ok(player.length >= 2, `the player attacks after the jump (${player})`);
  assert.ok(player[0] >= demon[0], `not before the demon's next attack (player ${player}, demon ${demon})`);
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
