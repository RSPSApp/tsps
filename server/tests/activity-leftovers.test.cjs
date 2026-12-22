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
