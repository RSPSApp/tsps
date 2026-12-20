// Run after `yarn build`: node --test tests/tfa-ocellus-soul-fragment-heal.test.cjs
//
// Ocellus' final-stand Soul Fragment heal (#8585). Wiki (The Fractured Archive/Strategies, oldid 15437710):
// "After six void chains, Ocellus will remove the void from under him, switch to the Soul Split prayer, and if the
// Soul Fragment was not retrieved by the player, heal for the amount of health siphoned from them initially."
// Real players in Ocellus' room with every plugin loaded; orbs are spawned by soulFragments(), collected by checkOrbs(),
// and expired by the room's own expiry timer.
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

/** Real players in Ocellus' final stand (SE quadrant), with timers captured and hitsplats/HUD observed. */
function setup(t, hitpointsList) {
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
  t.mock.method(room, "later", (after, action) => timers.push({ after, action }));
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

  return { room, players, timers, splats, getShowPoolCalls: () => showPoolCalls, runAt };
}

test("unretrieved orb expires: Ocellus heals his pool by orb.amount, shows SPLAT.HEAL and updates HUD", (t) => {
  const { room, players, splats, getShowPoolCalls, runAt } = setup(t, [98]);
  const [player] = players;
  const poolBefore = room.pool;

  room.soulFragments(true, FRAGMENT_TICKS);
  const orb = room.orbs.get(player);
  assert.ok(orb, "orb spawned for player");
  assert.equal(orb.amount, 49, "half of 98 HP siphoned");
  assert.equal(player.getHitpoints(), 49);

  runAt(FRAGMENT_TICKS);
  assert.equal(room.orbs, null, "orbs cleared on expiry");
  assert.equal(room.pool, poolBefore + orb.amount, "Ocellus heals exact siphoned amount");
  assert.deepEqual(splats, [{ amount: 49, splat: HEAL_SPLAT }], "SPLAT.HEAL shown with exact amount");
  assert.equal(getShowPoolCalls(), 1, "HUD headbar refreshed via showPool");
  assert.equal(room.boss.getDisplayedHealth().current, room.pool, "displayed headbar matches healed pool");
});

test("retrieved orb: player regains orb.amount, orb is deleted, and expiry heals Ocellus for 0 with no hitsplat", (t) => {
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
  assert.equal(room.pool, poolBefore, "Ocellus heals 0 when all orbs were retrieved");
  assert.deepEqual(splats, [], "no SPLAT.HEAL hitsplat");
  assert.equal(getShowPoolCalls(), 0);
});

test("multi-player partial retrieval: Ocellus heals only the uncollected player's siphoned amount", (t) => {
  const { room, players, splats, getShowPoolCalls, runAt } = setup(t, [98, 60]);
  const [collector, miss] = players;
  let clock = Shared.cycle();
  t.mock.method(Shared, "cycle", () => clock);
  const poolBefore = room.pool;

  room.soulFragments(false, 16);
  const orb1 = room.orbs.get(collector);
  const orb2 = room.orbs.get(miss);
  assert.ok(orb1 && orb2, "both players received orbs");
  assert.equal(orb1.amount, 49);
  assert.equal(orb2.amount, 30);

  // Player 1 collects their orb; player 2 stays away from theirs.
  clock = orb1.readyAt;
  collector.setLocation(new core.Location(orb1.tile.x, orb1.tile.y, 1));
  room.checkOrbs();
  assert.equal(room.orbs.has(collector), false);
  assert.equal(room.orbs.has(miss), true);
  assert.equal(collector.getHitpoints(), 98);
  assert.equal(miss.getHitpoints(), 30);

  runAt(16);
  assert.equal(room.orbs, null);
  assert.equal(room.pool, poolBefore + orb2.amount, "Ocellus heals only player 2's siphoned amount");
  assert.deepEqual(splats, [{ amount: 30, splat: HEAL_SPLAT }]);
  assert.equal(getShowPoolCalls(), 1);
});

test("pool cap: caps cleanly at poolMax with capped hitsplat, and shows no hitsplat when already full", (t) => {
  const { room, players, splats, getShowPoolCalls, runAt } = setup(t, [98]);
  const [player] = players;

  // Missing less than orb.amount (49): caps at poolMax and shows the capped heal (15).
  room.pool = room.poolMax - 15;
  room.soulFragments(true, FRAGMENT_TICKS);
  assert.equal(room.orbs.get(player).amount, 49);
  runAt(FRAGMENT_TICKS);
  assert.equal(room.pool, room.poolMax, "pool capped at poolMax");
  assert.deepEqual(splats, [{ amount: 15, splat: HEAL_SPLAT }], "hitsplat shows capped amount");
  assert.equal(getShowPoolCalls(), 1);

  // Already at poolMax: heals 0 and emits no hitsplat.
  player.setHitpoints(98);
  splats.length = 0;
  room.soulFragments(true, FRAGMENT_TICKS);
  assert.equal(room.orbs.get(player).amount, 49);
  runAt(FRAGMENT_TICKS);
  assert.equal(room.pool, room.poolMax);
  assert.deepEqual(splats, [], "no hitsplat when already at poolMax");
  assert.equal(getShowPoolCalls(), 1, "showPool not called again when healed === 0");
});
