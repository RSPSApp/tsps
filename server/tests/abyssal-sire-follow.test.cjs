// Run after `yarn build`: node --test tests/abyssal-sire-follow.test.cjs
//
// The Abyssal Sire in phase 2 walks after its player, as recorded on live OSRS (docs/abyssal-sire.md,
// "Following the player"; rsprox 2126, 2129 and 2188, and private recordings 1000302 and 1000627). The
// player tiles below are those recordings', tick by tick, and so are the Sire's where `tilesPerTick` is 1:
// they are older than Poll 84 (30 April 2025), which raised its speed to the player's running pace (Wiki).
// Tests without it run at that speed, 2 tiles a tick.
//
// The real plugin, chamber, map, NPC and movement, ticked in World's order: the fight's task, the
// NPC's turn, then the player's step.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Combat } = require("../dist/game/content/combat/Combat");
const Common = require("../plugins/bosses/abyssalsire/Common.AbyssalSire");
const { Fight, PHASE } = require("../plugins/bosses/abyssalsire/Fight.AbyssalSire");
const Lairs = require("../plugins/bosses/abyssalsire/Lair.AbyssalSire");

let core;
let next = 9200;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const lair of Lairs.lairs) core.RegionManager.loadMapFiles(lair.sireTile.getX(), lair.sireTile.getY() - 15);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });

/** Phase 2 in a real chamber: the Sire at `sireAt`, the player at `playerAt`, its next attack in `attackIn` ticks. */
function phase2(t, { lair: name = "south-west", sireAt, playerAt, attackIn = 100, real = false, tilesPerTick = null }) {
  let cycle = 7000 + next * 100;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const { phase2: data } = Common.data;
  if (tilesPerTick != null) {
    const shipped = data.tilesPerTick;
    data.tilesPerTick = tilesPerTick;
    t.after(() => { data.tilesPerTick = shipped; });
  }
  const lair = Lairs.lairs.find((entry) => entry.name === name);
  lair.reset();
  const player = new Player(new PlayerSession(channel()));
  player.setIndex(next++);
  player.setUsername("sire" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(...playerAt, 0));
  player.needsPlacement = false;
  player.setHitpoints(99);
  const fight = new Fight(lair, player);
  lair.fight = fight;
  t.after(() => lair.reset());
  const { sire } = lair;
  sire.teleportInView(new core.Location(...sireAt, 0));
  fight.phase = PHASE.TO_PHASE_2;
  fight.startPhase2();
  fight.attackAt = attackIn;
  const attacks = [];
  if (!real) fight.phase2Attack = () => attacks.push(fight.tick);
  /** One tick, the player on `to` by its end; returns the Sire's tile. */
  const tick = (to = null) => {
    cycle++;
    sire.setNeedsPlacement(false);
    fight.process();
    sire.process();
    if (to) player.setLocation(new core.Location(...to, 0));
    return [sire.getLocation().getX(), sire.getLocation().getY()];
  };
  /** A hit of 1 by the player (ranged unless `method` says otherwise), through the Sire's hit queue and the plugin's hit hook. */
  const shoot = (method = core.CombatFactory.RANGED_COMBAT, config = {}) => {
    const { CombatFactory, PendingHit } = core;
    const hit = new PendingHit(player, sire, method, { delay: 0, rollAccuracy: false, ...config });
    CombatFactory.applyStyleDamage(hit, 1);
    sire.getCombat().getHitQueue().addPendingHit(hit, cycle);
  };
  const playerTile = () => [player.getLocation().getX(), player.getLocation().getY()];
  return { lair, fight, sire, player, attacks, tick, shoot, playerTile };
}

test("a player more than 3 tiles from its body is followed from the tick after, on the recorded tiles (2126 t485-517)", (t) => {
  const f = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4778], tilesPerTick: 1 });
  assert.deepEqual(f.tick(), [2967, 4781], "3 tiles away it stands");
  assert.deepEqual(f.tick([2969, 4777]), [2967, 4781], "t485: the player's step is seen the tick after");
  assert.deepEqual(f.tick(), [2968, 4780], "t486");
  assert.deepEqual(f.tick(), [2968, 4780]);
  assert.deepEqual(f.tick([2969, 4775]), [2968, 4780], "t489");
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2969, 4779], [2969, 4778], [2969, 4778]], "t490-492");
  f.tick([2969, 4773]);
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2969, 4777], [2969, 4776], [2969, 4776]], "t496-498");
  assert.ok(f.sire.getInteractingMobile() === f.player);
});

test("the same in the north-west chamber, over a tentacle's tiles (1000627 t1970-1973)", (t) => {
  const f = phase2(t, { lair: "north-west", sireAt: [2977, 4845], playerAt: [2979, 4842], tilesPerTick: 1 });
  f.tick([2979, 4840]);
  assert.deepEqual([f.tick([2979, 4838]), f.tick([2979, 4840]), f.tick([2979, 4842])], [[2978, 4844], [2979, 4843], [2979, 4843]]);
});

test("it attacks on the tick its step brings it within 3 tiles, not from further (2126 t479-486, 2188 t2611)", (t) => {
  const near = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4777], attackIn: 1 });
  near.tick();
  assert.deepEqual(near.attacks, [1], "4 tiles away: a step, and the attack with it");
  const far = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4775], attackIn: 1, tilesPerTick: 1 });
  far.tick();
  assert.deepEqual(far.attacks, [], "6 tiles away it only walks");
  far.tick();
  far.tick();
  assert.deepEqual(far.attacks, [3], "and attacks once it is 3 away");
});

test("it goes 2 tiles a tick, stops 3 away, and a running player can't outpace it (Wiki, 30 April 2025: their running pace)", (t) => {
  const f = phase2(t, { sireAt: [2969, 4781], playerAt: [2969, 4778] });
  const gap = () => Common.distanceToFootprint(f.player.getLocation(), f.sire);
  assert.equal(gap(), 3);
  for (let y = 4776; y >= 4770; y -= 2) {
    const before = f.sire.getLocation().getY();
    f.tick([2969, y]);
    assert.ok(before - f.sire.getLocation().getY() <= 2);
    assert.equal(gap(), 5, "the 2 tiles they ran this tick, which it sees on its next turn");
  }
  assert.deepEqual([f.tick(), f.tick()], [[2969, 4773], [2969, 4773]], "3 away it stands");
  f.tick([2969, 4769]);
  assert.deepEqual(f.tick(), [2969, 4772], "4 away: one tile is enough");
});

test("its second tile a tick turns towards the player too, is seen as a run, and stops at a wall (2129 t1126-1130's wall)", (t) => {
  const f = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4775] });
  assert.deepEqual(f.tick(), [2969, 4779], "the tiles of 1762 t1087-1089, both on one tick");
  assert.notEqual(f.sire.getRunningDirection().getId(), -1);
  const wall = phase2(t, { sireAt: [2970, 4778], playerAt: [2970, 4770] });
  assert.deepEqual([wall.tick(), wall.tick()], [[2970, 4777], [2970, 4777]]);
});

test("over the player it steps off, without attacking (2188 t5928-5930)", (t) => {
  const picks = [[-1, 0], [0, 1]];
  t.mock.method(Combat, "pickStepOffDirection", () => picks.shift());
  const f = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4781], attackIn: 1 });
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2966, 4781], [2966, 4782], [2966, 4782]]);
  assert.deepEqual(f.attacks, [3], "the attack waits until it is off them");
});

test("a player attacking it from under it holds it there (red X; 25 of 25 such ticks)", (t) => {
  t.mock.method(Combat, "pickStepOffDirection", () => [-1, 0]);
  const f = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4781] });
  f.player.setLastInteractedNpc(f.sire);
  t.mock.method(f.player.getCombat(), "getTarget", () => f.sire);
  assert.deepEqual(f.tick(), [2967, 4781]);
});

test("a player 24 tiles from its alcove is let go until they are back (2126 t537-542)", (t) => {
  const f = phase2(t, { sireAt: [2969, 4772], playerAt: [2971, 4771], attackIn: 1, tilesPerTick: 1 });
  f.tick([2971, 4767]);
  f.attacks.length = 0;
  f.fight.attackAt = 0;
  assert.deepEqual([f.tick(), f.tick(), f.tick([2969, 4782])], [[2969, 4772], [2969, 4772], [2969, 4772]]);
  assert.ok(f.sire.getInteractingMobile() === null, "t539: it faces nobody");
  assert.deepEqual(f.attacks, []);
  assert.deepEqual([f.tick(), f.tick()], [[2969, 4773], [2969, 4774]], "t542-543: after them again");
  assert.ok(f.sire.getInteractingMobile() === f.player);
});

test("23 tiles from its alcove it still comes (2129 t1131-1133)", (t) => {
  const f = phase2(t, { sireAt: [2970, 4777], playerAt: [2968, 4768], tilesPerTick: 1 });
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2969, 4776], [2968, 4775], [2968, 4774]]);
});

test("a wall across its way stops it, the alcove's blocked floor doesn't (2129 t1126-1130)", (t) => {
  const f = phase2(t, { sireAt: [2969, 4779], playerAt: [2970, 4772], tilesPerTick: 1 });
  assert.deepEqual(f.tick([2970, 4770]), [2970, 4778]);
  assert.deepEqual([f.tick(), f.tick(), f.tick()], [[2970, 4777], [2970, 4777], [2970, 4777]]);
});

test("a pull holds it where it stands, and phase 3 ends the walking", (t) => {
  const f = phase2(t, { sireAt: [2968, 4780], playerAt: [2969, 4777] });
  f.fight.pull();
  assert.deepEqual([f.tick([2969, 4774]), f.tick(), f.tick()], [[2968, 4780], [2968, 4780], [2968, 4780]]);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2970, 4779], "2188 t5940: beside where it stands now");
  f.fight.toPhase3();
  assert.equal(f.sire.getMovementQueue().isMovementBlocked(), true);
  assert.equal(Common.data.phase2.attackRange, 3);
});

/** Shoots until the pull has landed; the tick it started and the tile the player lands on. */
function pulled(f, method) {
  let started = null;
  for (let i = 0; i < 20; i++) {
    if (!f.fight.pulling) f.shoot(method);
    f.tick();
    if (f.fight.pulling && started === null) started = f.fight.tick;
    if (started !== null && f.fight.tick === started + 3) return { started, at: f.playerTile() };
  }
  return { started, at: null };
}

/** Whether the player could walk from `from` to `to`, found by a flood of single steps over the map. */
function walkable(from, to) {
  const queue = [from];
  const seen = new Set([String(from)]);
  for (const [x, y] of queue) {
    if (x === to[0] && y === to[1]) return true;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const next = [x + dx, y + dy];
      if (seen.has(String(next)) || Math.max(Math.abs(next[0] - to[0]), Math.abs(next[1] - to[1])) > 40) continue;
      if (!core.RegionManager.canMovestart(new core.Location(x, y, 0), new core.Location(...next, 0), 1, 1, null)) continue;
      seen.add(String(next));
      queue.push(next);
    }
  }
  return false;
}

for (const [where, sireAt, playerAt, pullsOn] of [
  ["behind a wall", [2970, 4777], [2970, 4770], 3],
  ["beside its alcove", [2967, 4781], [2959, 4780], 3],
  ["out of its chase range", [2969, 4771], [2971, 4766], 3],
]) {
  test(`a player shooting it from ${where} is pulled in (Wiki: a safespotting player is teleported to it)`, (t) => {
    const f = phase2(t, { sireAt, playerAt, attackIn: 3, real: true });
    const { started, at } = pulled(f);
    assert.equal(started, pullsOn, "the tick its next attack is due");
    assert.equal(Common.distanceToFootprint(new core.Location(...at, 0), f.sire), 1, "beside its body");
    assert.ok(walkable(at, playerAt), "on a tile they can walk back from");
  });
}

test("frozen out of reach it pulls the player who shoots it; one who doesn't is left alone", (t) => {
  const f = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4775], attackIn: 2, real: true });
  core.CombatFactory.freeze(f.sire, 50);
  for (let i = 0; i < 6; i++) assert.deepEqual(f.tick(), [2967, 4781], "PRE: held by the freeze");
  assert.equal(f.fight.pulling, false, "nothing hit it");
  assert.notEqual(pulled(f).started, null);
});

test("a burn's ticks don't pull a player who has stopped attacking", (t) => {
  for (const playerAt of [[2971, 4766], [2971, 4767]]) {
    const f = phase2(t, { sireAt: [2969, 4768], playerAt, attackIn: 1, real: true });
    for (let i = 0; i < 12; i++) {
      f.shoot(core.CombatFactory.RANGED_COMBAT, { statusDamage: true });
      f.tick();
      assert.equal(f.fight.pulling, false);
    }
    assert.ok(f.sire.getHitpoints() < f.sire.getMaxHitpoints(), "PRE: the burn hurt it");
    assert.notEqual(pulled(f).started, null, "an arrow does");
  }
});

test("with a step open it walks up before it pulls (1762 t1087-1089)", (t) => {
  const f = phase2(t, { sireAt: [2967, 4781], playerAt: [2969, 4776], attackIn: 1, real: true, tilesPerTick: 1 });
  f.shoot();
  assert.deepEqual([f.tick(), f.fight.pulling], [[2968, 4780], false]);
  f.shoot();
  assert.deepEqual([f.tick(), f.fight.pulling], [[2969, 4779], true]);
});

test("a pull never lands the player where they can't walk off", (t) => {
  for (const [sireAt, playerAt] of [[[2975, 4775], [2975, 4772]], [[2976, 4775], [2976, 4772]], [[2975, 4774], [2975, 4771]], [[2977, 4774], [2979, 4771]]]) {
    const f = phase2(t, { sireAt, playerAt, attackIn: 1, real: true });
    const { at } = pulled(f);
    assert.ok(at, `pulled from ${playerAt}`);
    assert.equal(Common.distanceToFootprint(new core.Location(...at, 0), f.sire), 1, "beside its body");
    assert.ok(walkable(at, [2970, 4772]), `${at} leads back to the middle`);
  }
});

for (const [what, sireY, style] of [["melee beside it", 4768, "MELEE_COMBAT"], ["a bow beside it", 4768, "RANGED_COMBAT"], ["a bow 2 tiles off", 4769, "RANGED_COMBAT"]]) {
  test(`let go, a player hitting it with ${what} is pulled in, and it still faces nobody after`, (t) => {
    const f = phase2(t, { sireAt: [2969, sireY], playerAt: [2971, 4767], attackIn: 3, real: true });
    for (let i = 0; i < 5; i++) f.tick();
    assert.equal(f.fight.pulling, false, "PRE: let go, and left alone while they don't hit it");
    assert.ok(f.sire.getInteractingMobile() === null);
    const { started, at } = pulled(f, core.CombatFactory[style]);
    assert.notEqual(started, null);
    assert.ok(at);
    for (let i = 0; i < 6; i++) f.tick();
    const lost = Common.distanceToFootprint(f.player.getLocation(), f.sire, f.lair.sireTile) > Common.data.phase2.chaseRange;
    assert.ok(f.sire.getInteractingMobile() === (lost ? null : f.player));
  });
}
