// Run after `yarn build`: node --test tests/tfa-november-updates.test.cjs
// The Fractured Archive after the updates of 11 and 18 November 2026: the bosses' hitpoints by party size (Wiki, Archive
// Guardian 15435392, Inert Guardian 15429564, Bork 15419408, Ezekiel 15421824, Xarth 15435121, Ocellus 15422202), the
// party's chance of a unique (The Fractured Archive 15434770) and the Guardian's poison, which only its mushrooms give.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const GUARDIAN_AT = [4127, 5574, 0];
const TFA = "../plugins/minigames/tfa";
let core, Parties, Raid, Guardian, Vault;

before(async () => {
  await h.setup([GUARDIAN_AT]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Guardian = require(`${TFA}/Guardian.FracturedArchive`);
  Vault = require(`${TFA}/Vault.FracturedArchive`);
});
after(() => h.teardown());

/** A table as the rooms read it, for one to eight players. */
const bySize = (table) => [1, 2, 3, 4, 5, 6, 7, 8].map((size) => Raid.Room.prototype.scaled.call({ size }, table));

test("every boss has the Wiki's hitpoints for one to eight players", () => {
  const { XARTH, EZEKIEL, OCELLUS, BORK, DREADNOTH } = Object.fromEntries(["Xarth", "Ezekiel", "Ocellus", "Bork", "Dreadnoth"]
    .map((name) => [name.toUpperCase(), require(`${TFA}/${name}.FracturedArchive`)]));
  const expected = [
    ["Guardian, shield", Guardian.SHIELD, [550, 550, 800, 1030, 1260, 1490, 1720, 1950]],
    ["Guardian, health", Guardian.HEALTH, [1100, 1100, 1600, 2060, 2520, 2980, 3440, 3910]],
    ["Xarth", XARTH.HITPOINTS, [2450, 2450, 3550, 4580, 5610, 6640, 7670, 8700]],
    ["Ezekiel", EZEKIEL.HITPOINTS, [3000, 3000, 4350, 5610, 6870, 8130, 9390, 10650]],
    ["Ocellus, first phase", OCELLUS.P1_HP, [2500, 2500, 3630, 4680, 5730, 6780, 7830, 8880]],
    ["Ocellus, after it", OCELLUS.P3_HP, [5250, 5250, 7610, 9820, 12020, 14230, 16430, 18640]],
    ["Bork", BORK.BORK_HP, [1650, 1650, 2390, 3090, 3780, 4470, 5160, 5850]],
    ["The Smorks", BORK.SMORK_HP, [650, 650, 940, 1220, 1490, 1760, 2030, 2300]],
    ["Dreadnoth", DREADNOTH.HITPOINTS, [2100, 2100, 3050, 3930, 4810, 5690, 6570, 7460]],
  ];
  for (const [boss, table, hitpoints] of expected) assert.deepEqual(bySize(table), hitpoints, boss);
  // 150, then 45% more for three and another 42 points for each further player; rounded to tens (estimate).
  assert.deepEqual(bySize(Guardian.BATTERY), [150, 150, 220, 280, 340, 410, 470, 530], "the Guardian's batteries");
});

test("the two-player hitpoints are the cache's, and the monster data agrees", () => {
  const monsters = require("../data/definitions/monsters-complete.json");
  const { BORK_HP, SMORK_HP } = require(`${TFA}/Bork.FracturedArchive`);
  const { HITPOINTS: XARTH_HP } = require(`${TFA}/Xarth.FracturedArchive`);
  const { HITPOINTS: EZEKIEL_HP } = require(`${TFA}/Ezekiel.FracturedArchive`);
  for (const [id, table] of [[16640, BORK_HP], [16641, SMORK_HP], [16652, EZEKIEL_HP], [16684, XARTH_HP]]) {
    const { name, hitpoints } = core.CacheDefinitions.getNpc(id);
    assert.deepEqual([table[2], monsters[id].hitpoints], [hitpoints, hitpoints], name);
  }
  assert.equal(core.CacheDefinitions.getNpc(16662).hitpoints, Guardian.BATTERY[2], "the Guardian's batteries");
  assert.equal(monsters[16684].defence_stab, 60, "Xarth's stab defence");
  assert.deepEqual([monsters[16659].defence_ranged_light, monsters[16660].defence_magic, monsters[16660].elemental_weakness_percent], [55, 50, 80], "the Guardian's");
});

/** The vault for a party of `size`, its chests and locs left out. */
function vault(size) {
  const players = Array.from({ length: size }, (_, index) => ({ getUsername: () => `tfa${index}` }));
  const room = Object.create(Vault.VaultRoom.prototype);
  Object.assign(room, { raid: { players, roster: [] }, size: Math.max(2, size), placeObject() {}, spawn: () => null, later() {} });
  return room;
}

test("the party rolls once for a unique, at the Wiki's rate for its size, and one player gets it", (t) => {
  for (const [index, oneIn] of [17, 17, 12.5, 10.5, 9.5, 8.5, 8, 7.5].entries()) {
    const size = index + 1;
    for (const [roll, uniques] of [[1 / oneIn - 1e-9, 1], [1 / oneIn, 0]]) {
      let rolls = 0;
      // The first roll is the party's; a roll of one half afterwards is no unique of its own.
      const random = t.mock.method(Math, "random", () => (rolls++ === 0 ? roll : 0.5));
      const room = vault(size);
      room.onBuild();
      random.mock.restore();
      const loot = [...room.loot.values()];
      assert.equal(loot.length, size);
      assert.equal(loot.filter(({ unique }) => unique).length, uniques, `${size} players, ${roll}`);
      for (const { unique, entries } of loot) assert.equal(entries.length, unique ? 1 : 3, "a unique, or three standard rolls");
    }
  }
});

test("any player of the party can get the unique", (t) => {
  const winners = [0, 0.34, 0.99].map((pick) => {
    const rolls = [0, pick];
    const random = t.mock.method(Math, "random", () => rolls.shift() ?? 0.5);
    const room = vault(3);
    room.onBuild();
    random.mock.restore();
    return [...room.loot].find(([, loot]) => loot.unique)[0];
  });
  assert.deepEqual(winners, ["tfa0", "tfa1", "tfa2"]);
});

/** A player in a raid of their own, in front of the woken Guardian. */
function facingGuardian(t) {
  const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
  const { player } = f;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  Parties.create(player);
  const raid = Raid.begin(player);
  raid.enter(player);
  h.ticks(f, 10);
  const { room } = raid;
  assert.ok(room instanceof Guardian.GuardianRoom && player.getArea() === raid.area, "in the Archive");
  room.start();
  return { ...f, room };
}

/** A raid of `size` players who have reached Ocellus. */
function atOcellus(t, size) {
  const members = Array.from({ length: size }, () => h.actor(t, { at: GUARDIAN_AT, done: [] }));
  const players = members.map(({ player }) => player);
  const party = Parties.create(players[0]);
  party.members.push(...players.slice(1));
  const raid = Raid.begin(players[0]);
  t.after(() => raid.dispose());
  for (const player of players) raid.enter(player);
  const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
  ticks(10);
  raid.section = 3;
  for (const player of players) raid.moveTo(player, "OCELLUS");
  ticks(8);
  return { raid, players, ticks, room: raid.rooms.get("OCELLUS") };
}
/** Whether the party gets a unique on a roll that only a party of three or more wins: between 1/17 and 1/12.5. */
function vaultUnique(t, raid, player) {
  const rolls = [0.07];
  const random = t.mock.method(Math, "random", () => rolls.shift() ?? 0.5);
  raid.moveTo(player, "VAULT");
  random.mock.restore();
  return [...raid.rooms.get("VAULT").loot.values()].some(({ unique }) => unique);
}

// Ours: no source covers a party that changes size. The smallest size that a challenge was scaled for counts.
test("a party of three that stays together rolls at its own rate", (t) => {
  const { raid, players, room } = atOcellus(t, 3);
  room.start();
  room.complete();
  assert.equal(room.size, 3);
  assert.equal(vaultUnique(t, raid, players[0]), true);
});

test("members who come back after the fight do not raise the party's chance", (t) => {
  const { raid, players, ticks, room } = atOcellus(t, 3);
  for (const player of players.slice(1)) raid.onLogout(player);
  room.start();
  assert.equal(room.size, 2, "scaled for a pair");
  room.complete();
  for (const player of players.slice(1)) assert.equal(raid.rejoin(player), true);
  ticks(2);
  assert.equal(raid.partySize(), 3);
  assert.equal(vaultUnique(t, raid, players[0]), false);
});

test("a member who leaves after the fights does not lower it, and an earlier, smaller fight counts", (t) => {
  const { raid, players, room } = atOcellus(t, 3);
  room.start();
  room.complete();
  raid.onLogout(players[2]);
  assert.equal(raid.partySize(), 2);
  assert.equal(vaultUnique(t, raid, players[0]), true);

  const other = atOcellus(t, 3);
  other.raid.onLogout(other.players[2]);
  other.raid.buildRoom("XARTH").start();
  other.raid.rejoin(other.players[2]);
  other.room.start();
  other.room.complete();
  assert.equal(other.room.size, 3);
  assert.equal(vaultUnique(t, other.raid, other.players[0]), false);
});

test("a solo player's Guardian has the two-player shield, health and batteries", (t) => {
  const { room, ...f } = facingGuardian(t);
  h.ticks(f, Guardian.TIME.TRANSFORM + 1);
  assert.deepEqual([room.maxShield, room.maxHealth, room.guardian.getMaxHitpoints()], [550, 1100, 550]);
  assert.deepEqual(room.batteries.map((battery) => battery.getMaxHitpoints()), [150, 150, 150, 150]);
});

test("the Guardian's own attacks do not poison, and its mushrooms do", (t) => {
  const { room, ...f } = facingGuardian(t);
  f.player.setRegistered(true);
  h.ticks(f, Guardian.TIME.TRANSFORM + 1);
  assert.equal(room.guardian.getCurrentDefinition().isPoisonous(), true, "the monster data calls it poisonous");
  // The engine poisons on a roll of 0 to 5 of 10.
  t.mock.method(core.Misc, "getRandom", () => 0);
  // Every engine roll the attacks reach: without the raid's answer each of them would poison.
  const rolls = [];
  const emit = h.PM.emitCustomEvent;
  t.mock.method(h.PM, "emitCustomEvent", function (name, event) {
    emit.call(this, name, event);
    if (name === "combat:npc-poison") rolls.push([event.attacker === room.guardian, event.handled]);
  });
  const { player } = f;
  for (const attack of [() => room.melee([player]), () => room.ranged()]) {
    rolls.length = 0;
    // A miss rolls no poison, so the Guardian attacks until one lands.
    for (let tick = 0; tick < 300 && !rolls.length; tick++) {
      player.setHitpoints(99);
      if (tick % 6 === 0) attack();
      h.tick(f);
      player.getCombat().getHitQueue().process(core.World.processCycle);
    }
    assert.deepEqual(rolls[0], [true, true], "the attack landed, and the raid answered its poison");
    assert.equal(player.isPoisoned(), false);
  }
  room.special();
  h.ticks(f, Guardian.TIME.MUSHROOM_RIPENS + Guardian.TIME.MUSHROOM_FUSE + 1);
  assert.equal(player.isPoisoned(), true, "a mushroom burst beside the player");
});
