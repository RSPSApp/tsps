// Run after `yarn build`: node --test tests/theatre-heal-splats.test.cjs
// What the raiders are sent as a boss of the Theatre heals: a heal's hitsplat for each heal, on its own tick, and in place of
// the hitsplats of a hit that heals the boss instead of hurting it.
const h = require("./helpers/theatre-raid.cjs")("theatre-heal-splats");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { FULL, Shared, fight, heal, hitpoints, stand, ticks } = h;
const HEAL = 6;
// Assertions compare numbers: printing a boss or a player that differs takes gigabytes.

/** Every hitsplat on `npc` as it is sent to raiders: per tick, [type, amount] for each (a hit has no type of its own here: null). */
function watch(t, npc) {
  const sent = new Map();
  const { getTickHits } = npc;
  t.mock.method(npc, "getTickHits", function read() {
    const hits = getTickHits.call(this);
    sent.set(Shared.cycle(), hits.map((hit) => [hit.getSplatType(false), hit.getDamage()]));
    return hits;
  });
  /** What was sent since it was last asked for, tick by tick. */
  return () => { const all = [...sent.values()]; sent.clear(); return all; };
}

/** Runs ticks until `boss` is sent a hitsplat, `each` before every one: those hitsplats, and the hitpoints it gained on that tick. */
function next(boss, sent, limit, each = () => {}) {
  for (let tick = 0; tick < limit; tick++) {
    each();
    const before = boss.getHitpoints();
    ticks(1);
    const all = sent();
    if (all.length > 0) return { shown: all.flat(), gained: boss.getHitpoints() - before };
  }
  return { shown: [], gained: 0 };
}

const half = (boss) => boss.setHitpoints(Math.floor(boss.getMaxHitpoints() / 2));
/** A raider who hits hard and often, a scythe in hand: three hitsplats on anything this large. */
function scythe({ player }) {
  const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
  const { Equipment, Item, Skill } = h.core;
  for (const skill of [Skill.ATTACK, Skill.STRENGTH]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers.SCYTHE_OF_VITUR, 1));
}

async function maiden(t) {
  const world = await fight(t, 1, "MAIDEN");
  world.room.start();
  ticks(1);
  world.room.attackAt = Infinity;
  const boss = world.room.maiden;
  const { x, y } = Shared.tileOf(boss);
  stand(world.party[0], { x: x + 8, y: y + 2 }); // in sight of her: what is out of sight is not sent
  ticks(1);
  return { ...world, boss, sent: watch(t, boss) };
}

test("the Maiden: a step in her blood shows as her heal, as much as it took", async (t) => {
  const { room, party: [raider], boss, sent } = await maiden(t);
  boss.setHitpoints(Math.floor(boss.getMaxHitpoints() * 0.9)); // above her first change of form
  room.throwBlood([raider.player]);
  let taken = 0;
  const { shown, gained } = next(boss, sent, 12, () => { taken = hitpoints(raider); });
  taken -= hitpoints(raider);
  assert.equal(taken > 0, true, "the blood hurt");
  assert.deepEqual([shown, gained], [[[HEAL, taken]], taken]);
});

test("the Maiden: a Matomenos that reaches her shows as a heal of twice its hitpoints", async (t) => {
  const { room, boss, sent } = await maiden(t);
  boss.setHitpoints(Math.floor(boss.getMaxHitpoints() * 0.75));
  room.spawnMatomenos();
  const [first, ...rest] = room.matomenos;
  for (const nylo of rest) { room.matomenos.delete(nylo); room.despawn(nylo); }
  const twice = 2 * first.getHitpoints();
  const { shown, gained } = next(boss, sent, 60);
  assert.deepEqual([shown, gained], [[[HEAL, twice]], twice]);
});

test("ours: a heal shows no more than was lost, and none at full health", async (t) => {
  const { boss, sent } = await maiden(t);
  const full = boss.getMaxHitpoints();
  boss.setHitpoints(full - 3);
  Shared.heal(boss, 20);
  ticks(1);
  assert.deepEqual([sent(), boss.getHitpoints()], [[[[HEAL, 3]]], full]);
  Shared.heal(boss, 20);
  ticks(1);
  assert.deepEqual([sent(), boss.getHitpoints()], [[], full]);
});

/** Swings until one of the raider's attacks shows on the boss as `count` hitsplats; what the last one showed, gained and cost. */
function swings(raider, boss, sent, count, ready) {
  for (let swing = 0; swing < 60; swing++) {
    heal([raider]);
    half(boss);
    ready();
    sent();
    raider.player.getCombat().setAttackDelay(0);
    raider.player.getCombat().attack(boss);
    const result = next(boss, sent, 8, ready);
    assert.equal(result.shown.every(([type]) => type === HEAL), true, `heals and nothing else, a miss neither: ${JSON.stringify(result.shown)}`);
    if (result.shown.length === count) return result;
  }
  return assert.fail("no such swing");
}

test("Vasilias: a scythe's swing in the wrong style is three heals and no hit, and the raider takes it all", async (t) => {
  const { room, party: [raider] } = await fight(t, 1, "NYLOCAS");
  for (const nylo of room.nylos) room.despawn(nylo);
  room.nylos.clear();
  room.summonVasilias();
  const boss = room.vasilias;
  for (let tick = 0; tick < 10 && boss.__boss.form === null; tick++) ticks(1);
  room.changeForm(boss, "magic");
  const { x, y } = Shared.tileOf(boss);
  stand(raider, { x: x - 1, y: y + 1 });
  scythe(raider);
  const sent = watch(t, boss);
  const { shown, gained } = swings(raider, boss, sent, 3, () => {
    boss.__boss.formTicks = 0; // stays as he is, and doesn't attack
    boss.getCombat().reset();
    boss.getCombat().setAttackDelay(10);
  });
  assert.deepEqual(shown.map(([type]) => type), [HEAL, HEAL, HEAL]);
  assert.equal(gained, shown.reduce((sum, [, amount]) => sum + amount, 0));
  ticks(1);
  const regained = hitpoints(raider) - (FULL - gained);
  assert.equal(regained === 0 || regained === 1, true, `taken ${FULL - hitpoints(raider)} of ${gained}`); // a point may have come back
});

/** Verzik in her second phase, with a raider beside her who only attacks when told to, and no attack of hers. */
async function verzik(t, mode) {
  const world = await fight(t, 1, "VERZIK", mode);
  const { room, party } = world;
  room.start();
  const boss = room.verzik;
  boss.setHitpoints(0);
  for (let tick = 0; tick < 40 && (room.phase !== 2 || room.transition); tick++) { ticks(1); heal(party); }
  assert.deepEqual([room.phase, room.transition], [2, false]);
  const quiet = () => { room.nextAttack = Infinity; room.nextMatomenos = Infinity; heal(party); };
  quiet();
  return { ...world, boss, quiet, sent: watch(t, boss) };
}

test("Verzik: hits just after she calls the Matomenos are heals, one for each hitsplat, and hits again after it", async (t) => {
  const { room, party: [raider], boss, quiet, sent } = await verzik(t);
  scythe(raider);
  const { shown, gained } = swings(raider, boss, sent, 3, () => { quiet(); room.shieldUntil = Infinity; });
  assert.deepEqual(shown.map(([type]) => type), [HEAL, HEAL, HEAL]);
  assert.equal(gained, shown.reduce((sum, [, amount]) => sum + amount, 0));
  room.shieldUntil = 0;
  half(boss);
  raider.player.getCombat().attack(boss);
  const hit = next(boss, sent, 12, quiet);
  assert.equal(hit.shown.length > 0 && hit.shown.every(([type]) => type !== HEAL), true, JSON.stringify(hit.shown));
});

test("Verzik: each globule of an Athanatos is a heal of 9 to 11, four ticks apart", async (t) => {
  const { room, party: [raider], boss, quiet, sent } = await verzik(t);
  half(boss);
  stand(raider, { x: 3160, y: 4305 });
  room.purpleBall();
  const heals = [next(boss, sent, 40, quiet), next(boss, sent, 8, quiet), next(boss, sent, 8, quiet)];
  for (const { shown, gained } of heals) {
    assert.deepEqual([shown.length, shown[0]?.[0], shown[0]?.[1]], [1, HEAL, gained]);
    assert.equal(gained >= 9 && gained <= 11, true, `${gained}`);
  }
});

test("Hard Mode's Verzik: her last stand is one heal of three tenths of her hitpoints", async (t) => {
  const { room, party, boss, sent } = await verzik(t, "hard");
  boss.setHitpoints(0);
  for (let tick = 0; tick < 40 && (room.phase !== 3 || room.transition); tick++) { ticks(1); heal(party); }
  assert.deepEqual([room.phase, room.transition], [3, false]);
  room.nextAttack = Infinity;
  ticks(1);
  sent();
  boss.setHitpoints(Math.floor(boss.getMaxHitpoints() * 0.04));
  const { shown, gained } = next(boss, sent, 3, () => { room.nextAttack = Infinity; });
  const share = Math.floor(boss.getMaxHitpoints() * 0.3);
  assert.deepEqual([shown, gained], [[[HEAL, share]], share]);
});
