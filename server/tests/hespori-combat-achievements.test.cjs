// Run after `yarn build`: node --test tests/hespori-combat-achievements.test.cjs
// Hesporisn't, Weed Whacker and Plant-Based Diet (docs/combat-achievements.md): real Hesporis fought in
// their cave with every plugin loaded, real weapons, special attacks, bolts, prayers and thralls. Only
// the damage dice are fixed. Rules: the OSRS Wiki pages of the three tasks.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');

const CAVE = [1246, 10085];
const KNIFE_RAPID = 1;
const BOOK_OF_THE_DEAD = 25818;
const GREATER_GHOST_RUNES = [565, 554, 564];
let core, api, Patches, Hespori, ArceuusSpells, patch;
const thrownAt = new WeakSet();

before(async () => {
  ({ core, api } = await World.start([CAVE]));
  api.onPlayerDealtDamage(({ target }) => thrownAt.add(target));
  const Data = require('../plugins/skills/farming/Data.Farming');
  Patches = require('../plugins/skills/farming/Patches.Farming');
  Hespori = require('../plugins/skills/farming/Hespori.Farming');
  ({ ArceuusSpells } = require('../dist/game/content/combat/magic/ArceuusSpells'));
  patch = Data.CACHE.patches.find((entry) => entry.type === 'HESPORI');
});
after(() => World.stop());

const prayer = (player) => player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
const own = (player, id) => World.npcs((npc) => npc.getOwner?.() === player && npc.getId() === id);
const flowers = (player) => own(player, core.NpcIdentifiers.FLOWER).filter((npc) => npc.getHitpoints() > 0);

/** Harvests a grown Hespori, which starts the fight. */
function fight(player) {
  Object.assign(Patches.stateFor(player, patch), { crop: 'HESPORI', status: 'grown', stage: 3, nextAt: Number.MAX_SAFE_INTEGER, hesporiLoot: undefined });
  Patches.farmFor(player).deathbank = [];
  Hespori.harvestHespori(player, patch);
  assert.ok(World.until(() => flowers(player).length === 4, 10), 'the fight began');
  return own(player, core.NpcIdentifiers.HESPORI)[0];
}

/** Knives on rapid: one at each flower, `pause` ticks between a flower's death and the next throw. */
function killFlowers(player, pause = 0) {
  World.wear(player, 'DRAGON_KNIFE');
  player.setFightType(player.getWeapon().fightType[KNIFE_RAPID]);
  for (let left = flowers(player).length; left > 0; left--) {
    const next = flowers(player).find((flower) => !thrownAt.has(flower));
    player.getCombat().attack(next);
    assert.ok(World.until(() => (pause ? next.getHitpoints() <= 0 : thrownAt.has(next)), 40), 'a knife at each flower');
    World.tick(pause);
  }
  assert.ok(World.until(() => flowers(player).length === 0, 10), 'the flowers are dead');
}

/** Through its three sets of flowers: from here on nothing shields it. */
function lastStand(player) {
  const boss = fight(player);
  killFlowers(player);
  for (const hitpoints of [190, 90]) {
    boss.setHitpoints(hitpoints);
    player.getCombat().attack(boss);
    assert.ok(World.until(() => flowers(player).length === 4, 60), 'new flowers');
    killFlowers(player);
  }
  player.getCombat().reset();
  World.tick(8);
  player.setHitpoints(99);
  return boss;
}

/** Attacks until it falls, and on to the kill count. */
function kill(player, boss) {
  player.getCombat().attack(boss);
  assert.ok(World.until(() => player.messages.some((line) => /Hespori kill count/.test(line)), 60), 'a counted kill');
  return player.completed;
}

/** One kill with a weapon: its splats, the Hespori's hitpoints when it's swung, and whether it's the special. */
async function finishWith(t, { weapon, hitpoints, damages, special = false, setUp = () => {} }) {
  const player = World.player(t, CAVE);
  const boss = lastStand(player);
  World.wear(player, ...weapon);
  await setUp(player, boss);
  boss.setHitpoints(hitpoints);
  World.fixDice(player, boss, damages);
  if (special) World.armSpecial(player);
  return kill(player, boss);
}

test("Hesporisn't: a special attack's last hit kills it", async (t) => {
  const last = await finishWith(t, { weapon: ['DRAGON_DAGGER'], hitpoints: 12, damages: [5, 20], special: true });
  assert.ok(last.includes("Hesporisn't"), 'the second stab');
  const slices = await finishWith(t, { weapon: ['DRAGON_CLAWS'], hitpoints: 12, damages: [3, 3, 3, 20], special: true });
  assert.ok(slices.includes("Hesporisn't"), "the claws' fourth splat, which lands a tick after the first two");
});

test("Hesporisn't: an earlier hit of the special killing it doesn't count, nor an ordinary attack", async (t) => {
  const first = await finishWith(t, { weapon: ['DRAGON_DAGGER'], hitpoints: 12, damages: [12, 20], special: true });
  assert.ok(!first.includes("Hesporisn't"), 'the first stab');
  const third = await finishWith(t, { weapon: ['DRAGON_CLAWS'], hitpoints: 9, damages: [3, 3, 3, 20], special: true });
  assert.ok(!third.includes("Hesporisn't"), "the claws' third splat");
  const plain = await finishWith(t, { weapon: ['DRAGON_DAGGER'], hitpoints: 5, damages: [20] });
  assert.ok(!plain.includes("Hesporisn't"), 'no special');
});

test("Hesporisn't: the Ancient Warriors' weapons don't count; a bolt's enchantment does", async (t) => {
  const vesta = await finishWith(t, { weapon: ['VESTAS_LONGSWORD'], hitpoints: 5, damages: [20], special: true });
  assert.ok(!vesta.includes("Hesporisn't"), "Vesta's longsword");
  const bolts = { weapon: ['ARMADYL_CROSSBOW', 'DIAMOND_BOLTS_E_'], hitpoints: 5, damages: [20] };
  const enchanted = await finishWith(t, { ...bolts, setUp: (player) => player.setAttribute('enchanted-bolts:force-proc', true) });
  assert.ok(enchanted.includes("Hesporisn't"), 'the shot whose effect went off');
  const { random } = Math;
  t.after(() => { Math.random = random; });
  const ordinary = await finishWith(t, { ...bolts, setUp: () => { Math.random = () => 0.99; } });
  Math.random = random;
  assert.ok(!ordinary.includes("Hesporisn't"), 'a shot without it');
});

test("Hesporisn't: an armed special that isn't performed doesn't count", async (t) => {
  const armed = { hitpoints: 5, damages: [20], special: true };
  const spell = await finishWith(t, { ...armed, weapon: ['DRAGON_DAGGER'], setUp: (player) => World.castNext(player, 'WIND_STRIKE') });
  assert.ok(!spell.includes("Hesporisn't"), 'a spell cast by hand');
  const refused = await finishWith(t, { ...armed, weapon: ['SCORCHING_BOW', 'DRAGON_ARROW'] });
  assert.ok(!refused.includes("Hesporisn't"), 'the scorching bow only binds demons, so it shoots an ordinary arrow');
});

test("Hesporisn't: the Arkan blade's last hit is the burn, not the blow", async (t) => {
  const blow = await finishWith(t, { weapon: ['ARKAN_BLADE'], hitpoints: 5, damages: [20], special: true });
  assert.ok(!blow.includes("Hesporisn't"), 'the blow');
  const player = World.player(t, CAVE);
  const boss = lastStand(player);
  World.wear(player, 'ARKAN_BLADE');
  boss.setHitpoints(21);
  World.fixDice(player, boss, [20]);
  World.armSpecial(player);
  player.getCombat().attack(boss);
  assert.ok(World.until(() => boss.getHitpoints() === 1, 20), 'the blow leaves it one hitpoint');
  player.getCombat().reset();
  assert.ok(World.until(() => player.messages.some((line) => /Hespori kill count/.test(line)), 30), 'the burn kills it');
  assert.ok(player.completed.includes("Hesporisn't"));
});

test('Weed Whacker: the four flowers of a set dead within five seconds of the first', (t) => {
  const quick = World.player(t, CAVE);
  fight(quick);
  killFlowers(quick);
  assert.deepEqual(quick.completed, ['Weed Whacker'], 'as the fourth dies, knives on rapid');
  const slow = World.player(t, CAVE);
  fight(slow);
  killFlowers(slow, 2);
  World.tick(5);
  assert.deepEqual(slow.completed, []);
});

test('Weed Whacker: each new set of flowers is another chance', (t) => {
  const player = World.player(t, CAVE);
  const boss = fight(player);
  killFlowers(player, 2);
  assert.deepEqual(player.completed, []);
  boss.setHitpoints(190);
  player.getCombat().attack(boss);
  assert.ok(World.until(() => flowers(player).length === 4, 60), 'the second set');
  killFlowers(player);
  assert.deepEqual(player.completed, ['Weed Whacker']);
});

const ORDINARY = { weapon: ['DRAGON_DAGGER'], hitpoints: 5, damages: [20] };

test('Plant-Based Diet: a kill without losing a prayer point; what a thrall costs is no loss', async (t) => {
  assert.ok((await finishWith(t, ORDINARY)).includes('Plant-Based Diet'), 'no prayer used');
  let left = null;
  const raised = await finishWith(t, { ...ORDINARY, setUp: (player) => {
    for (const rune of GREATER_GHOST_RUNES) player.getInventory().adds(rune, 100);
    player.getInventory().adds(BOOK_OF_THE_DEAD, 1);
    player.setSpellbook(core.MagicSpellbook.ARCEUUS);
    ArceuusSpells.handleSpell(player, 'Resurrect greater ghost');
    World.tick(6);
    left = prayer(player);
  } });
  assert.equal(left, 93, 'the greater thrall cost six points');
  assert.ok(raised.includes('Plant-Based Diet'));
});

test('Plant-Based Diet: a point drained by a prayer loses it, also when a potion gives it back at once', async (t) => {
  const drain = (player) => {
    core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MAGIC);
    assert.ok(World.until(() => prayer(player) < 99, 60), 'a point drained');
    core.PrayerHandler.deactivatePrayers(player, false);
  };
  assert.ok(!(await finishWith(t, { ...ORDINARY, setUp: drain })).includes('Plant-Based Diet'));
  const restored = await finishWith(t, { ...ORDINARY, setUp: async (player) => {
    const potion = core.ItemIdentifiers.PRAYER_POTION_4_;
    player.getInventory().adds(potion, 1);
    drain(player);
    // Clicked before their next turn, at whose start it is drunk.
    await World.clickItem(player, potion, 'Drink');
    World.tick();
    assert.equal(prayer(player), 99, 'restored on the next turn');
  } });
  assert.ok(!restored.includes('Plant-Based Diet'));
});

test('Plant-Based Diet: a point drained after its last hitpoint is no loss', (t) => {
  const player = World.player(t, CAVE);
  const boss = lastStand(player);
  World.wear(player, 'DRAGON_DAGGER');
  let swung = false;
  api.onPlayerDealtDamage(({ player: it }) => { swung ||= it === player; });
  World.fixDice(player, boss, [0]);
  player.getCombat().attack(boss);
  assert.ok(World.until(() => swung, 20));
  boss.setHitpoints(5);
  World.fixDice(player, boss, [20]);
  // The next swing is four ticks after the last. These two prayers, on from the tick before it, take
  // their first point on the tick after it, when it lands.
  World.tick(2);
  for (const name of ['PIETY', 'PROTECT_FROM_MAGIC']) core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler[name]);
  let lost = null;
  api.onCustomEvent('skills:current-level-changed', ({ player: it, skill }) => {
    if (it === player && skill === core.Skill.PRAYER) lost ??= boss.getHitpoints();
  });
  assert.ok(kill(player, boss).includes('Plant-Based Diet'));
  assert.equal(lost, 0, 'a point drained once it had no hitpoints left');
});

test('a new fight starts Plant-Based Diet over', (t) => {
  const player = World.player(t, CAVE);
  fight(player);
  core.PrayerHandler.activatePrayerPrayerId(player, core.PrayerHandler.PROTECT_FROM_MAGIC);
  assert.ok(World.until(() => prayer(player) < 99, 60));
  core.PrayerHandler.deactivatePrayers(player, false);
  Hespori.hesporiLogout({ player });
  World.tick(2);
  const boss = lastStand(player);
  World.wear(player, 'DRAGON_DAGGER');
  boss.setHitpoints(5);
  World.fixDice(player, boss, [20]);
  assert.ok(kill(player, boss).includes('Plant-Based Diet'));
});

const experienceOf = (player) => Object.values(core.Skill).filter((skill) => typeof skill?.getIndex === 'function').reduce((sum, skill) => sum + player.getSkillManager().getExperience(skill), 0);

/** One attack of a weapon on an awake flower of the farming Hespori: the splats that landed, what the flower has left and the experience. */
function attackFlower(t, { weapon, damages, special }) {
  const player = World.player(t, CAVE);
  fight(player);
  const flower = flowers(player)[0];
  World.wear(player, ...weapon);
  const dice = [...damages];
  t.mock.method(core.CombatFactory, 'getHitDamage', () => new core.HitDamage(dice.shift() ?? 0, core.HitMask.RED));
  if (special) World.armSpecial(player);
  const landed = [];
  const execute = core.CombatFactory.executeHit;
  t.mock.method(core.CombatFactory, 'executeHit', function (hit) { if (hit.getTarget() === flower) landed.push(hit.getHits().map((splat) => splat.getDamage())); return execute.apply(this, arguments); });
  const before = experienceOf(player);
  player.getCombat().attack(flower);
  assert.ok(World.until(() => flower.getHitpoints() <= 0, 40), 'the flower died');
  World.tick(3);
  const result = { landed, left: flower.getHitpoints(), experience: experienceOf(player) - before };
  return result;
}

test('an ordinary flower takes the attack once, whatever the number of splats or a miss, and the experience is that of one splat', (t) => {
  const single = attackFlower(t, { weapon: ['DRAGON_DAGGER'], damages: [5] });
  assert.deepEqual(single.landed, [[10]]);
  const missed = attackFlower(t, { weapon: ['DRAGON_DAGGER'], damages: [0] });
  assert.deepEqual(missed, single, 'a missed splat behaves as before: the flower still dies to it');
  const stabs = attackFlower(t, { weapon: ['DRAGON_DAGGER'], damages: [5, 5], special: true });
  assert.deepEqual(stabs, { landed: [[10, 0]], left: 0, experience: single.experience });
  const missedFirst = attackFlower(t, { weapon: ['DRAGON_DAGGER'], damages: [0, 5], special: true });
  assert.deepEqual(missedFirst, stabs, 'the first splat missing changes nothing');
  const slices = attackFlower(t, { weapon: ['DRAGON_CLAWS'], damages: [3, 3, 3, 3], special: true });
  assert.deepEqual(slices, { landed: [[10, 0, 0, 0]], left: 0, experience: single.experience });
});