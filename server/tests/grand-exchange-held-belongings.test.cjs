// Run after `npx tsc --build`: node --test tests/grand-exchange-held-belongings.test.cjs
//
// The Grand Exchange and its Collection Box stay shut in the activities a player enters without
// their belongings, and with them ::shops, presets and ::rares: Last Man Standing, a PvP Arena duel,
// the Gauntlet, Recruitment Drive, Desert Treasure II's two cells and Death on the Isle's villa.
// Real plugins, cache, Player and packets.
require("./helpers/with-hub-plugins.cjs")("interface/CustomShops", "events/SeasonalRares");
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");

const GE = 465;
const GE_COLLECT = 402;
const WORN_ITEMS = 387;
const GUIDE_PRICES = 464;
const OFFERS = "grand-exchange-offers";
const BONES = 536;
const LOBBY = [3141, 3637, 1];
const OUTSIDE = [3165, 3487, 0];
const PRISON_WAY_IN = 20; // ticks: the first time under the title "Ghorrock Prison"

before(async () => {
  await h.setup([[3141, 3635], [3366, 3270], [3165, 3487], [2997, 3373], [3036, 6123], [2475, 4940], [2926, 10353], [3510, 2971], [3105, 9250], [1426, 2919], [1446, 9338]]);
  new ShopDefinitionLoader().load(); // the server's shops, as GameBuilder loads them
  ShopManager.initialize();
});
after(() => h.teardown());

const lms = (unit) => require(`../plugins/minigames/lms/${unit}.LastManStanding`);
const duel = (unit) => require(`../plugins/minigames/duelarena/${unit}.DuelArena`);

const finished = (over = {}) => ({ itemId: BONES, sell: false, slot: 0, quantity: 1, price: 1000, total: 1000, finished: true, completesAt: null, ...over });

function actor(t, at) {
  const f = h.actor(t, { at, done: [], items: [h.core.ItemIdentifiers.LOBSTER] });
  f.player.setAttribute(OFFERS, { 0: finished() });
  h.tick(f);
  f.player.needsPlacement = false;
  return f;
}

const command = (f, name) => h.PM.emitCommand({ player: f.player, command: name, raw: name, base: name, parts: [name], handled: false });
const bones = (f) => f.player.getInventory().getAmount(BONES);
const lobsters = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.LOBSTER);
const offer = (f) => f.player.getAttribute(OFFERS)?.[0];
const widget = (group, child) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 });

async function collectAll(f) {
  await f.connection.dispatch([widget(GE_COLLECT, 3)]);
  f.connection.processTurnPackets();
}

/** Which of ::shops, presets and ::rares the player could use now (::rares as the real command, which is refused if `told` and else does nothing). */
function otherSupplies(f, told = true) {
  const { player } = f;
  const open = [];
  player.getPacketSender().sendInterfaceRemoval();
  player.needsPlacement = false;
  command(f, "shops");
  if (ShopManager.isOpen(player)) open.push("shops");
  player.getPacketSender().sendInterfaceRemoval();
  const presets = { player, allow: true, message: null };
  h.PM.emitCustomEvent("presets:can-use", presets);
  if (presets.allow) open.push("presets");
  f.messages.length = 0;
  command(f, "rares");
  if (told ? !f.messages.some((m) => m.text === "You can't claim a seasonal rare right now.") : f.messages.length > 0) open.push("rares");
  return open;
}

/** Neither window opens, a collect click changes nothing, and the offer is still there. In a scene that holds the player's clicks a typed command isn't answered (`told`). */
async function keptOut(f, where, { told = true, supplies = [] } = {}) {
  f.messages.length = 0;
  for (const name of ["gecollect", "ge"]) {
    command(f, name);
    assert.notEqual(f.player.getInterfaceId(), GE_COLLECT, `${where}: ::${name} opened the Collection Box`);
    assert.notEqual(f.player.getInterfaceId(), GE, `${where}: ::${name} opened the Grand Exchange`);
  }
  assert.equal(f.messages.filter((m) => m.text === "You can't use the Grand Exchange here.").length, told ? 2 : 0, `${where}: ${JSON.stringify(f.messages)}`);
  await collectAll(f);
  assert.equal(bones(f), 0, `${where}: nothing was collected`);
  assert.equal(offer(f)?.finished, true, `${where}: the offer is still there`);
  assert.deepEqual(otherSupplies(f, told), supplies, where);
}

/** Back outside with their own things, the offer collects once. */
async function collectsOutside(f) {
  assert.equal(lobsters(f), 1, "their own things are back");
  command(f, "gecollect");
  assert.equal(f.player.getInterfaceId(), GE_COLLECT);
  await collectAll(f);
  assert.equal(bones(f), 1);
  assert.equal(offer(f), undefined);
  await collectAll(f);
  assert.equal(bones(f), 1);
  f.player.moveTo(new h.core.Location(...OUTSIDE)); // the Last Man Standing lobby is in the Wilderness, where ::shops never opens
  // ::rares also refuses inside any area (the cells and the lobbies are areas): only what this change shuts is asked here.
  assert.deepEqual(otherSupplies(f), ["shops", "presets", ...(f.player.getArea() == null ? ["rares"] : [])]);
}

const barrier = (f) => (f.player.needsPlacement = false, f.connection.dispatch([{ type: "object_option", id: lms("Common").locId("br_casual_entrance"), x: 3141, y: 3638, clickType: 1 }]));
const stashed = (f) => !!lms("Stash").stashed(f.player);

async function intoWaiting(t) {
  const f = actor(t, LOBBY);
  f.player.setAttribute(lms("Common").ATTRIBUTES.tutorial, true);
  return f;
}

async function enterWaiting(f) {
  await barrier(f);
  h.ticks(f, 6);
  assert.ok(stashed(f), "waiting empty-handed");
}

test("Last Man Standing's waiting area: shut inside, open again after the barrier", async (t) => {
  const f = await intoWaiting(t);
  // A box left open closes with the barrier's click.
  command(f, "gecollect");
  assert.equal(f.player.getInterfaceId(), GE_COLLECT);
  await enterWaiting(f);
  await keptOut(f, "waiting area");
  await barrier(f);
  h.ticks(f, 3);
  await h.choose(f, "Yes.");
  h.ticks(f, 2);
  assert.ok(!stashed(f));
  await collectsOutside(f);
});

test("a Last Man Standing game: shut inside, and the offer outlives a forfeit and a save made in the game", async (t) => {
  const fs = [await intoWaiting(t), await intoWaiting(t), await intoWaiting(t)];
  for (const f of fs) await enterWaiting(f);
  const Match = lms("Match");
  const mode = lms("Common").data.modes.find((m) => m.key === "casual");
  const game = new Match.Game(fs.map((f) => f.player), mode);
  game.start();
  const [f] = fs;
  h.ticks(f, 3);
  assert.equal(Match.gameOf(f.player), game);
  await keptOut(f, "game");

  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  assert.equal(PlayerSave.fromPlayer(f.player).attributes[OFFERS][0].finished, true, "the save keeps the offer");

  game.forfeit(f.player);
  h.ticks(f, 8);
  assert.equal(Match.gameOf(f.player), null);
  assert.ok(!stashed(f));
  await collectsOutside(f);
});

test("Last Man Standing: Guide prices opens during the countdown's hold, and after GO! not while something else holds the player", async (t) => {
  const fs = [await intoWaiting(t), await intoWaiting(t), await intoWaiting(t)];
  for (const f of fs) await enterWaiting(f);
  const game = new (lms("Match").Game)(fs.map((f) => f.player), lms("Common").data.modes.find((m) => m.key === "casual"));
  t.after(() => fs.forEach((f) => game.forfeit(f.player)));
  game.start();
  const [f] = fs;
  h.ticks(f, 3);
  const guidePrices = async () => {
    f.player.getPacketSender().sendInterfaceRemoval();
    await f.connection.dispatch([widget(WORN_ITEMS, 3)]);
    f.connection.processTurnPackets();
    return f.player.getInterfaceId() === GUIDE_PRICES;
  };
  assert.ok(!game.begun && f.player.getMovementQueue().isMovementBlocked(), "the countdown holds the player");
  assert.ok(await guidePrices(), "a click is answered in the countdown");
  for (let i = 0; i < 60 && !game.begun; i++) h.tick(f);
  assert.ok(game.begun && !f.player.getMovementQueue().isMovementBlocked(), "GO!");
  assert.ok(await guidePrices(), "a click is answered in the game");
  f.player.getMovementQueue().setBlockMovement(true);
  assert.equal(await guidePrices(), false, "a click is dropped in a delayed action");
  f.player.getMovementQueue().setBlockMovement(false);
});

test("a PvP Arena duel: shut inside, open again for both after it", async (t) => {
  const fs = [actor(t, [3366, 3270, 0]), actor(t, [3367, 3270, 0])];
  command(fs[0], "gecollect");
  const fight = duel("Battle").start(fs.map((f) => f.player), 1);
  assert.notEqual(fs[0].player.getInterfaceId(), GE_COLLECT, "a box left open closes as the duel starts");
  for (const f of fs) await keptOut(f, "duel");
  fight.forfeit(fs[0].player);
  fight.exit(fs[1].player); // the winner leaves through the spectator portal
  for (const f of fs) h.ticks(f, 3);
  for (const f of fs) {
    assert.equal(duel("Stash").stashed(f.player), null);
    f.player.needsPlacement = false;
    await collectsOutside(f);
  }
});

test("the Gauntlet: shut from the entry until the run is over", async (t) => {
  const f = actor(t, [3036, 6123, 1]);
  const Run = require("../plugins/minigames/gauntlet/RunState.Gauntlet");
  Run.startRun(f.player);
  await keptOut(f, "entry");
  await new Promise((resolve) => setTimeout(resolve, 200));
  h.ticks(f, 8);
  assert.equal(Run.runOf(f.player)?.stage, "prep");
  await keptOut(f, "maze");
  Run.runOf(f.player).end("exit", { fade: false });
  await new Promise((resolve) => setTimeout(resolve, 200));
  h.ticks(f, 8);
  assert.equal(Run.runOf(f.player), null);
  f.player.needsPlacement = false;
  await collectsOutside(f);
});

test("Recruitment Drive's grounds: shut from Sir Tiffy's trip until the run ends", async (t) => {
  const f = h.actor(t, { at: [2997, 3373, 0], done: [] });
  f.player.setAttribute(OFFERS, { 0: finished() });
  h.tick(f);
  const { course } = require("../plugins/quests/quests/RecruitmentDrive.Quest").instance;
  course.travel(f.player, [1, 2, 3, 4, 5]); // the second room begins with a scene of its own
  await keptOut(f, "trip", { told: false });
  h.ticks(f, 14);
  await keptOut(f, "grounds");
  course.quit(f.player);
  h.ticks(f, 20);
  assert.equal(course.run(f.player), null);
  command(f, "gecollect");
  await collectAll(f);
  assert.equal(bones(f), 1);
});

test("elsewhere both windows open as before", async (t) => {
  const f = actor(t, OUTSIDE);
  command(f, "ge");
  assert.equal(f.player.getInterfaceId(), GE);
  await collectsOutside(f);
});

const setStage = (f, key, stage) => f.player.setAttribute(`quest.${key}.stage`, stage);
const emit = (name, event) => h.PM.emitCustomEvent(name, event);

/** A save made where the player stands, loaded by a new character who logs in. */
function relog(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const back = h.actor(t, { at: OUTSIDE, done: [] });
  PlayerSave.fromPlayer(f.player).applyToPlayer(back.player);
  back.player.needsPlacement = false;
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  h.ticks(back, 2);
  back.player.needsPlacement = false;
  return back;
}

test("Ghorrock Prison: shut from the cell, through a relog, until its chest gives everything back", async (t) => {
  let f = actor(t, [2926, 10353, 0]);
  setStage(f, "desert_treasure_ii", 7);
  f.player.setAttribute("desert-treasure-ii:sucellus-captain-accepted", true);
  await f.connection.dispatch([{ type: "object_option", id: 49513, x: 2926, y: 10354, clickType: 1 }]);
  h.ticks(f, PRISON_WAY_IN);
  const area = f.player.getPrivateArea();
  assert.match(area.getName(), /Ghorrock Prison/);
  f.player.needsPlacement = false;
  h.ticks(f, 2); // the black has lifted and the player's clicks are back: under it a typed command does nothing
  command(f, "gecollect");
  assert.equal(f.player.getInterfaceId(), GE_COLLECT, "open while they carry their own things");
  f.player.moveTo(area.tile(2912 - 2872, 6348 - 6336, 2));
  h.ticks(f, 8);
  assert.equal(lobsters(f), 0);
  await keptOut(f, "cell");
  f = relog(t, f);
  assert.match(f.player.getPrivateArea().getName(), /Ghorrock Prison/);
  assert.equal(lobsters(f), 0);
  await keptOut(f, "cell after a relog");
  const request = { player: f.player, restored: false };
  emit("dt2:sucellus-prison-return-stash", request);
  assert.equal(request.restored, true);
  await collectsOutside(f);
});

/** Through the prison's door to the guard, who strikes on the second tick there, and on into the cell. */
async function toGuard(f) {
  await f.connection.dispatch([{ type: "object_option", id: 49513, x: 2926, y: 10354, clickType: 1 }]);
  h.ticks(f, PRISON_WAY_IN);
  f.player.needsPlacement = false;
  f.player.moveTo(f.player.getPrivateArea().tile(40, 12, 2));
}
async function toCell(f) {
  await toGuard(f);
  h.ticks(f, 16);
  f.player.needsPlacement = false;
  assert.equal(f.player.getAttribute("desert-treasure-ii:sucellus-cell-entered"), true);
}
/** Out of the cell with `::home` and back at the prison's door, empty-handed. */
function outOfCell(f) {
  command(f, "home");
  h.ticks(f, 10);
  assert.equal(f.player.getPrivateArea(), null, "::home takes them out");
  f.player.moveTo(new h.core.Location(2926, 10353, 0));
  h.ticks(f, 2);
  f.player.needsPlacement = false;
}
function atPrisonDoor(t) {
  const f = actor(t, [2926, 10353, 0]);
  setStage(f, "desert_treasure_ii", 7);
  f.player.setAttribute("desert-treasure-ii:sucellus-captain-accepted", true);
  return f;
}
const carried = (f) => [...f.player.getInventory().getValidItems(), ...f.player.getEquipment().getValidItems()].map((item) => item.getId());
function prisonChest(f) {
  const request = { player: f.player, restored: false };
  emit("dt2:sucellus-prison-return-stash", request);
  assert.equal(request.restored, true);
}

test("Ghorrock Prison: a player who gets out of the cell brings nothing back into it, and the chest gives back both hauls", async (t) => {
  const { ItemIdentifiers: I, Equipment, Item } = h.core;
  const f = atPrisonDoor(t);
  f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(I.IRON_SCIMITAR, 1));
  await toCell(f);
  outOfCell(f);
  f.player.getInventory().adds(I.LOBSTER, 3);
  f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(I.RUNE_SCIMITAR, 1));
  await toCell(f);
  assert.deepEqual(carried(f), [], "the guard took the second haul too");
  prisonChest(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  assert.equal(lobsters(f), 4);
  assert.equal(f.player.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), I.IRON_SCIMITAR);
  assert.equal(f.player.getInventory().getAmount(I.RUNE_SCIMITAR), 1);
});

for (const [who, banks] of [["a player", true], ["an Ultimate Ironman", false], ["a player with a full bank", false]]) {
  test(`Ghorrock Prison: what ${who} has no room for from a second haul ${banks ? "goes to the bank" : "waits beside the pack"}`, async (t) => {
    const { ItemIdentifiers: I, Equipment, Item, Bank } = h.core;
    const f = atPrisonDoor(t);
    f.player.getInventory().adds(I.LOBSTER, 27);
    f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(I.IRON_SCIMITAR, 1));
    await toCell(f);
    outOfCell(f);
    f.player.getInventory().adds(I.SHARK, 28);
    f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(I.RUNE_SCIMITAR, 1));
    f.player.getEquipment().setItem(Equipment.SHIELD_SLOT, new Item(I.IRON_KITESHIELD, 1));
    await toCell(f);
    assert.deepEqual(carried(f), []);
    if (who === "an Ultimate Ironman") emit("ironman:set-mode", { player: f.player, mode: "ultimate" });
    if (who === "a player with a full bank") t.mock.method(Bank, "freeSlots", () => 0);
    f.messages.length = 0;
    prisonChest(f);
    h.ticks(f, 2);
    assert.equal(lobsters(f), 28);
    assert.equal(f.player.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), I.IRON_SCIMITAR);
    const beside = f.player.getAttribute("inventory:window-items") ?? [];
    const late = [[I.SHARK, 28], [I.RUNE_SCIMITAR, 1], [I.IRON_KITESHIELD, 1]];
    const amounts = (of) => late.map(([id]) => [id, of(id)]);
    const none = late.map(([id]) => [id, 0]);
    assert.deepEqual(amounts((id) => f.player.getBank(0).getAmount(id)), banks ? late : none);
    assert.deepEqual(amounts((id) => beside.filter((row) => row.id === id).reduce((sum, row) => sum + row.amount, 0)), banks ? none : late);
    assert.equal(f.messages.some((m) => m.text === "Your belongings have been recovered. Supplies that would not fit were sent to your bank."), banks);
  });
}

test("Desert Treasure II's last cell: shut inside until the chest, open outside it", async (t) => {
  const medallion = h.core.ItemIdentifiers.SUCELLUS_MEDALLION;
  let f = actor(t, [3510, 2970, 0]);
  setStage(f, "desert_treasure_ii", 7);
  f.player.setAttribute("desert-treasure-ii:medallions-placed", 0b1011); // Sucellus' is the one left to place
  f.player.setAttribute("desert-treasure-ii:medallions-found", 0b1111);
  f.player.getInventory().adds(medallion, 1);
  command(f, "gecollect");
  assert.equal(f.player.getInterfaceId(), GE_COLLECT, "open at the vault door");
  f.player.getPacketSender().sendInterfaceRemoval();
  await f.connection.dispatch([{ type: "object_option", id: 46743, x: 3511, y: 2970, clickType: 1 }]);
  h.ticks(f, 22);
  assert.equal(f.player.getLocation().getX(), 3105);
  assert.equal(lobsters(f), 0);
  f.player.needsPlacement = false;
  await keptOut(f, "cell");
  f = relog(t, f);
  await keptOut(f, "cell after a relog");

  f.player.moveTo(new h.core.Location(...OUTSIDE)); // a death leaves them outside, their things still in the chest
  f.player.needsPlacement = false;
  command(f, "gecollect");
  assert.equal(f.player.getInterfaceId(), GE_COLLECT);
  f.player.getPacketSender().sendInterfaceRemoval();

  f.player.moveTo(new h.core.Location(3115, 9262, 0));
  h.ticks(f, 2);
  f.player.needsPlacement = false;
  await keptOut(f, "back inside");
  f.player.setAttribute("desert-treasure-ii:final-cell-gate-opened", true);
  await f.connection.dispatch([{ type: "object_option", id: 48771, x: 3115, y: 9263, clickType: 1 }]);
  h.ticks(f, 8);
  f.player.getPacketSender().sendInterfaceRemoval();
  await collectsOutside(f);
});

test("Death on the Isle's villa: shut while the Head Butler holds everything", async (t) => {
  let f = actor(t, [1426, 2918, 0]);
  setStage(f, "death_on_the_isle", 14);
  const say = (stepId) => emit("npc-dialogue:action", { player: f.player, npcId: h.core.NpcIdentifiers.HEAD_BUTLER, stepId, pages: [{ page: "Death on the Isle" }] });
  say("9kVMFj");
  // F568: the predicate follows actual custody at +3. Remote packets are blocked already.
  assert.equal(lobsters(f), 1);
  await keptOut(f, "at the door", { told: false, supplies: ["presets"] });
  h.ticks(f, 3);
  await keptOut(f, "on the way in", { told: false });
  h.ticks(f, 3);
  assert.equal(lobsters(f), 0);
  assert.equal(f.player.getLocation().getX(), 1434);
  f.player.needsPlacement = false;
  await keptOut(f, "party");
  f = relog(t, f);
  await keptOut(f, "party after a relog");
  f.player.moveTo(new h.core.Location(1446, 9338, 0));
  await keptOut(f, "cellar");
  say("GMJFxO");
  h.ticks(f, 6);
  f.player.needsPlacement = false;
  await collectsOutside(f);
});

const SWORD = 1319; // Rune 2h sword
const PRICE_CHECKER = 464;

/** The clicks that open Guide prices and put everything in it. */
async function clickGuidePrices(f) {
  f.player.needsPlacement = false;
  for (const button of [widget(387, 3), widget(PRICE_CHECKER, 10)]) {
    await f.connection.dispatch([button]);
    f.connection.processTurnPackets();
  }
}

/** Guide prices, opened by its button, holding everything it takes. */
async function guidePrices(f) {
  await clickGuidePrices(f);
  assert.equal(f.player.getInterfaceId(), PRICE_CHECKER);
  assert.equal(f.player.__priceCheckerContainer.getAmount(SWORD), 1, "the sword is in the window");
}

/** The sword is held with everything else, once, and the window and the inventory are without it. */
function swordHeld(f, attribute) {
  assert.notEqual(f.player.getInterfaceId(), PRICE_CHECKER);
  assert.equal(f.player.getAttribute(attribute).inventory.filter(([id]) => id === SWORD).length, 1, "held");
  assert.equal(f.player.getInventory().getAmount(SWORD), 0);
}

function swordBack(f) {
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.equal(f.player.getInventory().getAmount(SWORD), 1);
  assert.equal(lobsters(f), 1);
}

for (const delay of [1, 2]) {
  test(`Ghorrock Prison: items in Guide prices ${delay} ticks into the capture come back from its chest`, async (t) => {
    const f = actor(t, [2926, 10353, 0]);
    f.player.getInventory().adds(SWORD, 1);
    setStage(f, "desert_treasure_ii", 7);
    f.player.setAttribute("desert-treasure-ii:sucellus-captain-accepted", true);
    await f.connection.dispatch([{ type: "object_option", id: 49513, x: 2926, y: 10354, clickType: 1 }]);
    h.ticks(f, PRISON_WAY_IN);
    f.player.needsPlacement = false;
    f.player.moveTo(f.player.getPrivateArea().tile(40, 12, 2));
    h.ticks(f, delay);
    await guidePrices(f);
    h.ticks(f, 8);
    swordHeld(f, "desert-treasure-ii:sucellus-prison-gear");
    const request = { player: f.player, restored: false };
    emit("dt2:sucellus-prison-return-stash", request);
    assert.equal(request.restored, true);
    swordBack(f);
  });
}

test("Ghorrock Prison: a second haul that is all in Guide prices as the guard strikes is taken too", async (t) => {
  const f = atPrisonDoor(t);
  await toCell(f);
  outOfCell(f);
  f.player.getInventory().adds(SWORD, 1);
  await toGuard(f);
  h.tick(f);
  await guidePrices(f);
  h.ticks(f, 15);
  f.player.needsPlacement = false;
  assert.deepEqual(carried(f), []);
  swordHeld(f, "desert-treasure-ii:sucellus-prison-gear");
  prisonChest(f);
  swordBack(f);
});

const FILLER = [1265, 1267, 1269, 1271, 1273, 1275, 1205, 1277, 1279, 1281, 1283, 1285, 1287, 1289, 1291, 1293, 1295, 1297, 1299, 1301, 1303, 1305, 1307, 1309, 1311, 1313, 1315, 1317];
/** Fills the pack behind the window, as things taken off do. */
function fillPack(f) {
  for (let i = 0; f.player.getInventory().getFreeSlots() > 0; i++) f.player.getInventory().adds(FILLER[i], 1);
}
const vaultDoor = { type: "object_option", id: 46743, x: 3511, y: 2970, clickType: 1 };
/** With the last medallion a step from the vault's door, which the player walks to before the Figure strikes. */
function atVaultDoor(t) {
  const f = actor(t, [3510, 2970, 0]);
  setStage(f, "desert_treasure_ii", 7);
  f.player.setAttribute("desert-treasure-ii:medallions-placed", 0b1011);
  f.player.setAttribute("desert-treasure-ii:medallions-found", 0b1111);
  for (const id of [h.core.ItemIdentifiers.SUCELLUS_MEDALLION, SWORD]) f.player.getInventory().adds(id, 1);
  return f;
}
const heldFast = (f) => f.player.getMovementQueue().isMovementBlocked();
/**
 * Guide prices open although the Figure already holds the player. No click does that (the test below), and the click on the
 * door closes a window from before, so the hold is lifted for these clicks: whatever window is open then must lose nothing.
 */
async function guidePricesInTheHold(f) {
  assert.equal(heldFast(f), true, "the knockout holds the player");
  f.player.getMovementQueue().setBlockMovement(false);
  await guidePrices(f);
  f.player.getMovementQueue().setBlockMovement(true);
}
/** Out of the last cell, its chest gives everything back. */
async function lastCellChest(f) {
  f.player.moveTo(new h.core.Location(3115, 9262, 0));
  h.ticks(f, 2);
  f.player.needsPlacement = false;
  f.player.setAttribute("desert-treasure-ii:final-cell-gate-opened", true);
  await f.connection.dispatch([{ type: "object_option", id: 48771, x: 3115, y: 9263, clickType: 1 }]);
  h.ticks(f, 8);
}
const lastCell = (f) => Boolean(f.player.getAttribute("desert-treasure-ii:final-cell-active"));

test("Desert Treasure II's last cell: Guide prices opened on the way to the door calls the click off, and the next one works", async (t) => {
  const f = atVaultDoor(t);
  await f.connection.dispatch([vaultDoor]);
  h.tick(f);
  await guidePrices(f);
  h.ticks(f, 24);
  assert.equal(lastCell(f), false);
  swordBack(f);
  f.player.needsPlacement = false;
  await f.connection.dispatch([vaultDoor]);
  h.ticks(f, 24);
  assert.equal(lastCell(f), true);
  swordHeld(f, "desert-treasure-ii:final-cell-gear");
});

/** The two cells: being taken there with a full pack behind Guide prices, and asking the chest. */
const CELLS = {
  "Ghorrock Prison": {
    gear: "desert-treasure-ii:sucellus-prison-gear",
    async taken(t) {
      const f = actor(t, [2926, 10353, 0]);
      f.player.getInventory().adds(SWORD, 1);
      setStage(f, "desert_treasure_ii", 7);
      f.player.setAttribute("desert-treasure-ii:sucellus-captain-accepted", true);
      await f.connection.dispatch([{ type: "object_option", id: 49513, x: 2926, y: 10354, clickType: 1 }]);
      h.ticks(f, PRISON_WAY_IN);
      f.player.needsPlacement = false;
      f.player.moveTo(f.player.getPrivateArea().tile(40, 12, 2));
      h.tick(f);
      return f;
    },
    openWindow: guidePrices,
    async chest(f) {
      const request = { player: f.player, restored: false };
      emit("dt2:sucellus-prison-return-stash", request);
      assert.equal(request.restored, true);
    },
  },
  "Desert Treasure II's last cell": {
    gear: "desert-treasure-ii:final-cell-gear",
    async taken(t) {
      const f = atVaultDoor(t);
      await f.connection.dispatch([vaultDoor]);
      h.ticks(f, 4);
      return f;
    },
    openWindow: guidePricesInTheHold,
    chest: lastCellChest,
  },
};
const swordsLying = (f) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((g) => g.getItem().getId() === SWORD);

for (const [cell, { gear, taken, openWindow, chest }] of Object.entries(CELLS)) {
  /** In the cell, with the sword that the full pack had no room for kept by the jailer. */
  const lockedUp = async (t) => {
    const f = await taken(t);
    await openWindow(f);
    fillPack(f);
    h.ticks(f, 24);
    stillKept(f, "in the cell");
    return f;
  };
  const stillKept = (f, when) => {
    assert.deepEqual(f.player.getAttribute(gear)?.beside?.filter(([id]) => id === SWORD), [[SWORD, 1, null]], `kept ${when}`);
    assert.equal(f.player.getInventory().getAmount(SWORD), 0, `not carried ${when}`);
    assert.equal(swordsLying(f).length, 0, `not on the ground ${when}`);
  };
  /** The chest fills the pack again, so the sword lies beside the player, or in the prison's own copy waits for room. */
  const chestGivesItBack = async (f) => {
    await chest(f);
    assert.equal(f.player.getAttribute(gear), null);
    for (const id of FILLER.slice(0, 2)) f.player.getInventory().deleteNumber(id, 1);
    h.ticks(f, 2);
    const lying = swordsLying(f);
    assert.equal(lying.length + f.player.getInventory().getAmount(SWORD), 1);
    for (const g of lying) assert.ok(g.getPosition().getDistance(f.player.getLocation()) <= 1);
  };

  test(`${cell}: items in Guide prices that a full pack has no room for don't fall, and come back after the chest`, async (t) => {
    await chestGivesItBack(await lockedUp(t));
  });

  test(`${cell}: what a full pack had no room for stays with the rest through a login, until the chest`, async (t) => {
    const f = relog(t, await lockedUp(t));
    h.ticks(f, 4);
    stillKept(f, "after a login");
    await chestGivesItBack(f);
  });

  test(`${cell}: what a full pack had no room for is not lost or left in a grave by a death there`, async (t) => {
    const f = await lockedUp(t);
    f.animations.length = 0; // the capture plays the fall too
    f.player.setHitpoints(0);
    h.ticks(f, 20);
    assert.equal(f.animations.filter(({ id }) => id === 836).length, 1, "died");
    f.player.needsPlacement = false;
    stillKept(f, "after a death");
    assert.ok(!f.player.getAttribute("gravestones:grave"), "no grave");
    await chestGivesItBack(f);
  });

  test(`${cell}: an Ultimate Ironman's chest gives everything back too`, async (t) => {
    const f = await lockedUp(t);
    emit("ironman:set-mode", { player: f.player, mode: "ultimate" });
    await chestGivesItBack(f);
  });
}

test("Desert Treasure II's last cell: items in Guide prices as the door is clicked come back from its chest", async (t) => {
  const f = atVaultDoor(t);
  await guidePrices(f);
  await f.connection.dispatch([vaultDoor]);
  h.ticks(f, 3);
  assert.equal(heldFast(f), true, "the knockout has begun");
  h.ticks(f, 24);
  assert.equal(lastCell(f), true);
  swordHeld(f, "desert-treasure-ii:final-cell-gear");
  await lastCellChest(f);
  swordBack(f);
});

for (const delay of [3, 7]) {
  test(`Desert Treasure II's last cell: a click on Guide prices ${delay} ticks after the one on the door, in the knockout, opens and takes nothing`, async (t) => {
    // Live runs the knockout as one scene, with no box to continue, until the player wakes (rsprox 226/1703 ticks 16335-16351).
    const f = atVaultDoor(t);
    await f.connection.dispatch([vaultDoor]);
    h.ticks(f, delay);
    assert.equal(heldFast(f), true);
    await clickGuidePrices(f);
    assert.notEqual(f.player.getInterfaceId(), PRICE_CHECKER);
    assert.equal(f.player.getInventory().getAmount(SWORD), 1, "still carried");
    h.ticks(f, 24);
    swordHeld(f, "desert-treasure-ii:final-cell-gear");
    await lastCellChest(f);
    swordBack(f);
  });
}

test("Death on the Isle's villa: items in Guide prices as the Head Butler takes everything come back on leaving", async (t) => {
  const f = actor(t, [1425, 2919, 0]), player = f.player, held = "death-on-the-isle:held-gear";
  player.getInventory().adds(SWORD, 1);
  setStage(f, "death_on_the_isle", 14);
  player.setAttribute("death-on-the-isle:stage-version", 1);
  player.setAttribute("account:onboarded", true);
  h.PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
  h.ticks(f, 3);
  const outside = h.spawn(f, 14086, [1426, 2919, 0]);
  await guidePrices(f);
  // An ordinary NPC click closes the window and returns its contents before the choice.
  await h.talk(f, outside);
  assert.notEqual(player.getInterfaceId(), PRICE_CHECKER);
  assert.equal(player.getInventory().getAmount(SWORD), 1);
  assert.equal(player.getAttribute(held) ?? null, null);
  assert.equal(h.shown(f)?.text, "Ah, welcome back. Are you ready to enter?");
  await h.continueLine(f);
  await h.choose(f, "I am.");
  await h.converse(f, async () => {});
  h.ticks(f, 6);
  assert.equal(player.getLocation().getX(), 1434);
  swordHeld(f, held);
  assert.equal(player.__priceCheckerContainer.getAmount(SWORD), 0);
  assert.equal(player.getAttribute(held).inventory.find(([id]) => id === SWORD)[1], 1);
  player.moveTo(new h.core.Location(1427, 2920, 0));
  h.ticks(f, 2);
  await h.talk(f, h.spawn(f, 14086, [1427, 2919, 0]));
  await h.converse(f, async () => {}, ["Yes."]);
  h.ticks(f, 8);
  assert.equal(player.getLocation().getX(), 1426);
  assert.equal(player.getAttribute(held), null);
  assert.equal(player.getInventory().getAmount(SWORD), 1);
  swordBack(f);
});

// No public recording opens Guide prices here. A replacement window keeps its contents until closed.
test("Death on the Isle's villa: Guide prices keeps the sword until closed, then the butler holds it once", async t => {
  const f = actor(t, [1425, 2919, 0]), player = f.player, held = "death-on-the-isle:held-gear";
  player.getInventory().adds(SWORD, 1);
  setStage(f, "death_on_the_isle", 14);
  player.setAttribute("death-on-the-isle:stage-version", 1);
  player.setAttribute("account:onboarded", true);
  h.PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
  h.ticks(f, 3);
  const outside = h.spawn(f, 14086, [1426, 2919, 0]);
  const stillOpen = () => {
    h.ticks(f, 6);
    assert.equal(player.getInterfaceId(), PRICE_CHECKER);
    assert.equal(player.__priceCheckerContainer.getAmount(SWORD), 1);
    assert.equal(player.getInventory().getAmount(SWORD), 0);
    assert.equal(player.getLocation().getX(), 1425);
    assert.equal(player.getAttribute(held) ?? null, null);
  };
  const enter = async () => {
    await h.talk(f, outside);
    assert.equal(h.shown(f)?.text, "Ah, welcome back. Are you ready to enter?");
    await h.continueLine(f);
    await h.choose(f, "I am.");
  };
  await guidePrices(f);
  // Retain the original stale action probe. A new NPC click would itself close the window.
  emit("npc-dialogue:action", { player, npcId: h.core.NpcIdentifiers.HEAD_BUTLER, stepId: "9kVMFj", pages: [{ page: "Death on the Isle" }] });
  stillOpen();
  swordBack(f);
  await enter();
  assert.ok(player.getMovementQueue().isMovementBlocked());
  // The fade holds worn-tab clicks. Open the real container during the delay.
  player.__priceCheckerContainer.open().depositAll();
  stillOpen();
  swordBack(f);
  await enter();
  h.ticks(f, 6);
  assert.equal(player.getLocation().getX(), 1434);
  swordHeld(f, held);
  assert.equal(player.__priceCheckerContainer.getAmount(SWORD), 0);
  assert.equal(player.getAttribute(held).inventory.find(([id]) => id === SWORD)[1], 1);
  player.moveTo(new h.core.Location(1427, 2920, 0));
  h.ticks(f, 2);
  await h.talk(f, h.spawn(f, 14086, [1427, 2919, 0]));
  await h.converse(f, async () => {}, ["Yes."]);
  h.ticks(f, 8);
  assert.equal(player.getLocation().getX(), 1426);
  assert.equal(player.getAttribute(held), null);
  assert.equal(player.getInventory().getAmount(SWORD), 1);
  swordBack(f);
});
