// Run after `npx tsc --build`: node --test tests/minigame-stash-open-window.test.cjs
//
// Last Man Standing and the PvP Arena put the player's own things aside. An open window (Guide prices, a trade) is
// closed before they are stored and before they come back, so the player leaves with exactly what they came with.
// Real plugins, cache, Player and packets.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PRICE_CHECKER = 464;
const OPEN_BUTTON = [387, 3];
const ADD_ALL = [PRICE_CHECKER, 10];
const LOBSTER = 379;
const SWORD = 1319; // Rune 2h sword
const LOBBY = [3141, 3637, 1];

before(() => h.setup([[3141, 3635], [3366, 3270]]));
after(() => h.teardown());

const lms = (unit) => require(`../plugins/minigames/lms/${unit}.LastManStanding`);
const duel = (unit) => require(`../plugins/minigames/duelarena/${unit}.DuelArena`);

const listed = (container) => container.getValidItems().map((item) => `${item.getId()}x${item.getAmount()}`).sort();
const carried = (f) => listed(f.player.getInventory());
const OWN = [`${LOBSTER}x1`, `${SWORD}x1`].sort();

function actor(t, at) {
  const f = h.actor(t, { at, done: [], items: [LOBSTER, SWORD] });
  f.player.setAttribute(lms("Common").ATTRIBUTES.tutorial, true);
  h.tick(f);
  f.player.needsPlacement = false;
  return f;
}

async function press(f, [group, child]) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
  f.connection.processTurnPackets();
}

/** Guide prices with everything it takes added. */
async function guidePrices(f) {
  f.player.needsPlacement = false;
  await press(f, OPEN_BUTTON);
  assert.equal(f.player.getInterfaceId(), PRICE_CHECKER);
  await press(f, ADD_ALL);
  assert.ok(f.player.__priceCheckerContainer.getValidItems().length > 0, "the window holds items");
}

/** Nothing is left open, and they carry exactly their own things. */
function ownThingsOnly(f, where) {
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual(carried(f), OWN, where);
}

const barrier = (f) => {
  f.player.needsPlacement = false;
  return f.connection.dispatch([{ type: "object_option", id: lms("Common").locId("br_casual_entrance"), x: 3141, y: 3638, clickType: 1 }]);
};
const stashed = (f) => !!lms("Stash").stashed(f.player);

async function leaveWaiting(f) {
  await barrier(f);
  h.ticks(f, 3);
  await h.choose(f, "Yes.");
  h.ticks(f, 2);
  assert.ok(!stashed(f));
}

function startGame(fs) {
  const { Game } = lms("Match");
  const game = new Game(fs.map((f) => f.player), lms("Common").data.modes.find((m) => m.key === "casual"));
  game.start();
  for (const f of fs) h.ticks(f, 2);
  return game;
}

for (const delay of [0, 1, 2]) {
  test(`Last Man Standing: Guide prices opened ${delay} ticks after the barrier's click`, async (t) => {
    const f = actor(t, LOBBY);
    await barrier(f);
    h.ticks(f, delay);
    await guidePrices(f);
    h.ticks(f, 6);
    assert.ok(stashed(f), "in the waiting area");
    assert.notEqual(f.player.getInterfaceId(), PRICE_CHECKER);
    assert.deepEqual(carried(f), [], "waiting empty-handed");
    await leaveWaiting(f);
    ownThingsOnly(f, "outside again");
  });
}

test("Last Man Standing: a trade open at the barrier ends, and both keep their own", async (t) => {
  const [f, other] = [actor(t, LOBBY), actor(t, [3142, 3637, 1])];
  f.player.getTrading().requestTrade(other.player);
  other.player.getTrading().requestTrade(f.player);
  for (const each of [f, other]) {
    const slot = each.player.getInventory().getSlotForItemId(SWORD);
    each.player.getTrading().handleItem(SWORD, 1, slot, each.player.getInventory(), each.player.getTrading().getContainer());
    assert.deepEqual(listed(each.player.getTrading().getContainer()), [`${SWORD}x1`]);
  }
  lms("Stash").save(f.player);
  ownThingsOnly(other, "the other player");
  assert.deepEqual(carried(f), []);
  lms("Stash").restore(f.player);
  ownThingsOnly(f, "the one who went in");
});

const ENDINGS = {
  forfeit: (game, f) => game.forfeit(f.player),
  death: (game, f) => game.died(f.player, null),
  win: (game, f, others) => {
    game.begun = true;
    for (const other of others) game.forfeit(other.player);
    game.finish();
  },
  logout: (game, f) => f.player.onLogout(),
};
for (const [ending, end] of Object.entries(ENDINGS)) {
  test(`Last Man Standing: a game left by ${ending} with Guide prices open`, async (t) => {
    const fs = [actor(t, LOBBY), actor(t, LOBBY), actor(t, LOBBY)];
    // One goes in with the window open as the game starts.
    await guidePrices(fs[0]);
    const game = startGame(fs);
    assert.notEqual(fs[0].player.getInterfaceId(), PRICE_CHECKER);
    await guidePrices(fs[0]);
    end(game, fs[0], fs.slice(1));
    if (ending !== "logout") h.ticks(fs[0], 8);
    assert.ok(!stashed(fs[0]));
    ownThingsOnly(fs[0], ending);
  });
}

test("Last Man Standing: things still held at a login come back", async (t) => {
  const fs = [actor(t, LOBBY), actor(t, LOBBY)];
  await guidePrices(fs[0]);
  startGame(fs);
  await guidePrices(fs[0]);
  const saved = JSON.parse(JSON.stringify(fs[0].player.getAttribute(lms("Common").ATTRIBUTES.stash)));
  const back = actor(t, LOBBY);
  back.player.getInventory().resetItems();
  back.player.setAttribute(lms("Common").ATTRIBUTES.stash, saved);
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  assert.ok(!stashed(back));
  ownThingsOnly(back, "after the login");
});

for (const ending of ["forfeit", "win", "logout"]) {
  test(`PvP Arena: Guide prices open as a duel starts and as it ends by ${ending}`, async (t) => {
    const fs = [actor(t, [3366, 3270, 0]), actor(t, [3367, 3270, 0])];
    const [f, other] = fs;
    await guidePrices(f);
    const fight = duel("Battle").start(fs.map((each) => each.player), 1);
    assert.notEqual(f.player.getInterfaceId(), PRICE_CHECKER);
    await guidePrices(f);
    if (ending === "logout") f.player.onLogout();
    else fight.forfeit((ending === "forfeit" ? f : other).player);
    if (ending === "win") fight.exit(f.player);
    if (ending !== "logout") h.ticks(f, 3);
    assert.equal(duel("Stash").stashed(f.player), null);
    ownThingsOnly(f, ending);
  });
}

const COINS = 995;
const pickUp = (f) => f.player.getInventory().add(new h.core.Item(COINS, 5), false);
const WITH_COINS = [...OWN, `${COINS}x5`].sort();

async function waitInside(t) {
  const f = actor(t, LOBBY);
  await barrier(f);
  h.ticks(f, 4);
  assert.ok(stashed(f));
  assert.deepEqual(carried(f), []);
  return f;
}

test("Last Man Standing: a death while waiting gives everything back at the respawn", async (t) => {
  const f = actor(t, LOBBY);
  f.player.setPoisonDamage(20);
  f.player.setHitpoints(4);
  await barrier(f);
  h.ticks(f, 4);
  assert.ok(stashed(f));
  assert.equal(f.player.getPoisonDamage(), 20, "poison runs on past the barrier (Wiki, 17 November 2021)");
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 12 && f.player.getLocation().getY() > 3600; i++) h.tick(f);
  assert.ok(f.player.getLocation().getY() < 3600, "respawned away from the lobby");
  assert.ok(!stashed(f));
  assert.deepEqual(carried(f), OWN);
  assert.equal(f.player.getHitpoints(), f.player.getSkillManager().getMaxLevel(h.core.Skill.HITPOINTS));
  assert.equal(f.player.getPoisonDamage(), 0);
  pickUp(f);
  f.player.moveTo(new h.core.Location(3145, 3630, 0));
  h.ticks(f, 4);
  assert.deepEqual(carried(f), WITH_COINS, "back at the lobby");
});

test("Last Man Standing: taken away while waiting, and through the barrier, with something picked up", async (t) => {
  const away = await waitInside(t);
  pickUp(away);
  away.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(away, 2);
  assert.ok(!stashed(away));
  assert.deepEqual(carried(away), WITH_COINS);
  const out = await waitInside(t);
  pickUp(out);
  await leaveWaiting(out);
  assert.deepEqual(carried(out), WITH_COINS);
});

test("Last Man Standing: a login with things still held keeps what was picked up while waiting", async (t) => {
  const f = await waitInside(t);
  pickUp(f);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.ok(!stashed(f));
  assert.deepEqual(carried(f), WITH_COINS);
});

test("Last Man Standing: a waiting player's windows close as the game starts, and what they picked up is kept", async (t) => {
  const fs = [await waitInside(t), await waitInside(t)];
  const [f, other] = fs;
  pickUp(f);
  f.player.getTrading().requestTrade(other.player);
  other.player.getTrading().requestTrade(f.player);
  assert.ok(f.player.getInterfaceId() > 0 && other.player.getInterfaceId() > 0);
  const game = startGame(fs);
  for (const each of fs) {
    assert.equal(each.player.getInterfaceId(), -1);
    assert.equal(each.player.getTrading().getState(), 0);
    assert.ok(!carried(each).includes(`${COINS}x5`), "only the game's things");
  }
  for (const each of fs) game.forfeit(each.player);
  assert.deepEqual(carried(f), WITH_COINS);
  assert.deepEqual(carried(other), OWN);
});
