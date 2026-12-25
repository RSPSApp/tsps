// From server/: node --test tests/rfd-pirate-pete-swimming.test.cjs (after yarn build).
// Recipe for Disaster, Freeing Pirate Pete: swimming off Port Khazard (#8306), against the user's recording
// RFD-PiratePete (rev 243.1). Real plugins, client packets and World ticks; the tabs are read from what was sent.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager: PM } = require(path.resolve(__dirname, "../dist/plugins/PluginManager"));
const { ClientConnection } = require(path.resolve(__dirname, "../dist/net/NetworkBuilder"));

const SWIM = [3418, 3415, 3415, 3415, 3415, 3415, -1];
const TOPLEVEL = 161;
const TAB = { combat: 76, stats: 77, journal: 78, inventory: 79, worn: 80, prayer: 81, magic: 82, settings: 87, emotes: 88 };
const SWIM_CLOSED = ["emotes", "inventory", "magic", "prayer", "worn"];
const KICK_OFF_CLOSED = ["combat", ...SWIM_CLOSED, "stats"].sort();
const CLIMB = 3421;
const PEN_DOOR = { type: "object_option", id: 12468, x: 2975, y: 9514, clickType: 1 };
const ANCHOR = { type: "object_option", id: 12475, x: 2963, y: 9477, clickType: 1 };
const ROCKS = "recipe-for-disaster:pirate-rocks";
const FLOOR = "recipe-for-disaster:pirate-on-floor";

/** A diver at `at`, with the tabs the client shows, the tab brought forward and the animations played, by tick. */
async function diver(t, at, setup = {}) {
  const s = await scenario(t, { at, quests: { "Recipe for Disaster": 4 }, ...setup });
  const { player } = s;
  const { ItemIdentifiers, Equipment, Item } = s.core;
  player.getEquipment().setItem(Equipment.HEAD_SLOT, new Item(ItemIdentifiers.FISHBOWL_HELMET, 1));
  player.getEquipment().setItem(Equipment.CAPE_SLOT, new Item(ItemIdentifiers.DIVING_APPARATUS, 1));
  player.setAttribute("recipe-for-disaster:pirate-state", 2 | 8 | 32);
  player.setAttribute("recipe-for-disaster:pirate-stage", 90);
  player.setRunning(true);
  const d = { ...s, tick: 0, closed: new Set(), front: null, anims: [], steps: [], messages: [] };
  const sender = player.getPacketSender();
  const wrap = (object, name, before) => {
    const original = object[name];
    object[name] = function (...args) { before(...args); return original.apply(this, args); };
  };
  const names = new Map(Object.entries(TAB).map(([name, slot]) => [slot, name]));
  wrap(sender, "closeSubInterface", (uid) => { if (uid >> 16 === TOPLEVEL && names.has(uid & 0xffff)) d.closed.add(names.get(uid & 0xffff)); });
  wrap(sender, "sendTab", (tab) => { d.front = tab; });
  wrap(sender, "sendTabInterface", (slot) => { d.closed.delete(slot === 0 ? "combat" : slot === 5 ? "prayer" : slot === 6 ? "magic" : names.get(slot)); });
  // The combat tab closes its old mount inside sendTabInterface, before the new one.
  wrap(sender, "sendSubInterface", (uid) => { if (uid >> 16 === TOPLEVEL) d.closed.delete(names.get(uid & 0xffff)); });
  wrap(player, "performAnimation", (animation) => d.anims.push([d.tick, animation.getId()]));
  wrap(player, "sendMessage", (text) => d.messages.push(text));
  const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  connection.player = player;
  // As a real connection registers itself: without the second answer a scenario player's turns are thinned like an idle bot's.
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets(), () => true, () => connection.lastQueuedWorldClick());
  d.send = async (...packets) => { await connection.dispatch(packets); };
  d.step = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      d.tick++;
      const from = player.getLocation().clone();
      await s.ticks(1);
      const to = player.getLocation();
      if (!from.equals(to)) d.steps.push([d.tick, Math.max(Math.abs(to.getX() - from.getX()), Math.abs(to.getY() - from.getY()))]);
    }
  };
  /** The state a player sees: stance, whether they can run, the closed tabs. */
  d.state = () => ({
    swimming: JSON.stringify(player.getRenderAnimations()) === JSON.stringify(SWIM), walkOnly: player.isWalkOnly(), closed: [...d.closed].sort(),
  });
  return d;
}

const LAND = { swimming: false, walkOnly: false, closed: [] };
const swimming = (closed) => ({ swimming: true, walkOnly: true, closed: [...closed].sort() });

/** Murphy's "Ok, let's be off then." continued. */
function dive(d) {
  PM.emitCustomEvent("npc-dialogue:action", { player: d.player, npcId: d.core.NpcIdentifiers.MURPHY, stepId: "azBBMr",
    pages: [{ page: "Recipe for Disaster/Freeing Pirate Pete" }] });
}

async function walkNorth(d) {
  const at = d.player.getLocation();
  d.steps.length = 0;
  await d.send({ type: "move", worldX: at.getX(), worldY: at.getY() + 4, modifierFlags: 0, run: false });
  await d.step(5);
  return d.steps.map(([, tiles]) => tiles);
}

test("the dive ends swimming: the stance, walking only, and no inventory, worn, prayer, magic or emotes tab (ticks 556-588)", async (t) => {
  const d = await diver(t, [2668, 3161, 0], { equipment: ["Rune scimitar"], skills: { attack: 40 } });
  dive(d);
  await d.step(31);
  assert.equal(d.state().swimming, false, "not before the player is shown in the sea");
  await d.step(3);
  assert.deepEqual(d.state(), swimming(SWIM_CLOSED), "the combat tab stays at the dive");
  assert.equal(d.front, 9);
  assert.equal(d.player.getInventory().getAmount(d.core.ItemIdentifiers.RUNE_SCIMITAR), 1);
  assert.deepEqual(await walkNorth(d), [1, 1, 1, 1], "the run orb is on and every step is a walk");
  assert.equal(d.player.isRunningReturn(), true, "the run setting itself is left alone");
});

test("the pen: standing and running from the landing, the tabs four ticks later, swimming a tick after the kick-off", async (t) => {
  const d = await diver(t, [2975, 9514, 1]);
  PM.emitCustomEvent("gameframe:ready", { player: d.player });
  assert.deepEqual(d.state(), swimming(KICK_OFF_CLOSED), "logged in swimming");
  d.player.setAttribute(ROCKS, 5);
  await d.send(PEN_DOOR);
  const landed = [];
  for (let i = 0; i < 14; i++) { await d.step(); landed.push(d.state()); }
  const land = d.anims.find(([, id]) => id === 3416)[0];
  assert.deepEqual(landed[land - 1], { ...LAND, closed: [...KICK_OFF_CLOSED].sort() }, "tick 1174");
  assert.equal(landed[land + 2].closed.length, 7, "tick 1177");
  assert.deepEqual(landed[land + 3], LAND, "tick 1178");
  assert.equal(d.front, 3);
  assert.deepEqual(await walkNorth(d), [2, 2], "the sea bed lets the player run");

  d.player.moveTo(new d.core.Location(2975, 9515, 1));
  await d.step(2);
  await d.send(PEN_DOOR);
  const left = [], start = d.tick;
  for (let i = 0; i < 8; i++) { await d.step(); left.push(d.state()); }
  const kick = d.anims.find(([, id]) => id === 3417)[0] - start;
  assert.deepEqual(left[kick - 1], LAND, "tick 1300: the kick-off itself");
  assert.deepEqual(left[kick], swimming(KICK_OFF_CLOSED), "tick 1301");
  assert.equal(d.front, 9);
});

const CAVE_IN = { type: "object_option", id: 12461, x: 2950, y: 9516, clickType: 1 };
const CAVE_OUT = { type: "object_option", id: 12462, x: 2950, y: 9519, clickType: 1 };

/** Clicks a far run every tick from a door on: the ticks from the door to the release, and the tiles of each step. */
async function throughDoor(d, door, [x, y]) {
  const queue = d.player.getMovementQueue();
  await d.send(door);
  while (!queue.isMovementBlocked()) { await d.step(); assert.ok(d.tick < 200, "the door opened"); }
  const opened = d.tick;
  d.steps.length = 0;
  let released = null;
  for (let i = 0; i < 12; i++) {
    await d.send({ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: true });
    await d.step();
    if (released === null && !queue.isMovementBlocked()) released = d.tick - opened;
  }
  assert.ok(d.steps.length > 2 && d.steps.every(([tick]) => tick - opened >= released), "no step under the hold");
  return { released, tiles: [...new Set(d.steps.map(([, tiles]) => tiles))] };
}

test("the sea bed's doors hold the player as live's do, and nobody runs into the sea", async (t) => {
  const d = await diver(t, [2975, 9514, 1]);
  PM.emitCustomEvent("gameframe:ready", { player: d.player });
  d.player.setAttribute(ROCKS, 5);
  const penIn = await throughDoor(d, PEN_DOOR, [2975, 9522]);
  assert.equal(penIn.released, 6, "ticks 1172-1178");
  assert.ok(penIn.tiles.includes(2), "running on the sea bed");
  d.player.moveTo(new d.core.Location(2975, 9515, 1));
  await d.step(2);
  assert.deepEqual(await throughDoor(d, PEN_DOOR, [2968, 9505]), { released: 5, tiles: [1] }, "ticks 1298-1303");
  d.player.moveTo(new d.core.Location(2950, 9515, 1));
  await d.step(2);
  assert.equal((await throughDoor(d, CAVE_IN, [2950, 9526])).released, 5, "ticks 916-921");
  d.player.moveTo(new d.core.Location(2950, 9520, 1));
  await d.step(2);
  assert.deepEqual(await throughDoor(d, CAVE_OUT, [2951, 9505]), { released: 6, tiles: [1] }, "ticks 1045-1051");
});

test("a second click on the door while it holds the player does nothing", async (t) => {
  const d = await diver(t, [2975, 9514, 1]);
  d.player.setAttribute(ROCKS, 5);
  await d.send(PEN_DOOR);
  await d.step(12);
  for (const wait of [0, 1, 2, 3]) {
    await d.send(PEN_DOOR);
    while (d.player.getLocation().getY() >= 9515) await d.step();
    await d.step(wait);
    await d.send(PEN_DOOR);
    await d.step(12);
    assert.equal(d.player.getLocation().getY(), 9514, `wait ${wait}`);
    assert.deepEqual(d.state(), swimming(KICK_OFF_CLOSED), `wait ${wait}`);
    await d.send(PEN_DOOR);
    await d.step(14);
    assert.deepEqual([d.player.getLocation().getY(), d.state()], [9515, LAND], `wait ${wait}: in again afterwards`);
  }
});

test("nothing is wielded from the pen door until the next landing, whichever tick it is clicked on", async (t) => {
  for (let at = 0; at <= 7; at++) {
    const d = await diver(t, [2975, 9515, 1], { equipment: ["Rune scimitar"], inventory: ["Rune kiteshield"], skills: { attack: 40, defence: 40 } });
    const { Equipment, ItemIdentifiers } = d.core;
    const { RUNE_SCIMITAR, RUNE_KITESHIELD } = ItemIdentifiers;
    const worn = (slot) => d.player.getEquipment().getItems()[slot].getId();
    const wield = async (id) => {
      const slot = d.player.getInventory().getSlotForItemId(id);
      if (slot >= 0) await d.send({ type: "inventory_action", slot, itemId: id, widgetId: 3214, option: "Wield" });
    };
    d.player.setAttribute(FLOOR, true);
    await wield(RUNE_KITESHIELD);
    await d.step();
    assert.equal(worn(Equipment.SHIELD_SLOT), RUNE_KITESHIELD, "control: the sea bed lets the player wield");
    await d.send(PEN_DOOR);
    while (d.player.getLocation().getY() >= 9515) await d.step();
    await d.step(at);
    await wield(RUNE_SCIMITAR);
    await wield(RUNE_KITESHIELD);
    await d.step(8);
    assert.deepEqual([worn(Equipment.WEAPON_SLOT), worn(Equipment.SHIELD_SLOT)], [-1, -1], `clicked at +${at}`);
    assert.equal(d.player.getInventory().getAmount(RUNE_SCIMITAR), 1);
    assert.equal(d.player.getInventory().getAmount(RUNE_KITESHIELD), 1);
    assert.deepEqual(d.state(), swimming(KICK_OFF_CLOSED), `clicked at +${at}`);
    d.player.setAttribute(ROCKS, 5);
    await d.send(PEN_DOOR);
    await d.step(14);
    await wield(RUNE_SCIMITAR);
    await d.step(2);
    assert.equal(worn(Equipment.WEAPON_SLOT), RUNE_SCIMITAR, "wielded again on the sea bed");
  }
});

const removeWorn = (slot) => ({ type: "widget_action", widgetId: (387 << 16) | slot, groupId: 387, childId: slot, buttonNum: 1 });

/** Fills the pack with sharks up to `free` empty slots. */
function fillPack(d, free) {
  const inventory = d.player.getInventory();
  inventory.addItem(new d.core.Item(d.core.ItemIdentifiers.SHARK, inventory.getFreeSlots() - free));
  assert.equal(inventory.getFreeSlots(), free);
}
function hands(d) {
  const { Equipment, ItemIdentifiers } = d.core;
  const worn = [Equipment.WEAPON_SLOT, Equipment.SHIELD_SLOT].map((slot) => d.player.getEquipment().getItems()[slot].getId() > 0);
  const total = [[ItemIdentifiers.RUNE_SCIMITAR, Equipment.WEAPON_SLOT], [ItemIdentifiers.RUNE_KITESHIELD, Equipment.SHIELD_SLOT]]
    .map(([id, slot]) => d.player.getInventory().getAmount(id) + (d.player.getEquipment().getItems()[slot].getId() === id ? 1 : 0));
  assert.deepEqual(total, [1, 1], "neither hand's item is lost or doubled");
  return worn;
}
const NO_SPACE = "You don't have enough free space to do that.";

for (const [name, at, door, outside] of [["pen", [2975, 9515, 1], PEN_DOOR, 9514], ["cave", [2950, 9520, 1], CAVE_OUT, 9515]]) {
  test(`out of the ${name} with zero, one and two free slots: both hands go to the pack or the player stays`, async (t) => {
    for (const free of [0, 1, 2]) {
      const d = await diver(t, at, { equipment: ["Rune scimitar", "Rune kiteshield"], skills: { attack: 40, defence: 40 } });
      d.player.setAttribute(FLOOR, true);
      fillPack(d, free);
      await d.send(door);
      await d.step(14);
      const leaves = free === 2;
      assert.equal(d.player.getLocation().getY(), leaves ? outside : at[1], `${free} free`);
      assert.deepEqual(hands(d), leaves ? [false, false] : [true, true], `${free} free`);
      assert.deepEqual(d.state(), leaves ? swimming(KICK_OFF_CLOSED) : LAND, `${free} free`);
      assert.equal(d.player.getAttribute(FLOOR), !leaves);
      assert.equal(d.messages.filter((text) => text === NO_SPACE).length, leaves ? 0 : 1);
      assert.equal(d.player.getMovementQueue().isMovementBlocked(), false);
    }
  });

  test(`a pack that fills up after the ${name}'s door puts the player back on the sea bed`, async (t) => {
    const d = await diver(t, at, { equipment: ["Rune scimitar", "Rune kiteshield"], skills: { attack: 40, defence: 40 } });
    d.player.setAttribute(FLOOR, true);
    await d.send(door);
    while (!d.player.getMovementQueue().isMovementBlocked() && d.tick < 40) await d.step();
    assert.equal(d.player.getLocation().getY(), outside);
    fillPack(d, 1);
    await d.step(10);
    assert.equal(d.player.getLocation().getY(), at[1]);
    assert.deepEqual(hands(d), [true, true]);
    assert.deepEqual(d.state(), LAND);
    assert.equal(d.player.getAttribute(FLOOR), true);
    assert.equal(d.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(d.anims.some(([, id]) => id === 3417), false, "no kick-off");
  });
}

test("a worn stack joins its match in the pack, and a full one keeps the player on the sea bed", async (t) => {
  const CAP = 2147483647;
  // [knives in the pack, other slots free, leaves]
  for (const [held, free, leaves] of [[CAP, 5, false], [CAP - 1, 5, true], [CAP - 1, 0, true]]) {
    const label = `${held} held, ${free} free`;
    const d = await diver(t, [2975, 9515, 1]);
    const { Equipment, Item, ItemIdentifiers: { BRONZE_KNIFE } } = d.core;
    d.player.setAttribute(FLOOR, true);
    d.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(BRONZE_KNIFE, 1));
    d.player.getInventory().setItem(0, new Item(BRONZE_KNIFE, held));
    fillPack(d, free);
    await d.send(PEN_DOOR);
    await d.step(14);
    assert.equal(d.player.getLocation().getY(), leaves ? 9514 : 9515, label);
    assert.equal(d.player.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), leaves ? -1 : BRONZE_KNIFE, label);
    assert.equal(d.player.getInventory().getAmount(BRONZE_KNIFE), leaves ? held + 1 : held, label);
    assert.deepEqual(d.state(), leaves ? swimming(KICK_OFF_CLOSED) : LAND, label);
    assert.equal(d.messages.filter((text) => text === NO_SPACE).length, leaves ? 0 : 1, label);
  }
});

test("the diving gear stays on under the sea, and comes off ashore", async (t) => {
  const d = await diver(t, [2975, 9515, 1], { equipment: ["Leather boots"] });
  const { Equipment } = d.core;
  const worn = (slot) => d.player.getEquipment().getItems()[slot].getId() > 0;
  // Worn items' own buttons: 387:15 head, 387:16 cape, 387:23 feet.
  const [HELMET, CAPE, BOOTS] = [15, 16, 23];
  d.player.setAttribute(FLOOR, true);
  const pull = async (when) => {
    await d.send(removeWorn(HELMET), removeWorn(CAPE));
    await d.step();
    assert.deepEqual([worn(Equipment.HEAD_SLOT), worn(Equipment.CAPE_SLOT)], [true, true], when);
  };
  await pull("on the sea bed");
  await d.send(removeWorn(BOOTS));
  await d.step();
  assert.equal(worn(Equipment.FEET_SLOT), false, "control: the same button takes the boots off");
  await d.send(PEN_DOOR);
  while (!d.player.getMovementQueue().isMovementBlocked() && d.tick < 40) await d.step();
  for (let i = 0; i < 7; i++) await pull(`${i} ticks after the door`);
  assert.equal(d.state().swimming, true);
  d.player.moveTo(new d.core.Location(2660, 3302, 0));
  await d.step(3);
  await d.send(removeWorn(HELMET), removeWorn(CAPE));
  await d.step(2);
  assert.deepEqual([worn(Equipment.HEAD_SLOT), worn(Equipment.CAPE_SLOT)], [false, false], "ashore");
});

test("the kick-off is three ticks from the cave and two from the pen (ticks 1045-1048, 1298-1300)", async (t) => {
  for (const [at, door, ticks] of [[[2950, 9520, 1], CAVE_OUT, 3], [[2975, 9515, 1], PEN_DOOR, 2]]) {
    const d = await diver(t, at);
    d.player.setAttribute(FLOOR, true);
    await d.send(door);
    while (!d.player.getMovementQueue().isMovementBlocked() && d.tick < 40) await d.step();
    const opened = d.tick;
    await d.step(6);
    assert.equal(d.anims.find(([, id]) => id === 3417)[0] - opened, ticks);
  }
});

for (const [name, leave] of [
  ["a teleport", (d) => d.player.moveTo(new d.core.Location(2660, 3302, 0))],
  ["a death", (d) => { d.player.setHitpoints(0); d.player.appendDeath(); }],
]) {
  test(`${name} while a door holds the player gives the movement back`, async (t) => {
    const d = await diver(t, [2975, 9515, 1]);
    d.player.setAttribute(FLOOR, true);
    await d.send(PEN_DOOR);
    while (d.player.getLocation().getY() >= 9515) await d.step();
    assert.equal(d.player.getMovementQueue().isMovementBlocked(), true);
    leave(d);
    await d.step(15);
    assert.equal(d.player.getLocation().getZ(), 0);
    assert.equal(d.player.getMovementQueue().isMovementBlocked(), false);
    assert.deepEqual(d.state(), LAND);
  });
}

test("the anchor: the climb starts two ticks after the last step, once, and the boat gives every tab back (ticks 1339-1372)", async (t) => {
  const d = await diver(t, [2963, 9484, 1]);
  PM.emitCustomEvent("gameframe:ready", { player: d.player });
  await d.send(ANCHOR);
  while (!d.anims.some(([, id]) => id === CLIMB) && d.tick < 20) await d.step();
  const lastStep = d.steps.at(-1)[0], climb = d.anims.find(([, id]) => id === CLIMB)[0];
  assert.deepEqual(d.steps.map(([, tiles]) => tiles), [1, 1, 1, 1, 1, 1]);
  assert.equal(climb - lastStep, 2, "tick 1339 the last step, 1340 the turn, 1341 the climb");
  await d.send(ANCHOR);
  await d.step(3);
  assert.equal(d.state().swimming, true, "still in the water on the chain");
  await d.step(1);
  assert.deepEqual(d.state(), LAND, "tick 1345: on the boat");
  assert.equal(d.front, 3);
  await d.step(35);
  const at = d.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [2669, 3162, 0]);
  assert.deepEqual(d.state(), LAND);
  assert.equal(d.anims.filter(([, id]) => id === CLIMB).length, 1, "a second click on the chain does nothing");
  assert.equal(d.messages.filter((text) => text === "You return to port.").length, 1);
  assert.equal(d.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual(await walkNorth(d).then((steps) => steps[0]), 2, "running again");
});

test("a dive and the way back leave nothing of the sea behind, and a second dive swims again", async (t) => {
  const d = await diver(t, [2668, 3161, 0]);
  for (let trip = 0; trip < 2; trip++) {
    dive(d);
    await d.step(40);
    assert.deepEqual(d.state(), swimming(SWIM_CLOSED), `trip ${trip}`);
    await d.send(ANCHOR);
    await d.step(45);
    assert.equal(d.player.getLocation().getZ(), 0);
    assert.deepEqual(d.state(), LAND, `trip ${trip}`);
  }
});

for (const [name, move] of [
  ["a teleport", (d) => { d.player.moveTo(new d.core.Location(2660, 3302, 0)); PM.emitCustomEvent("teleport:landed", { player: d.player }); }],
  ["any other move", (d) => d.player.moveTo(new d.core.Location(2660, 3302, 0))],
  ["a death", (d) => { d.player.setHitpoints(0); d.player.appendDeath(); }],
]) {
  test(`${name} out of the sea ends the swimming, with no rocks carried (tick 1590)`, async (t) => {
    const d = await diver(t, [2964, 9490, 1]);
    PM.emitCustomEvent("gameframe:ready", { player: d.player });
    let overlay = true;
    const close = d.player.getPacketSender().closeSubInterface;
    d.player.getPacketSender().closeSubInterface = function (uid) { if (uid === ((TOPLEVEL << 16) | 1)) overlay = false; return close.call(this, uid); };
    move(d);
    await d.step(15);
    assert.equal(d.player.getLocation().getZ(), 0);
    assert.deepEqual(d.state(), LAND);
    assert.equal(overlay, false, "the water overlay goes too");
  });
}

test("moved away in the dark of the dive, the player does not swim ashore", async (t) => {
  const d = await diver(t, [2668, 3161, 0]);
  dive(d);
  await d.step(28);
  d.player.moveTo(new d.core.Location(2660, 3302, 0));
  await d.step(15);
  assert.deepEqual(d.state(), LAND);
  assert.equal(d.player.getMovementQueue().isMovementBlocked(), false);
});

test("a login in the sea swims, on the sea bed stands, and Play's new gameframe keeps it so", async (t) => {
  for (const event of ["player:bootstrap-complete", "gameframe:ready"]) {
    const swimmer = await diver(t, [2975, 9514, 1], { equipment: ["Rune scimitar"], skills: { attack: 40 } });
    PM.emitCustomEvent(event, { player: swimmer.player, username: swimmer.player.getUsername() });
    assert.deepEqual(swimmer.state(), swimming(KICK_OFF_CLOSED), event);
    assert.equal(swimmer.player.getInventory().getAmount(swimmer.core.ItemIdentifiers.RUNE_SCIMITAR), 1, "saved between the door and the kick-off");
    const stander = await diver(t, [2975, 9518, 1]);
    stander.player.setAttribute(FLOOR, true);
    PM.emitCustomEvent(event, { player: stander.player, username: stander.player.getUsername() });
    assert.deepEqual(stander.state(), LAND, event);
    const ashore = await diver(t, [2668, 3161, 0]);
    PM.emitCustomEvent(event, { player: ashore.player, username: ashore.player.getUsername() });
    assert.deepEqual(ashore.state(), LAND, event);
  }
});
