// Run after `yarn build`: node --test tests/failed-raid-window-items.test.cjs
//
// A failed raid's chest gets what was in Guide prices or on offer in a trade with the rest of the player's items, also
// what a full inventory had no room for: at the failure, and at the login after a logout in a fight. Each item is in one
// place. Real plugins, cache, players, trades, raids and saves.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SWORD = 1319; // Rune 2h sword
const LOBSTER = 380; // Noted, so three are one stack
const COINS = 995;
const WHIP = 4151;
const DAWNBRINGER = 22516;
const NECTAR = 27315; // One of the Tombs' supplies
const FILLER = [1265, 1267, 1269, 1271, 1273, 1275, 1205, 1277, 1279, 1281, 1283, 1285, 1287, 1289, 1291, 1293, 1295, 1297, 1299, 1301, 1303, 1305, 1307, 1309, 1311, 1313, 1315, 1317];
const OWN = [[SWORD, 1], [LOBSTER, 3], [COINS, 500]];

before(() => h.setup([[3165, 3487]]));
after(() => h.teardown());

const actor = (t, at) => h.actor(t, { at, done: [] });
const PlayerSave = () => require("../dist/game/entity/impl/player/persistence/PlayerSave").PlayerSave;
/** The player's save as the file would hold it. */
function saved(player) {
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave().fromPlayer(player), codec.replacer.bind(codec));
  codec.validateSerializedSave(text, player.getUsername());
  return codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
}

/** Items by id in the pack, on the ground and in the raid's chest. */
function places(f, chest) {
  const sum = (rows) => rows.reduce((out, [id, amount]) => ({ ...out, [id]: (out[id] ?? 0) + amount }), {});
  const row = (item) => [item.getId(), item.getAmount()];
  return {
    pack: sum(f.player.getInventory().getValidItems().map(row)),
    ground: sum(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).map((g) => row(g.getItem()))),
    chest: sum((chest.held(f.player)?.items ?? []).filter(Boolean).map((item) => [item.id, item.amount])),
  };
}

/** Every item once, none on the ground; `kept` stacks at most stay with the player. */
function settled(f, chest, expected, kept) {
  const { pack, ground, chest: stored } = places(f, chest);
  assert.deepEqual(ground, {}, "nothing on the ground");
  assert.ok(Object.keys(pack).length <= kept, `${Object.keys(pack).length} stacks kept`);
  for (const [id, amount] of expected) {
    assert.equal((pack[id] ?? 0) + (stored[id] ?? 0), amount, `${id} once`);
  }
  assert.equal(Object.keys(pack).length + Object.keys(stored).length, expected.length, "nothing else");
  assert.ok(!f.player.getAttribute("inventory:window-items"), "nothing waits beside the inventory");
  assert.equal(f.player.__priceCheckerContainer?.getValidItems().length ?? 0, 0);
  assert.equal(f.player.getTrading().getContainer().getValidItems().length, 0);
}

async function press(f, group, child) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
  f.connection.processTurnPackets();
}

async function guidePrices(f) {
  f.player.needsPlacement = false;
  await press(f, 387, 3);
  await press(f, 464, 10);
  assert.equal(f.player.getInterfaceId(), 464);
  for (const [id] of OWN) assert.equal(f.player.getInventory().getAmount(id), 0, `${id} is in the window`);
}

function trade(a, b, items) {
  const trading = a.player.getTrading();
  for (const own of [trading, b.player.getTrading()]) own.request_delay.finished = own.button_delay.finished = () => true;
  trading.requestTrade(b.player);
  b.player.getTrading().requestTrade(a.player);
  for (const [id, amount] of items) {
    const inventory = a.player.getInventory();
    trading.handleItem(id, amount, inventory.getSlotForItemId(id), inventory, trading.getContainer());
  }
  assert.equal(trading.getContainer().getValidItems().length, items.length, "on offer");
}

const give = (f, items) => { for (const [id, amount] of items) f.player.getInventory().add(new h.core.Item(id, amount), false); };
/** Fills the pack behind the window, as things taken off do. */
function fill(f) {
  const inventory = f.player.getInventory();
  const added = [];
  for (let k = 0; inventory.getFreeSlots() > 0; k++) {
    inventory.add(new h.core.Item(FILLER[k], 1), false);
    added.push([FILLER[k], 1]);
  }
  return added;
}

const RAIDS = {
  "Tombs of Amascut": {
    chest: () => require("../plugins/minigames/toa/Retrieval.TombsOfAmascut"), kept: 3, supply: [NECTAR, 1],
    start(t, count) {
      const Raid = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
      const Parties = require("../plugins/minigames/toa/Parties.TombsOfAmascut");
      const members = Array.from({ length: count }, () => actor(t, [3359, 9113, 0]));
      const party = Parties.createParty(members[0].player);
      for (const other of members.slice(1)) party.players.push(other.player);
      const raid = Raid.begin(members[0].player);
      for (const f of members) raid.enterRoom(f.player, "MAIN_HALL");
      t.after(() => raid.dispose());
      h.ticks(members[0], 8);
      return { members, fail: () => { raid.fail(); h.ticks(members[0], 8); } };
    },
    left: ["toa:logout", { encounter: true, attempts: true, crystal: false }],
  },
  "Theatre of Blood": {
    chest: () => require("../plugins/minigames/tob/Retrieval.TheatreOfBlood"), kept: 0, supply: [DAWNBRINGER, 1],
    start(t, count) {
      const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
      const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
      const members = Array.from({ length: count }, () => actor(t, [3678, 3219, 0]));
      const party = Parties.create(members[0].player);
      for (const other of members.slice(1)) party.members.push(other.player);
      const raid = Raid.begin(members[0].player);
      for (const f of members) raid.enter(f.player);
      t.after(() => raid.dispose());
      h.ticks(members[0], 10);
      return { members, fail: () => { for (const f of members) raid.member(f.player).jailed = true; raid.fail(); h.ticks(members[0], 8); } };
    },
    left: [require("../plugins/minigames/tob/RaidState.TheatreOfBlood").ATTR_LOGOUT, { raid: -1, fight: true, dead: true, mode: "normal" }],
  },
};

for (const [name, raid] of Object.entries(RAIDS)) {
  for (const full of [false, true]) {
    const pack = full ? ", a full inventory" : "";
    const things = full ? [...OWN, raid.supply] : OWN; // The raid's own item stays behind.

    test(`${name}, a failed raid with Guide prices open${pack}`, async (t) => {
      const { members: [f], fail } = raid.start(t, 1);
      f.player.getInventory().resetItems();
      give(f, things);
      await guidePrices(f);
      const added = full ? fill(f) : [];
      fail();
      settled(f, raid.chest(), [...OWN, ...added], raid.kept);
    });

    test(`${name}, a failed raid with a trade open${pack}`, (t) => {
      const { members: [a, b], fail } = raid.start(t, 2);
      for (const f of [a, b]) f.player.getInventory().resetItems();
      b.player.moveTo(a.player.getLocation().clone());
      h.ticks(a, 1);
      give(a, things);
      give(b, [[WHIP, 1]]);
      trade(a, b, things);
      b.player.getTrading().handleItem(WHIP, 1, b.player.getInventory().getSlotForItemId(WHIP), b.player.getInventory(), b.player.getTrading().getContainer());
      const [first, second] = [a, b].map((f) => (full ? fill(f) : []));
      fail();
      h.ticks(b, 8);
      settled(a, raid.chest(), [...OWN, ...first], raid.kept);
      settled(b, raid.chest(), [[WHIP, 1], ...second], raid.kept);
    });

    test(`${name}, back after a logout in a fight with Guide prices open${pack}`, async (t) => {
      const { members: [f] } = raid.start(t, 1);
      f.player.getInventory().resetItems();
      give(f, things);
      await guidePrices(f);
      const added = full ? fill(f) : [];
      f.player.onLogout();
      const back = login(t, saved(f.player), raid);
      settled(back, raid.chest(), [...OWN, ...added], raid.kept);
    });

    test(`${name}, back after a logout in a fight with a trade open${pack}`, (t) => {
      const { members: [a, b] } = raid.start(t, 2);
      for (const f of [a, b]) f.player.getInventory().resetItems();
      b.player.moveTo(a.player.getLocation().clone());
      h.ticks(a, 1);
      give(a, things);
      trade(a, b, things);
      const added = full ? fill(a) : [];
      a.player.onLogout();
      const back = login(t, saved(a.player), raid);
      settled(back, raid.chest(), [...OWN, ...added], raid.kept);
    });
  }
}

test("Tombs of Amascut, kept items a full inventory has no room for lie outside", async (t) => {
  const { members: [f], fail } = RAIDS["Tombs of Amascut"].start(t, 1);
  f.player.getInventory().resetItems();
  give(f, OWN);
  await guidePrices(f);
  fill(f);
  t.mock.method(h.PM, "emitShouldKeepItemOnDeath", () => true);
  fail();
  const { pack, ground, chest } = places(f, RAIDS["Tombs of Amascut"].chest());
  assert.deepEqual(chest, {});
  assert.equal(Object.keys(pack).length, 28);
  assert.deepEqual(ground, Object.fromEntries(OWN));
  for (const item of h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())) {
    assert.ok(!item.getPrivateArea(), "outside the tombs");
    assert.ok(item.getPosition().getDistance(f.player.getLocation()) <= 1);
  }
});

/** The save on a new player, whose raid is over by then. */
function login(t, save, raid) {
  const f = actor(t, [3165, 3487, 0]);
  save.applyToPlayer(f.player);
  f.player.setAttribute(...raid.left);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 4);
  return f;
}

/** `b` offers the whip to `a` for the sword, both packs filled behind the trade. */
function fullTrade(a, b) {
  give(a, [[SWORD, 1]]);
  give(b, [[WHIP, 1]]);
  trade(a, b, [[SWORD, 1]]);
  const inventory = b.player.getInventory();
  b.player.getTrading().handleItem(WHIP, 1, inventory.getSlotForItemId(WHIP), inventory, b.player.getTrading().getContainer());
  for (const f of [a, b]) fill(f);
}

/** The whip, once, on the ground in reach of the partner and in no instance. */
function whipAtFeet(b) {
  assert.equal(b.player.getInventory().getAmount(WHIP), 0);
  const lying = h.core.ItemOnGroundManager.ownedBy(b.player.getUsername());
  assert.deepEqual(lying.map((g) => g.getItem().getId()), [WHIP]);
  assert.ok(!lying[0].getPrivateArea());
  assert.ok(lying[0].getPosition().getDistance(b.player.getLocation()) <= 3);
}

for (const [name, raid] of Object.entries(RAIDS)) {
  test(`${name}, a failed raid and a partner outside it: their offer stays with them`, (t) => {
    const { members: [a], fail } = raid.start(t, 1);
    a.player.getInventory().resetItems();
    const b = actor(t, [3165, 3487, 0]);
    fullTrade(a, b);
    fail();
    h.ticks(b, 2);
    whipAtFeet(b);
  });
}

test("Theatre of Blood, a failed raid and a partner who is not among the dead: their offer lies outside with them", (t) => {
  const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
  const { members: [a, b] } = RAIDS["Theatre of Blood"].start(t, 2);
  for (const f of [a, b]) f.player.getInventory().resetItems();
  b.player.moveTo(a.player.getLocation().clone());
  h.ticks(a, 1);
  fullTrade(a, b);
  const theatre = Raid.raidOf(a.player);
  theatre.member(a.player).jailed = true;
  theatre.fail();
  h.ticks(a, 8);
  h.ticks(b, 8);
  whipAtFeet(b);
  assert.equal(places(a, RAIDS["Theatre of Blood"].chest()).chest[SWORD], 1);
});

for (const holder of ["the dead player", "the living partner"]) {
  test(`Theatre of Blood, a failed raid with the Dawnbringer on offer from ${holder}, packs full: it stays behind`, (t) => {
    const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
    const { members: [dead, living] } = RAIDS["Theatre of Blood"].start(t, 2);
    for (const f of [dead, living]) f.player.getInventory().resetItems();
    living.player.moveTo(dead.player.getLocation().clone());
    h.ticks(dead, 1);
    const staff = (f) => (f === (holder === "the dead player" ? dead : living) ? [[DAWNBRINGER, 1]] : []);
    const offers = [[dead, [[SWORD, 1], ...staff(dead)]], [living, [[WHIP, 1], ...staff(living)]]];
    for (const [f, items] of offers) give(f, items);
    trade(dead, living, offers[0][1]);
    const inventory = living.player.getInventory();
    for (const [id] of offers[1][1]) living.player.getTrading().handleItem(id, 1, inventory.getSlotForItemId(id), inventory, living.player.getTrading().getContainer());
    assert.equal(living.player.getTrading().getContainer().getValidItems().length, offers[1][1].length);
    const added = fill(dead);
    fill(living);
    const theatre = Raid.raidOf(dead.player);
    theatre.member(dead.player).jailed = true;
    theatre.fail();
    for (const f of [dead, living]) h.ticks(f, 8);
    whipAtFeet(living); // Nothing else of theirs lies anywhere.
    assert.equal(living.player.getInventory().getAmount(DAWNBRINGER), 0);
    settled(dead, RAIDS["Theatre of Blood"].chest(), [[SWORD, 1], ...added], 0);
  });
}
