// A melee hit on a player in a content-held full stall (an agility obstacle, holdFullStall) keeps
// the player's pose: the block would replace the jump mid-run, as a nearby troll's swing did to the
// Ice Troll Caves bridge jump (agility_pyramid_gap_jump 3067; PR #6369 review). The hit itself is
// still queued and held for the stall. (Where the landing places the player, as at this bridge, the
// held hit is then dropped by CombatFactory.executeHit's beingPlaced guard: a known limitation.)
// Run after `yarn build`: node --test tests/combat-block-held-stall.test.cjs
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { NPC } = require('../dist/game/entity/impl/npc/NPC');
const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
const { PendingHit } = require('../dist/game/content/combat/hit/PendingHit');
const { Animation } = require('../dist/game/model/Animation');
const core = PluginManager.getCoreApi();

/** fris_trollm_lowxp, an Ice Troll Caves troll with the engine's plain melee. */
const TROLL = 5824;
const JUMP = 3067;
const AT = { x: 2385, y: 10264 };

before(async () => {
  await CachePipeline.initialize(process.cwd());
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
});

function setup(t) {
  const p = new Player(null);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write() {} }));
  t.mock.method(p, 'isRegistered', () => true);
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  p.setLocation(new core.Location(AT.x, AT.y, 1));
  const npc = new NPC(TROLL, new core.Location(AT.x, AT.y + 1, 1));
  npc.getCombat().setTarget(p);
  return { p, npc };
}

/** One swing through the real Combat.executeAttack; returns the hits it queued on the player. */
function swing(t, npc, p) {
  t.mock.method(core.TaskManager, 'submit', () => {});
  t.mock.method(PendingHit.prototype, 'isAccurate', () => true);
  const queued = [];
  t.mock.method(CombatFactory, 'addPendingHit', (hit) => { queued.push(hit); });
  const method = CombatFactory.getMethod(npc);
  assert.equal(method.type(), core.CombatType.MELEE, 'the troll swings melee');
  npc.getCombat().executeAttack(method, p, true, npc.getCombat().generation ?? 0, false);
  return queued;
}

test('a melee swing on a player in a held stall keeps the jump pose and still queues the hit', (t) => {
  const { p, npc } = setup(t);
  p.getCombat().holdFullStall(true);
  p.performAnimation(new Animation(JUMP));
  const queued = swing(t, npc, p);
  assert.equal(p.getAnimation()?.getId(), JUMP, 'the block does not replace agility_pyramid_gap_jump');
  assert.equal(queued.length, 1, 'the hit is queued');
  assert.equal(queued[0].getTarget(), p);
  assert.equal(p.getCombat().getIncomingHitCycle(), Number.MAX_SAFE_INTEGER, 'and it waits for the stall to end');
});

test('without a held stall the same swing still plays the block', (t) => {
  const { p, npc } = setup(t);
  const queued = swing(t, npc, p);
  assert.equal(p.getAnimation()?.getId(), p.getBlockAnim(), 'the player blocks');
  assert.equal(queued.length, 1);
});
