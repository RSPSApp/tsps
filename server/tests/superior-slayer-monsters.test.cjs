// Run after `yarn build`: node --test tests/superior-slayer-monsters.test.cjs
//
// Superior Slayer monsters with attacks of their own (docs/superior-slayer-monsters.md): the marble gargoyle, the
// nechryarch, the greater abyssal demon, the night beast, the Basilisk Sentinel and the colossal hydra. Every plugin
// is loaded, World.process() ticks a real player, and their clicks arrive as client packets. The dire gryphon is in
// gryphons.test.cjs. Ticks below are counted from an attack.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const data = require("../plugins/npcs/data/superior-slayer-monsters.json");
const { stone: STONE } = require("../plugins/npcs/data/basilisk-knights.json").sentinel;
// Each monster's counters: attacks before the ball, the teleports, the special, the orb and the spawns.
const { untilBall } = require("../plugins/npcs/superiors/MarbleGargoyle.Superiors");
const { states: demons } = require("../plugins/npcs/superiors/GreaterAbyssalDemon.Superiors");
const { states: beasts } = require("../plugins/npcs/superiors/NightBeast.Superiors");
const { readyAt } = require("../plugins/npcs/basilisks/Stone.Basilisks");
const { untilChaos } = require("../plugins/npcs/Nechryael.plugin")._test;

/** Open ground, single-way combat. */
const FIELD = [3205, 3290];
const ATTACK = { gargoyle: 7811, ball: 7815, nechryarch: 4672, summon: 7549, demon: 1537, beast: 2731, orb: 8500, sentinel: [8499, 8500] };

let core;
let P;
before(async () => {
  ({ core } = await World.start([FIELD]));
  new NpcDefinitionLoader().load(); // Their hitpoints, max hits, speeds and animations.
  P = core.PrayerHandler;
});
after(() => World.stop());

const now = () => core.World.getProcessCycle();
const xy = (location) => [location.getX(), location.getY()];
const tilesApart = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
const beside = (npc, it) => tilesApart(npc.getLocation(), it.getLocation()) === 1
  && (npc.getLocation().getX() === it.getLocation().getX() || npc.getLocation().getY() === it.getLocation().getY());

/**
 * A superior `gap` tiles east of a player who only stands there, attacking them. `log` has what each does, as
 * [tick, what]. The player's hitpoints are topped up every tick unless `heal` is false.
 */
function fight(t, name, { gap = 1, heal = true, protect = null } = {}) {
  const it = World.player(t, FIELD);
  if (protect != null) it.getPrayerActive()[protect] = true;
  const npc = core.NPC.create(core.NpcIdentifiers[name], new core.Location(FIELD[0] + gap, FIELD[1], 0));
  core.World.getNpcs().add(npc);
  t.after(() => leave(npc));
  const log = { attacks: [], npcGraphics: [], shots: [], hurt: [], anims: [], graphics: [], sounds: [] };
  const record = (target, method, list, value) => {
    const original = target[method];
    t.mock.method(target, method, function (...args) {
      list.push([now(), value(this, ...args)]);
      return original.apply(this, args);
    });
  };
  record(npc, "performAnimation", log.attacks, (_, animation) => animation.getId());
  record(npc, "performGraphic", log.npcGraphics, (_, graphic) => graphic.getId());
  record(it, "performAnimation", log.anims, (_, animation) => animation.getId());
  record(it, "performGraphic", log.graphics, (_, graphic) => graphic.getId());
  record(it, "addTickHit", log.hurt, (_, hit) => hit.getDamage());
  record(core.Sounds, "sendSound", log.sounds, (_, player, sound) => sound.getId());
  record(core.Projectile.prototype, "sendProjectile", log.shots, (shot) => ({
    id: shot.projectileId, start: shot.delay, end: shot.speed, to: xy(shot.end), locked: shot.lockon === it,
    heights: [shot.startHeight * 4, shot.endHeight * 4], angle: shot.angle, progress: shot.progress,
  }));
  const tick = (count = 1, each = null) => World.tick(count, (i) => {
    if (heal && it.getHitpoints() > 0) it.setHitpoints(99);
    return each?.(i);
  });
  /** Ticks until something is in `list` that wasn't, and gives its tick and what it was. */
  const next = (list, wanted = () => true) => {
    const from = list.length;
    for (let i = 0; i < 100; i++) {
      tick();
      const found = list.slice(from).find(([, what]) => wanted(what));
      if (found) return found;
    }
    return assert.fail("it never came");
  };
  const at = (list, cycle) => list.filter(([when]) => when === cycle).map(([, what]) => what);
  npc.getCombat().attack(it);
  return { it, npc, log, tick, next, at };
}

function leave(npc) {
  if (npc.isRegistered()) core.World.getNpcs().remove(npc);
}

const misses = (t) => t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
const hits = (t) => t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
/** Every roll as high as it goes. */
const highest = (t) => t.mock.method(Math, "random", () => 0.999);
const walk = (it, [x, y]) => World.send(it, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
const gaps = (list) => list.slice(1).map(([when], i) => when - list[i][0]);

// The marble gargoyle

test("a marble gargoyle shoots rocks from where it stands instead of walking up, every 4 ticks", (t) => {
  const f = fight(t, "MARBLE_GARGOYLE", { gap: 6 });
  untilBall.set(f.npc, 99);
  hits(t);
  highest(t);
  f.tick(30);
  assert.deepEqual(xy(f.npc.getLocation()), [FIELD[0] + 6, FIELD[1]], "it stays where it is");
  assert.ok(f.log.attacks.length >= 6);
  assert.ok(f.log.attacks.every(([, id]) => id === ATTACK.gargoyle));
  assert.ok(gaps(f.log.attacks).every((gap) => gap === 4), String(gaps(f.log.attacks)));
  const [[first, shot]] = f.log.shots;
  // 46 cycles and 10 a tile: 6 tiles.
  assert.deepEqual(shot, { id: 1313, start: 0, end: 106, to: FIELD, locked: true, heights: [220, 124], angle: 20, progress: 0 });
  assert.deepEqual(f.at(f.log.hurt, first + 3), [30], "up to 30 (Wiki), 3 ticks on");
});

test("beside the player a marble gargoyle uses its claws or the rock", (t) => {
  const f = fight(t, "MARBLE_GARGOYLE");
  untilBall.set(f.npc, 999);
  f.tick(160);
  const [attacks, rocks] = [f.log.attacks.length, f.log.shots.length];
  assert.ok(attacks >= 39 && rocks > 0 && rocks < attacks, `${rocks} rocks in ${attacks} attacks`);
  assert.ok(f.log.shots.every(([, { end }]) => end === 56));
});

test("a marble gargoyle's ball traps a player who stays on its tile, for 8 ticks, and hits up to 38", async (t) => {
  const f = fight(t, "MARBLE_GARGOYLE");
  untilBall.set(f.npc, 0);
  misses(t);
  highest(t);
  const [thrown, shot] = f.next(f.log.shots);
  assert.deepEqual(shot, { id: 1453, start: 30, end: 120, to: FIELD, locked: false, heights: [220, 124], angle: 0, progress: 0 });
  assert.deepEqual(f.at(f.log.attacks, thrown), [ATTACK.ball]);
  f.tick(3);
  assert.ok(!f.it.messages.includes(data.marbleGargoyle.message));
  f.tick();
  const trapped = thrown + 4;
  assert.ok(f.it.messages.includes("You have been trapped in stone!"));
  assert.deepEqual(f.at(f.log.graphics, trapped), [1312]);
  assert.deepEqual(f.at(f.log.hurt, trapped), [38], "it lands whatever their armour (ours)");
  for (let i = 1; i <= 8; i++) {
    await walk(f.it, [FIELD[0] - 6, FIELD[1]]);
    f.tick();
    assert.deepEqual(xy(f.it.getLocation()), FIELD, `held ${i} ticks after`);
  }
  await walk(f.it, [FIELD[0] - 6, FIELD[1]]);
  f.tick();
  assert.notDeepEqual(xy(f.it.getLocation()), FIELD, "free on the ninth (recording 1150)");
  assert.equal(f.log.attacks[1][0], thrown + 7, "its next attack is 7 ticks after the ball");
});

test("a second ball 11 ticks after the first traps again", async (t) => {
  const f = fight(t, "MARBLE_GARGOYLE");
  untilBall.set(f.npc, 0);
  misses(t);
  const trapped = () => f.it.messages.filter((message) => message === data.marbleGargoyle.message).length;
  const [thrown] = f.next(f.log.shots);
  f.tick(5);
  untilBall.set(f.npc, 1);
  while (trapped() < 2 && f.log.attacks.length < 6) f.tick();
  assert.deepEqual(f.log.attacks.slice(0, 3), [[thrown, ATTACK.ball], [thrown + 7, ATTACK.gargoyle], [thrown + 11, ATTACK.ball]]);
  assert.equal(trapped(), 2);
  await walk(f.it, [FIELD[0] - 6, FIELD[1]]);
  f.tick();
  assert.deepEqual(xy(f.it.getLocation()), FIELD);
});

test("one step away from the tile and the ball misses", async (t) => {
  const f = fight(t, "MARBLE_GARGOYLE");
  untilBall.set(f.npc, 0);
  misses(t);
  const [thrown] = f.next(f.log.shots);
  await walk(f.it, [FIELD[0] - 1, FIELD[1]]);
  f.tick(4);
  assert.ok(!f.it.messages.includes(data.marbleGargoyle.message));
  assert.deepEqual(f.at(f.log.hurt, thrown + 4), []);
});

test("Protect from Magic stops the ball's damage but not the stone, and a gargoyle that is gone traps nobody", (t) => {
  const f = fight(t, "MARBLE_GARGOYLE", { protect: core.PrayerHandler.PROTECT_FROM_MAGIC });
  untilBall.set(f.npc, 0);
  highest(t);
  const [thrown] = f.next(f.log.shots);
  f.tick(4);
  assert.deepEqual(f.at(f.log.hurt, thrown + 4), [0]);
  assert.ok(f.it.messages.includes(data.marbleGargoyle.message));

  const g = fight(t, "MARBLE_GARGOYLE");
  untilBall.set(g.npc, 0);
  g.next(g.log.shots, ({ id }) => id === 1453);
  leave(g.npc);
  g.tick(6);
  assert.ok(!g.it.messages.includes(data.marbleGargoyle.message));
});

// The nechryarch

const chaos = () => World.npcs((npc) => [6716, 6723, 7649].includes(npc.getId()));

test("a nechryarch calls three chaotic death spawns instead of its third attack, one of each style", (t) => {
  const f = fight(t, "NECHRYARCH");
  hits(t);
  highest(t);
  const [summoned] = f.next(f.log.attacks, (id) => id === ATTACK.summon);
  assert.deepEqual(f.log.attacks.map(([, id]) => id), [ATTACK.nechryarch, ATTACK.nechryarch, ATTACK.summon]);
  assert.deepEqual(gaps(f.log.attacks), [4, 4]);
  assert.deepEqual(f.at(f.log.hurt, summoned), [], "the summon itself doesn't hit");
  const spawns = chaos();
  assert.deepEqual(spawns.map((npc) => npc.getId()).sort(), [6716, 6723, 7649]);
  assert.equal(new Set(spawns.map((npc) => String(xy(npc.getLocation())))).size, 3, "each on its own tile");
  for (const npc of spawns) {
    assert.ok(tilesApart(npc.getLocation(), f.it.getLocation()) <= 2);
    assert.ok(tilesApart(npc.getLocation(), f.npc.getLocation()) <= 2);
  }
  const struck = new Set();
  for (const npc of spawns) t.mock.method(npc, "performAnimation", (animation) => { if (animation.getId() === 1540) struck.add(npc.getId()); });
  f.tick(12);
  assert.equal(struck.size, 3, "all three attack");
  assert.deepEqual(f.log.attacks.map(([when]) => when - summoned), [-8, -4, 0, 4, 8, 12], "and so does it, their shots in the air");
  const [shot] = f.log.shots.filter(([, { id }]) => id === 1313).map(([, each]) => each);
  assert.deepEqual(shot, { id: 1313, start: 4, end: 56, to: FIELD, locked: true, heights: [50, 124], angle: 40, progress: 0 });
  assert.ok(f.log.shots.some(([, { id }]) => id === 1314), "and the magic one's");
  assert.ok(f.log.hurt.some(([, damage]) => damage === 7), "up to 7 each (Wiki)");
});

test("protection prayers stop the chaotic spawns, a second three come beside the first, and all leave with it", (t) => {
  const f = fight(t, "NECHRYARCH");
  for (const prayer of [P.PROTECT_FROM_MELEE, P.PROTECT_FROM_MISSILES, P.PROTECT_FROM_MAGIC]) f.it.getPrayerActive()[prayer] = true;
  hits(t);
  f.next(f.log.attacks, (id) => id === ATTACK.summon);
  untilChaos.set(f.npc, 1);
  f.next(f.log.attacks, (id) => id === ATTACK.summon);
  assert.equal(chaos().length, 6);
  f.tick(8);
  assert.ok(f.log.hurt.length > 0 && f.log.hurt.every(([, damage]) => damage === 0), "all of it stopped");
  leave(f.npc);
  f.tick(2);
  assert.equal(chaos().length, 0);
});

test("in single-way combat the player can't turn on the spawns while the nechryarch fights them", async (t) => {
  const f = fight(t, "NECHRYARCH");
  f.next(f.log.attacks, (id) => id === ATTACK.summon);
  f.tick();
  const [spawn] = chaos();
  const attack = spawn.getDefinition().getActions().indexOf("Attack") + 1;
  await World.send(f.it, { type: "npc_option", index: spawn.getIndex(), clickType: attack });
  f.tick(3);
  assert.ok(f.it.messages.includes("I'm already under attack."), String(f.it.messages));
  assert.equal(spawn.getHitpoints(), spawn.getDefinition().getHitpoints());
});

test("in single-way combat a spawn's shot in the air doesn't stop the player attacking another monster", async (t) => {
  const it = World.player(t, FIELD);
  const add = (id) => {
    const npc = core.NPC.create(id, new core.Location(FIELD[0] + 1, FIELD[1], 0));
    core.World.getNpcs().add(npc);
    t.after(() => leave(npc));
    return npc;
  };
  const [spawn, goblin] = [add(core.NpcIdentifiers.CHAOTIC_DEATH_SPAWN_2), add(core.NpcIdentifiers.GOBLIN)];
  spawn.setMultiCombat(true);
  const answer = () => core.CombatFactory.canAttack(it, core.CombatFactory.MELEE_COMBAT, goblin);
  const free = answer();
  it.getCombat().getHitQueue().addPendingHit(new core.PendingHit(spawn, it, core.CombatFactory.MELEE_COMBAT, 3));
  assert.equal(answer(), free);
  spawn.setMultiCombat(false);
  assert.notEqual(answer(), free, "an ordinary monster's does");
});

// The greater abyssal demon

/** The attack it is about to make is the one before its teleports. */
const teleportsNext = (npc) => demons.set(npc, { ordinary: 1, teleports: 0, due: 0 });

test("a greater abyssal demon teleports round the player four ticks running, and every hit lands", (t) => {
  const f = fight(t, "GREATER_ABYSSAL_DEMON");
  teleportsNext(f.npc);
  misses(t);
  highest(t);
  const [first] = f.next(f.log.attacks);
  assert.deepEqual(f.at(f.log.hurt, first), [0], "an ordinary hit first, which can miss");
  let last = String(f.npc.getLocation());
  for (let i = 1; i <= 4; i++) {
    f.tick();
    assert.deepEqual(f.at(f.log.npcGraphics, first + i), [409], `teleport ${i}`);
    assert.deepEqual(f.at(f.log.hurt, first + i), [27], `hit ${i}`);
    assert.ok(beside(f.npc, f.it) && String(f.npc.getLocation()) !== last, `another side each time: ${f.npc.getLocation()}`);
    last = String(f.npc.getLocation());
  }
  f.tick(8);
  assert.equal(f.log.npcGraphics.length, 4);
  assert.deepEqual(f.log.attacks.map(([when]) => when - first), [0, 1, 2, 3, 4, 8, 12], "then every 4 ticks again");
});

test("Protect from Melee stops the teleports' hits, and walking off doesn't shake them", async (t) => {
  const f = fight(t, "GREATER_ABYSSAL_DEMON", { protect: P.PROTECT_FROM_MELEE });
  teleportsNext(f.npc);
  highest(t);
  const [first] = f.next(f.log.attacks);
  await walk(f.it, [FIELD[0] - 7, FIELD[1]]);
  for (let i = 1; i <= 4; i++) {
    const before = f.it.getLocation().clone();
    f.tick();
    assert.ok(tilesApart(before, f.npc.getLocation()) === 1, "beside where they stood on its turn");
  }
  assert.notDeepEqual(xy(f.it.getLocation()), FIELD);
  assert.ok(f.log.hurt.length >= 4 && f.log.hurt.every(([, damage]) => damage === 0));
  assert.equal(f.log.npcGraphics.length, 4);
  assert.ok(f.log.attacks.some(([when]) => when === first + 4));
});

test("a player out of the demon's reach ends its teleports", (t) => {
  const f = fight(t, "GREATER_ABYSSAL_DEMON");
  teleportsNext(f.npc);
  f.next(f.log.npcGraphics);
  const back = f.it.getLocation().clone();
  f.it.moveTo(new core.Location(FIELD[0] - 14, FIELD[1], 0));
  f.tick(2);
  f.it.moveTo(back);
  demons.get(f.npc).ordinary = 99;
  f.tick(); // Teleporting drops whoever is on them.
  f.npc.getCombat().attack(f.it);
  f.tick(12);
  assert.equal(f.log.npcGraphics.length, 1);
  assert.ok(f.log.attacks.length > 3, "it goes on with its ordinary attacks");
});

// The night beast

test("a night beast's first attack is magic, then it walks up and hits", (t) => {
  const f = fight(t, "NIGHT_BEAST", { gap: 4 });
  hits(t);
  highest(t);
  const [first, shot] = f.next(f.log.shots);
  assert.deepEqual(xy(f.npc.getLocation()), [FIELD[0] + 4, FIELD[1]], "cast from where it stood");
  assert.deepEqual(shot, { id: 130, start: 20, end: 86, to: FIELD, locked: true, heights: [172, 124], angle: 16, progress: 64 });
  beasts.get(f.npc).ordinary = 99;
  const [struck] = f.next(f.log.attacks);
  assert.deepEqual(f.at(f.log.hurt, first + 3), [8], "up to 8 (Wiki)");
  assert.equal(struck, first + 4);
  assert.deepEqual(xy(f.npc.getLocation()), [FIELD[0] + 1, FIELD[1]], "beside them now");
  assert.deepEqual(f.at(f.log.hurt, struck), [31]);
  f.tick(20);
  assert.equal(f.log.shots.length, 1, "melee from then on");
});

test("a night beast that can't get to the player casts", (t) => {
  const f = fight(t, "NIGHT_BEAST", { gap: 4 });
  f.next(f.log.shots);
  beasts.get(f.npc).ordinary = 99;
  f.npc.getMovementQueue().setBlockMovement(true);
  f.tick(12);
  assert.equal(f.log.shots.length, 4);
  assert.deepEqual(gaps(f.log.shots), [4, 4, 4]);
});

test("a night beast's special is three volleys over the 3x3 round the player, a third of what they have left each", (t) => {
  const f = fight(t, "NIGHT_BEAST", { heal: false });
  beasts.set(f.npc, { cast: true, ordinary: 1, volleys: 0 });
  misses(t);
  const [last] = f.next(f.log.attacks);
  beasts.get(f.npc).ordinary = 99;
  f.tick(15);
  assert.deepEqual(f.log.attacks.map(([when]) => when - last), [0, 5, 8, 11, 15]);
  for (const volley of [5, 8, 11]) {
    const shots = f.at(f.log.shots, last + volley);
    assert.equal(shots.length, 9);
    assert.equal(new Set(shots.map(({ to }) => String(to))).size, 9);
    assert.ok(shots.every(({ to, end, locked }) => !locked && end === 90 && Math.abs(to[0] - FIELD[0]) <= 1 && Math.abs(to[1] - FIELD[1]) <= 1));
  }
  // 99, 66 and 44 left as they land, 3 ticks on.
  assert.deepEqual(f.log.hurt.filter(([, damage]) => damage > 0).map(([when, damage]) => [when - last, damage]), [[8, 33], [11, 22], [14, 14]]);
});

test("a night beast's volley can't kill, and misses a player out of its 3x3", async (t) => {
  const f = fight(t, "NIGHT_BEAST", { heal: false });
  beasts.set(f.npc, { cast: true, ordinary: 9, volleys: 1 });
  misses(t);
  f.it.setHitpoints(2);
  const [thrown] = f.next(f.log.shots);
  f.tick(3);
  assert.deepEqual(f.at(f.log.hurt, thrown + 3), [0], "a third of 2, rounded down");
  assert.equal(f.it.getHitpoints(), 2);

  f.it.setHitpoints(99);
  beasts.get(f.npc).volleys = 1;
  const [again] = f.next(f.log.shots);
  await walk(f.it, [FIELD[0] - 5, FIELD[1]]);
  f.tick(3);
  assert.deepEqual(f.at(f.log.hurt, again + 3), []);
  assert.equal(f.it.getHitpoints(), 99);

  beasts.get(f.npc).volleys = 1;
  const [last] = f.next(f.log.shots);
  f.it.setUntargetable(true); // as while teleporting
  f.tick(3);
  assert.deepEqual(f.at(f.log.hurt, last + 3), []);
});

/** `damage` that comes off a player at `cycle`, ahead of anything a monster does to them on that tick. */
function hurtFirst(f, damage, cycle, mask = core.HitMask.GREEN) {
  f.tick(cycle - now() - 1);
  f.it.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, mask)]);
}

test("a night beast's volley takes a third of what other damage of that tick leaves", (t) => {
  const f = fight(t, "NIGHT_BEAST", { heal: false });
  beasts.set(f.npc, { cast: true, ordinary: 9, volleys: 1 });
  misses(t);
  const [thrown] = f.next(f.log.shots);
  f.it.setHitpoints(9);
  hurtFirst(f, 8, thrown + 3);
  f.tick();
  assert.deepEqual(f.at(f.log.hurt, thrown + 3), [8, 0]);
  assert.equal(f.it.getHitpoints(), 1);
});

/**
 * On tick `cycle`, when the monster's special lands, 8 damage comes off first and takes the player to 18 of 99, where
 * a phoenix necklace heals 29 and drops what other combatants still have on its way.
 */
function savedByNecklace(f, cycle) {
  const { PHOENIX_NECKLACE } = core.ItemIdentifiers;
  f.tick(cycle - now() - 1);
  f.it.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(PHOENIX_NECKLACE, 1));
  f.it.setHitpoints(26);
  hurtFirst(f, 8, cycle);
  f.tick();
  assert.ok(!f.it.getEquipment().contains(PHOENIX_NECKLACE), "it was used");
  assert.deepEqual(f.at(f.log.hurt, cycle), [8]);
  assert.equal(f.it.getHitpoints(), 47);
  leave(f.npc);
}

test("a phoenix necklace that heals a player drops the volley, the stone's explosion and the lightning of that tick", (t) => {
  const beast = fight(t, "NIGHT_BEAST", { heal: false });
  beasts.set(beast.npc, { cast: true, ordinary: 9, volleys: 1 });
  misses(t);
  const [thrown] = beast.next(beast.log.shots);
  savedByNecklace(beast, thrown + 3);

  const hydra = fight(t, "COLOSSAL_HYDRA", { gap: 3, heal: false });
  const [ball] = hydra.next(hydra.log.shots, ({ id }) => id === 1664);
  savedByNecklace(hydra, ball + 7);
  assert.ok(hydra.it.messages.includes(HYDRA.special.message), "the current did catch them");

  const stone = entombed(t, { heal: false });
  savedByNecklace(stone, stone.landed + 12);
  assert.ok(stone.it.messages.includes(SAYS.explodes));
});

// The Basilisk Sentinel

const { messages: SAYS, held: HELD } = STONE;

/** A Sentinel throwing its orb at once; ticks until it lands on the player and gives that tick. */
function entombed(t, options = {}) {
  const f = fight(t, "BASILISK_SENTINEL", options);
  readyAt.set(f.npc, 0);
  t.mock.method(Math, "random", () => 0.3);
  misses(t);
  const [thrown, orb] = f.next(f.log.shots, ({ id }) => id === STONE.orb.id);
  return { ...f, thrown, orb, landed: thrown + 3 };
}

test("a Basilisk Sentinel fights as the knights do, and throws no orb for 48 ticks", (t) => {
  const f = fight(t, "BASILISK_SENTINEL");
  // 0.3: melee at the knights' even odds, and the orb whenever it may.
  t.mock.method(Math, "random", () => 0.3);
  const [first, melee] = f.next(f.log.attacks);
  assert.equal(melee, 8499);
  const [thrown] = f.next(f.log.shots);
  assert.equal(f.log.shots[0][1].id, 1744);
  assert.equal(thrown - first, 48);
  assert.ok(gaps(f.log.attacks).every((gap) => gap === 4));
  f.tick(STONE.cooldown - 1);
  assert.equal(f.log.shots.length, 1, "nor for 48 after it");
});

test("the Sentinel's cast is the knights' at the height its recording has", (t) => {
  const f = fight(t, "BASILISK_SENTINEL");
  t.mock.method(Math, "random", () => 0.6);
  const [, shot] = f.next(f.log.shots);
  assert.deepEqual(shot, { id: 1735, start: 45, end: 60, to: FIELD, locked: true, heights: [96, 104], angle: 2, progress: 16 });
});

test("the orb encases a player who stands still; the fifth try to move, one a tick, breaks them out", async (t) => {
  const f = entombed(t);
  assert.deepEqual(f.orb, { id: 1744, start: 15, end: 90, to: FIELD, locked: false, heights: [80, 28], angle: 2, progress: 0 });
  assert.deepEqual(f.at(f.log.attacks, f.thrown), [ATTACK.orb]);
  f.tick(3);
  assert.deepEqual(f.it.messages.filter((line) => line.includes("stone")), [SAYS.held]);
  assert.deepEqual(f.at(f.log.anims, f.landed), [8503]);
  const poses = [];
  for (let i = 1; i <= 4; i++) {
    await walk(f.it, [FIELD[0] - 5, FIELD[1]]);
    await walk(f.it, [FIELD[0] - 6, FIELD[1]]); // As many clicks as they like: one counts.
    f.tick();
    assert.equal(f.it.messages.filter((line) => line === SAYS.struggle).length, i);
    assert.deepEqual(xy(f.it.getLocation()), FIELD);
    poses.push(f.at(f.log.anims, f.landed + i).filter((id) => id === 8504 || id === 8505).at(-1));
  }
  assert.deepEqual(poses, [8504, 8504, 8505, 8505]);
  await walk(f.it, [FIELD[0] - 5, FIELD[1]]);
  f.tick();
  assert.equal(f.it.messages.at(-1), SAYS.freed);
  assert.ok(f.at(f.log.anims, f.landed + 5).includes(8507) && f.at(f.log.graphics, f.landed + 5).includes(1743));
  assert.notDeepEqual(xy(f.it.getLocation()), FIELD, "that click walks");
  f.tick(12);
  assert.ok(!f.it.messages.includes(SAYS.explodes));
});

test("a player who doesn't break out is blown up 12 ticks after the stone closed", async (t) => {
  const f = entombed(t);
  f.tick(3);
  await walk(f.it, [FIELD[0] - 5, FIELD[1]]);
  f.tick(11);
  assert.ok(!f.it.messages.includes(SAYS.explodes));
  f.tick();
  assert.equal(f.it.messages.at(-1), SAYS.explodes);
  const damage = Math.max(...f.at(f.log.hurt, f.landed + 12));
  assert.ok(damage >= HELD.damage[0] && damage <= HELD.damage[1], `${damage}`);
  await walk(f.it, [FIELD[0] - 5, FIELD[1]]);
  f.tick();
  assert.notDeepEqual(xy(f.it.getLocation()), FIELD, "and they can move again");
});

test("in the stone a player can eat but not attack, not even by retaliating", async (t) => {
  const f = entombed(t, { heal: false });
  f.it.getInventory().adds(core.ItemIdentifiers.SHARK, 1);
  f.it.setHitpoints(50);
  f.it.setAutoRetaliate(true);
  f.it.getCombat().attack(f.npc);
  f.tick(3);
  const health = f.npc.getHitpoints();
  const swings = [];
  const swing = core.CombatFactory.addPendingHit;
  t.mock.method(core.CombatFactory, "addPendingHit", (hit) => { if (hit.getAttacker() === f.it) swings.push(hit); return swing.call(core.CombatFactory, hit); });
  await World.clickItem(f.it, core.ItemIdentifiers.SHARK, "Eat");
  f.tick();
  assert.equal(f.it.getInventory().getAmount(core.ItemIdentifiers.SHARK), 0);
  assert.ok(f.it.getHitpoints() > 50);
  assert.ok(!f.it.messages.includes(SAYS.struggle), "eating is no struggle");
  const attack = f.npc.getDefinition().getActions().indexOf("Attack") + 1;
  await World.send(f.it, { type: "npc_option", index: f.npc.getIndex(), clickType: attack });
  f.tick(8);
  assert.deepEqual(swings, []);
  assert.ok(f.npc.getHitpoints() >= health);
  assert.equal(f.it.messages.filter((line) => line === SAYS.struggle).length, 1, "clicking to attack is one");
});

test("the orb misses a player who steps off its tile, and its stone goes with the Sentinel or the player", async (t) => {
  const stepped = entombed(t);
  await walk(stepped.it, [FIELD[0] - 1, FIELD[1]]);
  stepped.tick(6);
  assert.ok(!stepped.it.messages.includes(SAYS.held));
  leave(stepped.npc);

  const freed = entombed(t);
  freed.tick(4);
  leave(freed.npc);
  freed.tick();
  await walk(freed.it, [FIELD[0] - 5, FIELD[1]]);
  freed.tick();
  assert.notDeepEqual(xy(freed.it.getLocation()), FIELD);

  const away = entombed(t);
  away.tick(4);
  away.it.moveTo(new core.Location(FIELD[0] - 5, FIELD[1] - 5, 0));
  away.tick(2);
  const at = xy(away.it.getLocation());
  await walk(away.it, [FIELD[0] - 7, FIELD[1] - 5]);
  away.tick(12);
  assert.notDeepEqual(xy(away.it.getLocation()), at);
  assert.ok(!away.it.messages.includes(SAYS.explodes));
});

// The colossal hydra

const HYDRA = require("../plugins/npcs/data/hydras.json").colossal;

test("a colossal hydra switches style every three attacks and throws lightning after every five", (t) => {
  const f = fight(t, "COLOSSAL_HYDRA", { gap: 3 });
  misses(t);
  f.tick(95);
  const kinds = f.log.attacks.slice(0, 14).map(([, id]) => ({ 7010: "magic", 7008: "ranged", 8759: "lightning" })[id]);
  const [a, b] = kinds[0] === "magic" ? ["magic", "ranged"] : ["ranged", "magic"];
  assert.deepEqual(kinds, [a, a, a, b, b, "lightning", b, a, a, a, b, "lightning", b, b]);
  assert.ok(gaps(f.log.attacks).every((gap) => gap === 6));
});

test("its lightning splits in two, and paralyses a player it catches for 4 ticks", async (t) => {
  const f = fight(t, "COLOSSAL_HYDRA", { gap: 3 });
  misses(t);
  highest(t);
  const [thrown, ball] = f.next(f.log.shots, ({ id }) => id === 1664);
  assert.deepEqual(ball.to, FIELD);
  f.tick(3);
  assert.equal(f.at(f.log.shots, thrown + 3).filter(({ id }) => id === 1665).length, 2);
  const [caught, damage] = f.next(f.log.hurt, (hurt) => hurt > 0);
  assert.equal(damage, HYDRA.special.max);
  // Each appears three tiles off, a tick after the split and one after that, and comes a tile a tick.
  assert.equal(caught, thrown + 7);
  assert.ok(f.it.messages.includes(HYDRA.special.message));
  let held = 0;
  for (; held < 12 && String(xy(f.it.getLocation())) === String(FIELD); held++) {
    await walk(f.it, [FIELD[0] - 6, FIELD[1]]);
    f.tick();
  }
  // The second current catches them a tick after the first.
  assert.equal(held, 1 + HYDRA.special.paralyseTicks, "4 ticks from the last");
});
