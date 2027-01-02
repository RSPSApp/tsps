// From server/: node --test tests/underground-pass-scene-exits-lair.test.cjs (after yarn build).
//
// Underground Pass's timed scenes and obstacles in Iban's lair, left half-way by a real death, a teleport or anything that moves the
// player, clicked through, covered by another feature's window, or logged out of: nothing pulls the player back, hands them
// anything or speaks later, and what the scene held (movement, busy, its box, its fade, the camera, the minimap) is given back.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const scenes = require("./underground-pass-scenes-harness.cjs");
const { STAGE, BIT, ITEM, exits, setup, upass, click, useNow, H, count, state, underway, free, takeThroughExits } = scenes;
const { LOC } = require("../plugins/quests/undergroundpass/Lair.UndergroundPass");
const { LEAVE, CLICKS, WINDOWS } = exits;
const ELEMENTS = [BIT.VENOM, BIT.DOVE, BIT.ASHES, BIT.SHADOW].reduce((mask, bit) => mask | (1 << bit), 0);

setup([[2150, 4546], [2336, 9794], [2162, 4663], [2147, 4583], [2335, 9821], [2158, 4566], [2356, 9800],
  [2138, 4647], [2482, 9607], [2014, 4712], [2327, 9799], [2435, 3315]]);

takeThroughExits({
  "the tunnel down to the dwarves": { box: true, stage: STAGE.LAIR, at: [2150, 4546, 1], start: click(LOC.TUNNEL_DOWN, [2150, 4545]) },
  "a lair bridge crossed": { stage: STAGE.CHEST, at: [2150, 4583, 1], random: 0, start: click(LOC.BRIDGES[1], [2147, 4583]) },
  "the view of the temple": { stage: STAGE.CHEST, at: [2162, 4666, 1], random: 0, start: click(LOC.BRIDGES[0], [2162, 4663]), camera: true },
  "a fall from a lair bridge": { stage: STAGE.CHEST, at: [2150, 4583, 1], random: 0.999, start: click(LOC.BRIDGES[1], [2147, 4583]) },
  "the witch's cat at the door": { box: true, stage: STAGE.NILOOF, at: [2158, 4567, 1], items: [ITEM.CAT], start: click(LOC.WITCH_DOOR, [2158, 4566]) },
  "Iban's tomb lit": { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | (1 << BIT.BREW_TOMB), at: [2357, 9799, 0], items: [ITEM.TINDERBOX], start: click(LOC.TOMBS[0], [2356, 9800]) },
  "the temple's doors in Regicide": { oneAtATime: true, stage: STAGE.COMPLETE, at: [2144, 4647, 1], regicide: 2, start: click(3334, [2143, 4647]) },
});

const DOLL = { box: true, stage: STAGE.TEMPLE, bits: ELEMENTS, at: [2138, 4647, 1], items: [ITEM.DOLL], start: useNow(ITEM.DOLL, LOC.ALTAR, [2136, 4647]) };
for (const [way, leave] of [...Object.entries(LEAVE), ...Object.entries(WINDOWS).map(([name, [open]]) => [name, open])]) {
  test(`the doll in the pit: after ${way} Iban's end still stands, once`, async (t) => {
    for (const ticks of [3, 9]) {
      const f = await underway(t, DOLL, ticks);
      await leave(f);
      H.ticks(f, 30);
      f.player.getPacketSender().sendInterfaceRemoval();
      await H.finishChat(f);
      H.ticks(f, 2);
      assert.equal(upass().getStage(f.player), STAGE.DOLL);
      if (way !== "a death") assert.equal(count(f, ITEM.STAFF), 1);
      assert.equal(count(f, ITEM.DOLL), 0);
      free(f, `${ticks} ticks in`);
    }
  });
}

/** Iban's speech: his line has no Continue, and an item's option or Escape closes it early (docs/dialogue-click-close.md, Held boxes). */
const SPEECH = { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ELEMENTS, at: [2144, 4648, 1], items: [ITEM.DOLL], worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM],
  start: click(3333, [2143, 4648]) };
const WAYS = { ...LEAVE, ...CLICKS, ...Object.fromEntries(Object.entries(WINDOWS).map(([name, [open]]) => [name, open])), "another box": exits.otherBox };
for (const [way, act] of Object.entries(WAYS)) test(`Iban's speech: ${way} leaves nobody held, and nothing of another's closed`, async (t) => {
  for (const ticks of [2, 12]) {
    const f = await underway(t, SPEECH, ticks);
    assert.equal(upass().getStage(f.player), STAGE.TEMPLE);
    const had = state(f);
    await act(f);
    H.ticks(f, 6);
    if (WINDOWS[way]) assert.ok(WINDOWS[way][1](f), `${ticks} ticks in: it is still up`);
    if (way === "another box") assert.ok(exits.otherUp(f), `${ticks} ticks in: it is still up`);
    if (way in CLICKS || WINDOWS[way]) assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "the speech goes on");
    // Observe the speech's release before the first bolt moves the player. Relocation closes a make menu.
    for (let i = 0; i < 22 && f.player.getMovementQueue().isMovementBlocked(); i++) H.tick(f);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "the speech has finished");
    if (WINDOWS[way]) assert.ok(WINDOWS[way][1](f), `${ticks} ticks in: the speech's end leaves it up`);
    if (way !== "a death") assert.equal(state(f), had);
    f.player.getPacketSender().sendInterfaceRemoval();
    H.tick(f);
    free(f, `${ticks} ticks in`);
  }
});

/** A search that finds something a tick on: what is carried, where, what comes of it. */
const PLAYED_UNDER = {
  "All Settings": (f) => exits.send(f, { type: "widget_action", widgetId: (116 << 16) | 32, groupId: 116, childId: 32, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }),
  "a panel": (f) => exits.openPanel(f),
};
const FINDS = {
  "the witch's chest": { stage: STAGE.NILOOF, bits: 1 << BIT.GAVECAT, at: [2157, 4565, 1], packet: { type: "object_option", id: LOC.WITCH_CHEST, x: 2157, y: 4564, clickType: 1 } },
  "the brew barrel": { stage: STAGE.CHEST, at: [2326, 9799, 0], items: [ITEM.BUCKET], packet: { type: "object_option", id: LOC.BREW_BARREL, x: 2327, y: 9799, clickType: 1 } },
};
for (const [name, find] of Object.entries(FINDS)) test(`${name}: a player taken out of it, or with a window over it, is handed nothing, and the window stays`, async (t) => {
  let stopped = 0;
  for (const [way, act] of Object.entries({ ...LEAVE, ...WINDOWS, "another box": exits.otherBox })) for (const wait of [0, 1, 2]) {
    if (way === "a forced move") continue; // the search is not a scene that holds the player
    const f = H.actor(t, { at: find.at, items: find.items ?? [] });
    upass().setStage(f.player, find.stage);
    f.player.setAttribute("quest.underground_pass.ibanmulti", find.bits ?? 0);
    await exits.send(f, find.packet);
    H.ticks(f, wait);
    const had = state(f), given = H.shown(f) !== null;
    await (Array.isArray(act) ? act[0](f) : act(f));
    H.ticks(f, 3);
    if (wait > 0 && !given) {
      stopped++;
      if (way !== "a death") assert.equal(state(f), had, `${way}, ${wait} ticks after the click`);
    }
    if (WINDOWS[way] && wait > 0) assert.ok(WINDOWS[way][1](f), `${way}, ${wait} ticks after the click: still up`);
    if (way === "another box" && wait > 0) assert.ok(exits.otherUp(f), `${wait} ticks after the click: still up`);
  }
  assert.ok(stopped > 0, "one of them was between the click and the find");
});

for (const [name, find] of Object.entries(FINDS)) test(`${name}: All Settings, or a panel its player goes on playing under, does not end the search`, async (t) => {
  for (const [way, open] of Object.entries(PLAYED_UNDER)) {
    const f = H.actor(t, { at: find.at, items: find.items ?? [] });
    upass().setStage(f.player, find.stage);
    f.player.setAttribute("quest.underground_pass.ibanmulti", find.bits ?? 0);
    const had = state(f);
    await exits.send(f, find.packet);
    await open(f);
    H.ticks(f, 3);
    assert.notEqual(state(f), had, way);
  }
});

test("a replacement owns movement, busy and the minimap after the doll is thrown", async (t) => {
  const f = await underway(t, DOLL, 9);
  const sender = f.player.getPacketSender(), queue = f.player.getMovementQueue();
  const busy = 12393, minimap = 6719;
  assert.equal(f.varbits.get(minimap), 2);
  queue.setBlockMovement(true);
  sender.sendVarbit(busy, 1);
  sender.sendVarbit(minimap, 2);
  const writes = [sender.getBusyWrites(), sender.getMinimapStateWrites()];
  H.ticks(f, 12);
  assert.deepEqual([sender.getBusyWrites(), sender.getMinimapStateWrites()], writes);
  assert.ok(queue.isMovementBlocked());
  assert.equal(count(f, ITEM.STAFF), 1);
});

test("the dwarves' tunnel releases busy for every teleport without its own busy write", async (t) => {
  const { TeleportHandler, TeleportType, Location } = scenes.core;
  for (const type of ["ANCIENT", "LUNAR", "ARCEUUS", "LEVER", "LADDER_UP", "PURO_PURO"]) {
    const f = await underway(t, { stage: STAGE.LAIR, at: [2150, 4546, 1], start: click(LOC.TUNNEL_DOWN, [2150, 4545]) }, 1);
    assert.ok(f.player.getMovementQueue().isMovementBlocked(), type);
    TeleportHandler.teleport(f.player, new Location(...exits.LUMBRIDGE), TeleportType[type], false);
    H.ticks(f, 15);
    assert.deepEqual(scenes.xyz(f), exits.LUMBRIDGE, type);
    free(f, type);
  }
});

test("a movement-only obstacle keeps its hold when the tunnel releases busy", async (t) => {
  const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  const f = await underway(t, { stage: STAGE.LAIR, at: [2150, 4546, 1], start: click(LOC.TUNNEL_DOWN, [2150, 4545]) }, 1);
  runner.run({ player: f.player }, [{ wait: 10 }], { busyVarbit: false });
  H.ticks(f, 4);
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
  assert.equal(f.varbits.get(12393), 0);
  assert.deepEqual(scenes.xyz(f), [2150, 4546, 1]);
  H.ticks(f, 10);
  free(f, "obstacle finished");
});

test("a stopped forced move interrupts the dwarves' tunnel", async (t) => {
  const f = await underway(t, { stage: STAGE.LAIR, at: [2150, 4546, 1], start: click(LOC.TUNNEL_DOWN, [2150, 4545]) }, 1);
  LEAVE["a forced move"](f).stop();
  assert.equal(f.player.getForceMovement(), null);
  H.ticks(f, 15);
  assert.deepEqual(scenes.xyz(f), [2150, 4546, 1]);
  free(f, "stopped forced move");
});

for (const cancel of [false, true]) {
  test(`doll camera preserves a newer view on ${cancel ? "cancellation" : "completion"}`, async (t) => {
    for (const replace of [true, false]) {
      const f = await underway(t, DOLL, 9);
      if (cancel) f.player.getMovementQueue().setBlockMovement(true);
      if (replace) f.player.getPacketSender().sendCameraMoveTo(2161, 4648, 900).sendCameraLookAt(2139, 4648, 700);
      H.ticks(f, 12);
      assert.equal(f.camera, replace ? 0 : 1);
      assert.equal(count(f, ITEM.STAFF), 1);
    }
  });
}

test("doll camera stays untouched before the shake or with shake disabled", async (t) => {
  for (const disabled of [false, true]) {
    const f = await underway(t, DOLL, 1);
    if (disabled) f.player.getPacketSender().sendVarbit(16110, 1);
    else f.player.getMovementQueue().setBlockMovement(true);
    H.ticks(f, 16);
    assert.equal(f.camera, 0);
    assert.equal(count(f, ITEM.STAFF), 1);
  }
});
