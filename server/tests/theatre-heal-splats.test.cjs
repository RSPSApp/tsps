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
/** A raider who hits hard and often, `weapon` in hand (a scythe: three hitsplats on anything this large). */
function wield({ player }, weapon) {
  const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
  const { Equipment, Item, Skill } = h.core;
  for (const skill of [Skill.ATTACK, Skill.STRENGTH]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers[weapon], 1));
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

/** An arrow of the raider's for `damage`, that hits on the second tick from now. */
function strike({ player }, npc, damage) {
  const { CombatFactory, PendingHit } = h.core;
  CombatFactory.addPendingHit(new PendingHit(player, npc, CombatFactory.RANGED_COMBAT, { damage, delay: 1, rollAccuracy: false, experience: false }));
}

/** The lines telling `raider` that an attack was absorbed: when, and of which type. */
function lines(t, { player }) {
  const told = [];
  const sender = player.getPacketSender();
  const send = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, line, ...rest) => {
    if (/^Your attack is absorbed by the nylocas/.test(line)) told.push({ tick: Shared.cycle(), type, line });
    return send(type, line, ...rest);
  });
  return told;
}

/** Vasilias in magic form, with a raider beside him who only attacks when told to, and no attack of his. */
async function vasilias(t) {
  const world = await fight(t, 1, "NYLOCAS");
  const { room, party: [raider] } = world;
  for (const nylo of room.nylos) room.despawn(nylo);
  room.nylos.clear();
  room.summonVasilias();
  const boss = room.vasilias;
  for (let tick = 0; tick < 10 && boss.__boss.form === null; tick++) ticks(1);
  room.changeForm(boss, "magic");
  const { x, y } = Shared.tileOf(boss);
  stand(raider, { x: x - 1, y: y + 1 });
  const quiet = () => {
    boss.__boss.formTicks = 0; // stays as he is, and doesn't attack
    boss.getCombat().reset();
    boss.getCombat().setAttackDelay(10);
  };
  return { ...world, raider, boss, quiet, sent: watch(t, boss) };
}

test("Vasilias: a scythe's swing in the wrong style is three heals and no hit, and the raider takes it all", async (t) => {
  const { raider, boss, quiet, sent } = await vasilias(t);
  const told = lines(t, raider);
  wield(raider, "SCYTHE_OF_VITUR");
  const { shown, gained } = swings(raider, boss, sent, 3, quiet);
  assert.deepEqual(shown.map(([type]) => type), [HEAL, HEAL, HEAL]);
  assert.equal(gained, shown.reduce((sum, [, amount]) => sum + amount, 0));
  // rsprox.net 3299 ticks 1262 and 1263.
  assert.deepEqual(told.filter(({ tick }) => tick === told.at(-1).tick).map(({ tick, type }) => [tick - Shared.cycle(), type]), Array(3).fill([-1, 105]), "told thrice as they swing");
  ticks(1);
  const regained = hitpoints(raider) - (FULL - gained);
  assert.equal(regained === 0 || regained === 1, true, `taken ${FULL - hitpoints(raider)} of ${gained}`); // a point may have come back
});

test("Vasilias: the dual macuahuitl's two hits are heals a tick apart, each beside the raider's own hit for as much", async (t) => {
  // rsprox.net 1764 ticks 30545, 30565, 30585 and 30605.
  const { raider, boss, quiet, sent } = await vasilias(t);
  wield(raider, "DUAL_MACUAHUITL");
  const taken = watch(t, raider.player);
  const told = lines(t, raider);
  let both = null;
  for (let swing = 0; swing < 60 && !both; swing++) {
    heal([raider]);
    half(boss);
    quiet();
    ticks(1);
    sent();
    taken();
    told.length = 0;
    raider.player.getCombat().setAttackDelay(0);
    raider.player.getCombat().attack(boss);
    const perTick = [];
    for (let tick = 0; tick < 4; tick++) {
      quiet();
      ticks(1);
      perTick.push([sent().flat(), taken().flat()]);
    }
    raider.player.getCombat().reset(); // or the next swing comes by itself, and its hits land among these
    const heals = perTick.filter(([shown]) => shown.length > 0);
    for (const [shown, own] of heals) assert.deepEqual([shown.map(([type]) => type), own.map(([, amount]) => amount)], [[HEAL], [shown[0][1]]]);
    assert.deepEqual([told.length, new Set(told.map(({ tick }) => tick)).size <= 1], [heals.length, true], "told of each that bounced, with the swing");
    if (heals.length === 2) both = perTick.map(([shown]) => shown.length);
  }
  assert.deepEqual(both?.join("").replace(/^0+|0+$/g, ""), "11");
});

test("Vasilias: a hit thrown in the wrong style bounces, as told, though he takes that style before it lands", async (t) => {
  const { room, raider, boss, quiet, sent } = await vasilias(t);
  const told = lines(t, raider);
  const taken = watch(t, raider.player);
  half(boss);
  quiet();
  strike(raider, boss, 20);
  assert.equal(told.length, 1);
  ticks(1);
  room.changeForm(boss, "ranged");
  sent();
  const { shown, gained } = next(boss, sent, 4, quiet);
  assert.deepEqual([shown, gained, told.length], [[[HEAL, 20]], 20, 1]);
  assert.deepEqual(taken().flat().filter(([type]) => type !== HEAL).map(([, amount]) => amount), [20]);
});

test("Vasilias: a hit that heals him costs an amulet of blood fury no charge", async (t) => {
  const { raider, boss, quiet, sent } = await vasilias(t);
  const { Equipment, Item } = h.core;
  const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
  wield(raider, "SCYTHE_OF_VITUR");
  const amulet = new Item(ItemIdentifiers.AMULET_OF_BLOOD_FURY, 1);
  raider.player.getEquipment().setItem(Equipment.AMULET_SLOT, amulet);
  const charges = () => amulet.getMetaValue("blood-fury")?.charges;
  const hits = () => { swings(raider, boss, sent, 3, quiet); ticks(2); return charges(); };
  const first = hits();
  assert.deepEqual([hits(), hits()], [first, first]);
});

/** The Blood Moon Rises' fight `index` in the Theatre: its boss, for one player. */
async function quest(t, index) {
  const { startBmr, startRoom, RAIDS, NPC_RAIDS } = require("../plugins/minigames/tob/Entry.TheatreOfBlood")._test;
  const raider = await h.login(`healsquest${index}`);
  ticks(1);
  startBmr({ player: raider.player });
  const raid = RAIDS.get(raider.player);
  t.after(() => { RAIDS.delete(raider.player); raider.player.getForcedLogoutTimer().start(0); raider.player.requestLogout(); ticks(3); });
  const { passage } = require("../plugins/minigames/tob/Entry.TheatreOfBlood")._test;
  for (let i = 0; i < index; i++) { raid.complete = true; passage({ player: raider.player, objectId: 33113 }); }
  assert.equal(raid.bmrIndex, index);
  startRoom(raid);
  return { raider, raid, boss: raid.boss, of: NPC_RAIDS.get(raid.boss), sent: watch(t, raid.boss) };
}

test("The Blood Moon Rises: the Maiden's heals are hitsplats too (rsprox.net 4288 tick 26766)", async (t) => {
  const { raider, raid, boss, sent } = await quest(t, 1);
  half(boss);
  stand(raider, { x: 3172, y: 4446 }); // in sight of her
  ticks(1);
  sent();
  raid.pools.push({ tile: [3172, 4446, 0], amount: 5, heal: true, until: raid.tick + 2, o: { getId: () => -1 } });
  const { shown, gained } = next(boss, sent, 3);
  assert.deepEqual([shown, gained], [[[HEAL, 5]], 5]);
});

test("The Blood Moon Rises: so is a hit on Vasilias in the wrong style, which the raider takes with the swing (rsprox.net 4288 ticks 27287 to 27289)", async (t) => {
  const { raider, raid, boss, of, sent } = await quest(t, 3);
  const told = lines(t, raider);
  const taken = watch(t, raider.player);
  of.style = 2;
  wield(raider, "SCYTHE_OF_VITUR");
  const { x, y } = Shared.tileOf(boss);
  stand(raider, { x: x - 1, y: y + 1 });
  const quiet = () => { raid.nextStyle = Infinity; };
  const { shown, gained } = swings(raider, boss, sent, 3, quiet);
  assert.deepEqual(shown.map(([type]) => type), [HEAL, HEAL, HEAL]);
  assert.equal(gained, shown.reduce((sum, [, amount]) => sum + amount, 0));
  raider.player.getCombat().reset();
  for (let tick = 0; tick < 6; tick++) { quiet(); ticks(1); }
  for (const seen of [sent, taken]) seen();
  told.length = 0;
  const cast = Shared.cycle();
  strike(raider, boss, 8);
  assert.deepEqual(told, [{ tick: cast, type: 105, line: "Your attack is absorbed by the nylocas and bounces right off!" }]);
  const at = { raider: null, boss: null };
  for (let tick = 1; tick <= 4; tick++) {
    quiet();
    ticks(1);
    if (taken().flat().some(([, amount]) => amount === 8)) at.raider ??= tick;
    if (sent().flat().some(([type, amount]) => type === HEAL && amount === 8)) at.boss ??= tick;
  }
  assert.deepEqual(at, { raider: 1, boss: 2 });
});

test("Hard Mode: a small nylocas tells the raider of a hit that bounces, and not of a miss", async (t) => {
  const { room, party: [raider] } = await fight(t, 1, "NYLOCAS", "hard");
  for (let tick = 0; tick < 60 && room.nylos.size < 2; tick++) { ticks(1); heal([raider]); }
  const [missed, hit] = [...room.nylos].filter((npc) => npc.__nylo.style !== "ranged");
  const told = lines(t, raider);
  for (const [npc, damage, lost] of [[missed, 0, 0], [hit, 2, 2]]) {
    heal([raider]);
    told.length = 0;
    strike(raider, npc, damage);
    assert.deepEqual(told.map(({ type }) => type), damage > 0 ? [105] : []);
    ticks(3);
    assert.deepEqual([FULL - hitpoints(raider), told.length], [lost, damage > 0 ? 1 : 0]);
  }
});

test("Hard Mode: of several hits on a small nylocas in the wrong style only the first bounces, and only it is told of", async (t) => {
  for (const [thrown, expected] of [[[2, 2], 1], [[0, 2], 0]]) {
    const { raid, room, party: [raider] } = await fight(t, 1, "NYLOCAS", "hard");
    for (let tick = 0; tick < 60 && room.nylos.size < 2; tick++) { ticks(1); heal([raider]); }
    const npc = [...room.nylos].find((each) => each.__nylo.style !== "ranged");
    const told = lines(t, raider);
    for (const damage of thrown) strike(raider, npc, damage);
    heal([raider]);
    ticks(3);
    assert.deepEqual([told.length, FULL - hitpoints(raider)], [expected, 2 * expected], `${thrown}`);
    raid.leave(raider.player, "");
    ticks(4);
  }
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
  wield(raider, "SCYTHE_OF_VITUR");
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
