// Run after `yarn build`: node --test tests/spell-effects-death.test.cjs
// Normal spellbook, "status and death edge cases": a Tele Block, freeze or curse never outlives its target,
// and a dead caster cannot resolve a utility cast still in the air. Real Players, the real curse cast and
// hit queue, and the real PlayerDeathTask (respawn four ticks after the death animation).
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { GameConstants } = require("../dist/game/GameConstants");

const core = PluginManager.getCoreApi();
const WEAKEN_DRAIN = 5; // Weaken lowers Strength by 5% (100 -> 95).

before(async () => {
  await CachePipeline.initialize(process.cwd());
  require("../plugins/combat/StandardCurses.plugin").register(PluginManager.createApi("SpellEffectsDeathTest"));
  PluginManager.createApi("SpellEffectsDeathAccuracy").onCombatHitRoll((event) => {
    if (event.attacker.getAttribute?.("spell-effects-death:accurate")) event.forceAccurate = true;
  });
});

/** A registered player with 100 Attack, Strength and Defence, a fake session and a message log. */
function player(t, name) {
  const p = new Player(null);
  p.setUsername(name);
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true, write() {} }));
  t.mock.method(p, "isRegistered", () => true);
  p.messages = [];
  t.mock.method(p, "sendMessage", (text) => p.messages.push(text));
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE]) {
    p.getSkillManager().setMaxLevel(skill, 100);
    p.getSkillManager().setCurrentLevel(skill, 100, false);
  }
  return p;
}

/** Weaken cast by a 99 Magic caster with the runes, as MagicCombatMethod starts it; `hit` is the hit it sends. */
function weaken(t, target) {
  const caster = player(t, "caster");
  const spell = core.CombatSpells.WEAKEN;
  const method = new core.MagicCombatMethod();
  caster.getSkillManager().setMaxLevel(core.Skill.MAGIC, 99).setCurrentLevels(core.Skill.MAGIC, 99, false);
  caster.setAttribute("spell-effects-death:accurate", true);
  for (const rune of spell.itemsRequired(caster)) caster.getInventory().add(new core.Item(rune.getId(), rune.getAmount() * 10));
  caster.getCombat().setTarget(target);
  caster.getCombat().setCastSpell(spell);
  assert.equal(method.canAttack(caster, target), true);
  method.start(caster, target);
  return { caster, method, hit: method.hits(caster, target)[0] };
}

function quietDeaths(t) {
  t.mock.method(core.Sounds, "sendSound", () => {});
  t.mock.method(PluginManager, "emitShouldDropItemsOnDeath", () => false);
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "requestSave", () => {});
}

/** The death animation, then the respawn four ticks on (PlayerDeath.ts). */
function dieAndRespawn(p) {
  const task = new PlayerDeathTask(p);
  for (let tick = 0; tick < 5; tick++) task.execute();
}

test("a target's death ends the Tele Block, freeze and curse drain on them: none is left at the respawn", (t) => {
  quietDeaths(t);
  const target = player(t, "target");
  const strength = () => target.getSkillManager().getCurrentLevel(core.Skill.STRENGTH);
  const cast = weaken(t, target);
  cast.method.handleAfterHitEffects(cast.hit);
  assert.equal(strength(), 100 - WEAKEN_DRAIN, "the curse landed");
  target.getCombat().getTeleblockTimer().start(300);
  core.CombatFactory.freeze(target, 20, null, cast.caster);
  assert.equal(target.getTimers().has(core.TimerKey.FREEZE), true, "frozen");

  dieAndRespawn(target);

  assert.equal(target.getCombat().getTeleblockTimer().finished(), true, "no Tele Block after the respawn");
  assert.equal(target.getTimers().has(core.TimerKey.FREEZE), false, "no freeze");
  assert.equal(target.getTimers().has(core.TimerKey.FREEZE_IMMUNITY), false, "and no freeze immunity either");
  assert.equal(strength(), 100, "the drained Strength is restored");
});

test("a curse still in the air when its player caster dies never lands, not even after the caster respawns", (t) => {
  quietDeaths(t);
  const target = player(t, "target");
  const queue = target.getCombat().getHitQueue();
  const cast = weaken(t, target);
  queue.addPendingHit(cast.hit, 50);
  assert.equal(queue.hasPendingWork(), true, "the curse is on its way");

  // The caster dies before it lands. appendDeath runs at 0 hp and drops their hits still in the air:
  // the respawned caster is the same object, at full hitpoints, when the hit would have come due.
  cast.caster.setHitpoints(0);
  assert.equal(queue.hasPendingWork(), false, "the dead caster's curse is gone at once");
  dieAndRespawn(cast.caster);
  assert.ok(cast.caster.getHitpoints() > 0, "the caster has respawned");

  queue.process(50);
  queue.process(51);
  assert.equal(target.getSkillManager().getCurrentLevel(core.Skill.STRENGTH), 100, "the curse never lands");
});
