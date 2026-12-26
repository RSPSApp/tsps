// Run after `yarn build`: node --test tests/slayer-monster-attacks.test.cjs
//
// Slayer monsters' own attacks against real players, every plugin loaded: the drake's volcanic breath and the Guardian
// Drake's blow (docs/drakes.md), the zygomites' blows and spores (docs/dormant-npcs.md), the cave horror's scream at the
// players beside it (docs/slayer.md).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

/** The Lumbridge cow field: open ground, not a multi-combat area. */
const FIELD = [3256, 3270];
const HITPOINTS = 99;
let core;

before(async () => {
  ({ core } = await World.start([FIELD]));
  new NpcDefinitionLoader().load(); // their combat stats
});
after(() => World.stop());

/** The spawns aren't loaded here: an NPC that stays where it is put, with every animation it plays on record. */
function spawn(t, id, [x, y]) {
  const npc = core.NPC.create(id, new core.Location(x, y, 0));
  npc.getMovementCoordinator().setRadius(0);
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  npc.played = [];
  const play = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { npc.played.push([core.World.getProcessCycle(), animation.getId()]); return play(animation); };
  return npc;
}

/** A player who records the sounds, projectiles and ground graphics sent to them. */
function watcher(t, at) {
  const it = World.player(t, at);
  it.heard = [];
  it.seen = [];
  const sender = it.getPacketSender();
  const graphic = sender.sendGlobalGraphic.bind(sender);
  sender.sendGlobalGraphic = (shown, where) => { it.seen.push([shown.getId(), where.getX(), where.getY()]); return graphic(shown, where); };
  const projectile = sender.sendProjectile.bind(sender);
  sender.sendProjectile = (...args) => { it.shots = (it.shots ?? 0) + 1; return projectile(...args); };
  const sound = sender.sendSoundEffect?.bind(sender);
  if (sound) sender.sendSoundEffect = (id, ...rest) => { it.heard.push(id); return sound(id, ...rest); };
  return it;
}

/** Runs `ticks` ticks, healing after each: what each one took, by tick from now. */
function hurt(it, ticks, each = null) {
  const taken = [];
  World.tick(ticks, (i) => {
    if (i > 0) taken.push(lost(it));
    return each?.(i);
  });
  taken.push(lost(it));
  return taken;
}
function lost(it) {
  const damage = HITPOINTS - it.getHitpoints();
  it.setHitpoints(HITPOINTS);
  return damage;
}

const pray = (it, name) => core.PrayerHandler.activatePrayerPrayerId(it, core.PrayerHandler[name]);
const sum = (list) => list.reduce((total, each) => total + each, 0);
const spearWall = (it) => it.setAttribute("vestas-spear:immune-until", core.World.getProcessCycle() + 8);
/** Breaks a teleport tablet: from their next turn they are on their way and nothing can hit them. */
async function breakTablet(it) {
  it.getInventory().adds(core.ItemIdentifiers.VARROCK_TELEPORT, 1);
  await World.clickItem(it, core.ItemIdentifiers.VARROCK_TELEPORT, "Break");
}

// ------------------------------------------------------------------ Drakes

const DRAKE = 8612;
const GUARDIAN_DRAKE = 10400;
const SHOT = 8276;
const BLOW = 8762;
const BREATH_IMPACT = 1638;

const stunned = (it) => it.getTimers().has(core.TimerKey.STUN);

/** Has the drake attack until its eighth attack from now starts: the tick it does and its animation. */
function untilSpecial(drake, it, from = drake.played.length) {
  drake.getCombat().attack(it);
  assert.ok(World.until(() => { it.setHitpoints(HITPOINTS); return drake.played.length - from >= 8; }, 60), "eight attacks");
  const attacks = drake.played.slice(from);
  for (let i = 1; i < 8; i++) assert.equal(attacks[i][0] - attacks[i - 1][0], 4, "an attack every four ticks");
  return attacks[7];
}

for (const [name, id] of [["drake", DRAKE], ["Guardian Drake", GUARDIAN_DRAKE]]) {
  test(`a ${name}'s eighth attack from range is a breath that hits four times, through protection prayers, and so is the sixteenth`, async (t) => {
    const drake = spawn(t, id, FIELD);
    const it = watcher(t, [3258, 3279]);
    pray(it, "PROTECT_FROM_MISSILES");
    for (const made of [0, 8]) {
      it.seen.length = 0;
      const [, animation] = untilSpecial(drake, it, made);
      assert.equal(animation, SHOT);
      const [first, ...hits] = hurt(it, 5);
      assert.equal(first, 0, "a tick to get out of the way");
      assert.ok(hits.every((damage) => damage >= 6 && damage <= 8), `after ${made + 8}: ${hits}`);
      assert.deepEqual(it.seen, [[BREATH_IMPACT, 3258, 3279]]);
    }
  });
}

test("a player who has moved a tile when the breath lands takes nothing", async (t) => {
  const drake = spawn(t, DRAKE, FIELD);
  const it = watcher(t, [3258, 3278]);
  pray(it, "PROTECT_FROM_MISSILES");
  untilSpecial(drake, it);
  await World.send(it, { type: "move", worldX: 3259, worldY: 3278, modifierFlags: 0, run: false });
  assert.equal(sum(hurt(it, 4)), 0);
  assert.equal(it.getLocation().getX(), 3259);
  assert.deepEqual(it.seen, [[BREATH_IMPACT, 3258, 3278]], "it lands where they stood");
});

test("a shield or an antifire potion leaves 0-4 a hit of the breath, both or a super antifire potion nothing (Wiki)", async (t) => {
  const { breathDamage } = require("../plugins/npcs/Drakes.plugin")._test;
  const Protection = require("../plugins/combat/DragonfireProtection");
  const potion = (it, tier) => Protection.setDragonfireProtection(it, { tier, seconds: 60, label: "antifire potion" });
  const { ANTIFIRE, SUPER_ANTIFIRE } = Protection.DragonfireProtectionTier;
  const at = [3258, 3279];
  const bare = World.player(t, at);
  assert.deepEqual(breathDamage(bare), [6, 8]);
  potion(bare, SUPER_ANTIFIRE);
  assert.deepEqual(breathDamage(bare), [0, 0]);
  potion(bare, ANTIFIRE);
  assert.deepEqual(breathDamage(bare), [0, 4]);
  World.wear(bare, "ANTI_DRAGON_SHIELD");
  assert.deepEqual(breathDamage(bare), [0, 0]);

  const drake = spawn(t, DRAKE, FIELD);
  const it = watcher(t, at);
  World.wear(it, "ANTI_DRAGON_SHIELD");
  pray(it, "PROTECT_FROM_MISSILES");
  untilSpecial(drake, it);
  const taken = hurt(it, 6);
  assert.ok(taken.every((damage) => damage <= 4), `${taken}`);
});

test("beside a Guardian Drake its eighth attack is a blow that goes through prayer and stuns, unless they step away", async (t) => {
  const drake = spawn(t, GUARDIAN_DRAKE, FIELD);
  const it = watcher(t, [3261, 3272]);
  pray(it, "PROTECT_FROM_MELEE");
  const [, animation] = untilSpecial(drake, it);
  assert.equal(animation, BLOW);
  assert.equal(stunned(it), false);
  const roll = t.mock.method(core.Misc, "randomInclusive", (_least, most) => most);
  // A shot already under way when the blow starts lands before it.
  const [, taken] = hurt(it, 3);
  roll.mock.restore();
  assert.equal(taken, 39);
  assert.equal(stunned(it), true);
  drake.getCombat().reset();
  World.tick(10);

  untilSpecial(drake, it);
  await World.send(it, { type: "move", worldX: 3262, worldY: 3272, modifierFlags: 0, run: false });
  World.tick(3);
  assert.equal(it.getLocation().getX(), 3262);
  assert.equal(stunned(it), false);
});

for (const [who, spare] of [["who is teleporting", breakTablet], ["behind Spear Wall", spearWall]]) {
  test(`the blow neither hurts nor stuns a player ${who}`, async (t) => {
    const drake = spawn(t, GUARDIAN_DRAKE, FIELD);
    const it = watcher(t, [3261, 3272]);
    pray(it, "PROTECT_FROM_MISSILES");
    untilSpecial(drake, it);
    await spare(it);
    World.tick();
    it.setHitpoints(HITPOINTS);
    assert.deepEqual([sum(hurt(it, 2)), stunned(it)], [0, false]);
    assert.ok(!it.messages.some((line) => /stunned/.test(line)), `${it.messages}`);
  });
}

test("a dragonfire shield takes a charge from a breath that lands on its wearer, not from one that can't hurt them", async (t) => {
  const { charges } = require("../plugins/items/DragonfireShield.plugin")._test;
  const held = (it) => charges(it.getEquipment().get(core.Equipment.SHIELD_SLOT));
  for (const [charged, spare] of [[1, () => {}], [0, breakTablet], [0, (it, drake) => { drake.__skipDefaultRespawn = true; drake.setHitpoints(0); }]]) {
    const drake = spawn(t, DRAKE, FIELD);
    const it = watcher(t, [3258, 3279]);
    World.wear(it, "DRAGONFIRE_SHIELD_2");
    untilSpecial(drake, it);
    assert.equal(held(it), 0);
    await spare(it, drake);
    World.tick(2);
    assert.deepEqual([it.seen.length, held(it)], [1, charged], `${spare}`);
    drake.getCombat().reset();
    World.tick(6);
  }
});

// ------------------------------------------------------------------ Zygomites

const ZYGOMITES = { 537: [7, 6], 1024: [8, 10], 7797: [9, 10] };
const SWING = 3326;

/** `attacks` attacks of the zygomite: those that hurt, as [ticks from the attack to the hit, damage]. */
function fight(zygomite, it, attacks) {
  const landed = [];
  const until = zygomite.played.length + attacks;
  zygomite.getCombat().attack(it);
  World.until(() => {
    const damage = lost(it);
    it.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99);
    if (damage > 0) landed.push([core.World.getProcessCycle() - zygomite.played.at(-1)[0], damage]);
    return zygomite.played.length >= until && damage === 0;
  }, attacks * 5);
  return landed;
}
const delays = (hits) => [...new Set(hits.map(([ticks]) => ticks))];

for (const [id, [melee, ranged]] of Object.entries(ZYGOMITES)) {
  test(`zygomite ${id}: blows up to ${melee} and spores up to ${ranged}, each stopped by its own prayer`, async (t) => {
    const zygomite = spawn(t, Number(id), FIELD);
    const it = watcher(t, [FIELD[0] + zygomite.getSize(), FIELD[1]]);
    // No Magic defence, so most attacks get through; the hits roll against it.
    it.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 1).setCurrentLevel(core.Skill.DEFENCE, 1);
    pray(it, "PROTECT_FROM_MISSILES");
    const blows = fight(zygomite, it, 200);
    assert.ok(zygomite.played.every(([, animation]) => animation === SWING));
    assert.equal(Math.max(...blows.map(([, damage]) => damage)), melee, "blows");
    assert.deepEqual(delays(blows), [0], "on the tick of the swing");
    core.PrayerHandler.deactivatePrayers(it);
    pray(it, "PROTECT_FROM_MELEE");
    const spores = fight(zygomite, it, 300);
    assert.equal(Math.max(...spores.map(([, damage]) => damage)), ranged, "spores");
    assert.deepEqual(delays(spores), [1], "on the next");
    core.PrayerHandler.deactivatePrayers(it);
  });
}

test("a zygomite shoots from up to five tiles away: a tick to land from four tiles east of its south-west one, two from further", async (t) => {
  for (const [x, ticks] of [[3260, 1], [3261, 2], [3262, 2]]) { // its footprint is 2x2, so 3262 is five tiles from it
    const zygomite = spawn(t, 1024, FIELD);
    const it = watcher(t, [x, 3270]);
    it.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 1).setCurrentLevel(core.Skill.DEFENCE, 1);
    pray(it, "PROTECT_FROM_MELEE");
    const spores = fight(zygomite, it, 40);
    assert.ok(spores.length > 10, `${spores.length} hits`);
    assert.deepEqual(delays(spores), [ticks]);
    assert.deepEqual([zygomite.getLocation().getX(), zygomite.getLocation().getY()], FIELD, "it doesn't close in");
    assert.ok(it.shots >= 40, `${it.shots} shots`);
    zygomite.getCombat().reset();
  }
});

// ------------------------------------------------------------------ Cave horrors

test("a cave horror's scream also hits the players beside it who aren't fighting it, and starts no fight with them", async (t) => {
  const horror = spawn(t, core.NpcIdentifiers.CAVE_HORROR, FIELD);
  const size = horror.getSize();
  const target = World.player(t, [FIELD[0] - 1, FIELD[1]]);
  const beside = World.player(t, [FIELD[0] + size, FIELD[1]]);
  const praying = World.player(t, [FIELD[0] + size, FIELD[1] + size]);
  const away = World.player(t, [FIELD[0] + size + 1, FIELD[1]]);
  const fighting = World.player(t, [FIELD[0], FIELD[1] - 1]);
  pray(praying, "PROTECT_FROM_MELEE");
  horror.getCombat().attack(target);
  fighting.getCombat().setTarget(horror);
  assert.ok(World.until(() => target.getHitpoints() < HITPOINTS, 12), "it screams");
  World.tick();
  const taken = [target, beside, praying, away, fighting].map(lost);
  assert.deepEqual(taken, [9, 9, 0, 0, 0]);
  assert.equal(beside.getCombat().getAttacker(), null);
  assert.equal(beside.getCombat().getTarget(), null);
});

test("the scream spares a bystander already teleporting or behind Spear Wall, as it does the horror's target", async (t) => {
  const horror = spawn(t, core.NpcIdentifiers.CAVE_HORROR, FIELD);
  const size = horror.getSize();
  const target = World.player(t, [FIELD[0] - 1, FIELD[1]]);
  const walled = World.player(t, [FIELD[0] + size, FIELD[1]]);
  const leaving = World.player(t, [FIELD[0], FIELD[1] - 1]);
  spearWall(walled);
  await breakTablet(leaving);
  World.tick();
  horror.getCombat().attack(target);
  assert.ok(World.until(() => target.getHitpoints() < HITPOINTS, 4), "it screams");
  World.tick();
  assert.deepEqual([target, walled, leaving].map(lost), [9, 0, 0]);
});

const HOWL = 4237;

/** A player in the icon, easily hit by magical melee. */
function iconWearer(t, at) {
  const it = World.player(t, at);
  it.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 1).setCurrentLevel(core.Skill.DEFENCE, 1);
  World.wear(it, "WITCHWOOD_ICON");
  return it;
}

/**
 * What each player took on every attack of the monster, over `ticks` ticks: `howls` and `kicks`, one list per attack. The
 * damage is read as it comes off their Hitpoints, since they can heal by themselves later in that tick; with `healing`
 * they do so every tick, and `healed` counts the howls it hid a point of.
 */
function byAttack(monster, players, ticks, { healing = false } = {}) {
  const seen = { howls: [], kicks: [], healed: 0 };
  let taken = [];
  players.forEach((it, i) => {
    const decrement = it.decrementHealth.bind(it);
    it.decrementHealth = (hit) => {
      const applied = decrement(hit);
      taken[i] += applied.getHealthLost();
      return applied;
    };
  });
  let made = monster.played.length;
  for (let i = 0; i < ticks; i++) {
    taken = players.map(() => 0);
    if (healing) for (const it of players) it.hitpointsTimerStart = core.World.getProcessCycle() - 100;
    World.tick();
    const net = players.map(lost);
    if (monster.played.length > made) {
      const howl = monster.played[made][1] === HOWL;
      seen[howl ? "howls" : "kicks"].push(taken);
      if (howl && sum(net) < sum(taken)) seen.healed++;
    }
    made = monster.played.length;
  }
  return seen;
}

test("a witchwood icon nullifies the cave abomination's howl, for its target and beside it, but not its other attack", (t) => {
  const abomination = spawn(t, core.NpcIdentifiers.CAVE_ABOMINATION, FIELD);
  const target = iconWearer(t, [FIELD[0] - 1, FIELD[1]]);
  const beside = iconWearer(t, [FIELD[0] + abomination.getSize(), FIELD[1]]);
  const bare = World.player(t, [FIELD[0], FIELD[1] - 1]);
  abomination.getCombat().attack(target);
  const { howls, kicks } = byAttack(abomination, [target, beside, bare], 160);
  assert.ok(howls.length > 5 && kicks.length > 5, `${howls.length} howls, ${kicks.length} other attacks`);
  for (const taken of howls) assert.deepEqual(taken, [0, 0, 9]);
  assert.ok(kicks.some(([taken]) => taken > 0), "its magical melee still gets through");
});

test("the abomination's howl takes 9 on the tick a player heals by themselves too", (t) => {
  while (core.World.getProcessCycle() < 100) World.tick(); // a wait for healing can only have begun 100 ticks ago after that
  const abomination = spawn(t, core.NpcIdentifiers.CAVE_ABOMINATION, FIELD);
  const target = iconWearer(t, [FIELD[0] - 1, FIELD[1]]);
  const bare = World.player(t, [FIELD[0], FIELD[1] - 1]);
  World.tick(); // their healing starts to count
  abomination.getCombat().attack(target);
  const { howls, healed } = byAttack(abomination, [target, bare], 60, { healing: true });
  assert.ok(howls.length > 0 && healed === howls.length, `${healed} of ${howls.length} howls`);
  for (const taken of howls) assert.deepEqual(taken, [0, 9]);
});

// "A variant of the cave abomination" (Wiki, Bloodthirsty abomination), whose attack style is magical melee.
test("the bloodthirsty abomination howls as the cave abomination does, and its other attack is magical melee", (t) => {
  const abomination = spawn(t, core.NpcIdentifiers.BLOODTHIRSTY_ABOMINATION, FIELD);
  const target = iconWearer(t, [FIELD[0] - 1, FIELD[1]]);
  const bare = World.player(t, [FIELD[0], FIELD[1] - 1]);
  const rolls = new Set();
  const roll = core.AccuracyFormulasDpsCalc.rollAccuracy;
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", function (attacker, victim, style, defence) {
    if (attacker === abomination) rolls.add(`${style === core.CombatType.MELEE} ${defence === core.CombatType.MAGIC}`);
    return roll.call(this, attacker, victim, style, defence);
  });
  abomination.getCombat().attack(target);
  const { howls, kicks } = byAttack(abomination, [target, bare], 160);
  assert.ok(howls.length > 5 && kicks.length > 5, `${howls.length} howls, ${kicks.length} other attacks`);
  for (const taken of howls) assert.deepEqual(taken, [0, 9]);
  assert.deepEqual([...rolls], ["true true"], "its melee accuracy against Magic defence");
  assert.ok(kicks.some(([taken]) => taken > 0), "and it gets through");
});

test("beside a player without the icon, the abomination's howl spares the one who wears it", (t) => {
  const abomination = spawn(t, core.NpcIdentifiers.CAVE_ABOMINATION, FIELD);
  const target = World.player(t, [FIELD[0] - 1, FIELD[1]]);
  const beside = iconWearer(t, [FIELD[0] + abomination.getSize(), FIELD[1]]);
  abomination.getCombat().attack(target);
  const { howls, kicks } = byAttack(abomination, [target, beside], 60);
  assert.ok(howls.length > 10 && kicks.length === 0, `${howls.length} howls, ${kicks.length} other attacks`);
  for (const taken of howls) assert.deepEqual(taken, [9, 0]);
});

test("the ordinary horror's scream can still hurt a player who wears the icon", (t) => {
  const horror = spawn(t, core.NpcIdentifiers.CAVE_HORROR, FIELD);
  const target = World.player(t, [FIELD[0] - 1, FIELD[1]]);
  const beside = iconWearer(t, [FIELD[0] + horror.getSize(), FIELD[1]]);
  horror.getCombat().attack(target);
  const { howls } = byAttack(horror, [target, beside], 60);
  assert.ok(howls.some(([, taken]) => taken > 0), `${howls}`);
});
