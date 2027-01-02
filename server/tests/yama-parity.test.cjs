// node --test tests/yama-parity.test.cjs
//
// Yama against the live recordings (RSProx, rev 243, 4 kills; docs/yama.md "Live parity"): glyph absorb timing, the
// same-tick immunity, the relight, the hazard counts and geometry, the stones' reach, the flare's heal and the Judge's
// fire spell. Fake fight and player: the pieces under test take only what they use.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const Common = require("../plugins/bosses/yama/Common.Yama");

const placed = [];
let worldCycle = 1000;
Common.init({
  core: {
    ChatType: { SPAM: 105 },
    GameObject: class { constructor(id, tile) { this.id = id; this.tile = tile; } },
    ObjectManager: { register: (object) => placed.push(object) },
    Animation: class { constructor(id) { this.id = id; } },
    World: { getProcessCycle: () => worldCycle },
    PrayerHandler: { PROTECT_FROM_MAGIC: "magic", PROTECT_FROM_MISSILES: "ranged", PROTECT_FROM_MELEE: "melee", isActivated: (player, prayer) => player.prayer === prayer, deactivatePrayer() {} },
  },
});

const Hits = require("../plugins/bosses/yama/Hits.Yama");
const { withRolls } = require("./helpers/roll-hit.cjs");
const Glyphs = require("../plugins/bosses/yama/Glyphs.Yama");
const Hazards = require("../plugins/bosses/yama/Hazards.Yama");
const Judge = require("../plugins/bosses/yama/Judge.Yama");
const Throne = require("../plugins/bosses/yama/Throne.Yama");

const hits = [];
Hits.graphic = (id, options) => ({ id, ...options });
Hits.damage = (_player, amount, options) => { hits.push(["damage", amount, options?.soaked ?? false]); return amount; };
Hits.drainPrayer = (_player, amount) => hits.push(["drain", amount]);
const sounds = [];
Hits.sound = (_player, spec) => sounds.push(spec);
Hits.tileGraphic = (_player, location, id, options) => hits.push(["tile", location[0], location[1], options?.delay]);

/** A fight reduced to its tick: `step()` runs the glyphs, then the due events, as Fight.process does. */
function fakeFight(position) {
  const messages = [];
  const fight = {
    tick: 100,
    state: "fighting",
    phase: 1,
    immunity: { fire: 0, shadow: 0 },
    glyphs: [],
    waves: [],
    streaks: [],
    events: [],
    session: { tile: (tile) => tile, worldTile: (tile) => tile, area: null },
    player: {
      at: position,
      getLocation() { return this.at; },
      sendMessage: (text) => messages.push(text),
      performAnimation(animation) { this.animations.push(animation.id); },
      getPacketSender: () => ({ sendSound() {}, sendTypedMessage: (_type, text) => messages.push(text) }),
      animations: [],
    },
    messages,
    at(ticks, action) { this.events.push({ tick: this.tick + Math.max(1, ticks), action }); },
    step() {
      this.tick++;
      Glyphs.process(this);
      const due = this.events.filter((event) => event.tick <= this.tick);
      this.events = this.events.filter((event) => event.tick > this.tick);
      for (const event of due) event.action();
    },
  };
  return fight;
}

const centre = (glyph) => [glyph.tile[0] + 1, glyph.tile[1] + 1];

test("a glyph is absorbed on the first tick the player is seen on its centre", () => {
  const fight = fakeFight([0, 0]);
  Glyphs.light(fight, "fire");
  const glyph = fight.glyphs[0];
  fight.step();
  assert.equal(glyph.lit, true);
  fight.player.at = centre(glyph);
  fight.step();
  assert.equal(glyph.lit, false);
  assert.ok(fight.messages.includes(Common.data.glyphs.messages.absorb[glyph.element]));
  assert.ok(Glyphs.immune(fight, glyph.element));
});

test("a special landing on the tick of the absorb is blocked", () => {
  const fight = fakeFight([0, 0]);
  Glyphs.light(fight, "shadow");
  const glyph = fight.glyphs[0];
  let blocked = null;
  fight.at(2, () => { blocked = Glyphs.immune(fight, glyph.element); });
  fight.step();
  fight.player.at = centre(glyph);
  fight.step();
  assert.equal(blocked, true);
});

test("an absorbed glyph lights again 96 ticks later, and not in the next phase", () => {
  const fight = fakeFight([0, 0]);
  Glyphs.light(fight, "fire");
  const glyph = fight.glyphs[0];
  fight.player.at = centre(glyph);
  fight.step();
  const absorbedAt = fight.tick;
  fight.player.at = [0, 0];
  while (fight.tick < absorbedAt + 95) fight.step();
  assert.equal(glyph.lit, false);
  fight.step();
  assert.equal(glyph.lit, true);
  assert.equal(fight.tick, absorbedAt + 96);

  const stale = fight.glyphs[1];
  fight.player.at = centre(stale);
  fight.step();
  fight.player.at = [0, 0];
  fight.glyphs = [];
  while (fight.events.length) fight.step();
  assert.equal(stale.lit, false);
});

/** What a streak shows tick by tick, from its lit start tile. */
function runStreak(streak, ticks) {
  const fight = fakeFight([0, 0]);
  fight.streaks.push({ stepsRun: 0, tiles: [], wait: Common.data.hazards.streak.warnTicks, ...streak });
  const shown = [];
  for (let i = 0; i < ticks; i++) {
    hits.length = 0;
    Hazards.process(fight);
    shown.push(hits.filter(([kind]) => kind === "tile").map(([, x, , delay]) => [x, delay]));
  }
  return shown;
}

test("a fire streak waits 3 ticks on its start tile, then crosses 2 tiles a tick to the tile before the far start", () => {
  const shown = runStreak({ y: 10069, start: 1492, dir: 1, far: 1513 }, 30);
  assert.deepEqual(shown.slice(0, 3), [[[1492, 15]], [[1492, 15]], [[1492, 15]]]);
  // The first tile of the move alone at 30 cycles, then two a tick at 15 and 30.
  assert.deepEqual(shown[3], [[1493, 30]]);
  assert.deepEqual(shown[4], [[1494, 15], [1495, 30]]);
  const last = shown.filter((tick) => tick.length).pop();
  assert.equal(Math.max(...shown.flat().map(([x]) => x)), 1512);
  assert.ok(last.length >= 1);
  const running = shown.slice(3).filter((tick) => tick.length).length;
  assert.equal(running, 11);
});

// Live (rev 243, 940002:227 and 940004:315): 54 sets, one of 5 and one of 10 streaks, neither under a contract.
test("a set of fire streaks is 5 to 10 on distinct rows, each from an end its row has", () => {
  const fight = fakeFight([0, 0]);
  const counts = new Set();
  for (let i = 0; i < 400; i++) {
    fight.streaks = [];
    Hazards.streaks(fight);
    counts.add(fight.streaks.length);
    assert.equal(new Set(fight.streaks.map((streak) => streak.y)).size, fight.streaks.length);
    for (const streak of fight.streaks) {
      const lane = Common.data.hazards.streak.lanes.find(([y]) => y === streak.y);
      assert.ok(lane.includes(streak.start) && streak.start != null);
    }
  }
  assert.deepEqual([...counts].sort((a, b) => a - b), [5, 6, 7, 8, 9, 10]);
});

// Live: 5 and 10 were 2 of 54 sets, 7 or 8 were 33 of 54; a uniform draw gave 5 and 10 a third of the time.
test("a set's size is drawn by the live counts: 5 and 10 are rare, 7 and 8 common", () => {
  const fight = fakeFight([0, 0]);
  const seen = new Map();
  const draws = 6000;
  for (let i = 0; i < draws; i++) {
    fight.streaks = [];
    Hazards.streaks(fight);
    seen.set(fight.streaks.length, (seen.get(fight.streaks.length) ?? 0) + 1);
  }
  const share = (...sizes) => sizes.reduce((sum, size) => sum + (seen.get(size) ?? 0), 0) / draws;
  assert.ok(seen.get(5) > 0 && seen.get(10) > 0, "5 and 10 still occur");
  assert.ok(share(5, 10) < 0.08, `5 or 10 ${share(5, 10)}`);
  assert.ok(share(7, 8) > 0.5, `7 or 8 ${share(7, 8)}`);
});

test("a streak on a one-way lane (no far start) ends at the floor's edge instead of running on", () => {
  const fight = fakeFight([1503, 10078]);
  fight.lastTile = [1503, 10078];
  fight.streaks.push({ y: 10068, start: 1488, dir: 1, far: null, wait: 0, stepsRun: 0, tiles: [] });
  let ticks = 0;
  while (fight.streaks.length && ticks < 100) { Hazards.process(fight); ticks++; }
  assert.equal(fight.streaks.length, 0, "the streak ends");
  assert.ok(ticks < 20, `after ${ticks} ticks`);
  assert.ok(Hazards.onFloor(1506, 10068) && !Hazards.onFloor(1507, 10068));
});

// Live (940001:2187-2202): off-floor tiles keep their place in the timing but get no map animation.
test("a fire streak draws only its floor tiles, keeping its timing across the gaps", () => {
  // Row 10088 from the east (1519): floor 1498-1507, so nothing until 1507 and 1506, 9 ticks in, then on to 1498.
  const east = runStreak({ y: 10088, start: 1519, dir: -1, far: 1497 }, 16);
  assert.deepEqual(east.slice(0, 3), [[[1519, 15]], [[1519, 15]], [[1519, 15]]]);
  assert.deepEqual(east.slice(3, 9), [[], [], [], [], [], []]);
  assert.deepEqual(east[9], [[1507, 15], [1506, 30]]);
  assert.deepEqual(east[13], [[1499, 15], [1498, 30]]);
  assert.deepEqual(east.slice(14), [[], []]);
  // Row 10086 from the west (1491): floor 1492 and 1495-1515, so 1492, a tick with nothing (1493, 1494), then 1495 on.
  const west = runStreak({ y: 10086, start: 1491, dir: 1, far: 1516 }, 6);
  assert.deepEqual(west.slice(3), [[[1492, 30]], [], [[1495, 15], [1496, 30]]]);
});

test("a fire streak's hit stuns the player: damage and a bind of 3 ticks", () => {
  assert.equal(Common.data.hazards.streak.bindTicks, 3);
  const fight = fakeFight([1494, 10069]);
  fight.lastTile = [1494, 10069];
  const rooted = [];
  Hits.root = (_player, ticks) => rooted.push(ticks);
  fight.streaks.push({ y: 10069, start: 1492, dir: 1, far: 1513, wait: 0, stepsRun: 1, tiles: [] });
  Hazards.process(fight);
  assert.deepEqual(rooted, [3]);
  // Captured: "You've been seared to the ground!" and the shock animation 3170 with it, 17 to 20.
  assert.deepEqual(fight.messages, [Common.data.hazards.streak.message]);
  assert.deepEqual(fight.player.animations, [3170]);
  assert.deepEqual(Common.rulesFor(null).streak.damage, [16, 20]);
});

test("one jump reaches any stone within three tiles, back and sideways included, and the client's angle", () => {
  assert.equal(Judge.JUMP_REACH, 3);
  // As recorded: 0 south, 512 west, 1024 north, 1536 east.
  assert.equal(Judge.jumpAngle(0, 1), 1024);
  assert.equal(Judge.jumpAngle(0, -1), 0);
  assert.equal(Judge.jumpAngle(1, 0), 1536);
  assert.equal(Judge.jumpAngle(-1, 0), 512);
});

test("the flare's heal splat and bar, and the surge's first-cast share, are in the data", () => {
  const { flares, judge } = Common.data;
  assert.equal(flares.healSplat, 6);
  assert.deepEqual(flares.healthBar, { id: 2, width: 40 });
  assert.equal(judge.surge.firstOnlyShare > 0 && judge.surge.firstOnlyShare < 1, true);
});

// ------------------------------------------------------------------ the rotation, run through the fight's own tick

const Attacks = require("../plugins/bosses/yama/Attacks.Yama");
const Flares = require("../plugins/bosses/yama/Flares.Yama");
const { Fight } = require("../plugins/bosses/yama/Fight.Yama");

/**
 * Yama's turns through the fight's own tick (Attacks, hazards, his hold), against a fake Yama and player. Each turn is
 * { kind, element, hazard }: what he did, and the hazard sent since his last special.
 */
function runRotation(firstSpecial, flareChoice, specials) {
  const saved = { ...Hazards };
  const savedFlares = { spawn: Flares.spawn, process: Flares.process };
  const savedAttack = Attacks.attack;
  const log = [];
  const turns = [];
  const held = [];
  Hazards.wave = () => log.push("wave");
  Hazards.streaks = () => log.push("streaks");
  Flares.spawn = () => {};
  Flares.process = () => {};
  Attacks.attack = (fight) => {
    const kind = savedAttack(fight);
    turns.push({ tick: fight.tick, kind, element: fight.rotation.lastSpecial, hazard: kind === "standard" ? null : log.splice(0).pop() ?? null });
    return kind;
  };
  Hits.strike = () => ({ getTotalDamage: () => 0, isAccurate: () => false });
  Hits.projectile = () => {};
  Hits.randomInt = () => 0;
  Common.core.Animation = class { constructor(id) { this.id = id; } };
  const place = { getX: () => 1501, getY: () => 10076, getZ: () => 0 };
  const queue = { setBlockMovement(value) { held.push([fight.tick, value]); return this; }, reset() {} };
  const fight = Object.assign(Object.create(Fight.prototype), {
    tick: 0, state: "fighting", phase: 1, stopped: false, events: [], flares: [], waves: [], streaks: [], glyphs: [],
    immunity: { fire: 0, shadow: 0 }, hazardAt: Infinity, hazardTurn: 0, stillUntil: 0, stance: "melee", pendingTransition: false,
    rules: Common.rulesFor(null), speed: 8, nextAttackTick: 1,
    session: { tile: (tile) => tile, worldTile: (tile) => tile },
    yama: {
      isRegistered: () => true, getHitpoints: () => 2500, getInteractingMobile: () => fight.player, setMobileInteraction() {},
      getLocation: () => place, getSize: () => 5, performAnimation() {}, performGraphic() {}, forceChat() {},
      getMovementQueue: () => queue, setDefenceBonusOverrides() {},
    },
    player: {
      getLocation: () => ({ getX: () => 1520, getY: () => 10100, getZ: () => 0 }), performGraphicInSlot() {}, performGraphic() {},
      sendMessage() {},
    },
  });
  try {
    fight.flareChoice = flareChoice;
    let opening;
    do {
      delete fight.openingElement;
      opening = Attacks.startRotation(fight);
    } while (opening !== firstSpecial);
    fight.hazardTurn = Attacks.firstHazardTurn(opening);
    let after = 6;
    while (after > 0) {
      if (turns.filter((turn) => turn.kind !== "standard").length >= specials) after--;
      fight.tick++;
      const due = fight.events.filter((event) => event.tick <= fight.tick);
      fight.events = fight.events.filter((event) => event.tick > fight.tick);
      for (const event of due) event.action();
      fight.fightTick();
    }
    return { turns, held };
  } finally {
    Object.assign(Hazards, saved);
    Object.assign(Flares, savedFlares);
    Attacks.attack = savedAttack;
  }
}

const specialsOf = (run) => run.turns.filter((turn) => turn.kind !== "standard");

test("the hazard before each special alternates from the first, a wave after a fire opening special and streaks after a shadow one", () => {
  for (const [first, expected] of [["fire", ["wave", "streaks", "wave", "streaks", "wave"]], ["shadow", ["streaks", "wave", "streaks", "wave", "streaks"]]]) {
    const specials = specialsOf(runRotation(first, 0, 6));
    assert.equal(specials[0].hazard, null, "none before the phase's first");
    assert.deepEqual(specials.slice(1, 6).map((turn) => turn.hazard), expected, `${first} first`);
  }
});

test("the flares are an extra special: they take a turn and a hazard but no element's turn", () => {
  const name = (turn) => (turn.kind === "flares" ? "flares" : turn.element);
  // Captured, opening shadow, flares before the 2nd shadow special: S F flares S F S, hazards streaks wave streaks wave streaks.
  const shadow = specialsOf(runRotation("shadow", 0, 6));
  assert.deepEqual(shadow.map(name), ["shadow", "fire", "flares", "shadow", "fire", "shadow"]);
  assert.deepEqual(shadow.slice(1).map((turn) => turn.hazard), ["streaks", "wave", "streaks", "wave", "streaks"]);
  // Opening fire, flares before the 1st shadow special: F flares S F S F, hazards wave streaks wave streaks wave.
  const fire = specialsOf(runRotation("fire", 0, 6));
  assert.deepEqual(fire.map(name), ["fire", "flares", "shadow", "fire", "shadow", "fire"]);
  assert.deepEqual(fire.slice(1).map((turn) => turn.hazard), ["wave", "streaks", "wave", "streaks", "wave"]);
  // The other roll: before the 3rd shadow special after a shadow opening, the 2nd after fire.
  assert.deepEqual(specialsOf(runRotation("shadow", 1, 6)).map(name), ["shadow", "fire", "shadow", "fire", "flares", "shadow"]);
  assert.deepEqual(specialsOf(runRotation("fire", 1, 6)).map(name), ["fire", "shadow", "fire", "flares", "shadow", "fire"]);
});

test("the flares come again every third shadow turn, their own counting as one", () => {
  const places = (run) => specialsOf(run).map((turn, i) => (turn.kind === "flares" ? i + 1 : null)).filter(Boolean);
  // Shadow opening, flares before the 2nd shadow turn (the 3rd special): shadow turns are S, flares, S, S, flares: the 3rd
  // and 8th specials (a player expected them on the 4th shadow special, the 8th turn).
  assert.deepEqual(places(runRotation("shadow", 0, 14)).slice(0, 2), [3, 8]);
  // Fire opening, flares before the 1st shadow turn: flares, S, S, flares: the 2nd and 7th specials.
  assert.deepEqual(places(runRotation("fire", 0, 14)).slice(0, 2), [2, 7]);
});

test("a fight's second phase opens as its first did: the same element, so the same glyphs", () => {
  for (let i = 0; i < 20; i++) {
    const fight = {};
    const first = Attacks.startRotation(fight);
    for (let phase = 0; phase < 3; phase++) assert.equal(Attacks.startRotation(fight), first);
  }
});

test("Yama stands still 3 ticks from a standard attack and 4 from a special, and then goes after the challenger", () => {
  const run = runRotation("fire", 0, 3);
  // His first turn, a standard attack on tick 1: held at once, let go on tick 4.
  assert.deepEqual(run.held.slice(0, 2), [[1, true], [4, false]]);
  for (const turn of run.turns) {
    const held = run.held.findIndex(([tick, value]) => tick === turn.tick && value);
    assert.ok(held >= 0, `held on tick ${turn.tick}`);
    const [released] = run.held.slice(held + 1).find(([, value]) => !value);
    assert.equal(released - turn.tick, turn.kind === "special" ? 4 : 3, `${turn.kind} on tick ${turn.tick}`);
  }
});

/** A tile as the engine's Location: an array that can clone itself. */
function at(tile) {
  const location = [...tile];
  location.getX = () => tile[0];
  location.getY = () => tile[1];
  location.clone = () => at(tile);
  return location;
}

test("the Judge casts its first fire surges a tick after the landing, then every 4 ticks, each with no options", () => {
  const casts = [];
  const spawned = [];
  const fight = {
    state: "judge", tick: 0, stopped: false,
    session: {
      worldTile: (tile) => tile,
      tile: (tile) => tile,
      spawn: () => {
        const npc = {
          setFlag() {}, setHitpoints(value) { npc.hitpoints = value; }, setTypeCustomisation(value) { npc.type = value; },
          isRegistered: () => true, exactMove() {},
        };
        spawned.push(npc);
        return npc;
      },
    },
    player: { getLocation: () => at([1480, 10085]) },
    judge: { npc: { performAnimation: () => casts.push(fight.tick) }, surges: [], casts: 0, tick: 0, onPlatform: false },
    rules: Common.rulesFor(null),
  };
  Common.core.Animation = class { constructor(id) { this.id = id; } };
  for (let i = 1; i <= 10; i++) {
    fight.tick = i;
    Judge.process(fight);
    Judge.cast(fight);
  }
  assert.deepEqual(casts, [2, 6, 10]);
  // No options in the menu, but still targetable: a water spell can put one out (Wiki).
  assert.ok(spawned.length >= 5 && spawned.every((npc) => npc.untargetable === undefined && npc.type?.noOps === true && npc.hitpoints === 100));
});

/** A fake pending hit of `rolls`, whose parts record the splat they were given. */
function fakeStrike(strike, ...rolls) {
  const parts = rolls.map((roll) => ({
    damage: roll, splat: null, getDamage() { return this.damage; }, setDamage(value) { this.damage = value; },
    setSplatTypes(mine, others) { this.splat = [mine, others]; },
  }));
  return withRolls({ parts, __yamaStrike: strike, getHits: () => parts, updateTotalDamage() {}, getTotalDamage: () => parts.reduce((sum, part) => sum + part.damage, 0) });
}

function landing(hit, player) {
  let handler;
  Hits.attachHits({ onPlayerHitModify: (fn) => { handler = fn; }, onCustomEvent() {} });
  handler({ player, hit });
}

test("Yama's cast reads the protection prayer and the glyph as it lands, not as it was cast", () => {
  const player = { prayer: null };
  const hit = fakeStrike({ style: "magic", penetration: 0, guard: null }, 18);
  // Cast with the prayer off; switched on by the landing tick (captured: that tick's click counts).
  player.prayer = "magic";
  landing(hit, player);
  assert.equal(hit.parts[0].damage, 0);
  // Prayed against another style: the roll stands.
  const other = fakeStrike({ style: "magic", penetration: 0, guard: null }, 18);
  landing(other, { prayer: "ranged" });
  assert.equal(other.parts[0].damage, 18);
  // The glyph that is up as it lands soaks it up, with its own splat, prayer or not; a glyph gone by then does not.
  const soaked = fakeStrike({ style: "magic", penetration: 0, guard: () => true }, 18);
  landing(soaked, { prayer: null });
  assert.equal(soaked.parts[0].damage, 0);
  assert.deepEqual(soaked.parts[0].splat, [Common.data.glyphs.blockSplat.mine, Common.data.glyphs.blockSplat.others]);
  const gone = fakeStrike({ style: "magic", penetration: 0, guard: () => false }, 18);
  landing(gone, { prayer: null });
  assert.equal(gone.parts[0].damage, 18);
  assert.equal(gone.parts[0].splat, null);
});

test("what a glyph soaks up shows the glyph's own splat (44 here), whatever it was", () => {
  assert.equal(Common.data.glyphs.blockSplat.mine, 44);
  const fight = fakeFight([0, 0]);
  fight.immunity.shadow = fight.tick + 5;
  hits.length = 0;
  Glyphs.blocked(fight, "shadow");
  assert.deepEqual(hits, [["damage", 0, true]]);
  assert.deepEqual(fight.messages, [Common.data.glyphs.messages.blocked.shadow]);
  assert.equal(Glyphs.absorbs(fight, "fire"), false);
});

test("a wave under the glyph of shadow and a streak under the glyph of fire are soaked up, with no damage, bind or prayer drop", () => {
  const rooted = [];
  Hits.root = (_player, ticks) => rooted.push(ticks);
  const fire = fakeFight([1494, 10069]);
  fire.lastTile = [1494, 10069];
  fire.immunity.fire = fire.tick + 5;
  fire.streaks.push({ y: 10069, start: 1492, dir: 1, far: 1513, wait: 0, stepsRun: 1, tiles: [] });
  hits.length = 0;
  Hazards.process(fire);
  assert.deepEqual(hits.filter(([kind]) => kind === "damage"), [["damage", 0, true]]);
  assert.deepEqual(rooted, []);
  assert.deepEqual(fire.messages, [Common.data.glyphs.messages.blocked.fire]);
  assert.deepEqual(fire.player.animations, []);

  const shadow = fakeFight([1500, 10078]);
  shadow.immunity.shadow = shadow.tick + 5;
  const corner = "southEast";
  const step = Hazards.waveStep(corner, 1500, 10078);
  shadow.waves.push({ corner, start: shadow.tick - Math.floor(step / 2), last: 99, hit: false });
  hits.length = 0;
  Hazards.process(shadow);
  assert.deepEqual(hits.filter(([kind]) => kind === "damage"), [["damage", 0, true]]);
  assert.deepEqual(shadow.messages, [Common.data.glyphs.messages.blocked.shadow]);
  // Without the glyph the same wave hurts.
  const bare = fakeFight([1500, 10078]);
  bare.waves.push({ corner, start: bare.tick - Math.floor(step / 2), last: 99, hit: false });
  hits.length = 0;
  Hazards.process(bare);
  assert.ok(hits.some(([kind, , soaked]) => kind === "damage" && !soaked));
  assert.deepEqual(bare.messages, [Common.data.hazards.wave.message]);
});

test("a wave hit shuts the protection prayers for 2 ticks: refused on the next, accepted on the one after", () => {
  let hook = null;
  Hazards.attachHazards({ onPrayerDisabled: (handler) => { hook = handler; } });
  Hits.root = () => {};
  const shadow = fakeFight([1500, 10078]);
  const step = Hazards.waveStep("southEast", 1500, 10078);
  shadow.waves.push({ corner: "southEast", start: shadow.tick - Math.floor(step / 2), last: 99, hit: false });
  worldCycle = 2000;
  Hazards.process(shadow);
  const ask = (configId) => { const event = { player: shadow.player, prayer: { configId }, disabled: false }; hook(event); return event; };
  const refused = Common.data.hazards.wave.refusedMessage;
  for (const id of [4116, 4117, 4118]) {
    const event = ask(id);
    assert.equal(event.disabled, true);
    assert.equal(event.message, refused);
  }
  assert.equal(ask(4104).disabled, false);
  worldCycle = 2001;
  assert.equal(ask(4118).disabled, true);
  worldCycle = 2002;
  assert.equal(ask(4118).disabled, false);
  worldCycle = 2003;
  assert.equal(ask(4118).disabled, false);
  worldCycle = 1000;
});

test("a wave or streak still sees a glyph on the tick it fades, a cast does not (captured: wave soaked, spike of the same tick not)", () => {
  const shadow = fakeFight([1500, 10078]);
  shadow.immunity.shadow = shadow.tick + 1;
  const step = Hazards.waveStep("southEast", 1500, 10078);
  shadow.waves.push({ corner: "southEast", start: shadow.tick + 1 - Math.floor(step / 2), last: 99, hit: false });
  shadow.step();
  assert.equal(Glyphs.immune(shadow, "shadow"), false);
  hits.length = 0;
  Hazards.process(shadow);
  assert.deepEqual(hits.filter(([kind]) => kind === "damage"), [["damage", 0, true]]);
  assert.ok(shadow.messages.includes(Common.data.glyphs.messages.blocked.shadow));
  assert.ok(shadow.messages.includes(Common.data.glyphs.messages.fade.shadow));
  // The tick after, nothing is soaked.
  shadow.step();
  assert.equal(Glyphs.immune(shadow, "shadow", { fading: true }), false);
});

test("a streak's hit is 16 to 20 (captured 20, 18, 17)", () => {
  Hits.root = () => {};
  const keepRandom = Hits.randomInt;
  Hits.randomInt = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const fire = fakeFight([1494, 10069]);
    fire.lastTile = [1494, 10069];
    fire.streaks.push({ y: 10069, start: 1492, dir: 1, far: 1513, wait: 0, stepsRun: 1, tiles: [] });
    hits.length = 0;
    Hazards.process(fire);
    for (const [kind, amount] of hits) if (kind === "damage") seen.add(amount);
  }
  Hits.randomInt = keepRandom;
  assert.ok(Math.min(...seen) >= 16 && Math.max(...seen) <= 20 && seen.size > 1);
});

/** One flare exploding at the fight's tick, against a fake Yama and flare: what Yama heals and what the player takes. */
function blast(element, setup) {
  const heals = [];
  const splats = [];
  const fight = fakeFight([0, 0]);
  fight.yama = { getHitpoints: () => 1000, heal: (n) => heals.push(n), showHitsplat: (n) => splats.push(n) };
  fight.player.performGraphic = () => {};
  fight.flares = [];
  const npc = { isRegistered: () => true, getHitpoints: () => 40, performAnimation() {}, performGraphic() {}, removeHeadbar() {} };
  const flare = { npc, tile: [0, 0], element, hitpoints: 40, phase: "1" };
  fight.flares.push(flare);
  setup?.(fight);
  const keep = Hits.randomInt;
  Hits.randomInt = (low) => low;
  hits.length = 0;
  Flares.explode(fight, flare);
  const onTick = hits.map((hit) => [...hit]);
  hits.length = 0;
  fight.step();
  Hits.randomInt = keep;
  return { heals, splats, onTick, nextTick: hits.map((hit) => [...hit]), fight };
}

test("a flare heals Yama and hits a tick later; under a glyph of its element it is soaked at once and heals nothing", () => {
  const open = blast("fire");
  assert.equal(open.heals.length, 1);
  assert.deepEqual(open.splats, open.heals);
  assert.deepEqual(open.onTick, []);
  assert.deepEqual(open.nextTick.map(([kind]) => kind), ["damage"]);
  assert.equal(open.heals[0], Flares.healFor(open.nextTick[0][1]));

  const soaked = blast("fire", (fight) => { fight.immunity.fire = fight.tick + 4; });
  assert.deepEqual(soaked.heals, []);
  assert.deepEqual(soaked.splats, []);
  assert.deepEqual(soaked.onTick, [["damage", 0, true]]);
  assert.deepEqual(soaked.nextTick, []);
  assert.deepEqual(soaked.fight.messages, [Common.data.glyphs.messages.blocked.fire]);

  // Only the other element's glyph: the flare goes off as usual.
  const other = blast("fire", (fight) => { fight.immunity.shadow = fight.tick + 4; });
  assert.equal(other.heals.length, 1);
  assert.deepEqual(other.nextTick.map(([kind]) => kind), ["damage"]);
});

test("a glyph absorbed on the flare's own tick does not soak it (captured), one already up does", () => {
  const absorbedNow = blast("shadow", (fight) => {
    fight.priorImmunity = { shadow: { tick: fight.tick, until: 0 } };
    fight.immunity.shadow = fight.tick + 10;
  });
  assert.equal(absorbedNow.heals.length, 1);
  assert.deepEqual(absorbedNow.nextTick.map(([kind]) => kind), ["damage"]);
  const renewed = blast("shadow", (fight) => {
    fight.priorImmunity = { shadow: { tick: fight.tick, until: fight.tick + 3 } };
    fight.immunity.shadow = fight.tick + 10;
  });
  assert.deepEqual(renewed.heals, []);
  assert.deepEqual(renewed.onTick, [["damage", 0, true]]);
});

test("inside the domain the challenger sees NPCs across it (throne from the arrival tile, the Judge from afar), and gets the old distance back", () => {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const arrival = Common.data.domain.arrival;
  const throne = Common.data.domain.throne.tile;
  const wide = Common.data.domain.npcViewDistance;
  assert.ok(wide >= Math.abs(throne[1] - arrival[1]), "the throne is 39 tiles from the arrival");
  assert.ok(wide >= 48, "the Judge's lava at (1478, 10098) from the south of the arena");
  let distance = 15;
  const player = {
    getNpcViewDistance: () => distance,
    setNpcViewDistance: (value) => { distance = value; },
    getPacketSender: () => ({ sendVarbit() {} }),
    setAttribute() {},
  };
  const session = Object.create(Domain.Session.prototype);
  Object.assign(session, { player, previousViewDistance: null, fight: null, ended: false, area: { isDestroyed: () => true } });
  session.widenView();
  assert.equal(distance, wide);
  session.end();
  assert.equal(distance, 15);
});

test("the kill has no jingle, and the special-loot sound only for a unique", () => {
  const { kill } = Common.data;
  assert.equal(kill.jingle, undefined);
  const soundOf = (id) => kill.lootSounds.find(({ items }) => items.includes(id))?.id;
  assert.deepEqual([30765, 30803, 30763].map(soundOf), [6765, 6765, 6765], "the shards, the dossier and the lockbox");
  assert.deepEqual([30750, 30753, 30756, 30759].map(soundOf), [10224, 10224, 10224, 10224], "the oathplate armour and the horn");
  for (const id of [1604, 1127, 12701, 30771]) assert.equal(soundOf(id), undefined);
});

test("the cavern shakes on the Judge's 5th cast and again on its 10th: the camera, a rumble, and a hit 2 ticks on", () => {
  const log = [];
  const sender = {
    sendCameraShake: (axis, random) => log.push(["shake", axis, random]),
    sendCameraReset: () => log.push(["reset"]),
    sendVarbit: (id, value) => log.push(["varbit", id, value]),
  };
  const fight = {
    state: "judge", tick: 0, stopped: false, events: [],
    session: { worldTile: (tile) => tile, tile: (tile) => tile, spawn: () => null },
    player: { getLocation: () => at([1480, 10085]), getPacketSender: () => sender },
    judge: { npc: { performAnimation() {} }, surges: [], casts: 0, cast: 0, tick: 0, onPlatform: false },
    rules: Common.rulesFor(null),
    at(ticks, action) { this.events.push({ tick: this.tick + Math.max(1, ticks), action }); },
  };
  Common.core.Animation = class { constructor(id) { this.id = id; } };
  const sounds = [];
  const keepSound = Hits.sound;
  const keepRandom = Hits.randomInt;
  Hits.sound = (_player, spec) => sounds.push(spec);
  Hits.randomInt = (low) => low;
  hits.length = 0;
  const shakes = [];
  for (let tick = 1; tick <= 45; tick++) {
    fight.tick = tick;
    const before = log.filter(([kind]) => kind === "shake").length;
    Judge.process(fight);
    Judge.cast(fight);
    if (log.filter(([kind]) => kind === "shake").length > before) shakes.push(tick);
    const due = fight.events.filter((event) => event.tick <= tick);
    fight.events = fight.events.filter((event) => event.tick > tick);
    for (const event of due) event.action();
  }
  Hits.sound = keepSound;
  Hits.randomInt = keepRandom;
  // Casts on ticks 2, 6, 10, 14, 18, 22, ... (every 4 on the stones): the 5th is tick 18, the 10th tick 38.
  assert.deepEqual(shakes, [18, 38]);
  const { shake } = Common.data.judge;
  assert.deepEqual(sounds, [shake.sound, shake.sound]);
  assert.equal(shake.sound.loops, 5);
  assert.equal(log.filter(([kind]) => kind === "reset").length, 2, "the camera resets a tick later");
  const damage = hits.filter(([kind]) => kind === "damage");
  assert.equal(damage.length, 2);
  assert.ok(damage.every(([, amount]) => amount >= shake.damage[0] && amount <= shake.damage[1]));
  assert.ok(log.some(([kind, id, value]) => kind === "varbit" && id === Common.data.transition.damageVarbit && value === 1));
  for (const [kind, axis, random] of log.filter(([kind]) => kind === "shake")) {
    assert.ok(axis >= 0 && axis < 3 && random >= shake.random[0] && random <= shake.random[1]);
  }
});

test("the last hit on Yama sets his stance: not magic on the void flares, not a splash or a miss", () => {
  const CombatType = { MELEE: "melee", MAGIC: "magic" };
  Common.core.CombatType = CombatType;
  Common.core.CombatMethod = class {};
  let hook;
  const noop = () => {};
  require("../plugins/bosses/yama/Fight.Yama").attachFight({
    persistAttribute: noop, registerNpcCombatMethodProvider: noop, onNpcBeforeDeath: noop, onCustomEvent: noop,
    onPlayerLogin: noop, onObjectInteraction: noop, onNpcHitModify: (fn) => { hook = fn; },
  });
  const stances = [];
  const fight = { phase: 2, stance: "melee", setStance(stance) { stances.push(stance); this.stance = stance; } };
  const yama = { __yamaFight: fight };
  const flare = {};
  const hit = (type, accurate = true) => ({ getAttacker: () => ({ isPlayer: () => true }), getCombatType: () => type, isAccurate: () => accurate });
  hook({ npc: flare, hit: hit(CombatType.MAGIC) });
  assert.deepEqual(stances, [], "magic on a flare is nothing to Yama");
  hook({ npc: yama, hit: hit(CombatType.MAGIC, false) });
  assert.deepEqual(stances, [], "a splash on him is no hit");
  hook({ npc: yama, hit: hit(CombatType.MAGIC) });
  assert.deepEqual(stances, ["magic"]);
  hook({ npc: yama, hit: hit(CombatType.MELEE, false) });
  assert.deepEqual(stances, ["magic"], "a missed swing doesn't bring him back");
  hook({ npc: yama, hit: hit(CombatType.MELEE) });
  assert.deepEqual(stances, ["magic", "melee"]);
});

test("between a phase threshold and the Judge, Yama takes half damage (Wiki)", () => {
  const CombatType = { MELEE: "melee", MAGIC: "magic" };
  Common.core.CombatType = CombatType;
  Common.core.CombatMethod = class {};
  let hook;
  const custom = {};
  const noop = () => {};
  require("../plugins/bosses/yama/Fight.Yama").attachFight({
    persistAttribute: noop, registerNpcCombatMethodProvider: noop, onNpcBeforeDeath: noop,
    onCustomEvent: (name, fn) => { (custom[name] ??= []).push(fn); },
    onPlayerLogin: noop, onObjectInteraction: noop, onNpcHitModify: (fn) => { hook = fn; },
  });
  const applyThrall = (event) => { for (const fn of custom["combat:damage-apply"] ?? []) fn(event); };
  const stances = [];
  const fight = { phase: 1, stance: "melee", state: "fighting", pendingTransition: false, setStance(stance) { stances.push(stance); } };
  const yama = { __yamaFight: fight };
  const strike = (damage, accurate = true) => {
    const parts = [{ damage, getDamage() { return this.damage; }, setDamage(value) { this.damage = value; } }];
    return {
      parts,
      hit: {
        getAttacker: () => ({ isPlayer: () => true }),
        getCombatType: () => CombatType.MELEE,
        isAccurate: () => accurate,
        getHits: () => parts,
        updateTotalDamage() { this.total = parts.reduce((sum, part) => sum + part.damage, 0); },
      },
    };
  };
  const before = strike(41);
  hook({ npc: yama, hit: before.hit });
  assert.equal(before.parts[0].damage, 41, "full damage before the threshold");
  fight.pendingTransition = true;
  const during = strike(41);
  hook({ npc: yama, hit: during.hit });
  assert.equal(during.parts[0].damage, 20, "half (floored) in the threshold window");
  assert.equal(during.hit.total, 20);
  // A missed Hammer Blow's guaranteed damage is not accurate, but it is still damage in the window.
  const missed = strike(11, false);
  hook({ npc: yama, hit: missed.hit });
  assert.equal(missed.parts[0].damage, 5, "a missed Hammer Blow's guaranteed damage is halved too");
  assert.deepEqual(stances, [], "but a miss still sets no stance");
  // A thrall's hit skips onNpcHitModify and lands through combat:damage-apply instead.
  const thrallHit = { damage: 4, getOrigin: () => "thrall", getDamage() { return this.damage; }, setDamage(value) { this.damage = value; } };
  applyThrall({ target: yama, hit: thrallHit });
  assert.equal(thrallHit.damage, 2, "a thrall's hit is halved in the window");
  const directHit = { damage: 4, getOrigin: () => null, getDamage() { return this.damage; }, setDamage(value) { this.damage = value; } };
  applyThrall({ target: yama, hit: directHit });
  assert.equal(directHit.damage, 4, "a non-thrall hit is not halved twice through damage-apply");
  fight.state = "transition";
  const after = strike(41);
  hook({ npc: yama, hit: after.hit });
  assert.equal(after.parts[0].damage, 41, "full damage once the Judge's teleport has begun");
  const lateThrall = { damage: 4, getOrigin: () => "thrall", getDamage() { return this.damage; }, setDamage(value) { this.damage = value; } };
  applyThrall({ target: yama, hit: lateThrall });
  assert.equal(lateThrall.damage, 4, "a thrall's hit is full again after the window");
});

test("a glyph absorbed in phase 2 does not light again in phase 3: the floor stays dark", () => {
  const fight = fakeFight([0, 0]);
  fight.phase = 2;
  Glyphs.light(fight, "shadow");
  const glyph = fight.glyphs[0];
  fight.player.at = centre(glyph);
  fight.step();
  fight.player.at = [0, 0];
  // The phase changes (the Judge, the glyphs still lit go out) and phase 3 starts before the 96 ticks are up.
  fight.at(40, () => { Glyphs.putAllOut(fight); fight.phase = 3; });
  while (fight.events.length) fight.step();
  for (const each of fight.glyphs) assert.equal(each.lit, false);
});

test("phase 3 opens with the style of the first glyph: ranged after a shadow one, magic after fire", () => {
  const PhaseThree = require("../plugins/bosses/yama/PhaseThree.Yama");
  assert.equal(Attacks.STYLE_OF.shadow, "ranged");
  assert.equal(Attacks.STYLE_OF.fire, "magic");
  const saved = { cast: Attacks.cast, adjacent: Attacks.adjacent, animate: Attacks.animate };
  const savedHazards = Hazards.shadowCrash;
  const savedSpawn = Flares.spawn;
  try {
    for (let i = 0; i < 20; i++) {
      const fight = { rules: Common.rulesFor(null), tick: 0 };
      // What the fight does: a phase's first special names the glyphs, and phase 3 starts from them.
      const first = Attacks.startRotation(fight);
      const casts = [];
      Attacks.cast = (_fight, style, element) => casts.push([style, element]);
      Attacks.adjacent = () => false;
      Attacks.animate = () => {};
      Hazards.shadowCrash = () => {};
      Flares.spawn = () => {};
      PhaseThree.start(fight, first);
      // Turn 0 is a crash with no cast; the first real cast is on turn 1.
      PhaseThree.beat(fight);
      PhaseThree.beat(fight);
      assert.deepEqual(casts[0], [first === "shadow" ? "ranged" : "magic", first]);
    }
  } finally {
    Object.assign(Attacks, saved);
    Hazards.shadowCrash = savedHazards;
    Flares.spawn = savedSpawn;
  }
});

test("a wave sounds once a tick while its front is within 5 tiles of the challenger, and a streak within 7", () => {
  const wave = Common.data.hazards.wave;
  assert.equal(wave.sound.id, 10238);
  const fight = fakeFight([1500, 10080]);
  Hazards.wave(fight, "southEast");
  const { start, last } = fight.waves[0];
  sounds.length = 0;
  const heard = [];
  for (let elapsed = 0; elapsed <= last / 2 + 1; elapsed++) {
    fight.tick = start + elapsed;
    const before = sounds.length;
    Hazards.process(fight);
    if (sounds.length > before) heard.push(elapsed);
  }
  assert.ok(heard.length >= 6 && heard.length <= 13, `the wave is heard for ${heard.length} ticks`);
  assert.deepEqual(heard, heard.map((_, i) => heard[0] + i), "in one run");
  assert.ok(sounds.every((spec) => spec.id === 10238));

  // A streak lit by the challenger sounds on its start tile's row; one on the far side of the arena does not.
  const streak = Common.data.hazards.streak;
  assert.deepEqual([streak.sound.id, streak.sound.delay], [10215, 3]);
  const near = fakeFight([1494, 10069]);
  near.streaks.push({ y: 10069, start: 1492, dir: 1, far: 1513, wait: 3, stepsRun: 0, tiles: [] });
  sounds.length = 0;
  Hazards.process(near);
  assert.equal(sounds.length, 1);
  const away = fakeFight([1510, 10085]);
  away.streaks.push({ y: 10069, start: 1492, dir: 1, far: 1513, wait: 3, stepsRun: 0, tiles: [] });
  sounds.length = 0;
  Hazards.process(away);
  assert.equal(sounds.length, 0);
});

test("Yama's lines in a fight are all the Wiki's: changing aggro, the specials, the transition, a death, a kill", () => {
  const { overheads } = Common.data;
  assert.deepEqual(overheads.aggro, ["Your strike lacks bite.", "A change of pace."]);
  assert.deepEqual(overheads.rockfall, ["Colabi, infernus", "Ven, estella infernus", "Colabesur infernus"]);
  assert.deepEqual(overheads.stomp, ["Ven, umbra eclipta", "Umbra, proriumpse", "Umbra apprerendehe"]);
  assert.deepEqual(overheads.transition, ["Begone", "You bore me.", "Enough."]);
  assert.deepEqual(overheads.death, ["Lacking.", "Pathetic.", "The price is paid.", "Another day, perhaps.", "Another day, another soul.", "Your soul was always mine."]);
  assert.deepEqual(overheads.defeat, ["Fair is fair.", "Your reward, as agreed.", "A satisfying warmup. Collect your loot and let us continue.", "A passing performance."]);
  assert.deepEqual(overheads.defeatLow, ["A close fight. Your nerve was well held.", "A good risk, adequately rewarded.", "Excellent performance. Again?"]);
  assert.deepEqual(overheads.defeatPerfect, ["Effective, if a bit cowardly.", "Risk averse, are we?"]);
});

/** A fight at the Judge reduced to what the surges and the casts read. */
function judgeFight(playerAt) {
  const hurt = [];
  const fight = {
    state: "judge", tick: 0, stopped: false, events: [],
    session: { worldTile: (tile) => tile, tile: (tile) => tile, spawn: () => null },
    player: {
      tile: playerAt,
      getLocation() { return at(this.tile); },
      performGraphicInSlot() {},
      getPacketSender: () => ({ sendVarbit() {} }),
    },
    judge: { npc: { performAnimation() {}, isRegistered: () => true }, surges: [], casts: 0, cast: 0, tick: 0, onPlatform: false },
    rules: Common.rulesFor(null),
    hurt,
    at(ticks, action) { this.events.push({ tick: this.tick + Math.max(1, ticks), action }); },
    step() {
      this.tick++;
      Judge.process(this);
      Judge.cast(this);
      const due = this.events.filter((event) => event.tick <= this.tick);
      this.events = this.events.filter((event) => event.tick > this.tick);
      for (const event of due) event.action();
    },
  };
  return fight;
}

const surgeAt = (x, y) => ({ npc: { isRegistered: () => true, exactMove() {} }, x, y, fresh: false });

test("a surge walking through a player who jumps past it does no damage, one that meets a standing player does", () => {
  hits.length = 0;
  Common.core.Animation = class { constructor(id) { this.id = id; } };
  // Tick-perfect crossing (captured, 4 of the 8 crossings): the player at (1480, 10091) jumps north to (1479, 10094) in the tick the
  // surge walks from (1480, 10092) onto (1480, 10091).
  const crossing = judgeFight([1480, 10091]);
  crossing.judge.surges.push(surgeAt(1480, 10092));
  crossing.step();
  crossing.player.tile = [1479, 10094];
  Judge.catchPlayer(crossing);
  crossing.step();
  assert.deepEqual(hits.filter(([kind]) => kind === "damage"), []);
  // A player who stays on the surge's lane is caught when both end a tick on the same tile.
  const standing = judgeFight([1480, 10091]);
  standing.judge.surges.push(surgeAt(1480, 10092));
  standing.step();
  assert.equal(hits.filter(([kind]) => kind === "damage").length, 0);
  standing.step();
  assert.equal(hits.filter(([kind]) => kind === "damage").length, 1);
  // A jump that lands on the surge is caught in the tick of the jump.
  hits.length = 0;
  const landing = judgeFight([1479, 10088]);
  landing.judge.surges.push(surgeAt(1480, 10092));
  landing.step();
  landing.player.tile = [1480, 10091];
  Judge.catchPlayer(landing);
  assert.equal(hits.filter(([kind]) => kind === "damage").length, 1);
  Judge.catchPlayer(landing);
  assert.equal(hits.filter(([kind]) => kind === "damage").length, 1);
});

test("the Judge's first cast on the platform is a fireball, aimed at the tile they stood on before", () => {
  hits.length = 0;
  const projectiles = [];
  const keepProjectile = Hits.projectile;
  Hits.projectile = (_fight, _from, to) => projectiles.push(to);
  Common.core.Animation = class { constructor(id) { this.id = id; } };
  const fight = judgeFight([1479, 10092]);
  // Mid-crossing: surges cast on 2 and 6, the next cast due on 10.
  fight.judge.tick = 8;
  fight.judge.nextCast = 10;
  fight.tick = 8;
  fight.step();
  const surgesCast = fight.judge.casts;
  fight.player.tile = [1479, 10094];
  fight.step();
  Hits.projectile = keepProjectile;
  // Not a third surge but a fireball, on the tile of the tick before.
  assert.equal(fight.judge.casts, surgesCast);
  assert.equal(projectiles.length, 1);
  assert.deepEqual([projectiles[0].getX(), projectiles[0].getY()], [1479, 10092]);
});

// Live (940001:2242-2293): the challenger leaves the platform after the fireball at 29 and comes back to (1479, 10094).
test("the Judge's casts are one clock, 4 ticks after a surge cast and 5 after a fireball, its kind by the tile (platform from y 10094)", () => {
  hits.length = 0;
  const keepProjectile = Hits.projectile;
  const keepShake = Hits.shake;
  const fireballs = [];
  Hits.projectile = () => fireballs.push(true);
  Hits.shake = () => {};
  Common.core.Animation = class { constructor(id) { this.id = id; } };
  // The challenger's y at the end of each tick from the landing (0) to 52, as recorded.
  const ys = [
    10077, 10077, 10077, 10079, 10082, 10085, 10088, 10091, 10094, 10096, 10096, 10096, 10098, 10098, 10098, 10098, 10098,
    10098, 10098, 10098, 10097, 10098, 10098, 10098, 10098, 10098, 10098, 10098, 10098, 10096, 10094, 10094, 10091, 10088,
    10085, 10088, 10088, 10088, 10085, 10085, 10085, 10088, 10088, 10091, 10091, 10094, 10094, 10096, 10096, 10096, 10098,
    10098, 10098,
  ];
  // The Judge's count is 1 on the landing tick, so the step for tick `i` after the landing is its i + 1.
  const fight = judgeFight([1479, ys[0]]);
  // Off the line of fire: only the cast clock is under test here.
  fight.judge.npc.getLocation = () => at([1400, 10000]);
  const casts = [];
  try {
    ys.forEach((y, i) => {
      fight.player.tile = [1479, y];
      const surges = fight.judge.casts;
      const thrown = fireballs.length;
      fight.step();
      if (fight.judge.casts > surges) casts.push(`${i} surges`);
      if (fireballs.length > thrown) casts.push(`${i} fireball`);
    });
  } finally {
    Hits.projectile = keepProjectile;
    Hits.shake = keepShake;
  }
  assert.deepEqual(casts, [
    "1 surges", "5 surges", "9 fireball", "14 fireball", "19 fireball", "24 fireball", "29 fireball",
    "34 surges", "38 surges", "42 surges", "46 fireball", "51 fireball",
  ]);
});

test("the burn hits at once and every 4 ticks with its own splat, the varbit counting down from the second hit", () => {
  const { HitDamage, HitMask } = Common.core;
  const damage = [];
  const varbits = [];
  Common.core.HitMask = { RED: "red", BLUE: "blue" };
  Common.core.HitDamage = class { constructor(value) { this.value = value; } getDamage() { return this.value; } setSplatTypes(mine, others) { this.splat = [mine, others]; return this; } markMonsterHit() { return this; } markStatusDamage() { this.status = true; return this; } };
  const fight = fakeFight([0, 0]);
  fight.stopped = false;
  fight.player.isRegistered = () => true;
  fight.player.getPacketSender = () => ({ sendVarbit: (id, value) => varbits.push([fight.tick, id, value]) });
  fight.player.getCombat = () => ({ getHitQueue: () => ({ addPendingDamage: ([part]) => damage.push([fight.tick, part.value, part.splat, part.status]) }) });
  const keep = Hits.damage;
  // Hits.damage is mocked in this file; the burn uses the module's own, so restore nothing: it goes through the fake HitQueue.
  Hits.burn(fight, 10);
  for (let i = 0; i < 44; i++) fight.step();
  Common.core.HitDamage = HitDamage;
  Common.core.HitMask = HitMask;
  Hits.damage = keep;
  const { splat } = Common.data.burn;
  assert.deepEqual(damage.map(([tick]) => tick - 100), [0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40]);
  assert.ok(damage.every(([, value, shown, status]) => value === 1 && shown[0] === splat.mine && splat.mine === 74 && status));
  const counts = varbits.filter(([, id]) => id === 10964).map(([tick, , value]) => [tick - 100, value]);
  assert.deepEqual(counts, [[0, 10], [4, 9], [8, 8], [12, 7], [16, 6], [20, 5], [24, 4], [28, 3], [32, 2], [36, 1], [40, 0]]);
});

test("the unprotected phase 1 specials hit within what 24 unprotected tanks showed, not from 0", () => {
  const { rockfall, spike } = Common.data.specials;
  // Captured, unprotected: the rock 36-52 (12 hits), the spike 34-49 (12 hits).
  assert.ok(rockfall.minHit <= 36 && rockfall.minHit >= 30 && rockfall.maxHit >= 52);
  assert.ok(spike.minHit <= 34 && spike.minHit >= 28 && spike.maxHit >= 49);
});

// Live (rev 243): a death at 940003:478, then the next Challenge (940003:666) said an escaped-list line.
test("challenged after a fight, Yama sometimes says a line of that result's list, a death's from the escaped list", () => {
  const { challengeLines } = Common.data;
  const attributes = new Map();
  const player = { getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value) };
  const keepRandom = Math.random;
  try {
    // Nothing to say before a first fight.
    Math.random = () => 0;
    assert.equal(Throne.challengeLine(player), null);
    for (const [result, list] of [["victorious", challengeLines.victorious], ["escaped", challengeLines.escaped], ["defeated", challengeLines.escaped]]) {
      attributes.set(Common.LAST_RESULT_ATTRIBUTE, result);
      Math.random = () => 0;
      assert.equal(Throne.challengeLine(player), list[0], result);
      // Said (or not) once: the result is spent either way.
      assert.equal(attributes.get(Common.LAST_RESULT_ATTRIBUTE), null);
    }
    // Not every time (captured: 6 of 9).
    attributes.set(Common.LAST_RESULT_ATTRIBUTE, "victorious");
    Math.random = () => 0.99;
    assert.equal(Throne.challengeLine(player), null);
  } finally {
    Math.random = keepRandom;
  }
  assert.ok(challengeLines.escaped.includes("Back for more? Well, you can always escape again I suppose."));
  assert.equal(challengeLines.defeated, "escaped");
  // Live wording (940001:2609).
  assert.ok(challengeLines.victorious.includes("Back again I see. I can see how you would find these bouts exhilarating, being such a feeble opponent."));
  assert.ok(challengeLines.victorious.includes("Your victories mount. You are getting better at this."));
});

test("a second wave a tick after a wave's hit does nothing; two ticks after, or under a glyph, it still counts (captured: 1 sample, 2 soaks in a row)", () => {
  Hits.root = () => {};
  const arrive = (fight, corner, offset) => {
    const step = Hazards.waveStep(corner, 1500, 10078);
    fight.waves.push({ corner, start: fight.tick + offset - Math.floor(step / 2), last: 99 });
  };
  const after = (gap) => {
    worldCycle = 3000;
    const fight = fakeFight([1500, 10078]);
    arrive(fight, "southEast", 0);
    arrive(fight, "southWest", gap);
    const damage = [];
    for (let i = 0; i <= gap; i++) {
      hits.length = 0;
      Hazards.process(fight);
      damage.push(hits.filter(([kind]) => kind === "damage").length);
      fight.tick++;
      worldCycle++;
    }
    worldCycle = 1000;
    return damage;
  };
  assert.deepEqual(after(0).slice(0, 1), [1], "two waves on one tick hurt once");
  assert.deepEqual(after(1), [1, 0], "the second a tick on does nothing");
  assert.deepEqual(after(2), [1, 0, 1], "two ticks on it hurts again");
  // A glyph soaks every arrival: no injury, no limit.
  worldCycle = 3000;
  const shadow = fakeFight([1500, 10078]);
  shadow.immunity.shadow = shadow.tick + 9;
  arrive(shadow, "southEast", 0);
  arrive(shadow, "southWest", 1);
  const soaks = [];
  for (let i = 0; i < 2; i++) {
    hits.length = 0;
    Hazards.process(shadow);
    soaks.push(hits.filter(([kind, , soaked]) => kind === "damage" && soaked).length);
    shadow.tick++;
    worldCycle++;
  }
  worldCycle = 1000;
  assert.deepEqual(soaks, [1, 1]);
});

test("Meteor Strike keeps the challenger walking from the marker to the landing, then gives the run setting back", () => {
  const sent = [];
  const sources = new Set();
  const player = {
    running: true,
    isRunningReturn() { return this.running; },
    setRunning(on) { this.running = on; },
    isWalkOnly: () => sources.size > 0,
    setWalkOnly: (source, on) => (on ? sources.add(source) : sources.delete(source)),
    getPacketSender: () => ({ sendConfig: (id, value) => sent.push([id, value]) }),
  };
  const { varp } = Common.data.specials.meteor.noRun;
  assert.equal(varp, 173);
  Hits.holdRun(player, true, varp);
  Hits.holdRun(player, true, varp);
  assert.equal(player.isWalkOnly(), true);
  assert.equal(player.running, false, "the setting is off for the ban, so a run energy packet (which carries it) keeps the orb off");
  assert.deepEqual(sent, [[173, 0]]);
  Hits.holdRun(player, false, varp);
  Hits.holdRun(player, false, varp);
  assert.equal(player.isWalkOnly(), false);
  assert.equal(player.running, true);
  assert.deepEqual(sent, [[173, 0], [173, 1]]);
  // Walking before it: the setting stays walking.
  sent.length = 0;
  player.running = false;
  Hits.holdRun(player, true, varp);
  Hits.holdRun(player, false, varp);
  assert.deepEqual(sent, [[173, 0], [173, 0]]);
  assert.equal(player.running, false);
});

test("shadow flares come in the shadow models (live's only visible difference), fire flares in none, phase 3's all shadow", () => {
  const dressed = [];
  const fakeNpc = () => {
    const npc = {
      isRegistered: () => true, setHitpoints() {}, setAttribute() {}, setFlag() {}, setUntargetable() {}, performAnimation() {},
      getMovementQueue: () => ({ setBlockMovement() {} }),
      setTypeCustomisation(custom) { this.custom = custom; },
    };
    dressed.push(npc);
    return npc;
  };
  const make = (phase) => {
    dressed.length = 0;
    const fight = fakeFight([0, 0]);
    fight.phase = phase;
    fight.flares = [];
    fight.session.spawn = () => fakeNpc();
    Flares.spawn(fight, 2);
    return fight.flares.map((flare) => [flare.element, flare.npc.custom]);
  };
  const models = { models: Common.data.flares.shadowModels };
  assert.deepEqual(Common.data.flares.shadowModels, [17003, 17006, 17009]);
  const mixed = make(1);
  assert.deepEqual(mixed.map(([element]) => element).sort(), ["fire", "shadow"]);
  for (const [element, custom] of mixed) assert.deepEqual(custom, element === "shadow" ? models : undefined);
  for (const [element, custom] of make(3)) assert.deepEqual([element, custom], ["shadow", models]);
});

test("a Shadow Crash's hit on a player standing in it is 14 to 20, never a low roll (a player's report: live's are always high)", () => {
  assert.ok(Common.data.phase3.crash.minHit >= 10 && Common.data.phase3.crash.maxHit === 20);
  const seen = [];
  const keepRandom = Hits.randomInt;
  Hits.randomInt = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
  for (let run = 0; run < 40; run++) {
    hits.length = 0;
    const fight = fakeFight([1503, 10081]);
    fight.rules = Common.rulesFor(null);
    Hazards.shadowCrash(fight);
    for (let i = 0; i < 20; i++) fight.step();
    const landed = hits.filter(([kind]) => kind === "damage").map(([, amount]) => amount);
    assert.equal(landed.length, 3, "three crashes, each hitting the player at the centre");
    seen.push(...landed);
  }
  Hits.randomInt = keepRandom;
  assert.ok(seen.every((amount) => amount >= 14 && amount <= 20), `${seen.filter((a) => a < 14 || a > 20)}`);
  assert.ok(seen.includes(14) || seen.includes(20) || new Set(seen).size > 3, "a spread, not one value");
});

test("a Shadow Crash reads the player's tile as the shadows appear and hits a tick later (live: 7 of 7 standing in it hit, 0 of 4 who stepped in after)", () => {
  const { startTicks, shadowTicks } = Common.data.phase3.crash;
  const centre = [1503, 10081];
  const away = [1503, 10091];
  // `moves` maps an offset from the tick the shadows appear to the tile the player moves to at that tick.
  const run = (moves) => {
    hits.length = 0;
    const fight = fakeFight(centre);
    fight.rules = Common.rulesFor(null);
    fight.rules.crash = { ...fight.rules.crash, sets: 1 };
    Hazards.shadowCrash(fight);
    const shadowsAt = fight.tick + Math.max(1, startTicks) + shadowTicks;
    const damageAt = [];
    for (let i = 0; i < 12; i++) {
      const move = moves[fight.tick + 1 - shadowsAt];
      if (move) fight.player.at = move;
      const before = hits.filter(([kind]) => kind === "damage").length;
      fight.step();
      if (hits.filter(([kind]) => kind === "damage").length > before) damageAt.push(fight.tick - shadowsAt);
    }
    return damageAt;
  };
  assert.deepEqual(run({}), [1], "standing in it: a hit the tick after the shadows appear");
  assert.deepEqual(run({ 1: away }), [1], "in it as they appear, gone a tick later: still hit");
  assert.deepEqual(run({ [-1]: away, 1: centre }), [], "out of it as they appear, in it a tick later: not hit");
  assert.deepEqual(run({ [-1]: away, 0: centre }), [1], "stepping in on the tick they appear: hit");
});

test("a flare the player kills stays 3 ticks after its death animation, as live (37 of 37), and the Judge 5, Yama 7", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const dir = path.join(__dirname, "../data/definitions");
  const defs = JSON.parse(fs.readFileSync(path.join(dir, "npc-combat-defs.json"), "utf8")).npcs;
  const captured = JSON.parse(fs.readFileSync(path.join(dir, "npc-captured-death-ticks.json"), "utf8")).npcs;
  assert.equal(defs["14179"].deathTicks, 3);
  assert.equal(defs["14179"].deathTicks, captured["14179"].ticks);
  assert.equal(defs["14180"].deathTicks, captured["14180"].ticks);
  assert.equal(defs["14176"].deathTicks, 7);
});

test("a stone is jumped once a tick: a second click in the same tick is dropped, and the next tick's goes through", () => {
  const Domain = require("../plugins/bosses/yama/Domain.Yama");
  const { stones } = Common.data.judge;
  const savedSession = Domain.sessionOf;
  const savedLater = Common.later;
  Common.later = () => {};
  Object.assign(Common.core, { ForceMovement: class {}, Location: class { constructor(x, y) { this.x = x; this.y = y; } }, Animation: class {} });
  try {
    const fight = judgeFight([1479, 10077]);
    fight.freeAt = 0;
    const player = fight.player;
    const moves = [];
    Object.assign(player, {
      getMovementQueue: () => ({ reset() {} }), performAnimation() {}, setForceMovement() {}, getForceMovement: () => null,
      moveTo(to) { this.tile = [to.getX(), to.getY()]; moves.push(this.tile); }, sendMessage() {},
    });
    Domain.sessionOf = () => ({ fight });
    const click = (tile) => Judge.jump({ player, object: { getLocation: () => at(tile) }, objectId: stones.id });
    fight.tick = 5;
    click([1479, 10079]);
    click([1479, 10082]);
    assert.deepEqual(moves, [[1479, 10079]], "two clicks in one tick make one jump");
    fight.tick = 6;
    click([1479, 10082]);
    assert.deepEqual(moves, [[1479, 10079], [1479, 10082]]);
  } finally {
    Domain.sessionOf = savedSession;
    Common.later = savedLater;
  }
});

test("only a water spell can be used on a fire spell, and any other attack on one is refused", () => {
  const spells = { WATER_STRIKE: "ws", WATER_BOLT: "wb", WATER_BLAST: "wbl", WATER_WAVE: "ww", WATER_SURGE: "wsu", FIRE_STRIKE: "fs" };
  Object.assign(Common.core, { CombatSpells: spells });
  const attacker = (spell) => ({ isPlayer: () => true, getCombat: () => ({ getSelectedSpell: () => spell }) });
  const attempt = (spell, target) => {
    const event = { attacker: attacker(spell), target, allow: true };
    Judge.surgeCanAttack(event);
    return event;
  };
  const surge = { __yamaSurge: {} };
  for (const name of ["WATER_STRIKE", "WATER_SURGE"]) assert.equal(attempt(spells[name], surge).allow, true, name);
  const refused = attempt(spells.FIRE_STRIKE, surge);
  assert.equal(refused.allow, false);
  assert.equal(refused.message, Common.data.judge.surge.waterOnly);
  assert.equal(attempt(null, surge).allow, false, "melee, ranged and unspelled attacks are refused");
  assert.equal(attempt(spells.FIRE_STRIKE, {}).allow, true, "other NPCs are none of its business");
});

test("phase 3's waves cross at the same column in the plain fight; under a contract the 2nd and 3rd of a set shift", (t) => {
  const PhaseThree = require("../plugins/bosses/yama/PhaseThree.Yama");
  const shiftsOf = (rules) => {
    const shifts = [];
    const fight = { rules, phase: 3, state: "fighting", yama: {}, at: (_ticks, action) => action() };
    const saved = { cast: Attacks.cast, adjacent: Attacks.adjacent, animate: Attacks.animate, crash: Hazards.shadowCrash, spawn: Flares.spawn, wave: Hazards.wave };
    try {
      Attacks.cast = Attacks.animate = Hazards.shadowCrash = Flares.spawn = () => {};
      Attacks.adjacent = () => false;
      Hazards.wave = (_fight, corner, shift) => corner === "southEast" && shifts.push(shift);
      PhaseThree.start(fight, "shadow");
      for (let turn = 0; turn < 20; turn++) PhaseThree.beat(fight);
    } finally {
      Object.assign(Attacks, { cast: saved.cast, adjacent: saved.adjacent, animate: saved.animate });
      Hazards.shadowCrash = saved.crash;
      Flares.spawn = saved.spawn;
      Hazards.wave = saved.wave;
    }
    return shifts;
  };
  t.mock.method(Math, "random", () => 0);
  const plain = shiftsOf(Common.rulesFor(null));
  assert.ok(plain.length >= 3 && plain.every((shift) => shift === 0), "plain fight: never shifted");
  const contract = shiftsOf(Common.rulesFor("divine-severance"));
  assert.equal(contract[0], 0, "the first wave of a set is the usual one");
  assert.ok(contract.slice(1).some((shift) => shift !== 0), "later ones of a set are shifted");
  assert.ok(contract.every((shift) => shift >= -1 && shift <= 1));
});

test("a shifted wave reaches a tile a column later, and the wave remembers it", () => {
  assert.equal(Hazards.waveStep("southEast", 1500, 10078, 1), Hazards.waveStep("southEast", 1500, 10078) + 1);
  assert.equal(Hazards.waveStep("southWest", 1500, 10078, 1), Hazards.waveStep("southWest", 1500, 10078) - 1);
  const fight = fakeFight([1500, 10080]);
  Hazards.wave(fight, "southEast", -1);
  assert.equal(fight.waves[0].shift, -1);
});

// Live (rev 243): 10 returns from the Judge, (1504,10086) x3, (1502,10086) x2, (1503,10085), (1503,10086), (1502,10085),
// (1504,10085), (1503,10087) (940001:567, 940002:688).
test("back from the Judge, the player lands on a random tile within 1 of (1503, 10086), all on the arena floor", () => {
  const keepRandom = Math.random;
  const seen = new Set();
  try {
    for (const roll of [0, 0.34, 0.5, 0.67, 0.99]) {
      for (const second of [0, 0.5, 0.99]) {
        let call = 0;
        Math.random = () => (call++ === 0 ? roll : second);
        const [x, y] = Judge.returnTile();
        assert.ok(Math.abs(x - 1503) <= 1 && Math.abs(y - 10086) <= 1, `${x}, ${y}`);
        assert.ok(Hazards.onFloor(x, y), `${x}, ${y} on the floor`);
        seen.add(`${x},${y}`);
      }
    }
  } finally {
    Math.random = keepRandom;
  }
  assert.equal(seen.size, 9);
  for (const tile of ["1504,10086", "1502,10086", "1503,10085", "1503,10087", "1502,10085", "1504,10085"]) assert.ok(seen.has(tile), tile);
});
