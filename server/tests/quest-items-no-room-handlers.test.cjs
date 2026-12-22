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
  h.ticks(f, 12);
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
  const purses = () => h.PM.createApi("NoRoomPurse").getItemOnGroundManager().ownedBy(f.player.getUsername())
    .filter((g) => g.getItem().getId() === I.COIN_PURSE).length;
  assert.equal(purses(), 1, "the purse lies there for another blackjack");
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
  const purses = () => h.PM.createApi("NoRoomPurse").getItemOnGroundManager().ownedBy(f.player.getUsername())
    .filter((g) => g.getItem().getId() === I.COIN_PURSE).length;
  assert.equal(purses(), 0, "none while the blackjack is there");
  await destroy(f, I.MAKESHIFT_BLACKJACK);
  assert.equal(purses(), 1);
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
