// Run after `npx tsc --build`: node --test tests/activity-leftovers.test.cjs
//
// Items an activity lends stay with the activity: the Werewolf course's stick, the Gnome Restaurant's delivery box and
// the axe on Trouble Brewing's tool table. Real plugins, cache, Player, teleports and equipping.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STICK = 4179;
const STICK_LINE = "The werewolf trainer removes your stick as you leave.";
const COURSE_END = [3528, 9873, 0];

before(() => h.setup([[3528, 9873], [3222, 3218], [3812, 2954], [3812, 3027]]));
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const weapon = (f) => f.player.getEquipment().getItems()[h.core.Equipment.WEAPON_SLOT].getId();

for (const [name, target] of [["out of the course", [3222, 3218, 0]], ["elsewhere on the course", [3528, 9909, 0]]]) {
  test(`Werewolf course: a teleport ${name} takes the stick`, (t) => {
    const f = h.actor(t, { at: COURSE_END, items: [STICK, 1319], done: [] });
    const { TeleportHandler, TeleportType, Location } = h.core;
    TeleportHandler.teleport(f.player, new Location(...target), TeleportType.NORMAL, false, () => f.player.sendMessage("Arrived."));
    h.tick(f);
    assert.equal(amount(f, STICK), 1, "still carried as the teleport starts");
    for (let i = 0; i < 10 && at(f).join() !== target.join(); i++) h.tick(f);
    assert.deepEqual(at(f), target);
    assert.equal(amount(f, STICK), 0);
    assert.equal(amount(f, 1319), 1);
    const lines = f.messages.filter(({ text }) => text === STICK_LINE || text === "Arrived.");
    assert.deepEqual(lines.map(({ text }) => text), [STICK_LINE, "Arrived."]);
    assert.equal(lines[0].tick, lines[1].tick);
  });
}

test("Werewolf course: no stick, no line on a teleport", (t) => {
  const f = h.actor(t, { at: COURSE_END, done: [] });
  h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false);
  h.ticks(f, 10);
  assert.deepEqual(at(f), [3222, 3218, 0]);
  assert.ok(!f.messages.some(({ text }) => text === STICK_LINE));
});

test("Werewolf course: a login has no stick", (t) => {
  const f = h.actor(t, { at: COURSE_END, items: [STICK], done: [] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(amount(f, STICK), 0);
});

test("Gnome Restaurant: a box with no delivery disappears when checked", (t) => {
  const BOX = h.core.ItemIdentifiers.ALUFT_ALOFT_BOX;
  const f = h.actor(t, { at: [3222, 3218, 0], items: [BOX], done: [] });
  require("../plugins/minigames/gnomerestaurant/Orders.GnomeRestaurant")._test.checkBox({ player: f.player });
  assert.equal(amount(f, BOX), 0);
  assert.equal(f.messages.at(-1).text, "You are not currently playing the game, so you don't need this box!");
});

const AXE = 1351;
function brewing(t, wielded) {
  const f = h.actor(t, { at: [3812, 3020, 0], done: [] });
  h.tick(f);
  if (wielded) f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(wielded, 1));
  const game = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing").startNew({ red: [], blue: [f.player] });
  h.ticks(f, 2);
  const { takeTool } = require("../plugins/minigames/troublebrewing/Stations.TroubleBrewing");
  takeTool({ player: f.player, location: new h.core.Location(3816, 2954, 0) });
  return { f, game };
}
function wield(f) {
  const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
  const { Inventory } = require("../dist/game/model/container/impl/Inventory");
  EquipPacketListener.equip(f.player, AXE, f.player.getInventory().getSlotForItemId(AXE), Inventory.INTERFACE_ID);
  assert.equal(weapon(f), AXE);
}

test("Trouble Brewing: the table's axe stays behind when it is wielded", (t) => {
  const { f, game } = brewing(t);
  wield(f);
  game.finish();
  assert.equal(weapon(f), -1);
  assert.equal(amount(f, AXE), 0);
});

test("Trouble Brewing: a bronze axe the player came in with stays theirs", (t) => {
  const { f, game } = brewing(t, AXE);
  game.finish();
  assert.equal(weapon(f), AXE);
  assert.equal(amount(f, AXE), 0, "the table's");
});

test("Trouble Brewing: the player's own weapon stays when the table's axe replaced it", (t) => {
  const RUNE_AXE = 1359;
  const { f, game } = brewing(t, RUNE_AXE);
  wield(f);
  game.finish();
  assert.equal(weapon(f), -1);
  assert.equal(amount(f, RUNE_AXE), 1);
});

// The own bronze axe: exactly one at the end wherever it is by then, and never one handed out for it.
const takeOff = (f) => {
  const slot = h.core.Equipment.WEAPON_SLOT;
  f.player.getEquipment().setItem(slot, new h.core.Item(-1, 0));
  f.player.getInventory().adds(AXE, 1);
};
const axes = (f) => amount(f, AXE) + (weapon(f) === AXE ? 1 : 0);
const widget = (group, child) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 });

test("Trouble Brewing: an own axe taken off during the round is one axe afterwards, in the pack", (t) => {
  const { f, game } = brewing(t, AXE);
  takeOff(f);
  assert.equal(amount(f, AXE), 2, "their own and the table's");
  game.finish();
  assert.equal(axes(f), 1);
});

test("Trouble Brewing: the same on leaving the round and on a logout", (t) => {
  for (const leave of [(f, game) => game.left(f.player), (f, game) => h.PM.emitCustomEvent("price-checker:logout", { player: f.player })]) {
    const { f, game } = brewing(t, AXE);
    takeOff(f);
    leave(f, game);
    assert.equal(axes(f), 1);
  }
});

test("Trouble Brewing: an own axe in Guide prices when the round ends is one axe", async (t) => {
  const { f, game } = brewing(t, AXE);
  takeOff(f);
  f.player.needsPlacement = false;
  for (const button of [widget(387, 3), widget(464, 10)]) {
    await f.connection.dispatch([button]);
    f.connection.processTurnPackets();
  }
  assert.equal(f.player.getInterfaceId(), 464);
  assert.equal(amount(f, AXE), 0, "both are in the window");
  game.finish();
  assert.equal(axes(f), 1);
});

test("Trouble Brewing: an own axe that is gone is not replaced by the table's", (t) => {
  const { f, game } = brewing(t, AXE);
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(-1, 0));
  f.player.getInventory().deleteNumber(AXE, amount(f, AXE));
  game.finish();
  assert.equal(axes(f), 0);
});

test("Trouble Brewing: finishing twice keeps the one axe", (t) => {
  const { f, game } = brewing(t, AXE);
  takeOff(f);
  game.left(f.player);
  game.left(f.player);
  require("../plugins/minigames/troublebrewing/Game.TroubleBrewing").clearItems(f.player);
  assert.equal(axes(f), 1);
});

test("Trouble Brewing: an axe carried into the waiting room is theirs too", (t) => {
  const f = h.actor(t, { at: [3812, 3020, 0], done: [] });
  h.tick(f);
  f.player.getInventory().adds(AXE, 1);
  const game = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing").startNew({ red: [], blue: [f.player] });
  h.ticks(f, 2);
  game.finish();
  assert.equal(axes(f), 1);
});

test("Trouble Brewing: an own axe offered in a trade when the round ends is one axe, and the game's items stay behind", (t) => {
  const BUCKET = 1925;
  const mate = h.actor(t, { at: [3812, 3021, 0], done: [] });
  h.tick(mate);
  const { f, game } = brewing(t, AXE);
  takeOff(f);
  mate.player.moveTo(new h.core.Location(3813, 2957, 0));
  h.tick(mate);
  f.player.getTrading().requestTrade(mate.player);
  mate.player.getTrading().requestTrade(f.player);
  const inventory = f.player.getInventory();
  for (const id of [AXE, BUCKET]) {
    f.player.getTrading().handleItem(id, 1, inventory.getSlotForItemId(id), inventory, f.player.getTrading().getContainer());
  }
  assert.equal(amount(f, AXE), 1, "one offered, one left");
  assert.equal(amount(f, BUCKET), 0, "offered");
  game.finish();
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval(); // The player closes whatever is still open.
  assert.equal(axes(f), 1);
  assert.equal(amount(f, BUCKET), 0);
  assert.equal(axes(mate), 0);
});

for (const how of ["the round ends", "the round ends with the partner first", "they die"]) {
  test(`Trouble Brewing: an own item offered from a full pack comes back when ${how}`, (t) => {
    const [SWORD, BODY, BUCKET] = [1319, 1127, 1925];
    const [f, mate] = [h.actor(t, { at: [3812, 3020, 0], done: [] }), h.actor(t, { at: [3813, 3020, 0], done: [] })];
    h.tick(f);
    h.tick(mate);
    const blue = how.endsWith("partner first") ? [mate.player, f.player] : [f.player, mate.player];
    const game = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing").startNew({ red: [], blue });
    h.ticks(f, 2);
    const inventory = f.player.getInventory();
    inventory.adds(SWORD, 1);
    while (inventory.getFreeSlots() > 0) inventory.adds(BUCKET, 1);
    f.player.getTrading().requestTrade(mate.player);
    mate.player.getTrading().requestTrade(f.player);
    f.player.getTrading().handleItem(SWORD, 1, inventory.getSlotForItemId(SWORD), inventory, f.player.getTrading().getContainer());
    inventory.adds(BODY, 1); // Armour taken off fills the slot.
    assert.equal(amount(f, SWORD), 0, "offered");
    assert.equal(inventory.getFreeSlots(), 0);
    if (how === "they die") f.player.setHitpoints(0);
    else game.finish();
    assert.equal(amount(f, SWORD), 1);
    assert.equal(amount(f, BODY), 1);
    assert.equal(amount(f, BUCKET), 0);
  });
}

test("Trouble Brewing: a death during the round leaves the game's items out of the grave", (t) => {
  const { f } = brewing(t, AXE);
  takeOff(f);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 15);
  const grave = f.player.getAttribute("gravestones:grave")?.items ?? [];
  assert.deepEqual(grave.map(({ id }) => id).filter((id) => id !== AXE), []);
  assert.equal(axes(f) + grave.filter(({ id }) => id === AXE).length, 1);
});
