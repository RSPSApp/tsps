// Magical melee (Wiki): the attack rolls against Magic defence and Protect from Melee blocks it; and the Moss Guardian's
// second try. Real NPCs, a real Player, Combat.executeAttack and the hit queue; only the accuracy rolls are chosen.
// Run after `yarn build`: node --test tests/magical-melee.test.cjs
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { NPC } = require('../dist/game/entity/impl/npc/NPC');
const { CombatFactory } = require('../dist/game/content/combat/CombatFactory');
const { AccuracyFormulasDpsCalc } = require('../dist/game/content/combat/formula/AccuracyFormulasDpsCalc');
const { PrayerHandler } = require('../dist/game/content/PrayerHandler');
const core = PluginManager.getCoreApi();
const { CombatType, NpcIdentifiers: N, NpcDefinition } = core;
const AT = { x: 3250, y: 12462 };

before(async () => {
  await CachePipeline.initialize(process.cwd());
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(AT.x, AT.y);
  for (const name of ['MagicalMelee', 'MossGuardian']) {
    try { require(`../plugins/npcs/${name}.plugin`).register(PluginManager.createApi(name)); }
    catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  }
});

/**
 * One attack by the NPC on a real player, landed. `lands(defenceType)` says which accuracy rolls succeed; every roll made is
 * listed in `rolls` as the defence it was made against. The damage roll is always the NPC's maximum.
 */
function attack(t, id, lands, prayer) {
  const p = new Player(null);
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write() {} }));
  t.mock.method(p, 'isRegistered', () => true);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) {
    p.getSkillManager().setMaxLevel(skill, 99);
    p.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  p.setLocation(new core.Location(AT.x, AT.y, 0));
  if (prayer !== undefined) p.setPrayerActive(prayer, true);
  const npc = new NPC(id, new core.Location(AT.x, AT.y + 1, 0));
  t.mock.method(npc, 'isRegistered', () => true);
  npc.getCombat().setTarget(p);
  const played = [];
  t.mock.method(npc, 'performAnimation', (animation) => played.push(animation.getId()));
  const graphics = [];
  t.mock.method(p, 'performGraphic', (graphic) => graphics.push([graphic.getId(), graphic.getHeight()]));
  const rolls = [];
  const accuracy = t.mock.method(AccuracyFormulasDpsCalc, 'rollAccuracy', (attacker, target, style, defence) => {
    assert.equal(style, CombatType.MELEE, "the monster's own melee accuracy");
    rolls.push(defence ?? style);
    return lands(defence ?? style);
  });
  const random = t.mock.method(core.Misc, 'randomInclusive', (min, max) => max);
  const method = CombatFactory.getMethod(npc);
  npc.getCombat().executeAttack(method, p, true, npc.getCombat().generation ?? 0, false);
  for (let cycle = 1; cycle <= 4; cycle++) p.getCombat().getHitQueue().process(cycle);
  accuracy.mock.restore();
  random.mock.restore();
  return { rolls, damage: 99 - p.getHitpoints(), max: npc.getCurrentDefinition().getMaxHit(), played, graphics, npc, type: method.type() };
}

test('every listed monster rolls its own melee against Magic defence, with its ordinary animation and max hit', (t) => {
  const { MAGICAL_MELEE } = require('../plugins/npcs/MagicalMelee.plugin')._test;
  assert.equal(new Set(MAGICAL_MELEE).size, MAGICAL_MELEE.length);
  for (const key of MAGICAL_MELEE) {
    const id = N[key];
    assert.ok(Number.isInteger(id), key);
    assert.match(NpcDefinition.forId(id).getName(), /banshee|icefiend|pyrefiend|pyrelord|bloodveld|jelly|abomination/i, key);
    const { rolls, damage, max, played, npc } = attack(t, id, () => true);
    assert.deepEqual(rolls, [CombatType.MAGIC], key);
    assert.equal(damage, max, `${key}'s max hit`);
    assert.deepEqual(played, [npc.getAttackAnim()], key);
  }
});

test('Protect from Melee blocks magical melee, and Protect from Magic does not', (t) => {
  for (const id of [N.BLOODVELD, N.JELLY, N.BANSHEE, N.ICEFIEND, N.PYREFIEND, N.MUTATED_BLOODVELD, N.INSATIABLE_BLOODVELD]) {
    assert.equal(attack(t, id, () => true, PrayerHandler.PROTECT_FROM_MELEE).damage, 0, `${id}`);
    const { damage, max } = attack(t, id, () => true, PrayerHandler.PROTECT_FROM_MAGIC);
    assert.equal(damage, max, `${id}`);
  }
});

test('dust devils and choke devils roll their melee against Ranged defence, and only Protect from Melee blocks it', (t) => {
  for (const key of ['DUST_DEVIL', 'DUST_DEVIL_2', 'DUST_DEVIL_3', 'CHOKE_DEVIL', 'BLOODTHIRSTY_CHOKE_DEVIL']) {
    const id = N[key];
    assert.match(NpcDefinition.forId(id).getName(), /^(dust|(bloodthirsty )?choke) devil$/i, key);
    const { rolls, damage, max, played, npc, type } = attack(t, id, () => true);
    assert.deepEqual(rolls, [CombatType.RANGED], key);
    assert.equal(type, CombatType.MELEE, key);
    assert.ok(max > 0, `${key} has a max hit`);
    assert.equal(damage, max, `${key}'s max hit`);
    assert.deepEqual(played, [npc.getAttackAnim()], key);
    assert.equal(attack(t, id, () => true, PrayerHandler.PROTECT_FROM_MELEE).damage, 0, key);
    assert.equal(attack(t, id, () => true, PrayerHandler.PROTECT_FROM_MISSILES).damage, max, key);
  }
});

test('the ones that share a name but not the attack keep their own', (t) => {
  // The castle guard called Jelly, the Dreadnoth's jelly and an ordinary monster.
  for (const id of [N.JELLY_7, N.JELLY_13, N.HELLHOUND]) assert.notEqual(attack(t, id, () => true).rolls[0], CombatType.MAGIC, `${id}`);
  const { MAGICAL_MELEE } = require('../plugins/npcs/MagicalMelee.plugin')._test;
  for (const key of ['ACIDIC_BLOODVELD', 'FLAMING_PYRELORD_2', 'VITREOUS_WARPED_JELLY_2', 'REVENANT_PYREFIEND', 'ICEFIEND_3']) {
    assert.ok(Number.isInteger(N[key]), key);
    assert.ok(!MAGICAL_MELEE.includes(key), key);
  }
});

const GUARDIANS = ['MOSS_GUARDIAN', 'MOSS_GUARDIAN_2', 'MOSS_GUARDIAN_HARD_'];

test('the Moss Guardian tries melee first, then against Magic defence when that misses', (t) => {
  for (const key of GUARDIANS) {
    const melee = attack(t, N[key], () => true);
    assert.deepEqual(melee.rolls, [CombatType.MELEE], key);
    assert.equal(melee.damage, melee.max, key);

    const magic = attack(t, N[key], (defence) => defence === CombatType.MAGIC);
    assert.deepEqual(magic.rolls, [CombatType.MELEE, CombatType.MAGIC], key);
    assert.equal(magic.damage, magic.max, key);

    const missed = attack(t, N[key], () => false);
    assert.deepEqual(missed.rolls, [CombatType.MELEE, CombatType.MAGIC], key);
    assert.equal(missed.damage, 0, key);
    // Every recorded attack puts the impact on the player, hit or miss.
    for (const result of [melee, magic, missed]) assert.deepEqual(result.graphics.filter(([id]) => id === 339), [[339, 92]], key);
  }
});

test("Protect from Melee stops the Moss Guardian's melee but not its second try, and Protect from Magic neither", (t) => {
  const fallback = (defence) => defence === CombatType.MAGIC;
  assert.equal(attack(t, N.MOSS_GUARDIAN, () => true, PrayerHandler.PROTECT_FROM_MELEE).damage, 0);
  assert.equal(attack(t, N.MOSS_GUARDIAN, fallback, PrayerHandler.PROTECT_FROM_MELEE).damage, 14);
  assert.equal(attack(t, N.MOSS_GUARDIAN, () => true, PrayerHandler.PROTECT_FROM_MAGIC).damage, 14);
  assert.equal(attack(t, N.MOSS_GUARDIAN, fallback, PrayerHandler.PROTECT_FROM_MAGIC).damage, 14);
});
