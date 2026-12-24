// Run after `npx tsc --build`: node --test tests/activity-items-open-window.test.cjs
//
// An activity takes its own items back as the player leaves. Guide prices is closed first, so the items in it are in
// the inventory when it does, and the player's own stay with them. Real plugins, cache, Player and packets.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PRICE_CHECKER = 464;
const SWORD = 1319; // Rune 2h sword, the player's own
const OUTSIDE = [3165, 3487, 0];

before(() => h.setup([[3165, 3487], [3362, 9640], [2997, 3373], [2475, 4940], [3036, 6123], [3678, 3219]]));
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);

async function press(f, group, child) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
  f.connection.processTurnPackets();
}

/** A player at `at` with these items, all of them in Guide prices. */
async function actor(t, at, items) {
  const f = h.actor(t, { at, done: [] });
  h.ticks(f, 2);
  await guidePrices(f, items);
  return f;
}

async function guidePrices(f, items) {
  for (const [id, count] of items) f.player.getInventory().adds(id, count);
  f.player.needsPlacement = false;
  await press(f, 387, 3);
  await press(f, PRICE_CHECKER, 10);
  assert.equal(f.player.getInterfaceId(), PRICE_CHECKER);
  for (const [id, count] of items) assert.equal(f.player.__priceCheckerContainer.getAmount(id), count, `${id} is in the window`);
}

/** Out of the activity: the window closed, its items gone and the player's own still there. */
function left(f, items, own = []) {
  assert.notEqual(f.player.getInterfaceId(), PRICE_CHECKER);
  for (const id of items) assert.equal(amount(f, id), 0, `${id} stays behind`);
  for (const id of own) assert.equal(amount(f, id), 1, `${id} is the player's own`);
}

test("Chambers of Xeric: leaving the raid drops its items inside", async (t) => {
  const [OVERLOAD, XERICS_AID] = [20996, 20984];
  const f = await actor(t, OUTSIDE, [[OVERLOAD, 1], [XERICS_AID, 1], [SWORD, 1]]);
  const { Raid } = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  // The raid's own leave, on a raid that is only its bookkeeping here.
  const raid = Object.assign(Object.create(Raid.prototype), {
    players: new Set([f.player]), roomOfPlayer: new Map(), raiderState: new Map(), hideRaidHud() {}, afterSomeoneLeft() {},
  });
  raid.leave(f.player);
  h.ticks(f, 3);
  left(f, [OVERLOAD, XERICS_AID], [SWORD]);
});

test("Recruitment Drive: quitting leaves the room's items", async (t) => {
  const { STEEL_WARHAMMER, STEEL_CLAWS } = h.core.ItemIdentifiers;
  const f = h.actor(t, { at: [2997, 3373, 0], done: [] });
  h.tick(f);
  const { course } = require("../plugins/quests/quests/RecruitmentDrive.Quest").instance;
  course.travel(f.player);
  h.ticks(f, 16);
  course.quit(f.player);
  await guidePrices(f, [[STEEL_WARHAMMER, 1], [STEEL_CLAWS, 1]]);
  h.ticks(f, 12);
  assert.equal(course.run(f.player), null);
  left(f, [STEEL_WARHAMMER, STEEL_CLAWS]);
});

test("Creature Graveyard: the room's fruit stays in the room", async (t) => {
  const BANANA = 1963;
  const f = await actor(t, [3363, 9638, 1], [[BANANA, 5], [SWORD, 1]]);
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  h.ticks(f, 3);
  left(f, [BANANA], [SWORD]);
});

test("Alchemists' Playground: the coins are paid in on the way out", async (t) => {
  const COINS = 8890;
  const f = await actor(t, [3363, 9638, 2], [[COINS, 500], [SWORD, 1]]);
  const points = require("../plugins/minigames/magetrainingarena/Common.MageTrainingArena").points;
  const before = points(f.player, "alchemist");
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  h.ticks(f, 3);
  left(f, [COINS], [SWORD]);
  assert.ok(points(f.player, "alchemist") > before, "paid in");
});

test("Soul Wars: barricades go with the game", async (t) => {
  const { barricades } = require("../plugins/minigames/soulwars/Common.SoulWars").data;
  const f = await actor(t, OUTSIDE, [[barricades.items.blue, 2], [SWORD, 1]]);
  require("../plugins/minigames/soulwars/Match.SoulWars").clearGameItems(f.player);
  left(f, [barricades.items.blue], [SWORD]);
});

test("Trouble Brewing: the game's flowers and bowls go with the game", async (t) => {
  const [RED_FLOWERS, RED_WATER] = [8938, 8972];
  const f = await actor(t, OUTSIDE, [[RED_FLOWERS, 1], [RED_WATER, 1], [SWORD, 1]]);
  require("../plugins/minigames/troublebrewing/Game.TroubleBrewing").clearItems(f.player);
  left(f, [RED_FLOWERS, RED_WATER], [SWORD]);
});

test("The Gauntlet: the player's own things come back as they were", async (t) => {
  const LOBSTER = 379;
  const f = h.actor(t, { at: [3036, 6123, 1], done: [], items: [SWORD] });
  h.tick(f);
  f.player.needsPlacement = false;
  const Run = require("../plugins/minigames/gauntlet/RunState.Gauntlet");
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    h.ticks(f, 8);
  };
  Run.startRun(f.player);
  await settle();
  assert.equal(Run.runOf(f.player)?.stage, "prep");
  // Put in by hand: nothing in the starting kit goes in the window.
  await guidePrices(f, [[LOBSTER, 3]]);
  Run.runOf(f.player).end("exit", { fade: false });
  await settle();
  assert.equal(Run.runOf(f.player), null);
  left(f, [LOBSTER], [SWORD]);
  assert.equal(f.player.getInventory().getValidItems().length, 1);
});

// ---- A full inventory as the window closes: the player's own things are not left inside.
const LOBSTER_ID = 379, COINS_ID = 995;
const OWN_FULL = [[SWORD, 1], [LOBSTER_ID, 3], [COINS_ID, 500]];
const JUNK = [1265, 1267, 1269, 1271, 1273, 1275, 1205, 1277, 1279, 1281, 1283, 1285, 1287, 1289, 1291, 1293, 1295, 1297, 1299, 1301, 1303, 1305, 1307, 1309, 1311, 1313, 1315, 1317];

function fillInventory(f) {
  const inventory = f.player.getInventory();
  let k = 0;
  while (inventory.getFreeSlots() > 0) inventory.adds(JUNK[k++], 1);
}

/** Everything of this id the player has: inventory plus what lies on the ground for them, with where it lies. */
function whole(f, id) {
  const ground = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((g) => g.getItem().getId() === id);
  const onGround = ground.reduce((n, g) => n + g.getItem().getAmount(), 0);
  return { inventory: amount(f, id), onGround, places: ground.map((g) => g.getPosition()) };
}

/** Own things all kept, none in the window, those that did not fit lying at `at` and nowhere else; the activity's items nowhere. */
function keptFull(f, at, activity) {
  assert.notEqual(f.player.getInterfaceId(), PRICE_CHECKER);
  assert.equal(f.player.__priceCheckerContainer.getValidItems().length, 0, "nothing stays in the window");
  for (const [id, count] of OWN_FULL) {
    const w = whole(f, id);
    assert.equal(w.inventory + w.onGround, count, `${id}: all of the player's own is kept`);
    for (const place of w.places) assert.ok(place.getX() === at.getX() && place.getY() === at.getY(), `${id} lies where the player can reach it after leaving`);
  }
  for (const id of activity) {
    const w = whole(f, id);
    assert.equal(w.inventory, 0, `${id} is gone from the inventory`);
    assert.equal(w.onGround, 0, `${id} is not left lying anywhere`);
  }
}

test("Full inventory, Chambers of Xeric: the raid's items drop inside, the player's own come back outside", async (t) => {
  const f = await actor(t, OUTSIDE, [...OWN_FULL, [20996, 1], [20984, 1]]);
  fillInventory(f);
  const { Raid } = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  const raid = Object.assign(Object.create(Raid.prototype), {
    players: new Set([f.player]), roomOfPlayer: new Map(), raiderState: new Map(), hideRaidHud() {}, afterSomeoneLeft() {},
  });
  const outside = new h.core.Location(1246, 3558, 0);
  raid.leave(f.player);
  h.ticks(f, 3);
  for (const id of [20996, 20984]) assert.equal(whole(f, id).onGround, 1, `${id} dropped inside, once`);
  keptFull(f, outside, []);
});

test("Full inventory, Soul Wars: the game's items go, the player's own come back in the lobby", async (t) => {
  const { barricades, lobby } = require("../plugins/minigames/soulwars/Common.SoulWars").data;
  const f = await actor(t, OUTSIDE, [...OWN_FULL, [barricades.items.blue, 2]]);
  fillInventory(f);
  require("../plugins/minigames/soulwars/Match.SoulWars").clearGameItems(f.player);
  keptFull(f, new h.core.Location(...lobby.afterGame), [barricades.items.blue]);
});

test("Full inventory, Trouble Brewing: the game's items go, the player's own come back in the lobby", async (t) => {
  const f = await actor(t, OUTSIDE, [...OWN_FULL, [8938, 1], [8972, 1]]);
  fillInventory(f);
  require("../plugins/minigames/troublebrewing/Game.TroubleBrewing").clearItems(f.player);
  keptFull(f, new h.core.Location(3812, 3027, 0), [8938, 8972]);
});

test("Full inventory, Creature Graveyard: the fruit goes, the player's own come back where they stand", async (t) => {
  const BANANA = 1963;
  const f = await actor(t, [3363, 9638, 1], [...OWN_FULL, [BANANA, 5]]);
  fillInventory(f);
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  h.ticks(f, 3);
  keptFull(f, f.player.getLocation(), [BANANA]);
});

test("Full inventory, Alchemists' Playground: the coins in the window are paid in, the player's own come back", async (t) => {
  const COINS = 8890;
  const f = await actor(t, [3363, 9638, 2], [...OWN_FULL, [COINS, 500]]);
  fillInventory(f);
  const points = require("../plugins/minigames/magetrainingarena/Common.MageTrainingArena").points;
  const before = points(f.player, "alchemist");
  f.player.moveTo(new h.core.Location(...OUTSIDE));
  h.ticks(f, 3);
  keptFull(f, f.player.getLocation(), [COINS]);
  assert.ok(points(f.player, "alchemist") > before, "the coins that were in the window are counted");
});

// ---- The same inside a real raid and real games: an instance still owns the player as the window closes.

/** Their own things and the activity's items in Guide prices, then a full inventory. */
async function inside(f, activity) {
  f.player.getInventory().resetItems();
  await guidePrices(f, [...OWN_FULL, ...activity]);
  // One of the activity's items is carried too, and makes room for one of the player's own.
  f.player.getInventory().adds(activity[0][0], 1);
  fillInventory(f);
}

/** Every one of the player's own is kept once: in the inventory or on open ground at `at`. None of the activity's is. */
function keptOutside(f, [x, y, z], activity) {
  assert.equal(f.player.__priceCheckerContainer.getValidItems().length, 0, "nothing stays in the window");
  for (const [id, count] of OWN_FULL) {
    const ground = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((g) => g.getItem().getId() === id);
    assert.equal(amount(f, id) + ground.reduce((n, g) => n + g.getItem().getAmount(), 0), count, `${id}: kept once`);
    for (const g of ground) {
      assert.equal(g.getPrivateArea() === null, true, `${id} is not part of the instance`);
      assert.deepEqual([g.getPosition().getX(), g.getPosition().getY(), g.getPosition().getZ()], [x, y, z]);
    }
  }
  assert.equal(amount(f, SWORD), 1, "the room the activity's item left is used");
  for (const [id] of activity) assert.equal(amount(f, id), 0, `${id} is gone from the inventory`);
}

const RAID_ITEMS = [[20996, 1], [20984, 1]];
const RAID_OUTSIDE = [1246, 3558, 0];

function startRaid(t) {
  const { Raid } = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  const { Party } = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  const f = h.actor(t, { at: RAID_OUTSIDE, done: [] });
  h.ticks(f, 2);
  const party = Object.assign(new Party(f.player, { key: "x", name: "x", ranks: null, members: [f.player] }), {
    isLeader: () => true, members: () => [f.player], channel: () => null,
  });
  const raid = party.raid = new Raid(party);
  raid.enter(f.player);
  h.ticks(f, 10);
  assert.ok(f.player.getPrivateArea(), "inside the raid's instance");
  return { f, raid };
}

for (const way of ["leave", "logout"]) {
  test(`Real raid, full inventory, ${way}: the player's own things come back outside`, async (t) => {
    const { f, raid } = startRaid(t);
    await inside(f, RAID_ITEMS);
    if (way === "leave") raid.leave(f.player);
    else f.player.onLogout();
    if (way === "leave") h.ticks(f, 4);
    keptOutside(f, RAID_OUTSIDE, RAID_ITEMS);
  });
}

test("Real raid, full inventory, a death: the player's own things are at the raid's respawn", async (t) => {
  const { f, raid } = startRaid(t);
  await inside(f, RAID_ITEMS);
  raid.onDeath(f.player);
  assert.equal(amount(f, SWORD), 1);
  const ground = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((g) => [LOBSTER_ID, COINS_ID].includes(g.getItem().getId()));
  assert.equal(ground.reduce((n, g) => n + g.getItem().getAmount(), 0), 503);
  for (const g of ground) assert.ok(h.core.ItemOnGroundManager.canInteract(f.player, g), "within reach");
});

test("Real Theatre of Blood, leaving the raid: the Dawnbringer in Guide prices stays behind", async (t) => {
  const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
  const DAWNBRINGER = 22516;
  const f = h.actor(t, { at: [3678, 3219, 0], done: [] });
  Parties.create(f.player);
  const raid = Raid.begin(f.player);
  raid.enter(f.player);
  t.after(() => raid.dispose());
  h.ticks(f, 10);
  f.player.getInventory().resetItems();
  await guidePrices(f, [...OWN_FULL, [DAWNBRINGER, 1]]);
  raid.remove(f.player);
  assert.equal(f.player.__priceCheckerContainer.getValidItems().length, 0);
  assert.equal(amount(f, DAWNBRINGER), 0);
  for (const [id, count] of OWN_FULL) assert.equal(amount(f, id), count, `${id} is the player's own`);
});

const DAWNBRINGER_ID = 22516;

function startTheatre(t, count = 1) {
  const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
  const members = Array.from({ length: count }, () => h.actor(t, { at: [3678, 3219, 0], done: [] }));
  const party = Parties.create(members[0].player);
  for (const other of members.slice(1)) party.members.push(other.player);
  const raid = Raid.begin(members[0].player);
  for (const f of members) raid.enter(f.player);
  t.after(() => raid.dispose());
  h.ticks(members[0], 10);
  for (const f of members) f.player.getInventory().resetItems();
  return { raid, members };
}

test("Real Theatre of Blood, full inventory, leaving: the player's own things are outside, at the exit", async (t) => {
  const { raid, members: [f] } = startTheatre(t);
  await guidePrices(f, [[SWORD, 1], [DAWNBRINGER_ID, 1]]);
  fillInventory(f);
  raid.leave(f.player, "You leave the Theatre.");
  h.ticks(f, 5);
  assert.equal(amount(f, DAWNBRINGER_ID), 0);
  const ground = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername());
  assert.deepEqual(ground.map((g) => g.getItem().getId()), [SWORD]);
  assert.ok(h.core.ItemOnGroundManager.canInteract(f.player, ground[0]), "within reach");
});

test("Real Theatre of Blood, leaving with a trade open: the Dawnbringer stays behind, the rest of the offer comes back", (t) => {
  const { raid, members: [f, other] } = startTheatre(t, 2);
  for (const id of [DAWNBRINGER_ID, SWORD]) f.player.getInventory().adds(id, 1);
  f.player.moveTo(other.player.getLocation().clone());
  h.ticks(f, 2);
  const trading = f.player.getTrading();
  trading.requestTrade(other.player);
  other.player.getTrading().requestTrade(f.player);
  for (const id of [DAWNBRINGER_ID, SWORD]) {
    const inventory = f.player.getInventory();
    trading.handleItem(id, 1, inventory.getSlotForItemId(id), inventory, trading.getContainer());
  }
  assert.equal(trading.getContainer().getValidItems().length, 2, "both on offer");
  raid.remove(f.player);
  assert.equal(trading.getContainer().getValidItems().length, 0);
  assert.equal(amount(f, DAWNBRINGER_ID), 0);
  assert.equal(amount(f, SWORD), 1);
});

test("Real Theatre of Blood, a wipe: only the player's own things go to the retrieval chest", (t) => {
  const { held } = require("../plugins/minigames/tob/Retrieval.TheatreOfBlood");
  const { raid, members: [f] } = startTheatre(t);
  for (const id of [DAWNBRINGER_ID, SWORD, 25730]) f.player.getInventory().adds(id, 1);
  raid.member(f.player).jailed = true;
  raid.fail();
  assert.deepEqual(held(f.player).items.filter(Boolean).map((item) => item.id), [SWORD]);
});

test("A completed Entry Mode raid brought back at login: the Dawnbringer stays in it", (t) => {
  const Entry = require("../plugins/minigames/tob/Entry.TheatreOfBlood")._test;
  const f = h.actor(t, { at: [3678, 3219, 0], done: [] });
  f.player.setAttribute("tob:entry-treasure-ready", true);
  assert.ok(Entry.restoreCompletedRaid(f.player));
  for (const id of [DAWNBRINGER_ID, SWORD]) f.player.getInventory().adds(id, 1);
  f.player.moveTo(new h.core.Location(3677, 3217, 0));
  h.ticks(f, 3);
  assert.equal(amount(f, DAWNBRINGER_ID), 0);
  assert.equal(amount(f, SWORD), 1);
});

for (const way of ["finish", "remove", "logout"]) {
  test(`Real Soul Wars game, full inventory, ${way}: the player's own things come back in the lobby`, async (t) => {
    const { barricades, lobby } = require("../plugins/minigames/soulwars/Common.SoulWars").data;
    const { Game } = require("../plugins/minigames/soulwars/Match.SoulWars");
    const [f, other] = [0, 1].map(() => h.actor(t, { at: lobby.afterGame, done: [] }));
    const game = new Game([f.player, other.player]);
    game.start();
    t.after(() => game.finish(null));
    h.ticks(f, 2);
    assert.ok(f.player.getPrivateArea(), "inside the arena's instance");
    const items = [[barricades.items.blue, 1]];
    await inside(f, items);
    if (way === "finish") game.finish(null);
    if (way === "remove") game.remove(f.player);
    if (way === "logout") f.player.onLogout();
    keptOutside(f, lobby.afterGame, items);
  });
}

for (const way of ["finish", "logout"]) {
  test(`Real Trouble Brewing game, full inventory, ${way}: the player's own things come back in the lobby`, async (t) => {
    const { Game } = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing");
    const f = h.actor(t, { at: [3808, 2954, 0], done: [] });
    const game = new Game({ red: [], blue: [f.player] });
    game.start();
    t.after(() => game.finish());
    h.ticks(f, 2);
    const items = [[8938, 1], [8972, 1]];
    await inside(f, items);
    if (way === "finish") game.finish();
    else f.player.onLogout();
    keptOutside(f, [3812, 3027, 0], items);
    for (const [id] of items) assert.equal(whole(f, id).onGround, 0, `${id} is not left in the arena`);
  });
}
