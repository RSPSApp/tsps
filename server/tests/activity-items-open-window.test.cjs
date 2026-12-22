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

before(() => h.setup([[3165, 3487], [3362, 9640], [2997, 3373], [2475, 4940], [3036, 6123]]));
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
