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
  const empty = { getAmount: () => 0 };
  const players = Array.from({ length: size }, (_, index) => ({
    getUsername: () => `tfa${index}`, getInventory: () => empty, getEquipment: () => empty, getBanks: () => [], getAttribute: () => null,
  }));
  const room = Object.create(Vault.VaultRoom.prototype);
  Object.assign(room, { raid: { players, roster: players, slotOf: (player) => players.indexOf(player) }, size: Math.max(2, size), placeObject() {}, spawn: () => null, later() {} });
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

// Update:Quest Month Kick Off, TFA Tweaks & More (15396686, 3 November 2026) and Update:Quest Month: Week Two & TFA
// Changes (15399840, 11 November); Wiki, Chest (The Fractured Archive) 15430150.
const { loot: LOOT } = require("../plugins/minigames/data/fractured-archive.json");
const CLUE = 12073, FOLIO_INERT = 34722, FOLIO = 34723, SHARDS = 34669;
const FRAGMENTS = { wind: 34675, water: 34673, earth: 34671, fire: 34677 };

test("the loot has the published weights and rates", () => {
  assert.deepEqual(LOOT.uniques, [["rondache", 5], ["zoryas_tome_uncharged", 4], ["tfa_zeal_reward", 3], ["ascension_crossbows", 2], ["obligator_uncharged", 1]]);
  assert.deepEqual([LOOT.clue[1], LOOT.folio[1], LOOT.fragments.oneIn, LOOT.pet[1]], [10, 15, 14, 750]);
});

// Wiki, Chest (The Fractured Archive) 15430150, "Standard loot": item, least, most and weight out of 330.
const STANDARD = [
  [1391, "Battlestaff", 34, 38, 11],
  [4087, "Dragon platelegs", 1, 1, 11],
  [4585, "Dragon plateskirt", 1, 1, 11],
  [1201, "Rune kiteshield", 5, 7, 11],
  [561, "Nature rune", 301, 385, 11],
  [9075, "Astral rune", 301, 385, 11],
  [565, "Blood rune", 301, 385, 11],
  [566, "Soul rune", 301, 380, 11],
  [557, "Earth rune", 3009, 3719, 11],
  [205, "Grimy harralander", 60, 66, 7],
  [207, "Grimy ranarr weed", 18, 20, 7],
  [3049, "Grimy toadflax", 24, 28, 7],
  [5300, "Snapdragon seed", 3, 4, 7],
  [5299, "Kwuarm seed", 7, 8, 7],
  [22879, "Snape grass seed", 7, 8, 7],
  [5315, "Yew seed", 4, 5, 7],
  [1607, "Sapphire", 24, 27, 11],
  [1605, "Emerald", 24, 26, 11],
  [1603, "Ruby", 23, 27, 11],
  [1601, "Diamond", 24, 26, 11],
  [440, "Iron ore", 851, 915, 6],
  [449, "Adamantite ore", 60, 72, 6],
  [451, "Runite ore", 25, 26, 6],
  [34669, "Ascension shards", 91, 95, 55],
  [9194, "Onyx bolt tips", 50, 58, 11],
  [575, "Earth orb", 68, 75, 11],
  [245, "Wine of Zamorak", 32, 36, 7],
  [30640, "Desiccated page", 30, 36, 6],
  [30771, "Aether catalyst", 180, 191, 6],
  [7936, "Pure essence", 1404, 1633, 6],
  [6332, "Mahogany logs", 140, 152, 6],
  [11237, "Dragon arrowtips", 350, 369, 6],
  [383, "Raw shark", 80, 92, 6],
];

test("the standard table is the Wiki's, out of 330, and every item is the cache's", () => {
  const { CacheDefinitions } = core;
  const table = LOOT.standard.map(([name, ...row]) => {
    const id = CacheDefinitions.getObjId(name);
    return [id, CacheDefinitions.getItem(id)?.name, ...row];
  });
  assert.deepEqual(table, STANDARD);
  assert.equal(LOOT.standard.reduce((sum, [, , , weight]) => sum + weight, 0), 330);
});

/** The loot of `player` with these random values in turn, and 0.999 after them. */
function rolled(t, player, getsUnique, ...values) {
  const random = t.mock.method(Math, "random", () => values.shift() ?? 0.999);
  const loot = Vault.toEntries(Vault.rollLoot(player, getsUnique));
  random.mock.restore();
  return loot.entries.map(({ id, amount }) => [id, amount]);
}

test("a unique is drawn by its weight out of fifteen", (t) => {
  const { player } = h.actor(t, { at: GUARDIAN_AT, done: [] });
  const I = core.ItemIdentifiers;
  const drawn = Array.from({ length: 15 }, (_, index) => rolled(t, player, true, (index + 0.5) / 15)[0][0]);
  assert.deepEqual(drawn, [...Array(5).fill(I.RONDACHE), ...Array(4).fill(I.ZORYAS_TOME_UNCHARGED_), ...Array(3).fill(I.HORN_OF_BRAN),
    ...Array(2).fill(I.ASCENSION_CROSSBOWS), I.OBLIGATOR_UNCHARGED_]);
});

test("ascension shards come 91 to 95 at a time, from the standard table alone", (t) => {
  const { player } = h.actor(t, { at: GUARDIAN_AT, done: [] });
  const before = LOOT.standard.slice(0, LOOT.standard.findIndex(([name]) => name === "ascension_shards")).reduce((sum, row) => sum + row[3], 0);
  const shards = (before + 1) / 330;
  assert.equal(LOOT.standard.filter(([name]) => name === "ascension_shards").length, 1);
  // Each standard roll takes the item, the five-fold bonus and the amount.
  assert.deepEqual(rolled(t, player, false, shards, 0.999, 0, shards, 0.999, 0.999, shards, 0, 0), [[SHARDS, 91], [SHARDS, 95], [SHARDS, 91 * 5]]);
});

/** The tertiaries after a unique: the clue's roll, the folio's, the fragment's and the pick among the missing ones. */
const tertiaries = (t, player, ...values) => rolled(t, player, true, 0, ...values).slice(1).map(([id]) => id);

test("the elite clue, the folio and the fragment roll at their rates", (t) => {
  const { player } = h.actor(t, { at: GUARDIAN_AT, done: [] });
  assert.deepEqual(tertiaries(t, player, 1 / 10 - 1e-9), [CLUE]);
  assert.deepEqual(tertiaries(t, player, 1 / 10), []);
  assert.deepEqual(tertiaries(t, player, 0.999, 1 / 15 - 1e-9), [FOLIO_INERT]);
  assert.deepEqual(tertiaries(t, player, 0.999, 1 / 15), []);
  assert.deepEqual(tertiaries(t, player, 0.999, 0.999, 1 / 14 - 1e-9, 0), [FRAGMENTS.wind]);
  assert.deepEqual(tertiaries(t, player, 0.999, 0.999, 1 / 14, 0), []);
});

test("no folio drops while the player owns one, inert or charged", (t) => {
  for (const folio of [FOLIO_INERT, FOLIO]) {
    const carried = h.actor(t, { at: GUARDIAN_AT, done: [], items: [folio] }).player;
    assert.deepEqual(tertiaries(t, carried, 0.999, 0), [], "carried");
    const banked = h.actor(t, { at: GUARDIAN_AT, done: [] }).player;
    banked.getBank(0).addItem(new core.Item(folio, 1));
    assert.deepEqual(tertiaries(t, banked, 0.999, 0), [], "banked");
    const waiting = h.actor(t, { at: GUARDIAN_AT, done: [], attributes: { [Vault.HELD_ATTRIBUTE]: [{ id: folio, amount: 1 }] } }).player;
    assert.deepEqual(tertiaries(t, waiting, 0.999, 0), [], "among the unclaimed rewards");
  }
});

test("a fragment is one the player does not have, and none drops after all four", async (t) => {
  const f = h.actor(t, { at: GUARDIAN_AT, done: [], items: [FRAGMENTS.wind, FRAGMENTS.fire] });
  const { player } = f;
  const picks = () => [0, 0.34, 0.5, 0.999].map((pick) => tertiaries(t, player, 0.999, 0.999, 0, pick)[0]);
  assert.deepEqual(picks(), [FRAGMENTS.water, FRAGMENTS.water, FRAGMENTS.earth, FRAGMENTS.earth]);
  // A broken one counts as had: its element stays with the player.
  const slot = player.getInventory().getItems().findIndex((item) => item.getId() === FRAGMENTS.wind);
  await h.dispatch(f, { type: "inventory_action", widgetId: 149 << 16, itemId: FRAGMENTS.wind, slot, option: "Break", optionIndex: 1 });
  assert.equal(player.getInventory().getAmount(FRAGMENTS.wind), 0);
  assert.deepEqual(picks(), [FRAGMENTS.water, FRAGMENTS.water, FRAGMENTS.earth, FRAGMENTS.earth]);
  player.getInventory().add(new core.Item(FRAGMENTS.water, 1), false);
  assert.deepEqual(picks(), Array(4).fill(FRAGMENTS.earth));
  player.getInventory().add(new core.Item(FRAGMENTS.earth, 1), false);
  assert.deepEqual(picks(), Array(4).fill(undefined), "all four");
});
