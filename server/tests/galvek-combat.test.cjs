// Run after `yarn build`: node --test tests/galvek-combat.test.cjs
// Galvek's ordinary attacks (Dragon Slayer II, #8062, docs/galvek.md): before his own combat method he fell
// back to the definition's first attack type, melee in every phase. These drive the real method on a real
// summoned Galvek from the quest's own spawn, choosing styles by phase and reach.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const core = PluginManager.getCoreApi();
const { Location, Skill, World } = core;
let quest;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1631, 5735); // the ship's deck, for real walking
  // Real core, every hook a no-op: only the fight code is exercised.
  const noop = () => {};
  const api = new Proxy({ core, getPluginConfig: (_key, fallback) => fallback }, {
    get: (target, key) => (key in target ? target[key] : noop),
  });
  quest = require('../plugins/quests/quests/DragonSlayerII.Quest');
  quest(api);
});

function fight(t, { at = [1631, 5730] } = {}) {
  const shots = [];
  t.mock.method(core.Projectile.prototype, 'sendProjectile', function capture() { shots.push(this); });
  const player = new Player(null, new Location(at[0], at[1], 2));
  player.setRegistered(true);
  player.sendMessage = () => {};
  player.getPacketSender = () => new Proxy({}, { get: () => () => {} });
  player.getSkillManager().setMaxLevel(Skill.HITPOINTS, 99);
  player.setHitpoints(99);
  const area = quest._test.assaultLadder.createArea();
  player.setAttribute('dragon-slayer-ii:instance-area', area);
  quest._test.spawnGalvek(player);
  const galvek = player.getAttribute('dragon-slayer-ii:instance-boss');
  const animations = [];
  galvek.performAnimation = (animation) => animations.push(animation.getId?.() ?? animation.id);
  const queue = player.getCombat().getHitQueue();
  t.after(() => {
    queue.clear();
    player.setRegistered(false);
    const added = World.getAddNPCQueue();
    for (const npc of area.entities.filter((entity) => entity?.isNpc?.())) {
      for (let i = added.indexOf(npc); i >= 0; i = added.indexOf(npc)) added.splice(i, 1);
    }
    const removed = World.getRemoveNPCQueue();
    removed.splice(0, removed.length);
    area.destroy?.();
  });
  return { player, galvek, area, shots, animations };
}

const combat = () => quest._test.galvekCombat;
const method = () => new (combat().createMethod())();

test('the style tables follow the phase texts: fire melee/magic, air ranged/magic, water mostly ranged, earth dragonfire', () => {
  const { chooseStyle, STYLE } = combat();
  // Fire (phase I): melee and magic beside him, magic at range, dragonfire either way (Wiki infobox).
  assert.equal(chooseStyle(0, true, 0), STYLE.MELEE);
  assert.equal(chooseStyle(0, false, 0), STYLE.MAGIC);
  assert.equal(chooseStyle(0, false, 0.99), STYLE.DRAGONFIRE);
  // Air (phase II): ranged and magic at random; no melee at range.
  assert.equal(chooseStyle(1, false, 0), STYLE.RANGED);
  for (let roll = 0; roll < 1; roll += 0.05) assert.notEqual(chooseStyle(1, false, roll), STYLE.MELEE);
  // Water (phase III): ranged is the common pick at range.
  assert.equal(chooseStyle(2, false, 0.1), STYLE.RANGED);
  assert.equal(chooseStyle(2, false, 0.99), STYLE.DRAGONFIRE);
  // Earth (phase IV): dragonfire dominates.
  assert.equal(chooseStyle(3, true, 0.99), STYLE.DRAGONFIRE);
  assert.equal(chooseStyle(3, false, 0.99), STYLE.DRAGONFIRE);
});

test('beside him in the fire phase he slashes (galvek_grounded_slash) and sends no projectile', (t) => {
  const { player, galvek, shots, animations } = fight(t, { at: [1631, 5732] });
  t.mock.method(Math, 'random', () => 0);
  const m = method();
  m.start(galvek, player);
  assert.equal(m.style, combat().STYLE.MELEE);
  assert.deepEqual(animations, [7900], 'galvek_grounded_slash');
  assert.equal(shots.length, 0, 'melee sends nothing');
});

test('at range the last style is the dragonfire breath: galvek_grounded_breath and galvek_fire_proj', (t) => {
  const { player, galvek, shots, animations } = fight(t);
  const rolls = [0.99, 0.9]; // style, then not pink
  t.mock.method(Math, 'random', () => (rolls.length ? rolls.shift() : 0.5));
  const m = method();
  m.start(galvek, player);
  assert.equal(m.style, combat().STYLE.DRAGONFIRE);
  assert.deepEqual(animations, [7901], 'galvek_grounded_breath');
  assert.equal(shots.length, 1);
  assert.equal(shots[0].projectileId, combat().PROJECTILE);
});

test('a pink breath that burns turns the prayers off as it lands', (t) => {
  const { player, galvek } = fight(t);
  const rolls = [0.99, 0.1]; // dragonfire, and pink
  t.mock.method(Math, 'random', () => (rolls.length ? rolls.shift() : 0.5));
  const messages = [];
  player.sendMessage = (text) => messages.push(text);
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MAGIC);
  assert.equal(core.PrayerHandler.isActivated(player, core.PrayerHandler.PROTECT_FROM_MAGIC), true);
  const m = method();
  m.start(galvek, player);
  const [hit] = m.hits(galvek, player);
  assert.ok(hit.getTotalDamage() > 0, `the breath burns for ${hit.getTotalDamage()}`);
  m.handleAfterHitEffects(hit);
  assert.equal(core.PrayerHandler.isActivated(player, core.PrayerHandler.PROTECT_FROM_MAGIC), false, 'pink dragonfire extinguishes the prayers');
  assert.deepEqual(messages.filter((text) => text.includes('purple dragonfire')), [combat().PINK_MESSAGE]);
});

test('an orange breath leaves the prayers up', (t) => {
  const { player, galvek } = fight(t);
  const rolls = [0.99, 0.9]; // dragonfire, and orange
  t.mock.method(Math, 'random', () => (rolls.length ? rolls.shift() : 0.5));
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MAGIC);
  const m = method();
  m.start(galvek, player);
  const [hit] = m.hits(galvek, player);
  m.handleAfterHitEffects(hit);
  assert.equal(core.PrayerHandler.isActivated(player, core.PrayerHandler.PROTECT_FROM_MAGIC), true);
});

test('bound by the earth special, his next attack is dragonfire whatever the roll', (t) => {
  const { player, galvek, animations } = fight(t);
  t.mock.method(Math, 'random', () => 0); // at range in the fire phase this alone would cast magic
  galvek.setAttribute(combat().BIND_DRAGONFIRE_ATTRIBUTE, true);
  const m = method();
  m.start(galvek, player);
  assert.equal(m.style, combat().STYLE.DRAGONFIRE);
  assert.deepEqual(animations, [7901]);
  assert.equal(galvek.getAttribute(combat().BIND_DRAGONFIRE_ATTRIBUTE), false, 'the bind is consumed');
});
