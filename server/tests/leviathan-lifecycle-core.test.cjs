const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const H = require('./helpers/leviathan.cjs');
before(H.initialize);

function queueFixture(t) {
  const core = H.core;
  const target = core.NPC.create(12214, new core.Location(0, 0, 0));
  const attacker = new core.Player(null);
  target.setRegistered(true);
  attacker.setRegistered(true);
  target.setMaxHitpoints(1000);
  target.setHitpoints(200);
  attacker.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99);
  t.mock.method(attacker, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  const queue = target.getCombat().getHitQueue();
  const method = new (class extends core.CombatMethod { type() { return core.CombatType.RANGED; } })();
  const hit = (damage, config = {}) => new core.PendingHit(attacker, target, method, {
    damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
    bypassProtectionPrayer: true, ...config,
  });
  t.after(() => {
    queue.clear();
    target.setRegistered(false);
    attacker.setRegistered(false);
  });
  return { core, target, attacker, queue, hit };
}

test('due damage excludes future hits and counts resolved damage due now', t => {
  const { core, queue, hit } = queueFixture(t);
  const cycle = core.World.getProcessCycle();
  queue.addPendingHit(hit(200), cycle + 1);
  assert.equal(queue.getDueDamage(cycle), 0);
  queue.addPendingDamage([new core.HitDamage(200, core.HitMask.RED)]);
  assert.equal(queue.getDueDamage(cycle), 200);
  assert.equal(queue.getDueDamage(cycle + 1), 400);
});

test('due damage excludes dropped splats and later delayed splats', t => {
  const { core, queue, hit } = queueFixture(t);
  const cycle = core.World.getProcessCycle();
  const split = hit(100, { hitAmount: 2, hitDelays: [0, 2] });
  const parts = split.getHits();
  for (const part of parts) part.setAttackSplats(parts);
  parts[1].setDamage(100);
  split.updateTotalDamage();
  queue.addPendingHit(split, cycle);
  assert.equal(queue.getDueDamage(cycle), parts[0].getDamage(), 'only the first reveal is due');
  parts[0].dropAttack();
  assert.equal(queue.getDueDamage(cycle), 0, 'dropped damage is not eligible');
  const direct = new core.HitDamage(200, core.HitMask.RED);
  direct.setAttackSplats([direct]);
  queue.addPendingDamage([direct]);
  direct.dropAttack();
  assert.equal(queue.getDueDamage(cycle), 0);
});

test('due damage respects incoming and own-damage holds', t => {
  const { core, queue, hit, attacker } = queueFixture(t);
  const cycle = core.World.getProcessCycle();
  queue.addPendingHit(hit(200), cycle);
  queue.holdIncomingFor(2);
  assert.equal(queue.getDueDamage(cycle), 0);
  queue.releaseIncomingHold();
  assert.equal(queue.getDueDamage(cycle), 200);
  const incoming = new core.HitDamage(200, core.HitMask.RED).setSource(attacker);
  queue.addPendingDamage([incoming]);
  queue.holdIncomingFor(2);
  assert.equal(queue.getDueDamage(cycle), 0);
  queue.releaseIncomingHold();
  queue.holdIncomingFor(2, { ownDamage: true });
  assert.equal(queue.getDueDamage(cycle), 0);
});

test('due damage excludes ineligible attackers and player magic splashes', t => {
  const { core, queue, hit, attacker, target } = queueFixture(t);
  const cycle = core.World.getProcessCycle();
  attacker.setHitpoints(0);
  queue.addPendingHit(hit(200), cycle);
  assert.equal(queue.getDueDamage(cycle), 0);
  attacker.setHitpoints(99);
  target.setUntargetable(true);
  assert.equal(queue.getDueDamage(cycle), 0);
  target.setUntargetable(false);
  const magicMethod = new (class extends core.CombatMethod { type() { return core.CombatType.MAGIC; } })();
  const splash = new core.PendingHit(attacker, target, magicMethod, {
    damage: 0, rollAccuracy: false, experience: false, handleAfterHitEffects: false,
  });
  queue.clear();
  queue.addPendingHit(splash, cycle);
  assert.equal(queue.getDueDamage(cycle), 0);
});

test('animation alias handling and cache-priority bypass preserve positive and negative arbitration', t => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { Animation } = require('../dist/game/model/Animation');
  const { Priority } = require('../dist/game/model/Priority');
  const { pluginAliases } = require('../dist/game/cache/PluginAliases');
  const player = new Player(null);
  t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  const previous = new Map([['seq:leviathan-test:startup', 10278]]);
  pluginAliases.install(previous);
  t.after(() => pluginAliases.install(new Map()));
  player.performAnimation(new Animation(10280));
  const generation = player.getAnimationGeneration();
  player.performAnimation(10278);
  assert.equal(player.getAnimationGeneration(), generation, 'ordinary lower cache priority is rejected');
  assert.equal(player.getAnimation().getId(), 10280);
  player.performAnimation('leviathan-test:startup', true);
  assert.equal(player.getAnimation().getId(), 10278, 'string alias resolves and opts into cache bypass');
  assert.equal(player.getAnimation().getPriority(), Priority.LOW);
  const accepted = player.getAnimationGeneration();
  player.performAnimation(new Animation(10280, Priority.HIGH));
  assert.ok(player.getAnimationGeneration() > accepted);
  const high = player.getAnimationGeneration();
  player.performAnimation(new Animation(10278, Priority.LOW), true);
  assert.equal(player.getAnimationGeneration(), high, 'bypass never overrides explicit engine priority');
  assert.equal(player.getAnimation().getPriority(), Priority.HIGH);
  player.resetUpdating();
  player.performAnimation(10278);
  assert.equal(player.getAnimation().getId(), 10278, 'numeric aliases still resolve on a later tick');
});
