// Run after `yarn build`: node --test tests/quest-items-no-room-handlers.test.cjs
// Quest items handed out by objects and a kill (not dialogue): refused with no room, and one that is lost comes back
// from where it was found, but never while the player still has it anywhere. The Final Dawn's dead branch and emissary
// scroll, Desert Treasure II's medallions. Every click, Destroy and item use is a packet through the harness's client.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let I;
const DT2 = "desert_treasure_ii", DAWN = "the_final_dawn";
const dt2 = (name) => `desert-treasure-ii:${name}`;
const CHAPTERS = 7;
const BIT = { vardorvis: 1, whisperer: 2, sucellus: 4, leviathan: 8 };
const NO_ROOM = "You don't have enough inventory space to do that.";

before(async () => {
  await h.setup([[2927, 10353], [2912, 6341], [3021, 6420], [3039, 6433], [2065, 6435], [2099, 6374], [2070, 6368], [2656, 6370],
    [1650, 3095], [1640, 3080], [1715, 9706], [3610, 9473], [1196, 3411]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const text = (f) => h.shown(f)?.text ?? null;
function fill(f) {
  const inv = f.player.getInventory();
  for (let slot = 0; slot < 28; slot++) if (!inv.getItems()[slot] || inv.getItems()[slot].getId() < 0) inv.setItem(slot, new h.core.Item(I.LOGS, 1));
  assert.equal(inv.getFreeSlots(), 0);
}
const free = (f, slot = 27) => f.player.getInventory().setItem(slot, new h.core.Item(-1, 0));
function at(f, x, y, z = 0) {
  f.player.getMovementQueue().reset();
  f.player.moveTo(new h.core.Location(x, y, z));
  f.player.needsPlacement = false;
  h.ticks(f, 2);
}
async function dismiss(f) {
  for (let i = 0; i < 5 && h.shown(f); i++) await h.continueLine(f);
}
async function click(f, id, [x, y], clickType = 1) {
  await dismiss(f);
  await h.dispatch(f, { type: "object_option", id, x, y, clickType });
  for (let i = 0; i < 25 && !h.shown(f); i++) h.tick(f);
}
/** The item's own Destroy, answered Yes. */
async function destroy(f, itemId) {
  await dismiss(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 7, opId: 7, slot, itemId, option: "Destroy" }]);
  h.tick(f);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: 584 << 16, childIndex: 1 }]);
  h.tick(f);
  assert.equal(count(f, itemId), 0, "destroyed");
}
/** What the Ghorrock guard takes: an { inventory, equipment } of [id, amount, meta] rows, as the quest saves it. */
const guardTook = (id) => ({ inventory: [[-1, 0, null], [id, 1, null]], equipment: [[-1, 0, null]] });
/** The places a medallion or branch can still be the player's; each puts it there and returns how to take it away. */
const ELSEWHERE = {
  "in the grave": (f, id) => {
    f.player.setAttribute("gravestones:grave", { x: 3222, y: 3218, z: 0, items: [{ id, amount: 1 }] });
    return () => f.player.setAttribute("gravestones:grave", null);
  },
  "at Death's Office": (f, id) => {
    f.player.setAttribute("gravestones:office", [null, { id, amount: 1 }]);
    return () => f.player.setAttribute("gravestones:office", null);
  },
  "kept by a retrieval service": (f, id) => {
    let kept = true;
    h.PM.createApi("NoRoomRetrieval").onCustomEvent("item-retrieval:items", ({ player, items }) => {
      if (kept && player === f.player) items.push({ itemId: id, amount: 1 });
    });
    return () => { kept = false; };
  },
  "on the ground": (f, id) => {
    const ground = h.core.ItemOnGroundManager ?? h.PM.createApi("NoRoomGround").getItemOnGroundManager();
    ground.registerLocation(f.player, new h.core.Item(id, 1), new h.core.Location(3222, 3218, 0));
    return () => ground.ownedBy(f.player.getUsername()).filter((g) => g.getItem().getId() === id).forEach((g) => ground.deregister(g));
  },
  "in the bank": (f, id) => {
    f.player.getBank(0).add(new h.core.Item(id, 1), false);
    return () => f.player.getBank(0).deleteNumber(id, 1);
  },
};

// ---------------------------------------------------------------- Desert Treasure II
/** `search` clicks the medallion's source. */
async function lostAndFound(f, medallion, search, foundText) {
  await search();
  assert.equal(count(f, medallion), 1, "the first");
  assert.equal(text(f), foundText);
  await search();
  assert.equal(count(f, medallion), 1, "none while it is carried");
  await destroy(f, medallion);
  for (const [where, put] of Object.entries(ELSEWHERE)) {
    const take = put(f, medallion);
    await search();
    assert.equal(count(f, medallion), 0, `none while it is ${where}`);
    take();
  }
  await search();
  assert.equal(count(f, medallion), 1, "lost for good: had again");
  assert.equal(text(f), foundText);
}
/** The last of the four: had again until the Figure takes it, and on its statue it is done with. */
async function lastOfFour(f, medallion, search, others, own) {
  f.player.setAttribute(dt2("medallions-placed"), others);
  if (count(f, medallion)) await destroy(f, medallion);
  await search();
  assert.equal(count(f, medallion), 1, "the last of the four, lost before the Figure takes it");
  await destroy(f, medallion);
  for (const key of ["final-cell-active", "final-figure-started", "final-figure-defeated"]) {
    f.player.setAttribute(dt2(key), true);
    await search();
    assert.equal(count(f, medallion), 0, `${key}: the Figure's own drop gives it back`);
    f.player.setAttribute(dt2(key), false);
  }
  f.player.setAttribute(dt2("medallions-placed"), own);
  await search();
  assert.equal(count(f, medallion), 0, "on its statue");
}

const SUCELLUS = {
  "sucellus-captain-accepted": true, "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true,
  "sucellus-prison-complete": true, "sucellus-defeated": true, "sucellus-west-room": true, "sucellus-west-assassin-talked": true,
};
const attributes = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [dt2(key), value]));
const areaOf = (f, key) => f.player.getAttribute(dt2(key));
const sucellusTile = (f, x, y, z = 0) => areaOf(f, "sucellus-area").tile(x - 2872, y - 6336, z);
const xy = (tile) => [tile.getX(), tile.getY()];

/** The prison by its own door, 49513. */
async function enterPrison(f) {
  await dismiss(f);
  at(f, 2927, 10353);
  await h.dispatch(f, { type: "object_option", id: 49513, x: 2926, y: 10354, clickType: 1 });
  h.ticks(f, 20); // the first time under the prison's title
}

/** On foot from the door's landing: out of the asylum by its gate, then through the west gate. */
async function walkToChest(f) {
  for (const [id, x, y, ticks] of [[49138, 3039, 6433, 12], [49140, 3023, 6425, 40]]) {
    const [atX, atY] = xy(sucellusTile(f, x, y));
    await h.dispatch(f, { type: "object_option", id, x: atX, y: atY, clickType: 1 });
    h.ticks(f, ticks);
  }
}

test("Sucellus' chest: refused with no room, and a lost medallion is had again by the prison's door", async (t) => {
  h.key = DT2;
  const f = h.actor(t, { stage: CHAPTERS, at: [2927, 10353, 0], done: [], attributes: attributes(SUCELLUS) });
  await enterPrison(f);
  const search = async () => {
    const [x, y] = xy(sucellusTile(f, 3021, 6420));
    await click(f, 49116, [x, y]);
  };
  await walkToChest(f);
  fill(f);
  await search();
  assert.equal(text(f), NO_ROOM);
  assert.equal(count(f, I.SUCELLUS_MEDALLION), 0);
  free(f);
  await lostAndFound(f, I.SUCELLUS_MEDALLION, search, "You open the chest and find a medallion inside.");

  // Out of the prison without it, and in again by the door: no guard, no cell, and the chest within reach.
  await destroy(f, I.SUCELLUS_MEDALLION);
  areaOf(f, "sucellus-area").leave(f.player, false);
  await enterPrison(f);
  h.ticks(f, 20);
  assert.equal(f.player.getAttribute(dt2("sucellus-prison-gear")) ?? null, null, "nothing is taken by the guard");
  await walkToChest(f);
  await search();
  assert.equal(count(f, I.SUCELLUS_MEDALLION), 1, "had again after going back in");
  await lastOfFour(f, I.SUCELLUS_MEDALLION, search, BIT.vardorvis | BIT.whisperer | BIT.leviathan, BIT.sucellus);
});

test("the Ghorrock door puts a player out of the cell back where they were, not in the cell again", async (t) => {
  h.key = DT2;
  const f = h.actor(t, { stage: CHAPTERS, at: [2927, 10353, 0], done: [], items: [4151], attributes: attributes({
    "sucellus-captain-accepted": true, "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true }) });
  await enterPrison(f);
  const area = areaOf(f, "sucellus-area");
  assert.deepEqual([f.player.getLocation().getX() - area.getBaseX(), f.player.getLocation().getY() - area.getBaseY(), f.player.getLocation().getZ()],
    [49, 39, 2], "beside the Assassin outside the cell");
  const north = area.tile(2912 - 2872, 6348 - 6336, 2);
  at(f, north.getX(), north.getY(), 2);
  h.ticks(f, 20);
  assert.equal(count(f, 4151), 1, "the guard's ambush does not come twice");
});

test("the Ghorrock guard's haul still counts as the player's until its chest gives it back", async (t) => {
  h.key = DT2;
  const f = h.actor(t, { stage: CHAPTERS, at: [2927, 10353, 0], done: [], items: [I.VARDORVIS_MEDALLION, 4151], attributes: attributes({
    "sucellus-captain-accepted": true, "vardorvis-progress": 22, "medallions-found": BIT.vardorvis }) });
  await enterPrison(f);
  const north = areaOf(f, "sucellus-area").tile(2912 - 2872, 6348 - 6336, 2);
  at(f, north.getX(), north.getY(), 2);
  h.ticks(f, 25);
  assert.equal(count(f, I.VARDORVIS_MEDALLION), 0, "the guard has it");
  areaOf(f, "sucellus-area").leave(f.player, false);
  at(f, 1196, 3409);
  await click(f, 49496, [1196, 3411]);
  assert.equal(count(f, I.VARDORVIS_MEDALLION), 0, "Kasonde's chest gives no second one");
  const asked = () => { const q = { player: f.player, items: [] }; h.PM.emitCustomEvent("item-retrieval:items", q); return q.items; };
  assert.deepEqual(asked().map((item) => [item.itemId, item.amount]), [[I.VARDORVIS_MEDALLION, 1], [4151, 1]]);
  const back = { player: f.player };
  h.PM.emitCustomEvent("dt2:sucellus-prison-return-stash", back);
  assert.equal(back.restored, true);
  assert.equal(count(f, I.VARDORVIS_MEDALLION), 1, "given back");
  assert.deepEqual(asked(), [], "and counted once, in the inventory");

  // The Figure's cell keeps things the same way.
  const last = h.actor(t, { stage: CHAPTERS, at: [3222, 3218, 0], done: [], attributes: attributes({
    "medallions-placed": BIT.vardorvis | BIT.sucellus | BIT.leviathan, "medallions-found": BIT.whisperer, "final-cell-active": true,
    "final-cell-gear": guardTook(4151) }) });
  const kept = { player: last.player, items: [] };
  h.PM.emitCustomEvent("item-retrieval:items", kept);
  assert.deepEqual(kept.items, [{ itemId: 4151, amount: 1 }]);
});

const WHIP = 4151, SHARK = 385, COINS = 995, AMULET = 1712;
/** A jailer's haul: a whip with meta, two sharks, coins and a worn amulet. */
const haul = (...more) => ({
  inventory: [[WHIP, 1, { kept: 7 }], [-1, 0, null], [SHARK, 1, null], [SHARK, 1, null], [COINS, 500, null], ...more],
  equipment: Array.from({ length: 14 }, (_, slot) => (slot === 2 ? [AMULET, 1, null] : [-1, 0, null])),
});
const HAUL = { [WHIP]: 1, [SHARK]: 2, [COINS]: 500, [AMULET]: 1 };
const everywhere = (f, id) => f.player.getInventory().getAmount(id) + f.player.getEquipment().getAmount(id)
  + f.player.getBanks().slice(0, 10).reduce((sum, bank) => sum + (bank?.getAmount(id) ?? 0), 0);
const owned = (f) => Object.fromEntries(Object.keys(HAUL).map((id) => [id, everywhere(f, Number(id))]));
const kept = (f, key) => f.player.getAttribute(dt2(key)) ?? null;
const retrievable = (f) => { const q = { player: f.player, items: [] }; h.PM.emitCustomEvent("item-retrieval:items", q); return q.items; };
const login = (f) => { h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); h.ticks(f, 3); };
/** The player's save file as it is now; the function it returns logs it in on a new player. */
function saved(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const file = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  return () => {
    const next = h.actor(t, { at: [3222, 3218, 0], done: [] });
    codec.hydratePlayerSave(JSON.parse(file, codec.reviver.bind(codec))).applyToPlayer(next.player);
    login(next);
    return next;
  };
}
const ESCAPED = { "sucellus-captain-accepted": true, "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true };
const PAST = { ...ESCAPED, "sucellus-prison-gear-returned": true, "sucellus-prison-progress": 58 };
const THREE = BIT.vardorvis | BIT.sucellus | BIT.leviathan, LAST = { "medallions-placed": THREE, "medallions-found": 15 };
/** Every state in which no chest gives the haul back any more: [the attribute that keeps it, the stage, the rest of the save]. */
const STRANDED = {
  "the prison's gear chest was emptied": ["sucellus-prison-gear", CHAPTERS, { ...ESCAPED, "sucellus-prison-gear-returned": true, "sucellus-prison-progress": 48 }],
  "past the prison's gear chest": ["sucellus-prison-gear", CHAPTERS, { ...ESCAPED, "sucellus-prison-progress": 50 }],
  "the prison is done": ["sucellus-prison-gear", CHAPTERS, { ...PAST, "sucellus-prison-complete": true }],
  "Duke Sucellus is dead": ["sucellus-prison-gear", CHAPTERS, { ...ESCAPED, "sucellus-defeated": true }],
  "Sucellus' medallion was found": ["sucellus-prison-gear", CHAPTERS, { ...ESCAPED, "medallions-found": BIT.sucellus }],
  "Sucellus' medallion is on its statue": ["sucellus-prison-gear", CHAPTERS, { ...ESCAPED, "medallions-placed": BIT.sucellus }],
  "the last cell's chest was emptied": ["final-cell-gear", CHAPTERS, { ...LAST, "final-cell-active": true, "final-cell-chest": true }],
  "the Figure is being fought": ["final-cell-gear", CHAPTERS, { ...LAST, "final-cell-active": true, "final-figure-started": true }],
  "the Figure is dead": ["final-cell-gear", CHAPTERS, { ...LAST, "final-figure-defeated": true }],
  "the last cell is not in use": ["final-cell-gear", CHAPTERS, { ...LAST }],
  "all four medallions are placed": ["final-cell-gear", CHAPTERS, { "medallions-placed": 15, "final-cell-active": true }],
  "the finale (the prison's)": ["sucellus-prison-gear", 11, { ...ESCAPED, "medallions-placed": 15 }],
  "the finale (the last cell's)": ["final-cell-gear", 11, { "medallions-placed": 15 }],
  "the quest is complete (the prison's)": ["sucellus-prison-gear", 12, { "medallions-placed": 15 }],
  "the quest is complete (the last cell's)": ["final-cell-gear", 12, { "medallions-placed": 15 }],
};

test("Desert Treasure II: things a jailer still keeps with no chest left to give them back come back at login, once", async (t) => {
  h.key = DT2;
  for (const [state, [key, stage, rest]] of Object.entries(STRANDED)) {
    await t.test(state, () => {
      const f = h.actor(t, { stage, at: [3222, 3218, 0], done: [], attributes: attributes({ ...rest, [key]: haul() }) });
      // The player has got some of the same things since, and wears another amulet of the kind.
      f.player.getInventory().add(new h.core.Item(COINS, 20), false);
      f.player.getInventory().add(new h.core.Item(WHIP, 1), false);
      f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(AMULET, 1));
      const before = saved(t, f);
      const all = { [WHIP]: 2, [SHARK]: 2, [COINS]: 520, [AMULET]: 2 };
      login(f);
      assert.deepEqual(owned(f), all);
      assert.equal(kept(f, key), null);
      assert.equal(f.player.getEquipment().getAmount(AMULET), 1, "still worn");
      assert.equal(count(f, COINS), 520, "one stack");
      assert.ok(f.player.getInventory().getItems().some((item) => item.getId() === WHIP && item.getMeta()?.kept === 7));
      assert.ok(f.messages.some((m) => m.text === "Your belongings have been recovered."));
      assert.deepEqual(retrievable(f), [], "counted once");
      const after = saved(t, f);
      login(f);
      assert.deepEqual(owned(f), all, "nothing more at a second login");
      // The server went down before that login was saved, or after: either file gives each thing once.
      for (const file of [before, after]) {
        const next = file();
        assert.deepEqual(owned(next), all);
        assert.equal(kept(next, key), null);
      }
    });
  }
});

test("Desert Treasure II: a jailer keeps the player's things while its chest is still ahead", async (t) => {
  h.key = DT2;
  for (const [key, rest] of [
    ["sucellus-prison-gear", { ...ESCAPED, "sucellus-prison-progress": 48 }],
    ["sucellus-prison-gear", { "sucellus-captain-accepted": true, "sucellus-cell-entered": true }],
    ["final-cell-gear", { ...LAST, "final-cell-active": true }],
  ]) {
    const f = h.actor(t, { stage: CHAPTERS, at: [3222, 3218, 0], done: [], attributes: attributes({ ...rest, [key]: haul() }) });
    login(f);
    assert.deepEqual(owned(f), { [WHIP]: 0, [SHARK]: 0, [COINS]: 0, [AMULET]: 0 });
    assert.equal(retrievable(f).length, 5, "and they count as the player's");
  }
});

test("Desert Treasure II: things that come back with no room go to the bank, and what fits nowhere stays kept", async (t) => {
  h.key = DT2;
  const { Bank, Item } = h.core;
  const strand = (more = []) => h.actor(t, { stage: 12, at: [3222, 3218, 0], done: [], attributes: attributes({
    "medallions-placed": 15, "final-cell-gear": haul(...more) }) });

  const banked = strand();
  fill(banked);
  login(banked);
  assert.deepEqual(owned(banked), HAUL);
  assert.equal(count(banked, I.LOGS), 28, "nothing overwritten");
  assert.ok(banked.messages.some((m) => m.text === "Your belongings have been recovered. Supplies that would not fit were sent to your bank."));

  // One free slot and a full bank.
  const full = strand([[null, 0], null]);
  fill(full);
  free(full);
  t.mock.method(Bank, "freeSlots", (p) => (p === full.player ? 0 : 800));
  login(full);
  assert.equal(count(full, WHIP), 1, "what fits");
  assert.equal(retrievable(full).length, 4, "the rest is kept, and counts");
  assert.ok(full.messages.some((m) => m.text === "Some of your belongings are still being kept for you. Make room for them and log in again."));
  full.player.getInventory().setItems(full.player.getInventory().getItems().map((item) => (item.getId() === I.LOGS ? new Item(-1, 0) : item)));
  login(full);
  assert.deepEqual(owned(full), HAUL, "each thing once");
  assert.equal(kept(full, "final-cell-gear"), null);

  // An ultimate ironman has no bank to send things to.
  const ultimate = strand();
  ultimate.player.setAttribute("ironman:mode", "ultimate");
  fill(ultimate);
  free(ultimate, 26);
  free(ultimate, 27);
  login(ultimate);
  assert.equal(retrievable(ultimate).length, 3);
  for (let slot = 0; slot < 5; slot++) free(ultimate, slot);
  login(ultimate);
  assert.deepEqual(owned(ultimate), HAUL);
  assert.equal(ultimate.player.getBank(0).getAmount(SHARK), 0);
});

test("Desert Treasure II: things come back only where the player's own things are allowed", async (t) => {
  h.key = DT2;
  const f = h.actor(t, { stage: 12, at: [3222, 3218, 0], done: [], attributes: attributes({ "medallions-placed": 15, "final-cell-gear": haul() }) });
  f.player.setLocation(new h.core.Location(2834, 3335, 0)); // Entrana
  login(f);
  assert.equal(retrievable(f).length, 5);
  f.player.setLocation(new h.core.Location(3222, 3218, 0));
  login(f);
  assert.deepEqual(owned(f), HAUL);
});

test("Desert Treasure II: a save with Sucellus' medallion kept by the guard past the gear chest gets on by the prison door", async (t) => {
  h.key = DT2;
  const f = h.actor(t, { stage: CHAPTERS, at: [2927, 10353, 0], done: [], attributes: attributes({
    ...SUCELLUS, ...PAST, "sucellus-prison-gear": haul([I.SUCELLUS_MEDALLION, 1, null]) }) });
  await enterPrison(f);
  assert.equal(count(f, I.SUCELLUS_MEDALLION), 1);
  assert.deepEqual(owned(f), HAUL);
  const search = async () => { const [x, y] = xy(sucellusTile(f, 3021, 6420)); await click(f, 49116, [x, y]); };
  await walkToChest(f);
  await search();
  assert.equal(count(f, I.SUCELLUS_MEDALLION), 1, "no second one");
  await destroy(f, I.SUCELLUS_MEDALLION);
  await search();
  assert.equal(count(f, I.SUCELLUS_MEDALLION), 1, "lost for good: the chest has it again");
});

test("Perseriya's debris: a lost medallion is had again, and only one", async (t) => {
  h.key = DT2;
  const f = h.actor(t, { stage: CHAPTERS, at: [3610, 9473, 0], done: [], attributes: attributes({
    "scar-guardian-accepted": true, "scar-demons-defeated": true, "scar-boat-tried": true, "scar-boat3-burned": true, "scar-persten-room3-talked": true,
    "scar-leviathan-ready": true, "scar-leviathan-killed": true, "scar-ship-reached": true, "persten-left-ship": true, "bosses-started": BIT.leviathan }) });
  const enter = () => {
    at(f, 3610, 9473);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    h.ticks(f, 4);
  };
  enter();
  const search = async () => {
    const area = areaOf(f, "leviathan-area");
    await click(f, 49218, xy(area.tile(2099 - 2056, 6374 - 6336, 0)));
  };
  fill(f);
  await search();
  assert.equal(count(f, I.PERSERIYAS_MEDALLION), 0);
  assert.ok(f.messages.some((m) => m.text === "You need an empty inventory slot to take the medallion."));
  free(f);
  await lostAndFound(f, I.PERSERIYAS_MEDALLION, search, "You find a medallion in the debris.");
  f.messages.length = 0;
  await search();
  assert.ok(f.messages.some((m) => m.text === "You find nothing else in the debris."));

  await destroy(f, I.PERSERIYAS_MEDALLION);
  areaOf(f, "leviathan-area").leave(f.player, false);
  enter();
  await search();
  assert.equal(count(f, I.PERSERIYAS_MEDALLION), 1, "had again after leaving the island");
  await lastOfFour(f, I.PERSERIYAS_MEDALLION, search, BIT.vardorvis | BIT.whisperer | BIT.sucellus, BIT.leviathan);
});

test("the Whisperer's remains: a lost medallion is had again, the last of the four included", async (t) => {
  h.key = DT2;
  const f = h.actor(t, { stage: CHAPTERS, at: [2656, 6372, 0], done: [], attributes: { ...attributes({ "bosses-started": BIT.whisperer }),
    [dt2("lassar")]: { rope: true, ropeTied: true, entered: true, cameTo: true, cathedralEntered: true, cathedralTentacles: true,
      whispererStarted: true, whispererDefeated: true, remains: [2656, 6370], inShadow: false } } });
  const search = async () => {
    await dismiss(f);
    for (let i = 0; i < 2; i++) { h.core.World.process(); }
    await click(f, 47578, [2656, 6370]);
  };
  fill(f);
  await search();
  assert.equal(text(f), NO_ROOM);
  free(f);
  await lostAndFound(f, I.WHISPERERS_MEDALLION, search, "You find a medallion amongst the entrails.");
  await lastOfFour(f, I.WHISPERERS_MEDALLION, search, BIT.vardorvis | BIT.sucellus | BIT.leviathan, BIT.whisperer);
});

test("Kasonde's chest gives no second medallion", async (t) => {
  h.key = DT2;
  const f = h.actor(t, { stage: CHAPTERS, at: [1196, 3409, 0], done: [], attributes: attributes({ "vardorvis-progress": 21 }) });
  const search = () => click(f, 49496, [1196, 3411]);
  await lostAndFound(f, I.VARDORVIS_MEDALLION, search, "You find a medallion inside the chest.");
  await lastOfFour(f, I.VARDORVIS_MEDALLION, search, BIT.sucellus | BIT.whisperer | BIT.leviathan, BIT.vardorvis);
});

// ---------------------------------------------------------------- The Final Dawn
const PLANT = 56470;
const CUT = "You cut a dead branch from the plant.";
const ALREADY = "You've already cut a dead branch from the plant.";
const BRANCH_NO_ROOM = "You go to cut a dead branch from the plant, but realise you don't have room to hold it.";

async function useOnPlant(f) {
  await dismiss(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === I.KNIFE);
  await h.dispatch(f, { type: "item_on_object", itemId: I.KNIFE, slot, widgetId: 149 << 16, objectId: PLANT, x: 1650, y: 3095 });
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
}
const box = (f) => { const line = h.shown(f); return line ? [line.who, line.text] : null; };

test("The Final Dawn's dead branch: refused with no room, and cut again when lost before the blackjack", async (t) => {
  h.key = DAWN;
  const f = h.actor(t, { stage: 21, at: [1642, 3084, 0], done: [], items: [I.KNIFE] });
  at(f, 1649, 3095, 2);
  fill(f);
  await useOnPlant(f);
  assert.deepEqual(box(f), ["ItemStatementDialogue", BRANCH_NO_ROOM]);
  assert.equal(h.stage(f), 21);
  free(f);
  free(f, 26);
  await useOnPlant(f);
  assert.deepEqual(box(f), ["ItemStatementDialogue", CUT]);
  assert.equal(count(f, I.BRANCH_4), 1);
  assert.equal(h.stage(f), 22);
  await useOnPlant(f);
  assert.deepEqual(box(f), ["ItemStatementDialogue", ALREADY]);
  assert.equal(count(f, I.BRANCH_4), 1);

  await destroy(f, I.BRANCH_4);
  for (const [where, put] of Object.entries(ELSEWHERE)) {
    const take = put(f, I.BRANCH_4);
    await useOnPlant(f);
    assert.equal(count(f, I.BRANCH_4), 0, `none while it is ${where}`);
    take();
  }
  await useOnPlant(f);
  assert.equal(count(f, I.BRANCH_4), 1, "cut again");
  assert.equal(h.stage(f), 22, "the stage stays");

  // Bound into the blackjack there is no other.
  f.player.getInventory().setItem(27, new h.core.Item(I.SANDY_COIN_PURSE, 1));
  await dismiss(f);
  const slotOf = (id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  await h.dispatch(f, { type: "inventory_use_on", itemId: I.BRANCH_4, slot: slotOf(I.BRANCH_4),
    target: { kind: "inventory", slot: slotOf(I.SANDY_COIN_PURSE) } });
  assert.equal(count(f, I.MAKESHIFT_BLACKJACK), 1);
  await useOnPlant(f);
  assert.equal(count(f, I.BRANCH_4), 0);
});

const LOOT = { bucket: [1925, 1644, 3093], cheese: [1985, 1646, 3094], knife: [946, 1646, 3095], sack: [5424, 1645, 3091], purse: [30941, 1649, 3096] };
const ground = () => h.PM.createApi("NoRoomGround").getItemOnGroundManager();
/** The house's loot lying where the player can take it; fails if any of it lies anywhere else. */
function lying(f) {
  const loot = ground().ownedBy(f.player.getUsername());
  assert.equal(loot.filter((g) => g.getPrivateArea() !== f.player.getPrivateArea()).length, 0, "none outside the player's own house");
  return loot.map((g) => Object.keys(LOOT).find((name) => LOOT[name][0] === g.getItem().getId())).sort();
}
/** Take, clicked by the player. */
async function take(f, name) {
  const [itemId, x, y] = LOOT[name];
  const before = count(f, itemId);
  await dismiss(f);
  if (name === "knife") { // on the table in the west room, reached from its own side of the wall
    await h.dispatch(f, { type: "move", worldX: 1646, worldY: 3092, modifierFlags: 0, run: false });
    h.ticks(f, 10);
  }
  await h.dispatch(f, { type: "ground_item_action", itemId, x, y, option: "Take" });
  for (let i = 0; i < 20 && count(f, itemId) === before; i++) h.tick(f);
  assert.equal(count(f, itemId), before + 1, `${name} taken`);
}
/** Down the house's stairs to floor 1 or 0. */
async function downTo(f, floor) {
  await dismiss(f);
  const from = f.player.getLocation().getZ();
  await h.dispatch(f, { type: "object_option", id: 52630 + from, x: 1647, y: 3091, clickType: from === 2 ? 1 : 3 });
  h.ticks(f, 10);
  assert.equal(f.player.getLocation().getZ(), floor, "downstairs");
}
const leaveHouse = (f) => { at(f, 1640, 3080); h.ticks(f, 2); };

/** Up the house's stairs (52630's second option) and beside the plant. */
async function toPlant(f) {
  await h.dispatch(f, { type: "object_option", id: 52630, x: 1647, y: 3091, clickType: 2 });
  h.ticks(f, 10);
  assert.equal(f.player.getLocation().getZ(), 2, "upstairs");
}

test("The Final Dawn: a player who left the house without the blackjack climbs back in to the plant and the purse", async (t) => {
  h.key = DAWN;
  const f = h.actor(t, { stage: 22, at: [1656, 3088, 0], done: [], items: [I.KNIFE] });
  // Coming near opens the house's scene, which ends the first click's walk (as at the stages before); the second gets there.
  for (let i = 0; i < 2; i++) {
    await h.dispatch(f, { type: "object_option", id: 56498, x: 1652, y: 3093, clickType: 1 });
    h.ticks(f, 10);
  }
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [1651, 3094], "in by the window");
  assert.equal(h.stage(f), 22);
  await toPlant(f);
  await useOnPlant(f);
  assert.equal(count(f, I.BRANCH_4), 1);
  await downTo(f, 1);
  await take(f, "purse");
  await downTo(f, 0);
  await take(f, "sack");
  assert.deepEqual(lying(f), ["bucket", "cheese"], "the player had a knife, so that was all, and nothing lies outside");
  leaveHouse(f);
  assert.deepEqual(lying(f), []);
});

test("The Final Dawn: Vibia does not hold a player who has no blackjack for the trap", async (t) => {
  h.key = DAWN;
  const f = h.actor(t, { stage: 22, at: [1640, 3088, 0], done: [], items: [I.KNIFE] });
  at(f, 1650, 3095);
  const vibia = [...h.core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === 14303);
  await h.converse(f, () => h.talk(f, vibia));
  assert.equal(h.stage(f), 22);
  assert.equal(f.player.getMovementQueue().getMobility().canMove(), true);
  await toPlant(f);
  await useOnPlant(f);
  assert.equal(count(f, I.BRANCH_4), 1, "the plant is still there");
});

test("The Final Dawn: a blackjack destroyed in the house puts the purse back upstairs at once", async (t) => {
  h.key = DAWN;
  const f = h.actor(t, { stage: 22, at: [1640, 3088, 0], done: [], items: [I.MAKESHIFT_BLACKJACK] });
  at(f, 1650, 3095);
  assert.deepEqual(lying(f), ["bucket", "cheese", "knife", "sack"], "no purse while the blackjack is there");
  await destroy(f, I.MAKESHIFT_BLACKJACK);
  assert.deepEqual(lying(f), ["bucket", "cheese", "knife", "purse", "sack"], "one more, and not a second of the rest");
  await toPlant(f);
  await downTo(f, 1);
  await take(f, "purse");
});

test("The Final Dawn: what lies in Janus' house can be taken on every way in, once each, and none is left outside", async (t) => {
  h.key = DAWN;
  const login = (f) => { h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); h.ticks(f, 2); };
  const takeAll = async (f) => {
    assert.deepEqual(lying(f), ["bucket", "cheese", "knife", "purse", "sack"], "one of each, and none outside");
    await take(f, "bucket");
    await take(f, "cheese");
    await take(f, "knife");
    await take(f, "sack");
    await toPlant(f);
    await downTo(f, 1);
    await take(f, "purse");
    assert.deepEqual(lying(f), []);
  };
  const ways = {
    "a login inside": (f) => { at(f, 1650, 3095); login(f); },
    "a second login inside": (f) => {
      at(f, 1650, 3095);
      login(f);
      h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      assert.deepEqual(lying(f), [], "gone with the logout");
      login(f);
    },
    "coming back": (f) => {
      at(f, 1650, 3095);
      leaveHouse(f);
      assert.deepEqual(lying(f), [], "gone with the player");
      at(f, 1650, 3095);
    },
    "a login outside first": (f) => {
      login(f);
      assert.deepEqual(lying(f), [], "none before the player is there");
      at(f, 1650, 3095);
    },
  };
  for (const [way, enter] of Object.entries(ways)) {
    const f = h.actor(t, { stage: 22, at: [1640, 3080, 0], done: [] });
    enter(f);
    await t.test(way, () => takeAll(f));
  }

  await t.test("before Vibia is let in, and once the door is open", async () => {
    const f = h.actor(t, { stage: 15, at: [1656, 3088, 0], done: [], attributes: { "quest.the_final_dawn.bits": 1 } }); // 1: the dog is calm
    await h.dispatch(f, { type: "object_option", id: 56498, x: 1652, y: 3093, clickType: 1 });
    h.ticks(f, 10);
    assert.equal(h.stage(f), 16);
    assert.deepEqual(lying(f), ["bucket", "cheese", "knife", "sack"]);
    leaveHouse(f);
    assert.deepEqual(lying(f), []);
    at(f, 1651, 3094);
    assert.deepEqual(lying(f), ["bucket", "cheese", "knife", "sack"], "there again");
    h.quest().setStage(f.player, 17);
    await h.dispatch(f, { type: "object_option", id: 56513, x: 1649, y: 3093, clickType: 1 });
    for (let i = 0; i < 10 && f.player.getInterfaceId() !== 809; i++) h.tick(f); // the combination lock
    await h.dispatch(f, { type: "dialogue_amount", amount: 40000 }); // GUS
    h.ticks(f, 4);
    assert.equal(h.stage(f), 18);
    assert.deepEqual(lying(f), ["bucket", "cheese", "knife", "sack"], "in the house's copy now, and no others in the street's house");
    for (const name of ["bucket", "cheese", "knife", "sack"]) await take(f, name);
    leaveHouse(f);
    assert.deepEqual(lying(f), []);
  });

  /** Everything on the floor that is the player's own, by item id. */
  const floorIds = (f) => ground().ownedBy(f.player.getUsername()).map((stack) => stack.getItem().getId()).sort((a, b) => a - b);
  /** A player in the house on the tick in which Janus is caught. */
  const caught = async () => {
    const f = h.actor(t, { stage: 22, at: [1640, 3080, 0], done: [], items: [I.MAKESHIFT_BLACKJACK, I.EMPTY_SACK] });
    at(f, 1650, 3095);
    const vibia = [...h.core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === 14303);
    f.player.getLocalNpcs = () => [...h.core.World.getNpcs()].filter(Boolean); // the scene's lines wait for actors in view
    await h.converse(f, () => h.talk(f, vibia));
    for (let i = 0; i < 40 && h.stage(f) === 22; i++) {
      h.tick(f);
      if (h.shown(f)) await h.continueLine(f);
    }
    assert.equal(h.stage(f), 23);
    // Still in the scene's own copy, with that one's floor (rsprox 232/3128 ticks 1113-1145, 237/1162 the same).
    assert.deepEqual(floorIds(f), [I.KNIFE, I.BUCKET, I.CHEESE]);
    return f;
  };
  await t.test("after the trap scene", async () => {
    const f = await caught();
    const copy = f.player.getPrivateArea();
    for (let i = 0; i < 5 && f.player.getPrivateArea() === copy; i++) h.tick(f);
    assert.equal(f.player.getPrivateArea() === copy, false, "back in the house");
    h.ticks(f, 3);
    await dismiss(f);
    // The sack went to Vibia and none comes back (rsprox 232/3128 tick 1145, 237/1162 tick 8746).
    assert.deepEqual(floorIds(f).filter((id) => id === LOOT.knife[0] || id === LOOT.sack[0]), [LOOT.knife[0]]);
    at(f, 1650, 3095);
    await take(f, "knife");
  });
  for (const [how, leave] of [
    // The world's own logout, and its ticks without the player.
    ["a logout", (f) => { h.core.World.removeNow(f.player); for (let i = 0; i < 3; i++) { h.core.World.processCycle++; h.core.TaskManager.process(); } }],
    ["a teleport", (f) => { at(f, 3222, 3218); h.ticks(f, 3); }],
  ]) await t.test(`${how} on the tick Janus is caught leaves none of it behind`, async () => {
    const f = await caught();
    leave(f);
    assert.deepEqual(floorIds(f), []);
  });
});

test("The Final Dawn: with nothing to show, Vibia asks the player to keep searching", async (t) => {
  h.key = DAWN;
  for (const bits of [0, 1 << 1]) { // 1 << 1: the sack was given
    const f = h.actor(t, { stage: 22, at: [1640, 3088, 0], done: [], attributes: { "quest.the_final_dawn.bits": bits } });
    at(f, 1650, 3095);
    const vibia = [...h.core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && npc.getId() === 14303);
    const said = await h.converse(f, () => h.talk(f, vibia), ["I'll get searching."]);
    assert.match(said[0], /We need to prepare for the return of this Forebearer Janus/);
    assert.ok(said.at(-1).endsWith("I'll get searching."), said.join(" / "));
    assert.equal(h.stage(f), 22);
    assert.equal(f.player.getMovementQueue().getMobility().canMove(), true);
  }
});

test("The Enforcer's scroll is announced once, and only when it is picked up", async (t) => {
  h.key = DAWN;
  for (const full of [false, true]) {
    const f = h.actor(t, { stage: 8, at: [1715, 9706, 0], done: [] });
    if (full) fill(f);
    h.PM.emitNpcDeath({ npc: h.spawn(f, 14268, [1712, 9706, 0]), npcId: 14268, killer: f.player, player: f.player });
    assert.equal(h.stage(f), 9);
    assert.equal(count(f, I.EMISSARY_SCROLL), full ? 0 : 1);
    assert.equal(f.messages.filter((m) => m.text === "You pick up the emissary scroll.").length, full ? 0 : 1);
    if (!full) continue;
    free(f);
    at(f, 1722, 9708);
    await click(f, 56537, [1723, 9709]);
    assert.equal(count(f, I.EMISSARY_SCROLL), 1, "the chest gives it");
  }
});
