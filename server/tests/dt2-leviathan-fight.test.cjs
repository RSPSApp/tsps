// Run after `yarn build`: node --test tests/dt2-leviathan-fight.test.cjs
// Desert Treasure II's Leviathan fights as the recorded one did (rsprox 1703, revision 226, ordinary world, ticks
// 8357-8607). Every plugin is loaded and the world ticks: the lair is entered by the camp's rowboat and the fight begun
// at the brain holds. Supplied, not played: the account, its quest progress, where it stands, its hitpoints between ticks,
// the boss's hitpoints at the enrage and the shadow spell's impact.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const Data = require("../plugins/bosses/data/leviathan.json");

const QUEST = "Desert Treasure II - The Fallen Empire", CHAPTERS_STAGE = 7, PREFIX = "desert-treasure-ii:";
const ORB = 10278, LOOP = 10279, LOOP_END = 10280, ROAR = 10282, BITE = 10283, DEATH = 10293, SMOKE = 10288;
const MAGIC = 2489, RANGED = 2487, MELEE = 2488, RUBBLE = 47590, PATHFINDER = 12220;
/** Off the pool's edge, where the boss can't bite, and on it. */
const AWAY = [2072, 6372], BY_POOL = [2076, 6372], BEHIND = [2087, 6372];

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

/** In the lair, before the brain holds. */
async function lair(t) {
  const v = await bossVisit(t, { at: [3610, 9473], quests: { all: "complete", [QUEST]: CHAPTERS_STAGE } });
  const { core, player } = v;
  for (const key of ["scar-demons-defeated", "scar-boat-tried", "scar-boat3-burned", "scar-persten-room3-talked", "scar-leviathan-ready"]) {
    player.setAttribute(PREFIX + key, true);
  }
  player.setAttribute(`${PREFIX}bosses-started`, 255);
  core.World.refreshActiveRegions();
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  const operate = (id, at, option) => v.input(() => new ObjectActionPacketListener().executeAction(player, id, at.getX(), at.getY(), 1, option));
  const hud = [];
  const observer = v.PM.createApi(`Dt2LeviathanFight-${player.getUsername()}`);
  for (const name of ["show", "update", "hide"]) {
    observer.onCustomEvent(`boss-hud:${name}`, (event) => { if (event.player === player) hud.push([name, event.npcId, event.current, event.maximum]); });
  }
  v.PM.emitPlayerLogin({ player, username: player.getUsername() });
  v.ticks(3);
  /** Rows out from the Scar's camp. */
  const enter = () => {
    const camp = player.getAttribute(`${PREFIX}scar-area`);
    player.moveTo(camp.tile(64, 35, 0));
    v.ticks(1);
    operate(49212, camp.tile(65, 35, 0), "Travel");
    v.ticks(8);
    v.area = player.getAttribute(`${PREFIX}leviathan-area`);
    v.boss = [...core.World.getNpcs()].find((npc) => npc?.__dt2Leviathan && npc.getPrivateArea() === v.area);
  };
  const at = ([x, y]) => v.area.tile(x - 2056, y - 6336, 0);
  const npcs = (id) => [...core.World.getNpcs()].filter((npc) => npc?.getId() === id && npc.getPrivateArea() === v.area);
  return Object.assign(v, {
    hud, enter, operate, at, npcs,
    /** The lair's tile a player or NPC stands on, as the map's own. */
    source: (mobile) => [mobile.getLocation().getX() - v.area.getBaseX() + 2056, mobile.getLocation().getY() - v.area.getBaseY() + 6336],
    rubble: () => v.area.getObjects().filter((object) => object.getId() === RUBBLE)
      .map((object) => [object.getLocation().getX() - v.area.getBaseX() + 2056, object.getLocation().getY() - v.area.getBaseY() + 6336]),
    /** Climbs the brain holds; the fight's own clock starts at 0 on the tick they land in the arena. */
    climb() {
      player.moveTo(v.area.tile(13, 32, 0));
      v.ticks(1);
      operate(47593, v.area.tile(14, 32, 0), "Climb");
      v.until(() => player.getLocation().equals(v.area.tile(15, 32, 0)), 6, "the player lands in the arena");
      const landed = core.World.getProcessCycle();
      v.now = () => core.World.getProcessCycle() - landed;
      v.stand(at(AWAY));
      return v;
    },
    stun() { v.PM.emitCustomEvent("magic:hit-effects", { attacker: player, target: v.boss, spell: core.CombatSpells.SHADOW_BARRAGE.getSpell() }); },
  });
}

/** What the player's client is shown and played of the boss's attacks from here on, each with its tick. */
function watch(t, v) {
  const seen = { seqs: [], orbs: [], tiles: [], hits: [], impacts: [], sounds: [], areaSounds: [] };
  const animate = v.boss.performAnimation.bind(v.boss);
  t.mock.method(v.boss, "performAnimation", (animation) => {
    seen.seqs.push([v.now(), animation.getId()]);
    return animate(animation);
  });
  const { Projectile } = v.core, send = Projectile.prototype.sendProjectile;
  t.mock.method(Projectile.prototype, "sendProjectile", function sendProjectile(...args) {
    seen.orbs.push({ at: v.now(), id: this.projectileId, flight: this.speed / 30 });
    return send.apply(this, args);
  });
  const sender = v.player.getPacketSender(), graphic = sender.sendGraphic.bind(sender);
  t.mock.method(sender, "sendGraphic", (shown, location) => {
    seen.tiles.push({ at: v.now(), id: shown.id, delay: shown.delay, location });
    return graphic(shown, location);
  });
  const { player } = v, perform = player.performGraphicInSlot.bind(player), splat = player.addTickHit.bind(player);
  t.mock.method(player, "performGraphicInSlot", (slot, shown) => { if (shown) seen.impacts.push([v.now(), shown.getId(), shown.getHeight(), slot]); return perform(slot, shown); });
  t.mock.method(player, "addTickHit", (hit) => { seen.hits.push([v.now(), hit.getDamage()]); return splat(hit); });
  const synth = sender.sendSoundEffect.bind(sender), areaSynth = sender.sendAreaSound.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (id, ...rest) => { seen.sounds.push([v.now(), id]); return synth(id, ...rest); });
  t.mock.method(sender, "sendAreaSound", (id, x, y, ...rest) => { seen.areaSounds.push([v.now(), id, x, y]); return areaSynth(id, x, y, ...rest); });
  return seen;
}
/** Math.random as it is, but for the ticks a test sets `roll`. */
function dice(t) {
  const random = Math.random, set = { roll: null };
  t.mock.method(Math, "random", () => set.roll ?? random());
  return set;
}

/** The recorded boss's attack animations, by tick (tick 8366 is the landing in the arena). */
const RECORDED = [
  ...[8367, 8372, 8377, 8382].map((at) => [at, ORB]), [8387, ROAR],
  ...[8392, 8397, 8402, 8407].map((at) => [at, ORB]), [8412, ROAR],
  ...[8417, 8421, 8425, 8429, 8433].map((at) => [at, ORB]), [8437, ROAR],
  ...[8442, 8445, 8448, 8451, 8454, 8457].map((at) => [at, ORB]), [8460, ROAR],
  ...[8465, 8467, 8469, 8471, 8473].map((at) => [at, ORB]), // stunned: 8472
  ...[8488, 8490, 8492].map((at) => [at, ORB]), [8494, ROAR],
  ...[8499, 8501, 8503, 8505, 8507, 8509, 8511, 8513].map((at) => [at, ORB]), [8515, LOOP_END], [8516, ROAR],
  [8521, ORB], [8522, LOOP], [8523, LOOP], [8524, BITE],
  [8528, ORB], ...[8529, 8530, 8531, 8532, 8533, 8534].map((at) => [at, LOOP]), [8535, LOOP_END], // stunned: 8533
  [8549, ORB], [8550, BITE], [8554, ORB], [8555, LOOP_END], [8556, ROAR],
  [8561, ORB], ...[8562, 8563, 8564, 8565, 8566, 8567, 8568].map((at) => [at, LOOP]),
  [8569, ROAR], // the enrage
  [8574, ORB], [8578, ORB], [8582, BITE], [8586, ORB], [8590, ORB], [8594, ORB], [8598, ORB],
].map(([at, seq]) => [at - 8366, seq]);
/** A shattering rock's ticks from the roar to its landing, by its graphic's delay. */
const FALL = { 20: 6, 50: 7, 80: 8 };
const STUNS = [8472, 8533], BITES = [8524, 8550, 8582], ENRAGE = 8569;

test("given the recorded player's stuns, bites and damage, the boss attacks on the recorded ticks with the recorded animations", async (t) => {
  const v = await lair(t);
  v.enter();
  v.climb();
  const seen = watch(t, v), set = dice(t), { PROTECT_FROM_MELEE } = v.core.PrayerHandler;
  const Common = require("../plugins/bosses/leviathan/Common.Leviathan");
  // The bite is a chance per opportunity; the recording's three bites are the ticks the player stands by the pool.
  t.mock.method(Common, "biteCheck", () => BITES.includes(v.now() + 8366));
  const walk = [];
  for (let tick = 8367; tick <= 8600; tick++) {
    v.stand(v.at(BITES.includes(tick) ? BY_POOL : AWAY));
    if (tick === ENRAGE) v.boss.setHitpoints(144);
    // Two bites at their hardest: the prayer dropped as the first starts, and put up as the last does.
    if (tick === 8549) v.pray(PROTECT_FROM_MELEE, true);
    set.roll = tick === 8550 || tick === 8582 ? 0.9999 : tick === 8583 ? 0 : null;
    v.tick(tick === 8550 || tick === 8582 ? () => v.pray(PROTECT_FROM_MELEE, tick === 8582) : undefined);
    if (tick === 8582) v.pray(PROTECT_FROM_MELEE, false);
    if (STUNS.includes(tick)) v.stun();
    for (const pathfinder of v.npcs(PATHFINDER)) walk.push([tick, ...v.source(pathfinder)]);
  }
  const attacks = new Set([ORB, LOOP, LOOP_END, ROAR, BITE]);
  assert.deepEqual(seen.seqs.filter(([, seq]) => attacks.has(seq)), RECORDED);

  // Every one of the 61 orbs is there to be seen, in the recorded styles and flight times.
  const orbs = seen.orbs.filter(({ id }) => [MAGIC, RANGED, MELEE].includes(id));
  assert.deepEqual(orbs.map(({ at }) => at), RECORDED.filter(([, seq]) => seq === ORB || seq === LOOP).map(([at]) => at));
  assert.equal(orbs.length, 61);
  for (const { at, id, flight } of orbs) {
    const tick = at + 8366, sixth = tick >= 8499 && tick <= 8513, oneTick = tick >= 8521 && tick <= 8568;
    assert.equal(flight, sixth ? 4 : oneTick ? 3 : 5, `the flight of ${tick}'s orb`);
    if (!sixth && !(tick >= 8561 && oneTick)) assert.notEqual(id, MELEE, `no melee orb on ${tick}`);
  }

  // A bite lands the tick after it starts, and the prayer is the one the player has on as it starts.
  const landed = (tick) => seen.hits.filter(([at]) => at === tick - 8366).map(([, amount]) => amount);
  assert.deepEqual([landed(8550), landed(8551)], [[], [Data.questFight.orbMax.melee]]);
  assert.deepEqual(landed(8583), [0, 0], "the blocked bite and an orb");

  // The rumble and the rocks start with the loop's end where there is one, and the damage comes with the roar.
  const heard = (id) => seen.sounds.filter((sound) => sound[1] === id).map(([at]) => at + 8366);
  assert.deepEqual(heard(7043), [8387, 8412, 8437, 8460, 8494, 8516, 8556, 8569, 8569], "twice as it enrages");
  assert.deepEqual(heard(1678), [8387, 8412, 8437, 8460, 8494, 8515, 8555, 8569]);
  const staying = seen.tiles.filter(({ at, id }) => id >= 2477 && id <= 2480 && at <= ENRAGE - 8366).map(({ at }) => at + 8366);
  assert.deepEqual([...new Set(staying)], heard(1678));
  for (const tick of [8516, 8556]) {
    assert.equal(landed(tick).length, 1, `the roar's damage on ${tick}`);
    assert.ok(landed(tick)[0] <= Data.damage.roar);
  }

  // Every rock lands with its two sounds.
  const rocks = seen.tiles.filter(({ id }) => id >= 2475 && id <= 2480)
    .map(({ at, id, delay, location }) => `${at + (id > 2476 ? 7 : FALL[delay])} ${location.getX()},${location.getY()}`)
    .filter((landing) => parseInt(landing) <= v.now());
  for (const id of [7035, 3308]) {
    assert.deepEqual(seen.areaSounds.filter((sound) => sound[1] === id).map(([at, , x, y]) => `${at} ${x},${y}`).sort(), [...rocks].sort());
  }

  // The pathfinder: three ticks after the enrage, its first step three later, then along the north side.
  assert.deepEqual(walk[0], [8572, 2074, 6377]);
  const steps = walk.filter(([, x, y], n) => n && (x !== walk[n - 1][1] || y !== walk[n - 1][2]));
  assert.deepEqual(steps.slice(0, 12), Array.from({ length: 12 }, (_, n) => [8575 + n, 2075 + n, 6377]));
  assert.deepEqual(steps[12], [8587, 2086, 6376], "then south");
  assert.ok(v.messages.includes("<col=ef0083>The Leviathan focuses on you intensely...</col>"));
});

test("the boss lies there with its health bar and tails until the brain holds, and can't be attacked", async (t) => {
  const v = await lair(t);
  const before = v.player.getNpcViewDistance();
  v.enter();
  const seqs = [];
  t.mock.method(v.boss, "performAnimation", (animation) => seqs.push(animation.getId()));
  v.ticks(20);
  assert.deepEqual(seqs, []);
  assert.deepEqual(v.hud, [["show", 12215, 720, 720]]);
  assert.deepEqual(["tailRing1", "tailRing2", "tailRing3"].map((name, n) => v.npcs(12216 + n).length), [2, 1, 1],
    "the four tails whose water the lair has; the fifth lies west of it");
  assert.equal(v.player.getNpcViewDistance(), Data.npcViewDistance);
  assert.equal(v.area.canAttack(v.player, v.boss), false);
  v.player.moveTo(new v.core.Location(3222, 3218, 0));
  v.ticks(2);
  assert.equal(v.player.getNpcViewDistance(), before);
  assert.equal(v.hud.at(-1)[0], "hide");
});

test("an orb is blocked by the prayer switched on as it lands, and hurts for its style's maximum through any other", async (t) => {
  const v = await lair(t);
  v.enter();
  v.climb();
  const seen = watch(t, v), set = dice(t), { PrayerHandler } = v.core;
  const styles = {
    [MAGIC]: { prayer: PrayerHandler.PROTECT_FROM_MAGIC, most: 22, impact: 2492, sound: 7023 },
    [RANGED]: { prayer: PrayerHandler.PROTECT_FROM_MISSILES, most: 16, impact: 2490, sound: 7026 },
  };
  const until = (tick) => { while (v.now() < tick) v.tick(); };
  const impacts = () => seen.impacts.filter(([, id]) => id >= 2490 && id <= 2492);
  const sounds = () => seen.sounds.filter(([, id]) => [7023, 7025, 7026].includes(id));
  until(5);
  assert.equal(seen.orbs[0].at, 1, "the first orb leaves the tick after the landing");
  // The click arrives in the very tick the orb lands on.
  set.roll = 0.9999;
  v.tick(() => v.pray(styles[seen.orbs[0].id].prayer, true));
  assert.deepEqual([seen.hits, impacts(), sounds()], [[[6, 0]], [], []], "a 0, and nothing else");
  // The next lands on tick 11: its prayer is on until the click that drops it.
  const { prayer, most, impact, sound } = styles[seen.orbs[1].id];
  v.pray(prayer, true);
  until(10);
  v.tick(() => v.pray(prayer, false));
  assert.deepEqual(seen.hits.slice(1), [[11, most]]);
  assert.deepEqual([impacts(), sounds()], [[[11, impact, 100, 2]], [[11, sound]]]);
});

test("every roar drops a rock on the player's tile that stays, and the rocks that shatter hurt who stands under them", async (t) => {
  const v = await lair(t);
  v.enter();
  v.climb();
  const seen = watch(t, v);
  const spots = [[2072, 6366], [2072, 6369], [2072, 6374], [2072, 6377]];
  for (const [n, roar] of [8387, 8412, 8437, 8460].entries()) {
    v.stand(v.at(spots[n]));
    while (v.now() < roar - 8366) v.tick();
    if (n < 3) v.stand(v.at([2072, 6380]));
    while (v.now() < roar - 8366 + 6) v.tick();
    assert.ok(!v.rubble().some((tile) => `${tile}` === `${spots[n]}`), `not yet, after roar ${n + 1}`);
    v.tick();
    assert.ok(v.rubble().some((tile) => `${tile}` === `${spots[n]}`), `roar ${n + 1}: seven ticks later`);
  }
  assert.deepEqual(v.source(v.player), spots[3], "the quest's leaves the player there: its recording never shows one land on them");
  // The next roar: stand under a rock that shatters (graphics 2475 and 2476) as it lands.
  while (!seen.seqs.some(([at, seq]) => seq === ROAR && at > 8460 - 8366)) v.tick();
  const roared = v.now();
  const rock = seen.tiles.find(({ at, id }) => at === roared && [2475, 2476].includes(id));
  assert.ok(rock, "a shattering rock");
  t.mock.method(Math, "random", () => 0.9999);
  v.stand(v.at([2072, 6380]));
  while (v.now() < roared + FALL[rock.delay] - 1) v.tick();
  v.stand(rock.location);
  v.hurt = 0;
  v.ticks(1);
  assert.ok(v.hurt >= Data.damage.debris, `hurt ${v.hurt}`);
});

test("the roar's rock falls on a player at the arena's north and south edges too", async (t) => {
  const v = await lair(t);
  v.enter();
  v.climb();
  // The recorded fight's shattering rocks reach this north row (rsprox 1703, ticks 8460 and 8569: 2075,6382); no recorded player stood there.
  for (const [spot, roar] of [[[2075, 6382], 8387], [[2080, 6362], 8412]]) {
    v.stand(v.at(spot));
    while (v.now() < roar - 8366 + 7) v.tick();
    assert.ok(v.rubble().some((tile) => `${tile}` === `${spot}`), `at ${spot}`);
  }
});

test("shadow spells always land and stun, melee can't reach, and the pathfinder helps only who stands by it", async (t) => {
  const v = await lair(t);
  const { core, player } = v, { CombatType } = core;
  v.enter();
  v.climb();
  const seen = watch(t, v);
  const roll = (combatType) => {
    const event = { attacker: player, target: v.boss, combatType, forceAccurate: false };
    v.PM.emitCombatHitRoll(event);
    return event.forceAccurate;
  };
  const melee = v.PM.emitCanAttackDecision(player, v.boss, core.CombatFactory.MELEE_COMBAT);
  assert.deepEqual([melee.allow, melee.message], [false, "Your melee attacks can't reach the lure!"]);

  assert.equal(roll(CombatType.MAGIC), false);
  player.getCombat().setCastSpell(core.CombatSpells.SHADOW_BARRAGE.getSpell());
  assert.equal(roll(CombatType.MAGIC), true);
  player.getCombat().setCastSpell(null);
  while (v.now() < 7) v.tick();
  v.stun();
  v.ticks(2);
  assert.ok(v.messages.includes("<col=06600c>Your spell stuns the Leviathan!</col>"));
  v.ticks(13);
  assert.deepEqual(seen.seqs.filter(([, seq]) => seq === ORB).map(([at]) => at), [1, 6], "nothing for thirteen ticks after its reset on 10");
  v.ticks(1);
  assert.equal(seen.seqs.filter(([, seq]) => seq === ORB).at(-1)[0], 23);

  player.getPacketSender().sendVarbit(4608, 1); // a transparent chatbox has its own shade
  v.boss.setHitpoints(144);
  v.ticks(5);
  assert.ok(v.messages.includes("<col=ff289d>The Leviathan focuses on you intensely...</col>"));
  const [pathfinder] = v.npcs(PATHFINDER);
  const [x, y] = v.source(pathfinder);
  v.stand(v.at([x + 3, y + 3])); // two tiles from its centre
  assert.equal(roll(CombatType.RANGED), true);
  v.stand(v.at([x + 4, y + 1]));
  assert.equal(roll(CombatType.RANGED), false);
  const stuns = v.messages.filter((text) => /stuns the Leviathan/.test(text)).length;
  v.stun();
  v.ticks(4);
  assert.equal(v.messages.filter((text) => /stuns the Leviathan/.test(text)).length, stuns, "not once it is enraged");
});

test("a hit on its back during a stun starts a special attack in the lair, then the next volley", async (t) => {
  const v = await lair(t);
  const { core, player } = v, { gfx } = require("../plugins/bosses/leviathan/Common.Leviathan").ids;
  v.enter();
  v.climb();
  const seen = watch(t, v);
  const special = () => {
    v.stand(v.at(AWAY)); // west: it faces there while stunned
    v.stun();
    v.ticks(4);
    v.stand(v.at(BEHIND));
    core.CombatFactory.addPendingHit(new core.PendingHit(player, v.boss, core.CombatFactory.RANGED_COMBAT,
      { damage: 40, delay: 0, rollAccuracy: false, experience: false }));
    v.ticks(1);
    const from = v.now();
    v.stand(v.at(AWAY));
    return from;
  };
  const shown = (from, to, id) => seen.tiles.filter((tile) => tile.at > from && tile.at <= to && tile.id === id);
  const orbs = (from) => seen.seqs.filter(([at, seq]) => at > from && seq === ORB).map(([at]) => at);

  while (v.now() < 3) v.tick();
  const kinds = [];
  for (let n = 1; n <= 2; n++) {
    const from = special(), health = v.boss.getHitpoints();
    assert.ok(health < 720);
    v.hurt = 0;
    while (!orbs(from).length && v.now() < from + 70) v.tick();
    const [next] = orbs(from);
    // Smoke announces itself with 10288 (npc_leviathan_01_spit_start); its blast's map graphics are 2495-2502.
    const kind = seen.seqs.some(([at, seq]) => at > from && at <= next && seq === SMOKE) ? "smoke" : "lightning";
    kinds.push(kind);
    if (kind === "lightning") {
      // Thirty-five cone sweeps (rsprox 243): 10286 each pulse from +7, ground graphics on the cone's tiles.
      const strikes = shown(from, next, gfx.lightningGround);
      assert.equal(new Set(strikes.map(({ at }) => at)).size, Data.normalLightning.loopTicks);
      const cone = require("../plugins/bosses/data/leviathan.json").lightning.cones;
      const known = new Set(Object.values(cone).flat().map(([x, y]) => `${x},${y}`));
      assert.ok(strikes.every(({ location }) => known.has(v.source({ getLocation: () => location }).slice(0, 2).join(","))), "only recorded cone tiles");
    } else {
      // Its blast is the eight-octant map graphics 2495-2502 around the pool (rsprox 243).
      const blast = seen.tiles.filter(({ at, id }) => at > from && at <= next && id >= 2495 && id <= 2502);
      assert.ok(blast.length > 100, "the explosion over the platform");
      assert.ok(v.rubble().length >= 1, "its rocks stay");
    }
    v.ticks(20);
    const gaps = orbs(from).slice(1, 4).map((at, i) => at - orbs(from)[i]);
    assert.deepEqual(gaps, n === 1 ? [5, 5, 5] : [4, 4, 4], `the volley it goes back to after stun ${n}`);
  }
  assert.deepEqual(kinds.sort(), ["lightning", "smoke"], "one of each, in turn");
  assert.ok(player.getHitpoints() > 0);
});

const LEAVE = {
  "a teleport": (v) => { v.player.moveTo(new v.core.Location(3222, 3218, 0)); v.ticks(1); },
  "the rowboat": (v) => {
    v.player.moveTo(v.area.tile(11, 34, 0));
    v.ticks(1);
    v.input(() => v.clickObject(49215, v.area.tile(9, 35, 0), "Quick-escape"));
    v.ticks(1);
  },
};
for (const [name, leave] of Object.entries(LEAVE)) {
  test(`${name} out of the fight ends it, with everything in it`, async (t) => {
    const v = await lair(t);
    v.enter();
    v.climb();
    const seen = watch(t, v);
    while (v.now() < 30) v.tick();
    assert.ok(v.rubble().length > 0);
    const { area, boss } = v;
    boss.setHitpoints(300);
    leave(v);
    const attacks = seen.seqs.length, orbs = seen.orbs.length;
    v.hurt = 0;
    v.ticks(20);
    assert.equal(area.isDestroyed(), true);
    assert.deepEqual([seen.seqs.length, seen.orbs.length, v.hurt], [attacks, orbs, 0]);
    assert.equal(v.hud.at(-1)[0], "hide");
    assert.equal(boss.isRegistered(), false);
    if (name !== "the rowboat") return;

    v.enter();
    assert.notEqual(v.boss, boss, "a new visit finds a new boss");
    assert.equal(v.boss.getHitpoints(), 720);
    v.climb();
    const again = watch(t, v);
    v.ticks(6);
    assert.deepEqual(again.seqs.filter(([, seq]) => seq === ORB).map(([at]) => at), [1, 6]);
  });
}

test("the kill is the quest's: one count line, no time, no task, and the rubble crumbles a tick later", async (t) => {
  const v = await lair(t);
  v.enter();
  v.climb();
  while (v.now() < 30) v.tick();
  assert.ok(v.rubble().length > 0);
  const seen = watch(t, v);
  v.lethalHit(v.boss);
  const counted = () => v.messages.filter((text) => /Your Leviathan kill count is/.test(text)).length;
  const bar = () => [6099, 6100].map((id) => v.player.getPacketSender().getVarbit(id)); // current and maximum
  v.until(() => seen.seqs.some(([, seq]) => seq === DEATH), 4, "it dies");
  assert.deepEqual(bar(), [0, 720], "its health bar empties with the death animation (rsprox 1703, 8600)");
  v.until(() => counted() === 1, 14, "the kill is counted");
  const died = seen.seqs.find(([, seq]) => seq === DEATH);
  assert.equal(v.now() - died[0], 6, "six ticks after its death animation (rsprox 1703, 8600 and 8606)");
  assert.notEqual(v.hud.at(-1)[0], "hide", "the empty bar is still there");
  assert.deepEqual(bar(), [0, 720]);
  assert.ok(v.rubble().length > 0, "the rubble is still there");
  v.ticks(1);
  assert.equal(v.rubble().length, 0);
  v.ticks(2);
  assert.notEqual(v.hud.at(-1)[0], "hide");
  v.ticks(1);
  assert.equal(v.hud.at(-1)[0], "hide", "it fades four ticks after the kill");
  v.ticks(4);
  assert.deepEqual(bar(), [0, 0], "and is cleared four later");
  v.ticks(5);
  assert.equal(counted(), 1);
  assert.ok(!v.messages.some((text) => /Fight duration|Perfect Leviathan/.test(text)));
  assert.deepEqual([v.earned, v.failed], [[], []]);
  assert.equal(v.player.getAttribute("leviathan:best-ticks") ?? 0, 0);
  assert.equal(v.player.getAttribute(`${PREFIX}scar-leviathan-killed`), true);
});
