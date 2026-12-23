// Run after `yarn build`: node --test tests/dt2-dead-ends.test.cjs
// The points of Desert Treasure II where the quest could no longer go on: the Stranglewood temple's guard and doors,
// Kasonde's hideout and serum, Lassar's keys and schematics, and the lockpicks of the Ghorrock cell. Every click, walk,
// Destroy and pick-up is a packet through the harness's client, on the real map and with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let I;
const CHAPTERS = 7;
const dt2 = (name) => `desert-treasure-ii:${name}`;
const attributes = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [dt2(key), value]));
const NO_ROOM = "You don't have enough inventory space to do that.";

before(async () => {
  h.key = "desert_treasure_ii";
  await h.setup([[2927, 10353], [2912, 6341], [2921, 6375], [3040, 6370], [3021, 6420], [1174, 3427], [1192, 3404], [1184, 9761], [1183, 9812], [1183, 9840],
    [2581, 6387], [2590, 6380], [2597, 6392], [2638, 6405], [2580, 6402], [2320, 6380], [2392, 6405]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const text = (f) => h.shown(f)?.text ?? null;
const progress = (f, chapter) => Number(f.player.getAttribute(dt2(`${chapter}-progress`))) || 0;
const areaOf = (f, name) => f.player.getAttribute(dt2(name));
const free = (f, slot = 27) => f.player.getInventory().setItem(slot, new h.core.Item(-1, 0));
function fill(f) {
  const inventory = f.player.getInventory();
  for (let slot = 0; slot < 28; slot++) if (!inventory.getItems()[slot] || inventory.getItems()[slot].getId() < 0) inventory.setItem(slot, new h.core.Item(I.LOGS, 1));
  assert.equal(inventory.getFreeSlots(), 0);
}
function at(f, x, y, z = 0) {
  f.player.getMovementQueue().reset();
  f.player.moveTo(new h.core.Location(x, y, z));
  f.player.needsPlacement = false;
  h.ticks(f, 2);
}
async function dismiss(f) {
  for (let i = 0; i < 5 && h.shown(f); i++) await h.continueLine(f);
}
async function click(f, id, x, y) {
  await dismiss(f);
  await h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
  for (let i = 0; i < 25 && !h.shown(f); i++) h.tick(f);
}
async function walk(f, x, y) {
  await h.dispatch(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
  h.ticks(f, 40);
  return [f.player.getLocation().getX(), f.player.getLocation().getY()];
}
async function take(f, itemId, x, y) {
  await dismiss(f);
  await h.dispatch(f, { type: "ground_item_action", itemId, x, y, optionIndex: 3 });
  h.ticks(f, 6);
}
/** The item's own Destroy, answered Yes. */
async function destroy(f, itemId) {
  await dismiss(f);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  assert.ok(slot >= 0, `carries ${itemId}`);
  await f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 7, opId: 7, slot, itemId, option: "Destroy" }]);
  h.tick(f);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: 584 << 16, childIndex: 1 }]);
  h.tick(f);
  assert.equal(count(f, itemId), 0, "destroyed");
}
const npcs = (f, ...ids) => {
  h.core.World.process();
  const all = [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player);
  return all.filter((npc) => ids.includes(npc.getId()));
};

// ---------------------------------------------------------------- the Stranglewood
const [GUARD_A, GUARD_B] = [12279, 12280];
const KASONDE = { freed: 12258, fight: 12262 };

/** Into the temple by its Entry, with what the Entry asks for at that point of the chapter. */
async function enterTemple(t, stage, items = stage === 12 ? [I.KORBAL_HERB, I.ARGIAN_BERRIES] : stage === 18 ? [I.TEMPLE_KEY_3] : []) {
  const f = h.actor(t, { stage: CHAPTERS, at: [1174, 3427, 0], done: [], items, attributes: attributes({
    "city-entered": true, "vardorvis-progress": stage, "stranglewood-herb-taken": true, "stranglewood-berries-taken": true }) });
  await h.dispatch(f, { type: "object_option", id: 48723, x: 1174, y: 3428, clickType: 1 });
  h.ticks(f, 10);
  assert.equal(areaOf(f, "stranglewood-temple")?.isDestroyed(), false, "in the temple");
  return f;
}
/** On open floor, and with a way on foot to the tile south of it. */
async function reachable(f, npc) {
  const area = areaOf(f, "stranglewood-temple"), tile = npc.getLocation();
  const where = `${npc.getId()} at ${tile.getX() - area.getBaseX()},${tile.getY() - area.getBaseY()}`;
  assert.equal(h.core.RegionManager.blocked(tile, area), false, `${where}: open floor`);
  assert.deepEqual(await walk(f, tile.getX(), tile.getY() - 1), [tile.getX(), tile.getY() - 1], `${where}: walked up to`);
}

test("the Stranglewood temple: both guards can be walked up to from where the player comes in", async (t) => {
  const f = await enterTemple(t, 12);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), areaOf(f, "stranglewood-temple")), false);
  const guards = npcs(f, GUARD_A, GUARD_B);
  assert.deepEqual(guards.map((npc) => npc.getId()).sort(), [GUARD_A, GUARD_B]);
  for (const guard of guards) await reachable(f, guard);
});

test("the Stranglewood temple: Kasonde stands where the recording has him at every later visit, and can be walked up to", async (t) => {
  // rsprox 1703 [3027], [3959], [3999]: the temple's own tiles, whose copy starts at 1176,9808.
  for (const [stage, id, recorded] of [[13, KASONDE.freed, [1183, 9825]], [18, KASONDE.freed, [1184, 9827]], [19, KASONDE.fight, [1184, 9832]]]) {
    const f = await enterTemple(t, stage);
    const area = areaOf(f, "stranglewood-temple");
    const local = (tile) => [tile.getX() - area.getBaseX() + 1176, tile.getY() - area.getBaseY() + 9808];
    assert.deepEqual(local(f.player.getLocation()), [1183, 9812], `the player comes in at ${stage}`);
    const [kasonde] = npcs(f, id);
    assert.deepEqual(kasonde && local(kasonde.getSpawnPosition()), recorded, `Kasonde at ${stage}`);
    if (stage < 19) await reachable(f, kasonde);
  }
});

test("the Stranglewood temple: its Large doors open for the player only after Kasonde's fight", async (t) => {
  for (const [stage, opens] of [[13, false], [18, false], [20, true]]) {
    const f = await enterTemple(t, stage);
    const area = areaOf(f, "stranglewood-temple"), tile = area.tile(7, 28, 0);
    const there = (id, x, y) => h.core.MapObjects.getObjectsAt(area.tile(x, y, 0), area).some((object) => object.getId() === id);
    assert.equal(there(48725, 7, 28), true, `there at ${stage}`);
    const [x, y] = [tile.getX(), tile.getY()];
    at(f, x, y - 1);
    await h.dispatch(f, { type: "object_option", id: 48725, x, y, clickType: 1 });
    h.ticks(f, 6);
    assert.equal(there(48727, 7, 27), opens, `the open leaf at ${stage}`);
  }
});

test("Kasonde's hideout: going back in and out, or logging out inside, keeps the chapter's progress", async (t) => {
  for (const stage of [10, 14, 18]) {
    for (const leave of ["the ladder", "a logout"]) {
      const f = h.actor(t, { stage: CHAPTERS, at: [1191, 3410, 0], done: [], attributes: attributes({ "city-entered": true, "vardorvis-progress": stage }) });
      await h.dispatch(f, { type: "object_option", id: 48722, x: 1191, y: 3411, clickType: 1 });
      h.ticks(f, 12);
      const area = areaOf(f, "stranglewood-hideout");
      assert.ok(area && !area.isDestroyed(), "in the hideout");
      if (leave === "a logout") h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      else {
        const ladder = area.tile(27, 28, 0);
        await h.dispatch(f, { type: "object_option", id: 48732, x: ladder.getX(), y: ladder.getY(), clickType: 1 });
        h.ticks(f, 12);
      }
      assert.equal(area.isDestroyed(), true, `out by ${leave}`);
      assert.equal(progress(f, "vardorvis"), stage, `${leave} at ${stage}`);
    }
  }
});

test("a Strangler serum lost before it was drunk: Kasonde gives another to make, but not while the player still owns it", async (t) => {
  const f = await enterTemple(t, 15, [I.STRANGLER_SERUM]);
  const talk = async () => {
    await dismiss(f);
    await h.converse(f, () => h.talk(f, npcs(f, KASONDE.freed)[0]));
  };
  await destroy(f, I.STRANGLER_SERUM);
  f.player.getBank(0).add(new h.core.Item(I.STRANGLER_SERUM, 1), false);
  await talk();
  assert.deepEqual([count(f, I.UNFINISHED_SERUM), progress(f, "vardorvis")], [0, 15], "it is in the bank");
  f.player.getBank(0).deleteNumber(I.STRANGLER_SERUM, 1);
  fill(f);
  await talk();
  assert.deepEqual([count(f, I.UNFINISHED_SERUM), progress(f, "vardorvis")], [0, 15], "no room for it");
  free(f);
  await talk();
  assert.deepEqual([count(f, I.UNFINISHED_SERUM), progress(f, "vardorvis")], [1, 14]);
  await talk();
  assert.equal(count(f, I.UNFINISHED_SERUM), 1, "one at a time");
});

// ---------------------------------------------------------------- Ghorrock Prison
const CELL = { "sucellus-captain-accepted": true, "sucellus-prison-entered": true, "sucellus-cell-entered": true };
const ASSASSIN = 12348;
const prisonTile = (f, x, y, z) => areaOf(f, "sucellus-area").tile(x - 2872, y - 6336, z);
const search = (f, id, [x, y, z]) => { const tile = prisonTile(f, x, y, z); return click(f, id, tile.getX(), tile.getY()); };

/** A login at the prison's door, which is where a logout inside leaves the player. */
function enterPrison(t, values) {
  const f = h.actor(t, { stage: CHAPTERS, at: [2928, 10352, 0], done: [], attributes: attributes({ ...CELL, ...values }) });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 6);
  assert.ok(areaOf(f, "sucellus-area"), "in the prison");
  return f;
}

test("the Assassin outside the cell: left before the talk ended, he is there to hear out, and gives the lockpick once", async (t) => {
  // A save from that moment: out of the cell, no lockpick, and nothing of the prison begun.
  const f = enterPrison(t, { "sucellus-cell-escaped": true, "sucellus-cell-progress": 6 });
  const [assassin] = npcs(f, ASSASSIN);
  assert.ok(assassin, "beside the cell");
  await h.talk(f, assassin);
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  const from = f.player.getLocation();
  await walk(f, from.getX() + 1, from.getY());
  assert.equal(h.shown(f), null, "walked away from");
  assert.deepEqual([count(f, I.LOCKPICK_4), progress(f, "sucellus-prison")], [0, 0]);

  const said = await h.converse(f, () => h.talk(f, npcs(f, ASSASSIN)[0]));
  assert.ok(said.some((line) => line.endsWith("The assassin gives you a lockpick.")), said.join("\n"));
  h.ticks(f, 8);
  assert.deepEqual([count(f, I.LOCKPICK_4), progress(f, "sucellus-prison")], [1, 22]);
  assert.equal(npcs(f, ASSASSIN).length, 0, "and he is gone");
});

test("the Assassin's lockpick, lost before the padlocked gate, is found under the cell's bed", async (t) => {
  const f = enterPrison(t, { "sucellus-cell-escaped": true, "sucellus-cell-progress": 6, "sucellus-prison-progress": 22 });
  const inCell = prisonTile(f, 2922, 6375, 2);
  at(f, inCell.getX(), inCell.getY(), 2);
  const bed = () => search(f, 49514, [2924, 6374, 2]);
  fill(f);
  await bed();
  assert.equal(text(f), NO_ROOM);
  free(f);
  await bed();
  assert.equal(text(f), "You search beneath the slab you moved and find a lockpick.");
  assert.equal(count(f, I.LOCKPICK_4), 1);
  await bed();
  assert.equal(count(f, I.LOCKPICK_4), 1, "one at a time");
});

test("in the cell, each thing the way out needs is found again where it came from", async (t) => {
  const SKELETON = [49094, [3042, 6369, 0]], BUCKET = [49095, [3039, 6367, 0]], WALL = [49099, [3040, 6370, 0]], BED = [49514, [3041, 6367, 0]];
  for (const [step, item, source, passed] of [
    [3, I.PRISONERS_LETTER, SKELETON], [4, I.KNIFE_5, BUCKET], [5, I.CHISEL_5, WALL, true], [6, I.LOCKPICK_4, BED, true]]) {
    const f = enterPrison(t, { "sucellus-cell-progress": step, ...(passed ? { "sucellus-knife-passed": true } : {}) });
    assert.equal(count(f, item), 0);
    await h.converse(f, () => search(f, ...source));
    assert.equal(count(f, item), 1, `${item} from ${source[0]}`);
    assert.equal(progress(f, "sucellus-cell"), step, "and the cell's own progress stays");
    if (item === I.PRISONERS_LETTER) continue;
    await h.converse(f, () => search(f, ...source));
    assert.ok(count(f, item) <= 1, "one at a time");
  }
});

// ---------------------------------------------------------------- Lassar
/** Whole server ticks: Lassar lays its items from the player's own turn. */
const turns = (n) => { for (let i = 0; i < n; i++) h.core.World.process(); };
const IN_LASSAR = { rope: true, ropeTied: true, entered: true, cameTo: true, inShadow: false };
const lassar = (f) => f.player.getAttribute(dt2("lassar"));
const laid = (f, id, [x, y]) => h.PM.createApi("Dt2DeadEnds").getItemOnGroundManager()
  .getGroundItem(f.player.getUsername(), id, new h.core.Location(x, y, 0), null) != null;
const inLassar = (t, tile, state = {}) => h.actor(t, { stage: CHAPTERS, at: [...tile, 0], done: [], attributes: { [dt2("lassar")]: { ...IN_LASSAR, ...state } } });
const GREEN = [2581, 6387], BLOCKER = [2590, 6380], RED = [2638, 6405];

test("Lassar: a key the player has no room for stays where it lies", async (t) => {
  const f = inLassar(t, GREEN);
  turns(3);
  fill(f);
  await take(f, I.SHADOW_KEY_5, ...GREEN);
  assert.equal(count(f, I.SHADOW_KEY_5), 0);
  assert.equal(laid(f, I.SHADOW_KEY_5, GREEN), true, "still there");
  assert.ok(!lassar(f).greenKey);
  free(f);
  await take(f, I.SHADOW_KEY_5, ...GREEN);
  assert.equal(count(f, I.SHADOW_KEY_5), 1);
  assert.equal(lassar(f).greenKey, true);
  turns(3);
  assert.equal(laid(f, I.SHADOW_KEY_5, GREEN), false, "and only one");
});

test("Lassar: a lost key or schematic is found again, but not while the player has it elsewhere or once it did its work", async (t) => {
  for (const [id, tile, used] of [[I.SHADOW_KEY_5, GREEN, "greenKeyUsed"], [I.SHADOW_BLOCKER_SCHEMATIC, BLOCKER, "blockerDesigned"]]) {
    const f = inLassar(t, tile);
    turns(3);
    await take(f, id, ...tile);
    assert.equal(count(f, id), 1);
    await destroy(f, id);
    turns(3);
    assert.equal(laid(f, id, tile), true, "found again");
    await take(f, id, ...tile);
    assert.equal(count(f, id), 1);
    f.player.getInventory().deleteNumber(id, 1);
    f.player.getBank(0).add(new h.core.Item(id, 1), false);
    turns(3);
    assert.equal(laid(f, id, tile), false, "it is in the bank");
    f.player.getBank(0).deleteNumber(id, 1);
    f.player.setAttribute(dt2("lassar"), { ...lassar(f), [used]: true, ...(used === "greenKeyUsed" ? { iconSegment2: true, strangeIcon: true, iconUsed: true } : {}) });
    turns(3);
    assert.equal(laid(f, id, tile), false, "its work is done");
  }
});

test("Lassar: a save whose key was lost before this could be had again gets it back", async (t) => {
  const f = inLassar(t, GREEN, { greenKey: true, taken: { [I.SHADOW_KEY_5]: true } });
  turns(3);
  assert.equal(laid(f, I.SHADOW_KEY_5, GREEN), true);
  await take(f, I.SHADOW_KEY_5, ...GREEN);
  assert.equal(count(f, I.SHADOW_KEY_5), 1);
});

test("Lassar: an icon segment or the strange icon lost puts its chests and their keys back", async (t) => {
  const taken = { [I.SHADOW_KEY_4]: true, [I.SHADOW_KEY_5]: true };
  const opened = { taken, redKeyUsed: true, iconSegment1: true, greenKeyUsed: true, iconSegment2: true };
  const one = inLassar(t, RED, opened);
  one.player.getInventory().add(new h.core.Item(I.ICON_SEGMENT_2, 1), false);
  turns(3);
  assert.deepEqual([laid(one, I.SHADOW_KEY_4, RED), laid(one, I.SHADOW_KEY_5, GREEN)], [true, false], "the first segment only");
  assert.deepEqual([lassar(one).redKeyUsed, lassar(one).greenKeyUsed], [false, true]);

  const icon = inLassar(t, RED, { ...opened, strangeIcon: true });
  turns(3);
  assert.deepEqual([laid(icon, I.SHADOW_KEY_4, RED), laid(icon, I.SHADOW_KEY_5, GREEN)], [true, true], "both segments again");
  assert.equal(lassar(icon).strangeIcon, false);

  const kept = inLassar(t, RED, { ...opened, strangeIcon: true });
  kept.player.getInventory().add(new h.core.Item(I.STRANGE_ICON_2, 1), false);
  turns(3);
  assert.deepEqual([laid(kept, I.SHADOW_KEY_4, RED), lassar(kept).strangeIcon], [false, true]);
});

test("Lassar: another player's key lying there a long time doesn't hide the player's own", async (t) => {
  const first = inLassar(t, GREEN);
  turns(3);
  // Past the ticks after which a private ground item shows to everyone.
  turns(130);
  assert.equal(laid(first, I.SHADOW_KEY_5, GREEN), true);
  const second = inLassar(t, GREEN);
  turns(3);
  await take(second, I.SHADOW_KEY_5, ...GREEN);
  assert.equal(count(second, I.SHADOW_KEY_5), 1, "their own key");
  assert.equal(laid(first, I.SHADOW_KEY_5, GREEN), true, "and the first player's is still theirs");
});
