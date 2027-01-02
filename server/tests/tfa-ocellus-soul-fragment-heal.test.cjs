// Run after `yarn build`: node --test tests/tfa-ocellus-soul-fragment-heal.test.cjs
//
// Ocellus' final-stand Soul Fragment heal (#8585). Wiki (The Fractured Archive/Strategies, oldid 15437710):
// "After six void chains, Ocellus will remove the void from under him, switch to the Soul Split prayer, and if the
// Soul Fragment was not retrieved by the player, heal for the amount of health siphoned from them initially."
// Rev-241 spectator captures (rsprox_transcripts/241/900111, 900112, 900114, 900115, 900116) rule out an
// expiry-tick heal (+18/+47 from the first soul_fragment_start), while later heals land at +26..+28, +51 and +56
// (vs our +22/+50 orb heal and +24/+52 blast heal) and cannot be attributed because spectator views hide orbs.
// Placement on hybrid()'s Soul Split switch (loop ticks 25/53) follows the Wiki's order.
// Real players in Ocellus' room with every plugin loaded; orbs are spawned by soulFragments(), collected by checkOrbs(),
// expired by the room's own expiry timer, and healed on hybrid()'s Soul Split switch (loop ticks 25/53).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
const OCELLUS_AT = [4127, 5673];
const HEAL_SPLAT = { mine: 6, others: 6 };
const FRAGMENT_TICKS = 18;
let core, Parties, Raid, Shared, Ocellus;

before(async () => {
  await h.setup([GUARDIAN_AT, OCELLUS_AT]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Shared = require(`${TFA}/Shared.FracturedArchive`);
  Ocellus = require(`${TFA}/Ocellus.FracturedArchive`);
});
after(() => h.teardown());

function ticks(all, count) {
  for (let i = 0; i < count; i++) {
    for (const f of all) f.connection.processTurnPackets();
    core.World.process();
  }
}

/** Real players in Ocellus' final stand (SE quadrant), with timers captured (or live) and hitsplats/HUD observed. */
function setup(t, hitpointsList, { mockLater = true } = {}) {
  const all = hitpointsList.map((hp) => {
    const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
    f.player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, hp, false);
    f.player.getSkillManager().setMaxLevels(core.Skill.PRAYER, 99, false).setCurrentLevel(core.Skill.PRAYER, 99, false);
    f.player.setRegistered(true);
    return f;
  });
  const players = all.map((f) => f.player);
  const party = Parties.create(players[0]);
  party.members.push(...players.slice(1));
  const raid = Raid.begin(players[0]);
  t.after(() => raid.dispose());
  for (const player of players) raid.enter(player);
  ticks(all, 10);
  raid.section = 3;
  for (const player of players) raid.moveTo(player, "OCELLUS");
  ticks(all, 8);
  const room = raid.rooms.get("OCELLUS");
  assert.ok(room instanceof Ocellus.OcellusRoom, "Ocellus' room is built");
  room.start();
  room.gen++;
  const timers = [];
  if (mockLater) {
    t.mock.method(room, "later", (after, action) => timers.push({ after, action }));
  }
  room.phase = 4;
  room.current = "SE";
  room.voidFloor = "near";
  room.poolMax = room.scaled(Ocellus.P3_HP);
  room.pool = room.poolMax - 500;
  room.boss.moveTo(Shared.loc({ x: 4132, y: 5666, z: 1 }));
  players.forEach((player, i) => {
    player.setLocation(new core.Location(4130 + i, 5670, 1));
    player.setHitpoints(hitpointsList[i]);
  });

  const splats = [];
  const origShowHitsplat = room.boss.showHitsplat.bind(room.boss);
  t.mock.method(room.boss, "showHitsplat", (amount, splat, ...rest) => {
    splats.push({ amount, splat });
    return origShowHitsplat(amount, splat, ...rest);
  });

  let showPoolCalls = 0;
  const origShowPool = room.showPool.bind(room);
  t.mock.method(room, "showPool", () => {
    showPoolCalls++;
    return origShowPool();
  });

  const runAt = (after) => {
    for (const entry of timers.filter((timer) => timer.after === after)) {
      timers.splice(timers.indexOf(entry), 1);
      entry.action();
    }
  };

  return { all, room, players, timers, splats, getShowPoolCalls: () => showPoolCalls, runAt };
}

test("unretrieved orb: expiry leaves pool unchanged, Soul Split switch in hybrid() heals once with SPLAT.HEAL and updates HUD", (t) => {
  const { room, players, splats, getShowPoolCalls, runAt } = setup(t, [98]);
  const [player] = players;
  const poolBefore = room.pool;

  room.soulFragments(true, FRAGMENT_TICKS);
  const orb = room.orbs.get(player);
  assert.ok(orb, "orb spawned for player");
  assert.equal(orb.amount, 49, "half of 98 HP siphoned");
  assert.equal(player.getHitpoints(), 49);

  // Expiry at loop tick 21 despawns the orb and records pendingOrbHeal without healing yet.
  runAt(FRAGMENT_TICKS);
  assert.equal(room.orbs, null, "orbs cleared on expiry");
  assert.equal(room.pendingOrbHeal, 49, "uncollected amount stored for Soul Split switch");
  assert.equal(room.pool, poolBefore, "pool unchanged at orb expiry");
  assert.deepEqual(splats, [], "no heal hitsplat at orb expiry");
  assert.equal(getShowPoolCalls(), 0, "HUD not updated at orb expiry");

  // Soul Split switch at hybrid() at(1) (loop tick 25) applies the pending orb heal.
  room.hybrid();
  runAt(1);
  assert.equal(room.pendingOrbHeal, 0, "pendingOrbHeal consumed on Soul Split switch");
  assert.equal(room.pool, poolBefore + orb.amount, "Ocellus heals exact siphoned amount on Soul Split switch");
  assert.deepEqual(splats, [{ amount: 49, splat: HEAL_SPLAT }], "SPLAT.HEAL shown with exact amount");
  assert.equal(getShowPoolCalls(), 1, "HUD headbar refreshed via showPool");
  assert.equal(room.boss.getDisplayedHealth().current, room.pool, "displayed headbar matches healed pool");

  // Running hybrid() again cannot double-heal.
  room.hybrid();
  runAt(1);
  assert.equal(room.pool, poolBefore + orb.amount, "no double-heal on subsequent hybrid()");
  assert.deepEqual(splats, [{ amount: 49, splat: HEAL_SPLAT }], "no second heal hitsplat");
  assert.equal(getShowPoolCalls(), 1, "showPool not called again without pending heal");
});

test("retrieved orb: player regains orb.amount, pendingOrbHeal is 0, and Soul Split switch heals 0 with no hitsplat", (t) => {
  const { room, players, splats, getShowPoolCalls, runAt } = setup(t, [98]);
  const [player] = players;
  let clock = Shared.cycle();
  t.mock.method(Shared, "cycle", () => clock);
  const poolBefore = room.pool;

  room.soulFragments(true, FRAGMENT_TICKS);
  const orb = room.orbs.get(player);
  assert.ok(orb, "orb spawned for player");
  assert.equal(player.getHitpoints(), 49);

  // Move onto the orb before it finishes growing: cannot collect yet.
  player.setLocation(new core.Location(orb.tile.x, orb.tile.y, 1));
  room.checkOrbs();
  assert.equal(room.orbs.has(player), true, "orb not yet ready before readyAt");
  assert.equal(player.getHitpoints(), 49);

  // Once readyAt passes, stepping on the orb returns the siphoned health and deletes the orb.
  clock = orb.readyAt;
  room.checkOrbs();
  assert.equal(room.orbs.has(player), false, "orb deleted on retrieval");
  assert.equal(player.getHitpoints(), 98, "player regains orb.amount");

  runAt(FRAGMENT_TICKS);
  assert.equal(room.orbs, null);
  assert.equal(room.pendingOrbHeal, 0, "no pending heal after retrieval");
  assert.equal(room.pool, poolBefore);

  room.hybrid();
  runAt(1);
  assert.equal(room.pool, poolBefore, "Ocellus heals 0 when all orbs were retrieved");
  assert.deepEqual(splats, [], "no SPLAT.HEAL hitsplat");
  assert.equal(getShowPoolCalls(), 0);
});

test("multi-player partial retrieval on grounded half: expiry leaves pool unchanged, Soul Split switch heals only uncollected player's HP", (t) => {
  const { room, players, splats, getShowPoolCalls, runAt } = setup(t, [98, 60]);
  const [collector, miss] = players;
  let clock = Shared.cycle();
  t.mock.method(Shared, "cycle", () => clock);
  const poolBefore = room.pool;

  // Match groundedHalf(): voidFloor is "far" so orbs spawn adjacent to Ocellus (safe tiles).
  room.voidFloor = "far";
  room.soulFragments(false, 16);
  const orb1 = room.orbs.get(collector);
  const orb2 = room.orbs.get(miss);
  assert.ok(orb1 && orb2, "both players received orbs");
  assert.equal(orb1.amount, 49);
  assert.equal(orb2.amount, 30);
  assert.equal(room.safeFromVoid(orb1.tile), true, "orb1 spawned on safe near tile");
  assert.equal(room.safeFromVoid(orb2.tile), true, "orb2 spawned on safe near tile");

  // Player 1 collects their orb; player 2 stays away from theirs.
  clock = orb1.readyAt;
  collector.setLocation(new core.Location(orb1.tile.x, orb1.tile.y, 1));
  room.checkOrbs();
  assert.equal(room.orbs.has(collector), false);
  assert.equal(room.orbs.has(miss), true);
  assert.equal(collector.getHitpoints(), 98);
  assert.equal(miss.getHitpoints(), 30);

  // Expiry at loop tick 50 leaves pool unchanged.
  runAt(16);
  assert.equal(room.orbs, null);
  assert.equal(room.pendingOrbHeal, 30);
  assert.equal(room.pool, poolBefore, "pool unchanged at grounded orb expiry");
  assert.deepEqual(splats, []);

  // Soul Split switch at loop tick 53 heals only player 2's siphoned amount.
  room.hybrid();
  runAt(1);
  assert.equal(room.pendingOrbHeal, 0);
  assert.equal(room.pool, poolBefore + orb2.amount, "Ocellus heals only player 2's siphoned amount");
  assert.deepEqual(splats, [{ amount: 30, splat: HEAL_SPLAT }]);
  assert.equal(getShowPoolCalls(), 1);
});

test("pool cap on Soul Split switch: caps cleanly at poolMax with capped hitsplat, and shows no hitsplat when already full", (t) => {
  const { room, players, splats, getShowPoolCalls, runAt } = setup(t, [98]);
  const [player] = players;

  // Missing less than orb.amount (49): caps at poolMax and shows the capped heal (15).
  room.pool = room.poolMax - 15;
  room.soulFragments(true, FRAGMENT_TICKS);
  assert.equal(room.orbs.get(player).amount, 49);
  runAt(FRAGMENT_TICKS);
  assert.equal(room.pool, room.poolMax - 15, "pool still uncapped/unchanged at expiry");
  room.hybrid();
  runAt(1);
  assert.equal(room.pool, room.poolMax, "pool capped at poolMax");
  assert.deepEqual(splats, [{ amount: 15, splat: HEAL_SPLAT }], "hitsplat shows capped amount");
  assert.equal(getShowPoolCalls(), 1);

  // Already at poolMax: heals 0 and emits no hitsplat.
  player.setHitpoints(98);
  splats.length = 0;
  room.soulFragments(true, FRAGMENT_TICKS);
  assert.equal(room.orbs.get(player).amount, 49);
  runAt(FRAGMENT_TICKS);
  room.hybrid();
  runAt(1);
  assert.equal(room.pool, room.poolMax);
  assert.deepEqual(splats, [], "no hitsplat when already at poolMax");
  assert.equal(getShowPoolCalls(), 1, "showPool not called again when healed === 0");
});

test("fall() between orb expiry and hybrid() clears pendingOrbHeal and skips healing", (t) => {
  const { room, splats, getShowPoolCalls, runAt } = setup(t, [98]);
  const poolBefore = room.pool;

  room.soulFragments(true, FRAGMENT_TICKS);
  runAt(FRAGMENT_TICKS);
  assert.equal(room.pendingOrbHeal, 49);
  assert.equal(room.pool, poolBefore);

  room.fall();
  assert.equal(room.pendingOrbHeal, 0, "fall() clears pendingOrbHeal");

  room.hybrid();
  runAt(1);
  assert.equal(room.pool, poolBefore, "no heal after fall()");
  assert.deepEqual(splats, [], "no heal hitsplat after fall()");
  assert.equal(getShowPoolCalls(), 0);
});

test("gen advance between orb expiry and hybrid() skips pendingOrbHeal with 0 heal and no hitsplat", (t) => {
  const { room, splats, getShowPoolCalls, runAt } = setup(t, [98]);
  const poolBefore = room.pool;

  // Schedule hybrid() on the current loop gen (as finalLoop() does at tick 24), then expire the orb.
  room.at(24, () => room.hybrid());
  room.soulFragments(true, FRAGMENT_TICKS);
  runAt(FRAGMENT_TICKS);
  assert.equal(room.pendingOrbHeal, 49);

  // Phase/loop gen advances before hybrid() runs.
  room.gen++;
  runAt(24);
  assert.equal(room.pool, poolBefore, "scheduled hybrid() skipped after gen advance");

  // Even a direct hybrid() call on the new gen ignores the stale pendingOrbHeal and clears it.
  room.hybrid();
  runAt(1);
  assert.equal(room.pendingOrbHeal, 0, "stale pendingOrbHeal cleared");
  assert.equal(room.pool, poolBefore, "no heal from stale gen");
  assert.deepEqual(splats, [], "no heal hitsplat from stale gen");
  assert.equal(getShowPoolCalls(), 0);
});

test("real World.process() ticks (unmocked later): 0 heal at expiry tick, exact +49 heal and hitsplat 6 on Soul Split switch", (t) => {
  const { all, room, players, splats } = setup(t, [98], { mockLater: false });
  const [player] = players;
  const poolBefore = room.pool;

  room.soulFragments(true, FRAGMENT_TICKS);
  const orb = room.orbs.get(player);
  assert.ok(orb, "orb spawned for player");
  assert.equal(orb.amount, 49);

  // Pick three safe SE tiles (away from boss, not orb.tile, not the initial tile marked by burst 0).
  const dodgeTiles = [
    { x: 4129, y: 5670 },
    { x: 4131, y: 5670 },
    { x: 4130, y: 5671 },
    { x: 4129, y: 5671 },
  ].filter((tile) => tile.x !== orb.tile.x || tile.y !== orb.tile.y).slice(0, 3);

  for (let i = 0; i < FRAGMENT_TICKS; i++) {
    const dest = dodgeTiles[i % dodgeTiles.length];
    player.setLocation(new core.Location(dest.x, dest.y, 1));
    ticks(all, 1);
  }

  assert.equal(player.getHitpoints(), 49, "player survived and did not collect the orb");
  assert.equal(room.orbs, null, "orb expired after 18 real ticks");
  assert.equal(room.pendingOrbHeal, 49, "pendingOrbHeal set at expiry tick");
  assert.equal(room.pool, poolBefore, "pool unchanged at expiry tick");
  assert.deepEqual(splats, [], "zero heal hitsplats at expiry tick");

  // Three ticks later (loop tick 24), Ocellus starts hybrid(); 1 tick later (loop tick 25), Soul Split heals +49.
  ticks(all, 3);
  assert.equal(room.pool, poolBefore, "pool still unchanged before hybrid()");
  assert.deepEqual(splats, []);

  room.hybrid();
  ticks(all, 1);
  assert.equal(room.pendingOrbHeal, 0, "pendingOrbHeal cleared on Soul Split switch");
  assert.equal(room.pool, poolBefore + 49, "Ocellus heals +49 on real Soul Split switch tick");
  assert.deepEqual(splats, [{ amount: 49, splat: HEAL_SPLAT }], "hitsplat 6 emitted with +49");
  assert.equal(room.bar.current, poolBefore + 49, "boss HUD bar updated to healed pool");
});

test("The Blade in phase two gives the Wiki's +12.5% combat XP and is no demon", (t) => {
  const { all, room } = setup(t, [99], { mockLater: false });
  room.transform();
  ticks(all, Ocellus.TIME.SPEECH_AFTER_TRANSFORM + 2);
  assert.ok(room.sword, "The Blade is up");
  assert.equal(room.sword.getCombatXpMultiplier(), 1.125);
  assert.equal(room.sword.getCurrentDefinition().hasAttribute("demon"), false);
});
