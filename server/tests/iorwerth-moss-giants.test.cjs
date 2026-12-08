// The Iorwerth Dungeon moss giants: melee and a magic attack used only within melee range
// (Wiki: Moss Giant (Iorwerth Dungeon)). Run after `yarn build`: node --test tests/iorwerth-moss-giants.test.cjs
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
const core = PluginManager.getCoreApi();
let giants;

const MOSS_GIANT = 8736;
/** Open floor by the giants' spawns in the Iorwerth Dungeon. */
const AT = { x: 3250, y: 12462 };

before(async () => {
  await CachePipeline.initialize(process.cwd());
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  giants = require('../plugins/npcs/IorwerthMossGiants.plugin');
  giants.register(PluginManager.createApi('IorwerthMossGiants'));
});

function player(t) {
  const p = new Player(null);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write() {} }));
  t.mock.method(p, 'isRegistered', () => true);
  // Enough hitpoints that a hit's damage isn't capped by them.
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  p.setLocation(new core.Location(AT.x, AT.y, 0));
  return p;
}

/** A 2x2 giant whose south-west tile is (dx, dy) from the player. */
function fight(t, { dx = 0, dy = 1 } = {}) {
  const p = player(t);
  const npc = new NPC(MOSS_GIANT, new core.Location(AT.x + dx, AT.y + dy, 0));
  npc.getCombat().setTarget(p);
  return { p, npc };
}

/** One attack through the real Combat.executeAttack, its pick forced to the cast or the swing. */
function attack(t, npc, p, { magic, accurate = true } = {}) {
  t.mock.method(core.TaskManager, 'submit', () => {});
  const pick = t.mock.method(core.Misc, 'randomInclusive', () => (magic ? 0 : 1));
  const accuracy = t.mock.method(PendingHit.prototype, 'isAccurate', () => accurate);
  const method = CombatFactory.getMethod(npc);
  const types = [];
  const original = method.hits;
  method.hits = function (...args) {
    types.push(this.type());
    return original.apply(this, args);
  };
  npc.getCombat().executeAttack(method, p, true, npc.getCombat().generation ?? 0, false);
  delete method.hits;
  accuracy.mock.restore();
  pick.mock.restore();
  return { method, types };
}

test('the dump gives melee and magic, max hit 14 and a 6-tick attack; the engine alone resolves it to melee', () => {
  const definition = core.NpcDefinition.forId(MOSS_GIANT);
  assert.equal(definition.getAttackType(), core.CombatType.MELEE);
  assert.equal(definition.getMaxHit(), 14);
  assert.equal(definition.getAttackSpeed(), 6);
  assert.equal(definition.getAttackAnim(), 4658, 'giant_update_moss_attack');
});

test('away from melee reach it walks in: its reach is melee, and it never casts from range', (t) => {
  const idle = new NPC(MOSS_GIANT, new core.Location(AT.x, AT.y + 1, 0));
  const method = CombatFactory.getMethod(idle);
  assert.equal(method.attackDistance(idle), 1);
  assert.equal(method.type(), core.CombatType.MELEE);

  const { p, npc } = fight(t, { dy: 4 });
  const engaged = CombatFactory.getMethod(npc);
  assert.equal(engaged.attackDistance(npc), 1);
  assert.equal(core.CombatRange.canReach(npc, engaged, p), false, 'three tiles away is out of reach');
});

test('in melee reach a picked swing is the moss giant attack and rolls melee', (t) => {
  const { p, npc } = fight(t);
  const { types } = attack(t, npc, p, { magic: false });
  assert.equal(npc.getAnimation().getId(), 4658);
  assert.deepEqual(types, [core.CombatType.MELEE]);
});

test('in melee reach a picked cast plays giant_basic_spell and rolls magic, with no block from the player', (t) => {
  const { p, npc } = fight(t);
  const { method, types } = attack(t, npc, p, { magic: true });
  assert.equal(npc.getAnimation().getId(), giants._test.CAST_ANIMATION);
  assert.deepEqual(types, [core.CombatType.MAGIC]);
  assert.notEqual(p.getAnimation()?.getId(), p.getBlockAnim(), 'the player does not block a cast');
  assert.equal(method.type(), core.CombatType.MELEE, 'and the next attack starts as melee again');
});

test('a cast hits up to the Wiki max hit of 14', (t) => {
  const { p, npc } = fight(t);
  const method = CombatFactory.getMethod(npc);
  method.magic = true;
  t.mock.method(PendingHit.prototype, 'isAccurate', () => true);
  let max = 0;
  for (let i = 0; i < 400; i++) {
    const [hit] = method.hits(npc, p);
    assert.equal(hit.getCombatType(), core.CombatType.MAGIC);
    max = Math.max(max, hit.getTotalDamage());
  }
  method.magic = false;
  assert.ok(max > 10 && max <= 14, `max ${max}`);
});

test('it casts or swings at even odds', () => {
  let casts = 0;
  for (let i = 0; i < 400; i++) if (giants._test.picksMagic()) casts++;
  assert.ok(casts > 150 && casts < 250, `about half are casts (${casts}/400)`);
});
