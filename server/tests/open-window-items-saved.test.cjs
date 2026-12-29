// Run after `npx tsc --build`: node --test tests/open-window-items-saved.test.cjs
//
// Items in an open window (the price checker, a trade offer) or a running duel's stake are saved with the player,
// each exactly once, whenever the save is made. Real plugins, cache, Player, packets, PlayerSave and its file format.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const h = require("./quest-capture-harness.cjs");

const PRICE_CHECKER = 464;
const LOBSTER = 379;
const LOGS = 1511;
const SWORD = 1319; // Rune 2h sword
const COINS = 995;
const DEATH_RUNE = 560;
const HOME = [3222, 3218, 0];
const DUEL = [3366, 3270, 0];

before(async () => {
  await h.setup([[3222, 3218], [3366, 3270], [3340, 3248], [3141, 3635], [3036, 6123], [2475, 4940], [3678, 3219]]);
  const { InterfaceLayoutDefinitionLoader } = require("../dist/game/definition/loader/impl/InterfaceLayoutDefinitionLoader");
  new InterfaceLayoutDefinitionLoader().load(); // The duel's confirm screen.
});
after(() => h.teardown());

const rows = (items) => items.filter((item) => item.getId() > 0 && item.getAmount() > 0)
  .map((item) => `${item.getId()}x${item.getAmount()}${item.getMeta()?.mark ? `:${item.getMeta().mark}` : ""}`).sort();
const carried = (player) => rows(player.getInventory().getItems());
const PlayerSave = () => require("../dist/game/entity/impl/player/persistence/PlayerSave").PlayerSave;
const WAITING = "inventory:window-items";

/** The save as its file holds it. */
function saved(player) {
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave().fromPlayer(player), codec.replacer.bind(codec));
  codec.validateSerializedSave(text, player.getUsername());
  return codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
}

function actor(t, at, items = []) {
  const f = h.actor(t, { at, done: [] });
  f.player.needsPlacement = false;
  for (const [id, amount, meta] of items) f.player.getInventory().add(new h.core.Item(id, amount, meta ?? null), false);
  return f;
}

/** A login from this save: every login hook, then the first ticks. Ground drops are collected in `ground`. */
function login(t, save, { ticks = 2 } = {}) {
  const f = actor(t, HOME);
  f.ground = [];
  const { ItemOnGroundManager } = h.core;
  const original = ItemOnGroundManager.registers;
  t.mock.method(ItemOnGroundManager, "registers", function (player, item, ...rest) {
    if (player === f.player) f.ground.push(item.clone());
    return original.call(this, player, item, ...rest);
  });
  save.applyToPlayer(f.player);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, ticks);
  return f;
}

async function press(f, group, child, more = {}) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1, ...more }]);
  f.connection.processTurnPackets();
}

/** The price checker with everything it takes added. */
async function priceChecker(f) {
  f.player.needsPlacement = false;
  await press(f, 387, 3);
  assert.equal(f.player.getInterfaceId(), PRICE_CHECKER);
  await press(f, PRICE_CHECKER, 10);
  return f.player.__priceCheckerContainer;
}

function trade(a, b) {
  a.player.getTrading().requestTrade(b.player);
  b.player.getTrading().requestTrade(a.player);
}
function offer(f, id, amount) {
  const inventory = f.player.getInventory();
  f.player.getTrading().handleItem(id, amount, inventory.getSlotForItemId(id), inventory, f.player.getTrading().getContainer());
}

/** Runs `act` with a persistence that keeps what it is asked to save, as the file holds it. */
function recordingSaves(t, f, act) {
  const { GameConstants } = h.core;
  const saves = [];
  f.player.setAttribute("bot-skip-persistence", false);
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "save", (player) => { if (player === f.player) saves.push(saved(player)); });
  try { act(); } finally { f.player.setAttribute("bot-skip-persistence", true); }
  return saves;
}

const RESTARTED = "a server that has just started gives back what waited beside the inventory";
test(RESTARTED, async (t) => {
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  if (process.env.CRASH_SAVE) { // The new process: its first act with a save is this login.
    const save = codec.hydratePlayerSave(JSON.parse(readFileSync(process.env.CRASH_SAVE, "utf8"), codec.reviver.bind(codec)));
    assert.deepEqual(rows(login(t, save).ground), [`${SWORD}x1`]);
    return;
  }
  const f = actor(t, HOME, [[SWORD, 1]]);
  await priceChecker(f);
  const inventory = f.player.getInventory();
  while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(LOGS, 1), false);
  const directory = mkdtempSync(join(tmpdir(), "open-window-items-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, "save.json");
  writeFileSync(file, JSON.stringify(PlayerSave().fromPlayer(f.player), codec.replacer.bind(codec)));
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const child = spawnSync(process.execPath, ["--test-name-pattern", RESTARTED, __filename],
    { env: { ...env, CRASH_SAVE: file }, encoding: "utf8", timeout: 100000 });
  assert.equal(child.status, 0, child.stdout?.slice(-1500));
});

test("the price checker's items are saved once, with their own data, and the window is left alone", async (t) => {
  const f = actor(t, HOME, [[LOBSTER, 1, { mark: "mine" }], [LOBSTER, 1], [DEATH_RUNE, 300], [SWORD, 1]]);
  const own = carried(f.player);
  const checker = await priceChecker(f);
  const inside = rows(checker.getItems());
  assert.ok(inside.length >= 3, String(inside));
  const save = saved(f.player);
  assert.deepEqual(rows(save.getInventory()), own);
  assert.equal(WAITING in save.attributes, false);
  assert.deepEqual(rows(checker.getItems()), inside, "still in the window");
  const back = login(t, save);
  assert.deepEqual(carried(back.player), own);
  assert.deepEqual(back.ground, []);

  // Some taken back, some still inside; then closed.
  const slot = checker.getItems().findIndex((item) => item.getId() === DEATH_RUNE);
  await press(f, PRICE_CHECKER, 2, { slot, itemId: DEATH_RUNE, buttonNum: 3 });
  assert.equal(f.player.getInventory().getAmount(DEATH_RUNE), 10);
  assert.deepEqual(rows(saved(f.player).getInventory()), own);
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual(rows(saved(f.player).getInventory()), own, "once more after closing");
});

test("a save made by content as the price checker closes holds each item once", async (t) => {
  const f = actor(t, HOME, [[LOBSTER, 1], [SWORD, 1], [DEATH_RUNE, 300]]);
  const own = carried(f.player);
  await priceChecker(f);
  const during = [];
  const emit = h.PM.emitCustomEvent;
  t.mock.method(h.PM, "emitCustomEvent", function (name, event) {
    if (name !== "interface:closed" || event.player !== f.player) return emit.call(this, name, event);
    during.push(rows(saved(f.player).getInventory()));
    const result = emit.call(this, name, event);
    during.push(rows(saved(f.player).getInventory()));
    return result;
  });
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.ok(during.length >= 2);
  for (const each of during) assert.deepEqual(each, own);
});

test("an inventory that filled up behind the price checker loses nothing at the next login", async (t) => {
  const f = actor(t, HOME, [[LOBSTER, 1, { mark: "mine" }], [SWORD, 1], [DEATH_RUNE, 300]]);
  await priceChecker(f);
  const inventory = f.player.getInventory();
  while (inventory.getFreeSlots() > 1) inventory.add(new h.core.Item(LOGS, 1), false); // Chopping goes on behind it.
  inventory.add(new h.core.Item(DEATH_RUNE, 5), false);
  assert.equal(inventory.getFreeSlots(), 0);

  const save = saved(f.player);
  assert.equal(rows(save.getInventory()).includes(`${DEATH_RUNE}x305`), true, "the runes join their stack");
  assert.equal(save.attributes[WAITING].length, 2);
  // Loaded, but not given back yet: a save then still has them, and a second load too.
  const early = login(t, save, { ticks: 0 });
  assert.deepEqual(early.ground, []);
  const again = saved(early.player);
  assert.deepEqual(again.attributes[WAITING], save.attributes[WAITING]);

  const back = login(t, again);
  assert.deepEqual(rows(back.ground), [`${LOBSTER}x1:mine`, `${SWORD}x1`].sort());
  assert.deepEqual(carried(back.player), carried(f.player).map((row) => row === `${DEATH_RUNE}x5` ? `${DEATH_RUNE}x305` : row));
  assert.ok(back.messages.some(({ text }) => text === "Your inventory is full, so some of your items have been placed on the ground."));
  const after = saved(back.player);
  assert.equal(WAITING in after.attributes, false, "given back once");
  assert.deepEqual(login(t, after).ground, []);
});

test("a full stack in the inventory keeps the rest of the window's coins beside it", async (t) => {
  const f = actor(t, HOME, [[DEATH_RUNE, 1000]]);
  await priceChecker(f);
  f.player.getInventory().add(new h.core.Item(DEATH_RUNE, 2147483647 - 400), false);
  const save = saved(f.player);
  assert.deepEqual(rows(save.getInventory()), [`${DEATH_RUNE}x2147483647`]);
  assert.deepEqual(save.attributes[WAITING], [{ id: DEATH_RUNE, amount: 600, meta: null }]);
});

for (const full of [false, true]) {
  test(`a logout with the price checker open saves each item once${full ? ", or on the ground with a full inventory" : ""}`, async (t) => {
    const f = actor(t, HOME, [[LOBSTER, 1], [SWORD, 1]]);
    const own = carried(f.player);
    await priceChecker(f);
    const inventory = f.player.getInventory();
    if (full) while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(LOGS, 1), false);
    const before = saved(f.player);
    const ground = [];
    const { ItemOnGroundManager } = h.core;
    const original = ItemOnGroundManager.registers;
    t.mock.method(ItemOnGroundManager, "registers", function (player, item, ...rest) {
      if (player === f.player) ground.push(item.clone());
      return original.call(this, player, item, ...rest);
    });
    const saves = recordingSaves(t, f, () => f.player.onLogout());
    assert.equal(saves.length, 1);
    assert.equal(WAITING in saves[0].attributes, false);
    if (full) {
      assert.deepEqual(rows(ground), own, "closing put them on the ground");
      assert.deepEqual(rows(saves[0].getInventory()), rows(Array.from({ length: 28 }, () => new h.core.Item(LOGS, 1))));
      assert.equal(before.attributes[WAITING].length, 2);
    } else {
      assert.deepEqual(ground, []);
      assert.deepEqual(rows(saves[0].getInventory()), own);
      assert.deepEqual(rows(before.getInventory()), own);
    }
  });
}

test("both sides of a trade are saved with their own offers, a full inventory included, and once after it ends", (t) => {
  const [a, b] = [actor(t, HOME, [[SWORD, 1], [COINS, 500]]), actor(t, [3223, 3218, 0], [[LOBSTER, 1]])];
  trade(a, b);
  offer(a, SWORD, 1);
  offer(a, COINS, 200);
  offer(b, LOBSTER, 1);
  assert.deepEqual(rows(saved(a.player).getInventory()), [`${SWORD}x1`, `${COINS}x500`].sort());
  assert.deepEqual(rows(saved(b.player).getInventory()), [`${LOBSTER}x1`]);

  const inventory = a.player.getInventory();
  while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(LOGS, 1), false);
  const save = saved(a.player); // This used to be refused.
  assert.deepEqual(save.attributes[WAITING], [{ id: SWORD, amount: 1, meta: null }]);
  assert.equal(rows(save.getInventory()).includes(`${COINS}x500`), true);
  assert.deepEqual(rows(login(t, save).ground), [`${SWORD}x1`]);

  const saves = recordingSaves(t, b, () => b.player.onLogout());
  assert.deepEqual(rows(saves.at(-1).getInventory()), [`${LOBSTER}x1`]);
  const ended = saved(a.player);
  assert.equal(WAITING in ended.attributes, false);
  assert.equal(rows(ended.getInventory()).includes(`${SWORD}x1`), false, "on the ground, as the trade ended full");
});

test("PvP Arena: a lent item in the price checker is never in the player's save", async (t) => {
  const Battle = require("../plugins/minigames/duelarena/Battle.DuelArena");
  const Stash = require("../plugins/minigames/duelarena/Stash.DuelArena");
  const fs = [actor(t, DUEL, [[LOBSTER, 1]]), actor(t, [3367, 3270, 0], [[LOBSTER, 1]])];
  const { player } = fs[0];
  Battle.start(fs.map((f) => f.player), 1);
  assert.ok(Stash.stashed(player));
  const checker = await priceChecker(fs[0]);
  if (checker.getValidItems().length === 0) checker.add(new h.core.Item(SWORD, 1), false);
  while (player.getInventory().getFreeSlots() > 0) player.getInventory().add(new h.core.Item(LOGS, 1), false);
  const save = saved(player);
  assert.deepEqual(rows(save.getInventory()), [`${LOBSTER}x1`]);
  assert.equal(WAITING in save.attributes, false);
  assert.deepEqual(login(t, save).ground, []);
});

test("Legacy Duel: an offered stake is still carried, a fought-over one is saved, and the winner's save has both once", (t) => {
  const { accept, end, sessions, legacyChallenge } = require("../plugins/minigames/DuelArena.plugin")._test;
  const [a, b] = [actor(t, DUEL, [[COINS, 1000], [SWORD, 1]]), actor(t, [3367, 3270, 0], [[COINS, 700]])];
  const own = [a, b].map((f) => carried(f.player));
  legacyChallenge(a.player, b.player);
  legacyChallenge(b.player, a.player);
  const session = sessions.get(a.player);
  assert.ok(session);
  const stake = (f, slot, itemId) => h.PM.emitInterfaceActionClick({
    player: f.player, groupId: 85, childId: 0, buttonId: 85 << 16, action: 4, opId: 4, slot, itemId, handled: false,
  });
  const check = (label) => [a, b].forEach((f, index) => {
    const save = saved(f.player);
    assert.deepEqual(rows(save.getInventory()), own[index], label);
    assert.equal(WAITING in save.attributes, false);
  });
  stake(a, a.player.getInventory().getSlotForItemId(COINS), COINS);
  stake(a, a.player.getInventory().getSlotForItemId(SWORD), SWORD);
  stake(b, 0, COINS);
  assert.equal(session.offers.get(a.player).size, 2);
  check("while it is offered");
  for (let round = 0; round < 2; round++) for (const f of [a, b]) accept(f.player, session);
  assert.equal(session.stage, "fight");
  assert.deepEqual(carried(a.player), []);
  check("during the fight");
  end(session, b.player);
  assert.deepEqual(rows(saved(a.player).getInventory()), [`${COINS}x1700`, `${SWORD}x1`].sort());
  assert.deepEqual(rows(saved(b.player).getInventory()), []);
});

test("Legacy Duel: both fighters lose their connection with full packs, and the winner has both stakes at the next login", (t) => {
  const { accept, sessions, legacyChallenge } = require("../plugins/minigames/DuelArena.plugin")._test;
  const fs = [actor(t, DUEL, [[SWORD, 1]]), actor(t, [3367, 3270, 0], [[COINS, 700]])];
  const [a, b] = fs;
  legacyChallenge(a.player, b.player);
  legacyChallenge(b.player, a.player);
  const session = sessions.get(a.player);
  for (const [f, itemId] of [[a, SWORD], [b, COINS]]) h.PM.emitInterfaceActionClick({
    player: f.player, groupId: 85, childId: 0, buttonId: 85 << 16, action: 4, opId: 4, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, handled: false,
  });
  for (let round = 0; round < 2; round++) for (const f of fs) accept(f.player, session);
  assert.equal(session.stage, "fight");
  for (const f of fs) while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new h.core.Item(LOGS, 1), false);
  for (const f of fs) f.connection.cleanup("socket_close");
  h.core.World.process();
  assert.ok(fs.every((f) => f.player.hasLeftWorld()));
  const stakes = (f) => (f.player.getAttribute(WAITING) ?? []).map(({ id, amount }) => `${id}x${amount}`).sort();
  assert.deepEqual([stakes(a), stakes(b)].sort((x, y) => y.length - x.length), [[`${SWORD}x1`, `${COINS}x700`].sort(), []]);
  for (const f of fs) assert.equal(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length, 0);
});

test("a house: what is in the price checker comes back at the next login after a lost connection with a full pack", async (t) => {
  const House = require("../plugins/skills/construction/House.Construction");
  const f = actor(t, HOME, [[SWORD, 1]]);
  const save = require("../plugins/skills/construction/Instance.Construction").createDefaultHouseSave();
  save.location = 6;
  f.player.setAttribute("construction:house", save);
  t.after(() => House.releaseHouse(f.player, true));
  assert.equal(House.enterHouse(f.player, false), true);
  h.ticks(f, 8);
  assert.ok(f.player.getPrivateArea());
  await priceChecker(f);
  const inventory = f.player.getInventory();
  while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(LOGS, 1), false);
  f.connection.cleanup("socket_close");
  h.core.World.process();
  assert.ok(f.player.hasLeftWorld());
  assert.equal(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length, 0);
  assert.deepEqual(f.player.getAttribute(WAITING), [{ id: SWORD, amount: 1, meta: null }]);
});

test("Castle Wars: its supplies don't come back from the price checker after a login inside", async (t) => {
  const { BARRICADE } = h.core.ItemIdentifiers;
  const f = actor(t, HOME, [[BARRICADE, 2], [SWORD, 1]]);
  await priceChecker(f);
  const inventory = f.player.getInventory();
  while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(BARRICADE, 1), false);
  const save = saved(f.player);
  assert.equal(save.attributes[WAITING].length, 3);
  save.setPosition(new h.core.Location(2426, 3076, 0)); // Saradomin's castle, during a game.
  const back = login(t, save);
  assert.deepEqual(carried(back.player), [`${SWORD}x1`]);
  assert.deepEqual(back.ground, []);
});

/** Inside each activity, for real: { f, items }, the player there and the activity's items to put in Guide prices. */
const ACTIVITIES = {
  "Chambers of Xeric": (t) => {
    const { Raid } = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
    const { Party } = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
    const f = actor(t, [1246, 3558, 0]);
    const party = Object.assign(new Party(f.player, { key: "x", name: "x", ranks: null, members: [f.player] }), {
      isLeader: () => true, members: () => [f.player], channel: () => null,
    });
    party.raid = new Raid(party);
    party.raid.enter(f.player);
    h.ticks(f, 10);
    return { f, items: [20996, 20984] };
  },
  "Theatre of Blood": (t) => {
    const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
    const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
    const { ITEM } = require("../plugins/minigames/tob/Shared.TheatreOfBlood");
    const f = actor(t, [3678, 3219, 0]);
    Parties.create(f.player);
    const raid = Raid.begin(f.player);
    raid.enter(f.player);
    t.after(() => raid.dispose());
    h.ticks(f, 10);
    return { f, items: [ITEM.DAWNBRINGER] };
  },
  "Soul Wars": (t) => {
    const { barricades, lobby } = require("../plugins/minigames/soulwars/Common.SoulWars").data;
    const { Game } = require("../plugins/minigames/soulwars/Match.SoulWars");
    const [f, other] = [actor(t, lobby.afterGame), actor(t, lobby.afterGame)];
    const game = new Game([f.player, other.player]);
    game.start();
    t.after(() => game.finish(null));
    h.ticks(f, 2);
    return { f, items: [barricades.items.blue] };
  },
};
for (const [activity, enter] of Object.entries(ACTIVITIES)) {
  test(`${activity}: its items don't come back from the price checker after a login outside it`, async (t) => {
    const { f, items } = enter(t);
    assert.ok(f.player.getPrivateArea(), "inside");
    const inventory = f.player.getInventory();
    inventory.resetItems();
    for (const id of [...items, SWORD]) inventory.add(new h.core.Item(id, 1), false);
    const checker = await priceChecker(f);
    assert.equal(checker.getValidItems().length, items.length + 1);
    while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(LOGS, 1), false);
    const save = saved(f.player);
    assert.equal(save.attributes[WAITING].length, items.length + 1);
    const back = login(t, save, { ticks: 4 });
    assert.equal(back.player.getPrivateArea() === null, true, "outside");
    for (const id of items) assert.equal(back.player.getInventory().getAmount(id), 0, `${id} stays behind`);
    assert.deepEqual(rows(back.ground), [`${SWORD}x1`], "only their own comes back");
  });
}

const LADY_TABLE = 2;
for (const room of [1, LADY_TABLE, 3, 4, 5, 6, 7]) test(`Recruitment Drive, room ${room}: its items don't come back from the price checker after a login on the grounds`, async (t) => {
  const { STEEL_WARHAMMER, STEEL_CLAWS } = h.core.ItemIdentifiers;
  const { course, quest } = require("../plugins/quests/quests/RecruitmentDrive.Quest").instance;
  const f = actor(t, [2997, 3373, 0]);
  quest.setStage(f.player, 1);
  course.travel(f.player, [room, ...[1, 2, 3, 4, 5, 6, 7].filter((other) => other !== room).slice(0, 4)]);
  h.ticks(f, 16);
  assert.ok(course.inRoom(f.player, room));
  if (room === LADY_TABLE) { // her four lines are held for 18 ticks, and a click may not close one
    await press(f, 387, 3);
    assert.notEqual(f.player.getInterfaceId(), PRICE_CHECKER, "not under her held line");
    h.ticks(f, 18);
  }
  const inventory = f.player.getInventory();
  for (const id of [STEEL_WARHAMMER, STEEL_CLAWS]) inventory.add(new h.core.Item(id, 1), false);
  await priceChecker(f);
  while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(STEEL_CLAWS, 1), false);
  const save = saved(f.player);
  assert.equal(save.attributes[WAITING].length, 2);
  const back = login(t, save, { ticks: 4 });
  assert.equal(course.inGrounds(back.player.getLocation()), false);
  assert.deepEqual(carried(back.player), []);
  assert.deepEqual(back.ground, []);
});

for (const minigame of ["Last Man Standing", "The Gauntlet"]) {
  test(`${minigame}: a save made with the price checker open in it gives back only the player's own things`, async (t) => {
    const lms = (unit) => require(`../plugins/minigames/lms/${unit}.LastManStanding`);
    const own = [[LOBSTER, 1]];
    let f;
    if (minigame === "Last Man Standing") {
      const fs = [0, 1, 2].map(() => actor(t, [3141, 3637, 1], own));
      for (const each of fs) each.player.setAttribute(lms("Common").ATTRIBUTES.tutorial, true);
      new (lms("Match").Game)(fs.map((each) => each.player), lms("Common").data.modes.find((mode) => mode.key === "casual")).start();
      f = fs[0];
      h.ticks(f, 3);
    } else {
      const Equipment = require("../plugins/minigames/gauntlet/Equipment.Gauntlet");
      f = actor(t, [3032, 6127, 1], own);
      f.player.setAttribute(Equipment.ESCROW_ATTRIBUTE, {
        version: 1, stored: true, inventory: Equipment.snapshot(f.player.getInventory()), equipment: Equipment.snapshot(f.player.getEquipment()),
      });
      f.player.getInventory().resetItems();
    }
    const checker = await priceChecker(f);
    checker.add(new h.core.Item(SWORD, 1), false);
    const inventory = f.player.getInventory();
    for (const full of [false, true]) {
      if (full) while (inventory.getFreeSlots() > 0) inventory.add(new h.core.Item(LOGS, 1), false);
      const back = login(t, saved(f.player), { ticks: 4 });
      assert.deepEqual(carried(back.player), [`${LOBSTER}x1`]);
      assert.deepEqual(back.ground, []);
    }
  });
}

// ---- Logging out inside the Theatre with Guide prices open and a full inventory: the window closes before the raid hears
// of the logout, so what the inventory can't take must not fall in the instance.
const DAWNBRINGER = 22516;
const FILLER = [1265, 1267, 1269, 1271, 1273, 1275, 1205, 1277, 1279, 1281, 1283, 1285, 1287, 1289, 1291, 1293, 1295, 1297, 1299, 1301, 1303, 1305, 1307, 1309, 1311, 1313, 1315, 1317];
for (const [who, raiders] of [["alone", 1], ["with a second raider inside", 2]]) {
  test(`Real Theatre of Blood, logout with the window open and a full inventory, ${who}: the player's own things come back at the exit, the Dawnbringer does not`, async (t) => {
    const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
    const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
    const members = Array.from({ length: raiders }, () => actor(t, [3678, 3219, 0]));
    const party = Parties.create(members[0].player);
    for (const other of members.slice(1)) party.members.push(other.player);
    const raid = Raid.begin(members[0].player);
    for (const f of members) raid.enter(f.player);
    t.after(() => raid.dispose());
    h.ticks(members[0], 10);
    const f = members[0];
    const inventory = f.player.getInventory();
    inventory.resetItems();
    for (const [id, count] of [[SWORD, 1], [LOBSTER, 3], [COINS, 500], [DAWNBRINGER, 1]]) inventory.add(new h.core.Item(id, count), false);
    await priceChecker(f);
    for (let k = 0; inventory.getFreeSlots() > 0; k++) inventory.add(new h.core.Item(FILLER[k], 1), false);
    assert.equal(f.player.__priceCheckerContainer.getValidItems().length, 6);
    f.player.onLogout();
    const inInstance = h.core.ItemOnGroundManager.ownedBy(f.player.getUsername());
    assert.deepEqual(inInstance.map((g) => g.getItem().getId()), [], "nothing is left lying in the instance");
    const back = login(t, saved(f.player), { ticks: 4 });
    const own = (id) => back.player.getInventory().getAmount(id) + back.ground.filter((i) => i.getId() === id).reduce((n, i) => n + i.getAmount(), 0);
    assert.deepEqual([SWORD, LOBSTER, COINS].map(own), [1, 3, 500], "all of the player's own things are back, once");
    assert.equal(own(DAWNBRINGER), 0, "the Dawnbringer stays in the Theatre");
  });
}

test("Logout aboard their boat with the window open and a full inventory: the player's own things come back aboard at the next login", async (t) => {
  const { Sailing } = h.core;
  const f = actor(t, [3060, 2980, 0]);
  Sailing.giveBoat(f.player, "skiff", "the_pandemonium");
  assert.equal(Sailing.board(f.player, "the_pandemonium"), null);
  h.ticks(f, 3);
  const inventory = f.player.getInventory();
  for (const [id, count] of [[SWORD, 1], [LOBSTER, 3], [COINS, 500]]) inventory.add(new h.core.Item(id, count), false);
  await priceChecker(f);
  for (let k = 0; inventory.getFreeSlots() > 0; k++) inventory.add(new h.core.Item(FILLER[k], 1), false);
  f.player.onLogout();
  assert.equal(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).length, 0, "nothing is left at the dock");
  const back = actor(t, HOME);
  saved(f.player).applyToPlayer(back.player);
  Sailing.onLogin(back.player);
  t.after(() => Sailing.onLogout(back.player));
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  assert.ok(Sailing.instanceAboard(back.player), "aboard again");
  h.ticks(back, 4);
  const own = (id) => back.player.getInventory().getAmount(id) + h.core.ItemOnGroundManager.ownedBy(back.player.getUsername())
    .filter((g) => g.getItem().getId() === id && g.getPrivateArea() === back.player.getPrivateArea()).reduce((n, g) => n + g.getItem().getAmount(), 0);
  assert.deepEqual([SWORD, LOBSTER, COINS].map(own), [1, 3, 500], "all of them are within reach, once");
});

test("plugin items survive runtime ID reuse, a save without the plugin, and reinstall", t => {
  const { pluginAliases } = require("../dist/game/cache/PluginAliases");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const { SqlitePlayerPersistence } = require("../plugins/persistence/SqlitePlayerPersistence.plugin");
  const whip = 4151;
  const alias = "frost-king:sword";
  t.after(() => pluginAliases.install(new Map()));
  for (const Persistence of [JsonPlayerPersistence, SqlitePlayerPersistence]) {
    const codec = Object.create(Persistence.prototype);
    const write = p => JSON.stringify(PlayerSave().fromPlayer(p), codec.replacer.bind(codec));
    const read = text => codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
    pluginAliases.install(new Map([["item:" + alias, SWORD], ["seq:frost-king:attack", 422], ["spotanim:frost-king:ice", 85]]));
    const { player } = actor(t, HOME);
    delete player.performAnimation; // Exercise the real method below the harness animation recorder.
    player.performAnimation("frost-king:attack");
    player.performGraphic("frost-king:ice");
    assert.equal(player.getAnimation().getId(), 422);
    assert.equal(player.getGraphic().getId(), 85);
    const inventory = player.getInventory();
    inventory.addItem(alias, 2);
    inventory.deleteItem(alias, 1);
    assert.equal(inventory.getAmount(alias), 1);
    assert.ok(inventory.contains(alias));
    inventory.addItem(COINS, 50);
    player.getEquipment().setItem(3, new h.core.Item(alias, 1, { mark: "first" }));
    player.getBank(0).addItem(alias, 4);
    player.setAttribute(WAITING, [{ id: SWORD, amount: 2 }]);
    const text = write(player);
    const raw = JSON.parse(text);
    assert.equal(raw.inventory.find(row => row.amount === 1).id, alias);
    assert.equal(raw.inventory.find(row => row.amount === 50).id, COINS);
    assert.equal(raw.equipment[3].id, alias);
    assert.equal(raw.attributes[WAITING][0].id, alias);
    assert.equal(raw.banks.entries[0][1][0].id, alias);
    new JsonPlayerPersistence().validateSerializedSave(text, "test");
    pluginAliases.install(new Map([["item:other:sword", SWORD]]));
    const absent = actor(t, HOME).player;
    read(text).applyToPlayer(absent);
    assert.throws(() => absent.getInventory().addItem(alias, 1), /Unknown plugin/);
    assert.equal(absent.getInventory().contains(SWORD), false);
    assert.equal(absent.getBank(0).getAmount(SWORD), 0);
    assert.equal(absent.getEquipment().getAmount(SWORD), 0);
    const again = write(absent);
    pluginAliases.install(new Map([["item:" + alias, whip], ["item:other:sword", SWORD]]));
    const restored = actor(t, HOME).player;
    read(again).applyToPlayer(restored);
    assert.equal(restored.getInventory().getAmount(whip), 1);
    assert.equal(restored.getInventory().getAmount(COINS), 50);
    assert.equal(restored.getEquipment().getItems()[3].getMeta().mark, "first");
    assert.equal(restored.getEquipment().getAmount(whip), 1);
    assert.equal(restored.getBank(0).getAmount(whip), 4);
    assert.equal(restored.getAttribute(WAITING)[0].id, whip);
  }
});

test("returning gear respects both hands and grave records never create sparse office slots", t => {
  const { pluginAliases } = require("../dist/game/cache/PluginAliases");
  const shield = 1171;
  pluginAliases.install(new Map([["item:demo:sword", SWORD], ["item:demo:shield", shield]]));
  t.after(() => pluginAliases.install(new Map()));
  for (const Persistence of [require("../plugins/persistence/JsonPlayerPersistence.plugin").JsonPlayerPersistence,
    require("../plugins/persistence/SqlitePlayerPersistence.plugin").SqlitePlayerPersistence]) {
    const codec = Object.create(Persistence.prototype);
    for (const [slot, id, other, alias] of [[3, SWORD, shield, "demo:sword"], [5, shield, SWORD, "demo:shield"]]) {
      const raw = JSON.parse(JSON.stringify(PlayerSave().fromPlayer(actor(t, HOME).player), codec.replacer.bind(codec)), codec.reviver.bind(codec));
      raw.equipment[8 - slot] = { id: other, amount: 1 };
      raw.attributes["plugin-cache:unavailable"] = [
        { container: "equipment", slot, record: { id: alias, amount: 1 } },
        { container: "gravestones:office", slot: "9", record: { id: alias, amount: 2 } },
      ];
      const player = actor(t, HOME).player;
      codec.hydratePlayerSave(raw).applyToPlayer(player);
      assert.equal(player.getInventory().getAmount(id), 1);
      assert.equal(player.getEquipment().getAmount(id), 0);
      assert.equal(player.getEquipment().getAmount(other), 1);
      assert.deepEqual(player.getAttribute("gravestones:office"), [{ id, amount: 2 }]);
    }
  }
});
