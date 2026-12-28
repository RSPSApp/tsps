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
  f.player.setNeedsPlacement(false); // a teleport just placed it: that holds the click for one tick
  f.player.getMovementQueue().setBlockMovement(false); // so does the game's countdown hold, which is not what these tests are about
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

// Walking to the barrier takes a few ticks. A window opened on the way drops the queued entry (as live does, #9104), so
// the player stays outside with their own things; entering again once the window is shut works as usual.
for (const delay of [0, 1, 2]) {
  test(`Last Man Standing: Guide prices opened ${delay} ticks after the barrier's click keeps the player outside`, async (t) => {
    const f = actor(t, LOBBY);
    await barrier(f);
    h.ticks(f, delay);
    await guidePrices(f);
    h.ticks(f, 6);
    assert.ok(!stashed(f), "still outside");
    assert.equal(f.player.getInterfaceId(), PRICE_CHECKER, "the window stays open");
    ownThingsOnly(f, "nothing was put aside");
    await barrier(f);
    h.ticks(f, 6);
    assert.ok(stashed(f), "in the waiting area");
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

const WHIP = 4151;
const FULL = 28;
const onFloor = (f, id) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((ground) => ground.getItem().getId() === id);
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });

/** A player's save as its file holds it, loaded into a new Player. */
function reload(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  const back = h.actor(t, { at: [3200, 3200, 0], done: [] });
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(back.player);
  return back;
}

/** Waiting, with a full inventory of lobsters put aside and a whip and coins come by meanwhile. */
async function waitWithMore(t) {
  const f = actor(t, LOBBY);
  while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().adds(LOBSTER, 1);
  await barrier(f);
  h.ticks(f, 4);
  assert.deepEqual(carried(f), []);
  f.player.getInventory().adds(WHIP, 1);
  pickUp(f);
  return f;
}

/** Their own full inventory, and the whip and coins once each on the floor within reach. */
function allOnce(f, where) {
  const inventory = f.player.getInventory();
  assert.deepEqual([inventory.getAmount(LOBSTER), inventory.getAmount(SWORD), inventory.getAmount(WHIP), inventory.getAmount(COINS)], [FULL - 1, 1, 0, 0], where);
  for (const [id, count] of [[WHIP, 1], [COINS, 5]]) {
    const ground = onFloor(f, id);
    assert.deepEqual(ground.map((item) => item.getItem().getAmount()), [count], `${where}: ${id} once`);
    assert.ok(h.core.ItemOnGroundManager.canInteract(f.player, ground[0]), `${where}: ${id} within reach`);
  }
}

test("Last Man Standing: a first death that leaves a grave gives everything back at full health", async (t) => {
  const f = actor(t, LOBBY);
  const skills = f.player.getSkillManager();
  const { STRENGTH } = h.core.Skill;
  skills.setMaxLevels(STRENGTH, 50);
  skills.setCurrentLevel(STRENGTH, 1, false);
  f.player.setHitpoints(4);
  await barrier(f);
  h.ticks(f, 4);
  for (let i = 0; i < 5; i++) f.player.getInventory().adds(WHIP, 1);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 9);
  assert.ok(f.player.getPrivateArea(), "in Death's Office");
  assert.ok(!stashed(f));
  assert.deepEqual(carried(f), [...OWN, ...Array(3).fill(`${WHIP}x1`)].sort(), "their own, and the three the death keeps");
  assert.deepEqual([f.player.getHitpoints(), skills.getCurrentLevel(STRENGTH)], [skills.getMaxLevel(h.core.Skill.HITPOINTS), 50]);
});

/** Waiting with a full inventory put aside and five whips come by, dead; `first` is a death before they have met Death. */
async function dieWithMore(t, { first = false } = {}) {
  const f = actor(t, LOBBY);
  if (!first) h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().adds(LOBSTER, 1);
  await barrier(f);
  h.ticks(f, 4);
  for (let i = 0; i < 5; i++) f.player.getInventory().adds(WHIP, 1);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 12 && stashed(f); i++) h.tick(f);
  assert.ok(!stashed(f));
  return f;
}

/** The three whips the death keeps, once each, on open ground within reach; the two others are in the grave. */
function keptByThem(f, where) {
  const ground = onFloor(f, WHIP);
  assert.equal(ground.length, 3, `${where}: three on the floor`);
  for (const item of ground) {
    assert.ok(item.getPosition().equals(f.player.getLocation()), `${where}: by them`);
    assert.equal(item.getPrivateArea() ?? null, null);
  }
  assert.equal(f.player.getInventory().getAmount(WHIP), 0);
}

const OWED = "last-man-standing:owed";

test("Last Man Standing: what a later death keeps and doesn't fit lies where the player respawns, once", async (t) => {
  const f = await dieWithMore(t);
  assert.ok(f.player.getLocation().getY() < 3600, "respawned away from the lobby");
  assert.equal(onFloor(f, WHIP).length, 0, "nothing in the waiting area");
  h.tick(f);
  keptByThem(f, "after the respawn");
  login(f);
  h.ticks(f, 4);
  keptByThem(f, "nothing twice");
});

for (const end of ["logout", "crash"]) {
  test(`Last Man Standing: a ${end} on the respawn's tick keeps them for the next login`, async (t) => {
    const f = await dieWithMore(t);
    if (end === "logout") f.player.onLogout();
    const back = reload(t, f);
    if (end === "logout") {
      h.ticks(f, 3);
      assert.equal(onFloor(f, WHIP).length, 0, "nothing is put down for a player who has left");
    } else {
      f.player.setAttribute(OWED, null); // the crash takes the running world with it
    }
    login(back);
    h.tick(back);
    keptByThem(back, end);
    const again = reload(t, back);
    login(again);
    h.ticks(again, 3);
    assert.equal(again.player.getAttribute(OWED) ?? null, null);
    assert.equal(onFloor(again, WHIP).length + again.player.getInventory().getAmount(WHIP), 0, "given once");
  });
}

test("Last Man Standing: after a first death they wait until the player is out of Death's Office", async (t) => {
  const f = await dieWithMore(t, { first: true });
  assert.ok(f.player.getPrivateArea(), "in Death's Office");
  h.ticks(f, 5);
  assert.equal(onFloor(f, WHIP).length, 0, "not on a floor that goes as they leave");
  // Logged out there: the next login is in a new copy of the office, and they still wait.
  const back = reload(t, f);
  login(back);
  h.ticks(back, 3);
  assert.ok(back.player.getPrivateArea());
  assert.equal(onFloor(back, WHIP).length, 0);
  for (const each of [f, back]) {
    each.player.moveTo(new h.core.Location(3222, 3218, 0));
    h.ticks(each, 3);
    assert.equal(each.player.getPrivateArea() ?? null, null);
    keptByThem(each, "outside");
    for (const item of onFloor(each, WHIP)) h.core.ItemOnGroundManager.deregister(item);
  }
});

test("Last Man Standing: a death ends the divine potion put aside, and the antifire runs on", async (t) => {
  const Dragonfire = require("../plugins/combat/DragonfireProtection");
  const f = actor(t, LOBBY);
  const endsAt = Date.now() + 200000;
  f.player.setAttribute("potions:divine:state", { targets: [{ skillIndex: h.core.Skill.STRENGTH.getIndex(), target: 5, endsAt }], endsAt });
  Dragonfire.setDragonfireProtection(f.player, { tier: "super", label: "super antifire potion", seconds: 200 });
  await barrier(f);
  h.ticks(f, 4);
  assert.ok(lms("Stash").stashed(f.player).timers.divine && lms("Stash").stashed(f.player).timers.dragonfire);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 9);
  assert.ok(!stashed(f));
  assert.equal(f.player.getAttribute("potions:divine:state") ?? null, null);
  assert.ok(f.player.getAttribute(Dragonfire.ATTR_DRAGONFIRE_STATE));
});

for (const ending of ["forfeit", "death", "win"]) {
  test(`Last Man Standing: what doesn't fit is kept through a game left by ${ending}`, async (t) => {
    const fs = [await waitWithMore(t), await waitInside(t)];
    const [f] = fs;
    const game = startGame(fs);
    assert.equal(onFloor(f, WHIP).length + onFloor(f, COINS).length, 0, "nothing is left in the waiting area");
    assert.equal(f.player.getInventory().getAmount(WHIP) + f.player.getInventory().getAmount(COINS), 0, "only the game's things");
    ENDINGS[ending](game, f, fs.slice(1));
    h.ticks(f, 8);
    allOnce(f, ending);
    login(f);
    h.ticks(f, 4);
    allOnce(f, "nothing twice");
  });
}

test("Last Man Standing: what doesn't fit after a logout from a game waits for the next login", async (t) => {
  const fs = [await waitWithMore(t), await waitInside(t)];
  startGame(fs);
  fs[0].player.onLogout();
  assert.equal(onFloor(fs[0], WHIP).length, 0);
  const back = reload(t, fs[0]);
  login(back);
  h.tick(back);
  allOnce(back, "login");
  const again = reload(t, back);
  login(again);
  h.tick(again);
  assert.equal(onFloor(again, WHIP).length + again.player.getInventory().getAmount(WHIP), 0, "given once");
});

for (const place of ["waiting area", "game"]) {
  test(`Last Man Standing: a save made in a ${place} holds what the player came by while waiting`, async (t) => {
    const fs = [await waitWithMore(t), await waitInside(t)];
    pickUp(fs[1]);
    if (place === "game") startGame(fs);
    const back = reload(t, fs[0]);
    login(back);
    h.tick(back);
    allOnce(back, place);
    const fits = reload(t, fs[1]);
    assert.deepEqual(carried(fits), WITH_COINS, "in the inventory when it fits, before any login code");
    login(fits);
    assert.deepEqual(carried(fits), WITH_COINS);
  });
}
