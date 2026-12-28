// Run after `yarn build`: node --test tests/metallic-dragon-specials.test.cjs
//
// Adamant and rune dragons' ranged, magic and special attacks (plugins/npcs/Specials.Dragons.js,
// docs/metallic-dragon-specials.md), against the Wiki and rsprox recordings 579 (adamant dragons)
// and 1851 (rune dragons), both in the Lithkren Vault.
//
// Real: every plugin, the Lithkren Vault map, the dragons (spawned where the recordings had them),
// a Player in the world list, World.process for each tick, the dragon's own combat starting each
// attack. Fixture seams: the attack is picked by stubbing Specials.chooseAttack, the player's
// hitpoints are topped up, and a roll hook makes the dragon's rolls accurate where a test says so.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, api, Specials;
let serial = 0;
/** The attack every dragon picks while set (the dragon's own choice goes through Specials.chooseAttack). */
let forced = null;
/** Dragons whose rolls land (accuracy only; the damage is still rolled). */
const sureHits = new Set();

const ADAMANT = 8030;
const RUNE = 8031;
const SPARK = 8032; // rune_dragon_electovortex
const POH_RUNE_DRAGON = 8027;
const DRAGONFIRE_ANIMATION = 81;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1568, 5072);
  PM.emitServerStartup({});
  // The vault's own dragons would join in: the tests spawn their own.
  for (const npc of [...core.World.getNpcs()]) {
    if (npc && [ADAMANT, RUNE].includes(npc.getId?.())) PM.removeNpc(npc);
  }
  api = PM.createApi("MetallicDragonSpecialsTest");
  api.onCombatHitRoll((roll) => {
    if (sureHits.has(roll.attacker)) roll.forceAccurate = true;
  });
  Specials = require("../plugins/npcs/Specials.Dragons");
  const choose = Specials.chooseAttack;
  Specials.chooseAttack = (...args) => forced ?? choose(...args);
});
afterEach(() => {
  forced = null;
});
after(() => {
  PM.emitServerShutdown({});
  setImmediate(() => process.exit());
});

const cycle = () => core.World.getProcessCycle();

/**
 * A player at `at`, a dragon of `id` at `dragonAt` attacking them, and a turn that runs one
 * server tick. Logs the player's hits ([tick, damage, mask]), the dragon's attack animations, the
 * sounds sent to the player ([tick, id, delay]), the graphics on them ([tick, id]) and the spark NPCs.
 */
function fight(t, { id, dragonAt, at, hitpoints = 99 }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const p = new Player(session);
  session.setPlayer?.(p);
  p.setUsername("mdragonqa" + serial++);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], 0));
  p.setNeedsPlacement?.(false);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER, core.Skill.DEFENCE]) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  t.mock.method(p, "onAdd", () => {});
  t.mock.method(p, "onRemove", () => {});
  assert.equal(core.World.getPlayers().add(p), true);
  core.World.refreshActiveRegions();
  p.setHitpoints(hitpoints);

  const dragon = api.spawnNpc({ id, x: dragonAt[0], y: dragonAt[1], z: 0, wanderRadius: 0 });
  assert.ok(dragon, "control: the dragon spawned");
  core.World.process();
  assert.ok(dragon.isRegistered(), "control: the dragon is in the world");

  const log = { hits: [], attacks: [], sparks: new Map(), sounds: [], graphics: [] };
  const packets = p.getPacketSender();
  const sendSoundEffect = packets.sendSoundEffect.bind(packets);
  packets.sendSoundEffect = (id, loops, delay, volume) => {
    log.sounds.push([cycle(), id, delay]);
    return sendSoundEffect(id, loops, delay, volume);
  };
  const performGraphic = p.performGraphic.bind(p);
  p.performGraphic = (graphic) => {
    log.graphics.push([cycle(), graphic.getId?.() ?? graphic.id]);
    return performGraphic(graphic);
  };
  const decrement = p.decrementHealth.bind(p);
  p.decrementHealth = (hit) => {
    log.hits.push([cycle(), hit.getDamage(), hit.getHitmask()]);
    return decrement(hit);
  };
  const perform = dragon.performAnimation.bind(dragon);
  dragon.performAnimation = (animation) => {
    const anim = animation.getId?.() ?? animation.id;
    if (anim === DRAGONFIRE_ANIMATION || anim === 80 || anim === 91 || anim === 6722) log.attacks.push([cycle(), anim]);
    return perform(animation);
  };

  const keep = { hitpoints };
  const turn = (count = 1) => {
    for (let i = 0; i < count; i++) {
      core.World.process();
      session.flushPackets?.();
      for (const npc of core.World.getNpcs()) {
        if (npc?.getId?.() !== SPARK) continue;
        const seen = log.sparks.get(npc) ?? { first: cycle(), tiles: [] };
        seen.last = cycle();
        seen.tiles.push([npc.getLocation().getX(), npc.getLocation().getY()]);
        log.sparks.set(npc, seen);
      }
      if (keep.hitpoints && p.getHitpoints() < keep.hitpoints) p.setHitpoints(keep.hitpoints);
    }
  };
  const f = { p, dragon, log, turn, keep };
  t.after(() => {
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(dragon);
    api.removeNpc(dragon);
    for (const npc of core.World.getNpcs()) if (npc?.getId?.() === SPARK) api.removeNpc(npc);
    core.World.getPlayers().remove(p);
    core.World.process();
    core.World.refreshActiveRegions();
    sureHits.delete(dragon);
  });
  return f;
}

/** Every attack is `attack` from now until the test ends or the next call. */
function always(_t, attack) {
  forced = attack;
}

/** Starts the dragon on the player and runs to its first attack; returns that tick. */
function firstAttack(f, max = 12) {
  f.dragon.getCombat().attack(f.p);
  for (let i = 0; i < max && !f.log.attacks.length; i++) f.turn();
  assert.ok(f.log.attacks.length, "control: the dragon attacked");
  return f.log.attacks[0][0];
}

/** The dragon stopped after its one attack, so every hit in the window is that attack's. */
const onlyOneAttack = (f) => assert.equal(f.log.attacks.length, 1, `control: one attack (${JSON.stringify(f.log.attacks)})`);
const hitsFrom = (f, from, to = Infinity) => f.log.hits.filter(([tick]) => tick >= from && tick <= to);
const chebyshev = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

// The recordings' own positions: adamant dragon 15636 at 1554,5072 and the player at 1551,5074
// (rec 579 ticks 45-52); a rune dragon to the player's east (rec 1851 ticks 158-166).
const ADAMANT_FIGHT = { id: ADAMANT, dragonAt: [1554, 5072], at: [1551, 5074] };
const RUNE_FIGHT = { id: RUNE, dragonAt: [1587, 5070], at: [1584, 5074] };

test("adamant and rune dragons (and their DS2 forms) get the new method; the house's rune dragon keeps the plain one", () => {
  assert.deepEqual(Specials.dragonIds().sort(), [8030, 8031, 8090, 8091]);
  assert.equal(Specials.dragonIds().includes(POH_RUNE_DRAGON), false);
});

test("poison bolt: lands on the player's tile 5 ticks after launch, splits beside it 1 and 2 ticks later, 14-25 each unprotected (rec 579, Wiki)", (t) => {
  always(t, Specials.Attack.TILE);
  const f = fight(t, ADAMANT_FIGHT);
  const launch = firstAttack(f);
  f.dragon.getCombat().reset(); // one bolt
  forced = Specials.Attack.MELEE;
  f.turn(8);
  onlyOneAttack(f);
  const hits = hitsFrom(f, launch + 1, launch + 7);
  assert.deepEqual(hits.map(([tick]) => tick - launch), [5, 6, 7], `landing, then the two splits: ${JSON.stringify(hits)}`);
  for (const [, damage, mask] of hits) {
    assert.ok(damage >= 14 && damage <= 25, `Wiki: 14-25 (${damage})`);
    assert.equal(mask, core.HitMask.GREEN, "a poison splat (rec 579: hitsplat 65)");
  }
  assert.equal(f.p.isPoisoned(), false, "Wiki: not poisonous; rec 579 tick 1244, unprotected, poison varp stays 0");
});

test("poison bolt under poison protection hits 4-8 (Wiki); stepping three tiles away dodges every landing", (t) => {
  always(t, Specials.Attack.TILE);
  const f = fight(t, ADAMANT_FIGHT);
  f.p.getCombat().getPoisonClock().start(360);
  const launch = firstAttack(f);
  forced = Specials.Attack.MELEE;
  f.dragon.getCombat().reset();
  f.turn(8);
  const hits = hitsFrom(f, launch + 1, launch + 7);
  assert.equal(hits.length, 3);
  for (const [, damage] of hits) assert.ok(damage >= 4 && damage <= 8, `protected 4-8 (${damage})`);

  const g = fight(t, ADAMANT_FIGHT);
  forced = Specials.Attack.TILE;
  const second = firstAttack(g);
  forced = Specials.Attack.MELEE;
  g.dragon.getCombat().reset();
  g.p.setLocation(new core.Location(1548, 5074, 0)); // three tiles west of where it was aimed
  g.turn(8);
  assert.deepEqual(hitsFrom(g, second + 1, second + 7), [], "Wiki: moving three squares away avoids it");
});

test("a dragon dead before its poison bolt lands throws nothing (rec 579 tick 9477)", (t) => {
  always(t, Specials.Attack.TILE);
  const f = fight(t, ADAMANT_FIGHT);
  const launch = firstAttack(f);
  f.dragon.getCombat().reset();
  f.dragon.setHitpoints(0);
  f.turn(8);
  assert.deepEqual(hitsFrom(f, launch + 1, launch + 7), []);
});

test("sparks: one within a tile of the player 3 ticks after launch, one exactly 2 away a tick later, each gone 4 ticks after it came (rec 1851)", (t) => {
  always(t, Specials.Attack.TILE);
  const f = fight(t, RUNE_FIGHT);
  const launch = firstAttack(f);
  forced = Specials.Attack.MELEE;
  f.dragon.getCombat().reset();
  f.turn(8); // the second spark leaves on +8; the dragon, aggressive, comes back for a bite at +9
  onlyOneAttack(f);
  const sparks = [...f.log.sparks.values()].sort((a, b) => a.first - b.first);
  assert.equal(sparks.length, 2, "two sparks");
  assert.deepEqual(sparks.map((s) => s.first - launch), [3, 4]);
  assert.ok(chebyshev(sparks[0].tiles[0], [1584, 5074]) <= 1, `first lands within 1: ${sparks[0].tiles[0]}`);
  assert.equal(chebyshev(sparks[1].tiles[0], [1584, 5074]), 2, `second lands 2 away: ${sparks[1].tiles[0]}`);
  for (const s of sparks) {
    assert.equal(s.last - s.first, 3, "in the world on 4 ticks, removed on the 5th (rec 1851: 373 of 373)");
    const end = s.tiles[s.tiles.length - 1];
    assert.ok(chebyshev(end, [1584, 5074]) <= 1, `it chased the player: ${JSON.stringify(s.tiles)}`);
  }
  assert.equal([...core.World.getNpcs()].filter((npc) => npc?.getId?.() === SPARK).length, 0, "none left");
  const hits = hitsFrom(f, launch + 3, launch + 8).filter(([, , mask]) => mask === core.HitMask.RED);
  assert.ok(hits.length >= 4, `a hit a tick while a spark is beside the player: ${JSON.stringify(hits)}`);
  for (const [, damage] of hits) assert.ok(damage >= 4 && damage <= 7, `Wiki: 4-7 a tick (${damage})`);
});

test("sparks hit 1-2 through insulated boots (Wiki; rec 1851 wore them: 917 hits of 1 or 2)", (t) => {
  always(t, Specials.Attack.TILE);
  const f = fight(t, RUNE_FIGHT);
  f.p.getEquipment().setItem(core.Equipment.FEET_SLOT, new core.Item(core.ItemIdentifiers.INSULATED_BOOTS, 1));
  const launch = firstAttack(f);
  forced = Specials.Attack.MELEE;
  f.dragon.getCombat().reset();
  f.turn(8); // the second spark leaves on +8; the dragon, aggressive, comes back for a bite at +9
  onlyOneAttack(f);
  const hits = hitsFrom(f, launch + 3, launch + 8);
  assert.ok(hits.length >= 4);
  for (const [, damage] of hits) assert.ok(damage >= 1 && damage <= 2, `1-2 with the boots (${damage})`);
});

test("a rune dragon dead before its bolts land leaves no sparks (rec 1851: 12 launches with death at +1 or +2)", (t) => {
  always(t, Specials.Attack.TILE);
  const f = fight(t, RUNE_FIGHT);
  firstAttack(f);
  f.dragon.getCombat().reset();
  f.dragon.setHitpoints(0);
  f.turn(8);
  assert.equal(f.log.sparks.size, 0);
});

test("Blood Forfeit: the dragon loses 10% of its hitpoints a tick after launch, the player 20% of theirs 2 ticks after, through Protect from Missiles", (t) => {
  always(t, Specials.Attack.BOLT);
  const f = fight(t, { ...ADAMANT_FIGHT, hitpoints: 90 });
  f.keep.hitpoints = 0;
  core.PrayerHandler.activatePrayerPrayerId(f.p, core.PrayerHandler.PROTECT_FROM_MISSILES);
  assert.equal(core.PrayerHandler.isActivated(f.p, core.PrayerHandler.PROTECT_FROM_MISSILES), true, "control: praying");
  const before = f.dragon.getHitpoints();
  const launch = firstAttack(f);
  forced = Specials.Attack.MELEE;
  f.dragon.getCombat().reset();
  f.turn();
  assert.equal(f.dragon.getHitpoints(), before - Math.floor(before / 10), `rec 579: the cost a tick after launch (${before})`);
  f.turn(2);
  onlyOneAttack(f);
  assert.deepEqual(hitsFrom(f, launch + 1, launch + 3).map(([tick, damage]) => [tick - launch, damage]), [[2, 18]],
    "Wiki: 20% of the player's current hitpoints (90), through the prayer; rec 579: 2 ticks after launch");
});

test("Life Leech: up to 40 through Protect from Missiles, 2 ticks after launch, the dragon healed by it on the tick it shoots", (t) => {
  always(t, Specials.Attack.BOLT);
  const f = fight(t, { ...RUNE_FIGHT, hitpoints: 30 });
  f.keep.hitpoints = 0;
  sureHits.add(f.dragon);
  t.mock.method(core.Misc, "randomInclusive", (_min, max) => max); // the leech rolls its 40
  core.PrayerHandler.activatePrayerPrayerId(f.p, core.PrayerHandler.PROTECT_FROM_MISSILES);
  f.dragon.setHitpoints(100);
  f.dragon.getCombat().attack(f.p);
  let launch = null;
  let healed = null;
  for (let i = 0; i < 12 && launch === null; i++) {
    f.turn();
    if (f.log.attacks.length) {
      launch = f.log.attacks[0][0];
      healed = f.dragon.getHitpoints() - 100;
    }
  }
  forced = Specials.Attack.MELEE;
  f.dragon.getCombat().reset();
  f.turn(3);
  onlyOneAttack(f);
  const hits = hitsFrom(f, launch + 1, launch + 3);
  assert.equal(hits.length, 1, JSON.stringify(hits));
  const [[tick, damage]] = hits;
  assert.equal(tick - launch, 2, "rec 1851 tick 111 -> 113");
  assert.equal(damage, 30, "a 40 roll, capped at the player's 30 hitpoints (Wiki max 40)");
  assert.equal(healed, damage, "Wiki: heals for 100% of the damage dealt; rec 1851: on the launch tick");
});

test("Life Leech for more than the player has left: Vengeance returns three quarters of the whole roll (docs/vengeance.md)", (t) => {
  always(t, Specials.Attack.BOLT);
  const f = fight(t, { ...RUNE_FIGHT, hitpoints: 30 });
  f.keep.hitpoints = 0;
  sureHits.add(f.dragon);
  t.mock.method(core.Misc, "randomInclusive", (_min, max) => max); // the leech rolls its 40
  const returned = [];
  t.mock.method(core.CombatFactory, "handleVengeance", (player, attacker, damage) => {
    if (player === f.p) returned.push([attacker, damage]);
  });
  f.p.setHasVengeance(true);
  const launch = firstAttack(f);
  forced = Specials.Attack.MELEE;
  f.dragon.getCombat().reset();
  f.turn(3);
  onlyOneAttack(f);
  assert.deepEqual(hitsFrom(f, launch + 1, launch + 3).map(([, damage]) => damage), [30], "control: capped at the 30 left");
  assert.equal(returned.length, 1);
  assert.equal(returned[0][0], f.dragon);
  assert.equal(returned[0][1], 40, "what it rolled, of which handleVengeance takes the 75%");
});

test("each shot lands floor(end / 30) ticks after launch (isolated attacks in rec 579/1851), within the Wiki's max for the style", (t) => {
  // rec 579, isolated attacks: dragonfire 54 ending at 56 hit at +1 (128), 66 at +2 (212), 116 at +3 (49); magic 165 at 56
  // +1, 61-86 +2; ranged 27 at 90 +3 (326). Projectile.ticksToLand's ceil would be a tick late for all but ranged.
  const ends = [];
  const send = core.Projectile.prototype.sendProjectile;
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () {
    ends.push([cycle(), this.getTiming().endCycleOffset]);
    return send.call(this);
  });
  for (const [fightAt, style, max] of [
    [ADAMANT_FIGHT, "ranged", 20], [ADAMANT_FIGHT, "magic", 20], [ADAMANT_FIGHT, "dragonfire", 50],
    [RUNE_FIGHT, "ranged", 31], [RUNE_FIGHT, "magic", 26], [RUNE_FIGHT, "dragonfire", 50],
  ]) {
    always(t, style);
    const f = fight(t, fightAt);
    sureHits.add(f.dragon);
    ends.length = 0;
    f.dragon.getCombat().attack(f.p);
    f.turn(30);
    const attacks = f.log.attacks.map(([tick]) => tick);
    assert.ok(attacks.length >= 5, `control: it kept attacking (${attacks})`);
    assert.ok(f.log.hits.length >= 3, `control: hits landed (${style})`);
    for (const [tick, damage] of f.log.hits) {
      const launch = Math.max(...attacks.filter((a) => a < tick));
      const end = ends.find(([at]) => at === launch)?.[1];
      assert.ok(end, `control: the shot launched at ${launch} was sent`);
      assert.equal(tick - launch, Math.floor(end / 30), `${style} ${fightAt.id}: end ${end}`);
      assert.ok(damage <= max, `${style} max ${max} (${damage})`);
    }
  }
});

test("a dragon dead on its poison bolt's landing tick lands neither split (rec 579: 15 of 15)", (t) => {
  always(t, Specials.Attack.TILE);
  const f = fight(t, ADAMANT_FIGHT);
  const launch = firstAttack(f);
  f.dragon.getCombat().reset();
  forced = Specials.Attack.MELEE;
  f.turn(5);
  f.dragon.setHitpoints(0);
  f.turn(2);
  assert.deepEqual(hitsFrom(f, launch + 1, launch + 7).map(([tick]) => tick - launch), [5], "the landing only; splits were due at +6 and +7");
});

test("Blood Forfeit's cost is 10% of the dragon's hitpoints when it is taken, so a dragon brought low in between survives it", (t) => {
  always(t, Specials.Attack.BOLT);
  const f = fight(t, ADAMANT_FIGHT);
  firstAttack(f);
  f.dragon.getCombat().reset();
  forced = Specials.Attack.MELEE;
  f.dragon.setHitpoints(9); // the player's hit, between the launch and the cost
  f.turn();
  assert.equal(f.dragon.getHitpoints(), 9, "floor(10% of 9) is 0: no cost");
  assert.ok(f.dragon.isRegistered());
  f.dragon.setHitpoints(50);
});

test("each attack sends its recorded launch sound to the player on the launch tick (rec 579/1851 synth_sound)", (t) => {
  for (const [fightAt, attack, sound] of [
    [ADAMANT_FIGHT, Specials.Attack.MAGIC, [134, 51]], [RUNE_FIGHT, Specials.Attack.MAGIC, [213, 51]],
    [ADAMANT_FIGHT, Specials.Attack.RANGED, [2695, 20]], [RUNE_FIGHT, Specials.Attack.RANGED, [2695, 20]],
    [ADAMANT_FIGHT, Specials.Attack.BOLT, [2911, 20]], [RUNE_FIGHT, Specials.Attack.BOLT, [205, 20]],
    [ADAMANT_FIGHT, Specials.Attack.TILE, [1784, 40]],
  ]) {
    always(t, attack);
    const f = fight(t, fightAt);
    sureHits.add(f.dragon);
    const launch = firstAttack(f);
    const sent = f.log.sounds.filter(([tick]) => tick === launch).map(([, id, delay]) => [id, delay]);
    assert.deepEqual(sent.filter(([id]) => id === sound[0]), [sound], `${attack} ${fightAt.id}: ${JSON.stringify(sent)}`);
  }
  // The bite: 408 on every recorded bite (269 adamant, 125 rune). The player stands beside the body.
  always(t, Specials.Attack.MELEE);
  const f = fight(t, { ...ADAMANT_FIGHT, at: [1552, 5074] });
  const launch = firstAttack(f);
  assert.equal(f.log.attacks[0][1], 80, "control: a bite");
  assert.equal(f.log.sounds.filter(([tick, id]) => tick === launch && id === 408).length, 1);
});

test("a missed Life Leech shows no graphic, plays no sound and heals nothing (rec 1851: 141 of the 155 end-60 shots without 753 landed a 0)", (t) => {
  always(t, Specials.Attack.BOLT);
  const f = fight(t, RUNE_FIGHT);
  t.mock.method(core.PendingHit.prototype, "isAccurate", () => false); // the leech's accuracy roll misses
  f.dragon.setHitpoints(100);
  const launch = firstAttack(f);
  f.dragon.getCombat().reset();
  forced = Specials.Attack.MELEE;
  f.turn(3);
  onlyOneAttack(f);
  assert.deepEqual(f.log.graphics.filter(([, id]) => id === 753), [], "no 753");
  assert.deepEqual(f.log.sounds.filter(([, id]) => id === 205), [], "no 205");
  assert.deepEqual(hitsFrom(f, launch + 1, launch + 3).map(([, damage]) => damage), [0], "a 0 at +2");
  assert.equal(f.dragon.getHitpoints(), 100, "no heal");
});

test("the mix: a quarter bites beside the body, none from range; the rest by the recorded shares", () => {
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (const [kind, shares, bolt] of [["adamant", { dragonfire: 33, magic: 30, ranged: 24, tile: 13 }, 0.45], ["rune", { dragonfire: 29, magic: 29, ranged: 29, tile: 13 }, 0.43]]) {
    const counts = {};
    for (let i = 0; i < 20000; i++) {
      const attack = Specials.chooseAttack(kind, false, random);
      counts[attack] = (counts[attack] ?? 0) + 1;
    }
    assert.equal(counts.melee ?? 0, 0, "no bite from range");
    const total = 20000;
    const near = (value, expected) => Math.abs(value / total - expected) < 0.015;
    assert.ok(near(counts.dragonfire, shares.dragonfire / 100), `${kind} dragonfire ${counts.dragonfire}`);
    assert.ok(near(counts.magic, shares.magic / 100), `${kind} magic ${counts.magic}`);
    assert.ok(near(counts.tile, shares.tile / 100), `${kind} tile special ${counts.tile}`);
    assert.ok(near(counts.bolt, shares.ranged / 100 * bolt), `${kind} bolt special ${counts.bolt}`);
    let bites = 0;
    for (let i = 0; i < 20000; i++) if (Specials.chooseAttack(kind, true, random) === "melee") bites++;
    assert.ok(Math.abs(bites / 20000 - 0.25) < 0.015, `${kind} bites beside ${bites}`);
  }
});

test("against an NPC the specials become a plain ranged shot; the house's rune dragon keeps the plain metallic method", (t) => {
  always(t, Specials.Attack.TILE);
  const f = fight(t, ADAMANT_FIGHT);
  const goblin = api.spawnNpc({ id: core.NpcIdentifiers.GOBLIN, x: 1551, y: 5076, z: 0, wanderRadius: 0 });
  t.after(() => api.removeNpc(goblin));
  core.World.process();
  const methodFor = (npc) => PM.getNpcCombatMethodProviders()
    .find((entry) => entry.npcIds.has(npc.getId())).provider.provide(npc);
  const method = methodFor(f.dragon);
  assert.equal(method.constructor.name, "AdamantRuneDragonCombatMethod");
  method.selectAttack(f.dragon, goblin);
  assert.equal(method.attack, Specials.Attack.RANGED);
  always(t, Specials.Attack.BOLT);
  method.selectAttack(f.dragon, goblin);
  assert.equal(method.attack, Specials.Attack.RANGED);

  const house = api.spawnNpc({ id: POH_RUNE_DRAGON, x: 1560, y: 5080, z: 0, wanderRadius: 0 });
  t.after(() => api.removeNpc(house));
  assert.equal(methodFor(house).constructor.name, "MetallicDragonCombatMethod");
});

// Reuse the vault fight harness for ordinary blue dragons. The NPC and player are
// adjacent. Pin 0..5 rolls through the first attack and check the resulting style.
for (const id of [265, 266, 267, 268]) {
  for (const [style, roll, animation, sound] of [["melee", 1, 80, 408], ["firebreath", 0, 81, 3750]]) {
    test(`blue dragon ${id} plays only its ${style} sound on launch (#4745)`, (t) => {
      const f = fight(t, { id, dragonAt: [1554, 5072], at: [1553, 5073] });
      const random = core.Misc.randomInclusive;
      t.mock.method(core.Misc, "randomInclusive", (min, max) =>
        min === 0 && max === 5 ? roll : min === 0 && max === 1 ? 0 : random.call(core.Misc, min, max));
      const launch = firstAttack(f);
      assert.equal(f.log.attacks[0][1], animation);
      assert.deepEqual(f.log.sounds.filter(([, s]) => s === 408 || s === 3750), [[launch, sound, 0]]);
    });
  }
}

/** The animation, 408 sounds and hit ticks of up to 60 attacks from beside the player, never a breath. */
function bites(t, id) {
  const f = fight(t, { id, dragonAt: [1554, 5072], at: CLOSE });
  const random = core.Misc.randomInclusive;
  t.mock.method(core.Misc, "randomInclusive", (min, max) => min === 0 && max === 5 ? 1 : random.call(core.Misc, min, max));
  f.dragon.getCombat().attack(f.p);
  f.turn(240);
  assert.ok(f.log.attacks.length > 40, `control: many bites (${f.log.attacks.length})`);
  return f.log;
}

// Live recordings: 243/974039 (blue), 911465 (green), 1672 (reanimated). Red, black and lava dragons play both as well.
for (const [id, name] of [[265, "blue"], [5879, "Stronghold Slayer Cave blue"], [260, "green"], [7039, "reanimated"],
  [247, "red"], [252, "black"], [6593, "lava"]]) {
  test(`a ${name} dragon's bite plays 80 or 91, with the same hit timing`, (t) => {
    const log = bites(t, id);
    const seen = new Set(log.attacks.map(([, anim]) => anim));
    assert.deepEqual([...seen].sort(), [80, 91]);
    const delays = (bite) => new Set(log.attacks.filter(([, anim]) => anim === bite)
      .map(([tick]) => log.hits.find(([hit]) => hit >= tick)?.[0] - tick).filter((delay) => delay < 4));
    assert.equal(delays(80).size, 1);
    assert.deepEqual(delays(91), delays(80));
    if (id === 265) {
      assert.deepEqual(log.sounds.filter(([, sound]) => sound === 408).map(([tick]) => tick), log.attacks.map(([tick]) => tick));
    }
  });
}

// 911554 and 974433: metallic dragons only ever play 91. The others keep 80.
for (const [id, name, bite] of [[270, "bronze", 91], [272, "iron", 91], [139, "steel", 91], [14511, "scrambled red", 80], [2918, "brutal green", 80]]) {
  test(`a ${name} dragon's bite is always ${bite}`, (t) => {
    assert.deepEqual([...new Set(bites(t, id).attacks.map(([, anim]) => anim))], [bite]);
  });
}

// Rev 243, 9d2729d2 (970004) and a916d5c9 (970002): brutal green 2918 and brutal mithril 2919 breathe (anim 81,
// sound 3750), bite (80, 408) and cast or shoot (6722, 408, projectile 136 or 16), each sound on the swing's tick.
// The rolls are a fixture seam: 0..99 picks come from the queue (default 99), the 0..5 roll is the old green rule.
const CLOSE = [1553, 5073];
const FAR = [1554, 5067];
function rolled(t, queue, close = 1) {
  const random = core.Misc.randomInclusive;
  t.mock.method(core.Misc, "randomInclusive", (min, max) => {
    if (min === 0 && max === 99 && queue.length) return queue.shift();
    if (min === 0 && max === 99) return 99;
    return min === 0 && max === 5 ? close : random.call(core.Misc, min, max);
  });
}
const launchSounds = (f) => f.log.sounds.filter(([, s]) => s === 408 || s === 3750);
/** Records the dragon's createProjectile calls ([id, start, end]) while still sending them. */
function castProjectiles(t) {
  const sent = [];
  const create = core.Projectile.createProjectile;
  t.mock.method(core.Projectile, "createProjectile", function (source, victim, id, start, end, ...rest) {
    sent.push([id, start, end]);
    return create.call(this, source, victim, id, start, end, ...rest);
  });
  return sent;
}
// Rev 243 970002/970004: cast projectiles launch at 51 and end 75 + 5 a tile from the dragon's centre (1555,5073).
const FAR_9 = [1554, 5064];
const CASES = [
  // [dragon, where, rolls, close roll, anim, sound, hit delay or null]
  [2919, CLOSE, [0], 1, 80, 408, null, "melee beside the player"],
  [2919, CLOSE, [99, 99], 1, 6722, 408, 3, "magic beside the player"],
  [2919, CLOSE, [99, 0], 1, 81, 3750, null, "breath beside the player"],
  [2919, FAR, [0, 99], 1, 6722, 408, 3, "ranged from range"],
  [2919, FAR, [99, 99], 1, 6722, 408, 3, "magic from range"],
  [2919, FAR, [0, 0], 1, 81, 3750, null, "breath from range"],
  [2919, FAR_9, [0, 99], 1, 6722, 408, 4, "ranged from nine tiles"],
  [2919, FAR_9, [99, 99], 1, 6722, 408, 4, "magic from nine tiles"],
  [2918, FAR, [99], 1, 6722, 408, 3, "magic from range"],
  [2918, FAR, [0], 1, 81, 3750, null, "breath from range"],
  [2918, CLOSE, [], 1, 80, 408, null, "melee beside the player"],
  [2918, CLOSE, [], 0, 81, 3750, null, "breath beside the player"],
];
for (const [id, at, queue, close, animation, sound, delay, name] of CASES) {
  test(`brutal dragon ${id} ${name}: anim ${animation}, one ${sound} on the swing tick (#4745)`, (t) => {
    const f = fight(t, { id, dragonAt: [1554, 5072], at });
    rolled(t, queue, close);
    sureHits.add(f.dragon);
    const shots = castProjectiles(t);
    const launch = firstAttack(f);
    assert.equal(f.log.attacks[0][1], animation);
    if (animation === 6722) {
      // 136 is the magic cast, 16 the mithril's ranged one; 6 tiles from FAR, 9 from FAR_9, 2 from CLOSE.
      const tiles = at === FAR_9 ? 9 : at === FAR ? 6 : 2;
      assert.deepEqual(shots, [[name.startsWith("ranged") ? 16 : 136, 51, 75 + 5 * tiles]]);
    }
    assert.deepEqual(launchSounds(f), [[launch, sound, 0]]);
    if (delay !== null) {
      f.turn(6);
      const first = f.log.hits.find(([tick]) => tick > launch);
      assert.ok(first, "the cast hit");
      assert.equal(first[0] - launch, delay);
      assert.ok(first[1] <= 18);
    }
  });
}

test("a steel dragon's melee and breath keep their old sounds (control)", (t) => {
  for (const [roll, animation] of [[1, 91], [0, 81]]) {
    const f = fight(t, { id: 139, dragonAt: [1554, 5072], at: CLOSE });
    const random = core.Misc.randomInclusive;
    const mock = t.mock.method(core.Misc, "randomInclusive", (min, max) =>
      min === 0 && max === 5 ? roll : random.call(core.Misc, min, max));
    firstAttack(f);
    assert.equal(f.log.attacks[0][1], animation);
    assert.deepEqual(f.log.sounds.filter(([, s]) => s === 3750 || s === 408), []);
    mock.mock.restore();
    core.TaskManager.cancelTasks(f.dragon);
    f.dragon.getCombat().reset?.();
  }
});

for (const [pick, name] of [[50, "ranged"], [70, "magic"]]) {
  test(`brutal mithril ${name} hits never top 18 and some reach it`, (t) => {
    const f = fight(t, { id: 2919, dragonAt: [1554, 5072], at: FAR });
    const random = core.Misc.randomInclusive;
    t.mock.method(core.Misc, "randomInclusive", (min, max) =>
      min === 0 && max === 99 ? pick : random.call(core.Misc, min, max));
    sureHits.add(f.dragon);
    // Fixture seam: the dragon walks up to the player on its own; this pins the picks to the range ones.
    t.mock.method(f.dragon, "calculateDistance", () => 5);
    f.dragon.getCombat().attack(f.p);
    f.turn(300);
    // Only the hits that follow a cast count.
    const casts = f.log.attacks.filter(([, anim]) => anim === 6722).map(([tick]) => tick);
    const damage = f.log.hits.filter(([tick]) => casts.some((c) => tick - c >= 3 && tick - c <= 4)).map(([, dmg]) => dmg);
    assert.ok(damage.length > 20, `control: many casts (${damage.length}, ${f.log.attacks.length} swings)`);
    assert.ok(Math.max(...damage) <= 18, `max ${Math.max(...damage)}`);
    assert.ok(Math.max(...damage) >= 14, `some hits near the maximum (${damage})`);
  });
}

// Wiki (Mithril dragon): its ranged attack is magical ranged, stopped by Protect from Missiles; its magic by
// Protect from Magic. Each prayer must stop its own cast and not the other.
for (const [pick, prayer, stops] of [
  [50, "PROTECT_FROM_MISSILES", true], [50, "PROTECT_FROM_MAGIC", false],
  [70, "PROTECT_FROM_MAGIC", true], [70, "PROTECT_FROM_MISSILES", false],
]) {
  test(`brutal mithril ${pick === 50 ? "ranged" : "magic"} cast against ${prayer}: ${stops ? "stopped" : "lands"}`, (t) => {
    const f = fight(t, { id: 2919, dragonAt: [1554, 5072], at: FAR });
    const random = core.Misc.randomInclusive;
    t.mock.method(core.Misc, "randomInclusive", (min, max) =>
      min === 0 && max === 99 ? pick : random.call(core.Misc, min, max));
    sureHits.add(f.dragon);
    t.mock.method(f.dragon, "calculateDistance", () => 5);
    core.PrayerHandler.activatePrayerPrayerId(f.p, core.PrayerHandler[prayer]);
    assert.equal(core.PrayerHandler.isActivated(f.p, core.PrayerHandler[prayer]), true, "control: praying");
    f.dragon.getCombat().attack(f.p);
    f.turn(200);
    const casts = f.log.attacks.filter(([, anim]) => anim === 6722).map(([tick]) => tick);
    const damage = f.log.hits.filter(([tick]) => casts.some((c) => tick - c >= 3 && tick - c <= 4)).map(([, d]) => d);
    assert.ok(damage.length > 10, `control: casts landed (${damage.length})`);
    const total = damage.reduce((a, b) => a + b, 0);
    if (stops) assert.equal(total, 0); else assert.ok(total > 0);
  });
}
