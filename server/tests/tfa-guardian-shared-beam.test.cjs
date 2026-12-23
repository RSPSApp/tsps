// Run after `yarn build`: node --test tests/tfa-guardian-shared-beam.test.cjs
//
// The enraged Archive Guardian's beam is shared (#8585). Wiki (The Fractured Archive/Strategies, 28 November 2026): "all
// players should stand on the same tile or in the line-of-fire to spread out the damage dealt; Protect from Magic or
// standing behind a wall will reduce this damage by 1/3, stacking multiplicatively". The total, 43 a player, is an
// estimate (docs/fractured-archive.md). Real players in the real room with every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
let core, Parties, Raid, Shared, Guardian;

before(async () => {
  await h.setup([GUARDIAN_AT, [4184, 5535]]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Shared = require(`${TFA}/Shared.FracturedArchive`);
  Guardian = require(`${TFA}/Guardian.FracturedArchive`);
});
after(() => h.teardown());

function ticks(all, count) {
  for (let i = 0; i < count; i++) {
    for (const f of all) f.connection.processTurnPackets();
    core.World.process();
  }
}

/** A party of `count` inside a new raid. */
function party(t, count) {
  const all = Array.from({ length: count }, () => {
    const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
    for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
    f.player.setRegistered(true);
    f.player.setAutoRetaliate(false);
    return f;
  });
  const players = all.map((f) => f.player);
  const group = Parties.create(players[0]);
  for (const other of players.slice(1)) group.members.push(other);
  const raid = Raid.begin(players[0]);
  t.after(() => raid.dispose());
  for (const player of players) raid.enter(player);
  ticks(all, 10);
  return { all, players, raid };
}

const heal = (player) => player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);

/** Its open room, enraged and flying, with no battery left to take the beam; `beam` fires at the first player. */
function enraged(t, count) {
  const { players, raid } = party(t, count);
  const { room } = raid;
  t.mock.method(room, "later", () => {});
  room.start();
  assert.deepEqual(room.fighters(), players, "everyone is fighting");
  room.phase = Guardian.PHASE.FLYING;
  room.enraged = true;
  room.batteries = [];
  const at = room.guardian.getLocation();
  const middle = { x: at.getX() + 2, y: at.getY() + 2 };
  assert.equal(room.guardian.getSize(), 5);
  /** Everyone's damage with player i at `offsets[i]` from its middle tile. */
  const beam = (offsets) => {
    players.forEach((player, i) => {
      heal(player);
      player.setLocation(new core.Location(middle.x + offsets[i][0], middle.y + offsets[i][1], at.getZ()));
    });
    room.beam(players[0]);
    return players.map((player) => 99 - player.getHitpoints());
  };
  return { room, players, beam };
}

const wall = (t, blocked) => t.mock.method(core.RegionManager, "canProjectileAttackBounds", () => !blocked);

test("the beam is split between the target and whoever stands on their tile or in the line of fire", (t) => {
  wall(t, false);
  const { beam } = enraged(t, 2);
  assert.deepEqual(beam([[0, -5], [6, 0]]), [86, 0], "alone in it, the target takes it all");
  assert.deepEqual(beam([[0, -5], [0, -5]]), [43, 43], "on one tile (the captured 43)");
  assert.deepEqual(beam([[0, -5], [0, -3]]), [43, 43], "in front of the target");
  assert.deepEqual(beam([[0, -5], [0, -8]]), [43, 43], "behind the target");
  assert.deepEqual(beam([[4, 4], [6, 6]]), [43, 43], "on a diagonal");
  assert.deepEqual(beam([[0, -5], [1, -5]]), [86, 0], "a tile beside the line");
  assert.deepEqual(beam([[0, -5], [0, 5]]), [86, 0], "on its other side");
});

test("the beam grows with the players still fighting: fatal for one of three, 43 each when all share", (t) => {
  wall(t, false);
  const { beam } = enraged(t, 3);
  assert.deepEqual(beam([[0, -5], [0, -5], [0, -5]]), [43, 43, 43]);
  assert.deepEqual(beam([[0, -5], [6, 0], [6, 0]]), [99, 0, 0]);
});

test("Protect from Magic and a wall each take a third off a player's own share, multiplied", (t) => {
  const sight = wall(t, false);
  const { players, beam } = enraged(t, 2);
  const together = [[0, -5], [0, -5]];
  t.mock.method(Shared.core().PrayerHandler, "isActivated", (player, prayer) => player === players[0] && prayer === core.PrayerHandler.PROTECT_FROM_MAGIC);
  assert.deepEqual(beam(together), [28, 43], "43 to 28 under the prayer, the other's share unchanged");
  sight.mock.mockImplementation(() => false);
  assert.deepEqual(beam(together), [19, 28], "both, then the wall alone");
});

test("the room's own walls are read: nothing in the way in the open, something past the room's edge", (t) => {
  const { room, players } = enraged(t, 1);
  const at = room.guardian.getLocation();
  players[0].setLocation(new core.Location(at.getX() + 2, at.getY() - 3, at.getZ()));
  assert.equal(room.beamReduction(players[0]), 1);
  players[0].setLocation(new core.Location(at.getX() + 2, at.getY() - 60, at.getZ()));
  assert.equal(room.beamReduction(players[0]), 2 / 3);
});

test("the others are told whom it focuses on", (t) => {
  const { room, players } = enraged(t, 2);
  const heard = players.map(() => []);
  players.forEach((player, i) => t.mock.method(player, "sendMessage", (text) => heard[i].push(text)));
  t.mock.method(room, "target", () => players[0]);
  room.focusOn();
  assert.deepEqual(heard, [
    ["@mes_hl_ora@The Archive Guardian focuses intently on you!"],
    [`@mes_hl_ora@The Archive Guardian focuses intently on ${players[0].getDisplayName()}!`],
  ]);
});
