// Run after `yarn build`: node --test tests/dt2-dead-ends.test.cjs
// The points of Desert Treasure II where the quest could no longer go on: the Stranglewood temple's guard and doors,
// Kasonde's hideout and serum, Lassar's keys and schematics, and the lockpicks of the Ghorrock cell. Every click, walk,
// attack, Destroy and pick-up is a packet through the harness's client, on the real map and with every plugin loaded.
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
    [2945, 6389], [2590, 6340], [2590, 6380], [2590, 6420], [2650, 6380], [2650, 6420], [2690, 6380], [2690, 6420],
    [2334, 6340], [2334, 6380], [2334, 6420], [2316, 6450], [2394, 6380], [2394, 6420], [2434, 6420]], { definitions: true });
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
const KASONDE = { trapped: 12259, freed: 12258, scene: 12260, fight: 12262 };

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

test("the Stranglewood temple: Kasonde steps to where he fights, both guards fall to the player's attacks, and he gives the serum", async (t) => {
  const f = await enterTemple(t, 12);
  const area = areaOf(f, "stranglewood-temple");
  const local = (tile) => [tile.getX() - area.getBaseX(), tile.getY() - area.getBaseY()];
  const [trapped] = npcs(f, KASONDE.trapped);
  h.core.World.process();
  // rsprox 1703 [3027], [3028].
  assert.deepEqual([local(trapped.getSpawnPosition()), local(trapped.getLocation())], [[8, 17], [7, 17]]);
  const { PrayerHandler, Skill, World } = h.core;
  const skills = f.player.getSkillManager(), melee = [Skill.ATTACK, Skill.STRENGTH, Skill.HITPOINTS, Skill.PRAYER];
  for (const skill of melee) skills.setMaxLevels(skill, 99);
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(I.ABYSSAL_WHIP, 1));
  for (const guard of npcs(f, GUARD_A, GUARD_B)) {
    // Protected from melee, or their hits would fill the infection and end the visit on some runs. Tendrils can still hold the
    // player on the way, which ends the attack: a player clicks again.
    for (let clicks = 0; clicks < 60 && guard.getHitpoints() > 0; clicks++) {
      for (const skill of melee) skills.setCurrentLevel(skill, 99, false);
      if (!PrayerHandler.isActivated(f.player, PrayerHandler.PROTECT_FROM_MELEE)) PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.PROTECT_FROM_MELEE);
      await f.connection.dispatch([{ type: "npc_option", index: guard.getIndex(), clickType: 2 }]);
      f.connection.processTurnPackets();
      for (let i = 0; i < 12; i++) World.process();
    }
    assert.ok(guard.getHitpoints() <= 0, `guard ${guard.getId()} is killed`);
  }
  for (let i = 0; i < 10; i++) World.process();
  assert.equal(progress(f, "vardorvis"), 13);
  await h.converse(f, () => h.talk(f, npcs(f, KASONDE.freed)[0]));
  assert.deepEqual([count(f, I.UNFINISHED_SERUM), progress(f, "vardorvis")], [1, 14]);
});

test("the Stranglewood temple: the stairs lead out, whatever is still to do there", async (t) => {
  for (const stage of [12, 14, 18, 20]) {
    const f = await enterTemple(t, stage);
    const stairs = areaOf(f, "stranglewood-temple").tile(7, 0, 0);
    await h.dispatch(f, { type: "object_option", id: 48730, x: stairs.getX(), y: stairs.getY(), clickType: 1 });
    h.ticks(f, 25);
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [1174, 3427], `out at ${stage}`);
  }
});

test("the Stranglewood temple: with the key, Kasonde walks in through the Large doors and the fight starts on the recording's tiles", async (t) => {
  const f = await enterTemple(t, 18);
  const temple = () => areaOf(f, "stranglewood-temple");
  const local = (area, tile) => [tile.getX() - area.getBaseX(), tile.getY() - area.getBaseY()];
  const entry = temple();
  await h.talk(f, npcs(f, KASONDE.freed)[0]);
  for (let i = 0; i < 80 && temple() === entry; i++) h.shown(f) ? await h.continueLine(f) : h.tick(f);
  const scene = temple();
  assert.notEqual(scene, entry, "rsprox 1703 [3974]: a new copy for the cutscene");
  const [walker] = npcs(f, KASONDE.scene);
  assert.deepEqual([local(scene, f.player.getLocation()), local(scene, walker.getSpawnPosition())], [[8, 19], [8, 31]]);
  for (let i = 0; i < 80 && temple() === scene; i++) h.shown(f) ? await h.continueLine(f) : h.core.World.process();
  assert.deepEqual(local(scene, walker.getLocation()), [8, 23], "rsprox 1703 [3983]: four tiles short of the player");
  const fight = temple();
  assert.deepEqual([local(fight, f.player.getLocation()), local(fight, npcs(f, KASONDE.fight)[0].getSpawnPosition())], [[8, 19], [8, 24]]);
  assert.equal(progress(f, "vardorvis"), 19);
});

/** One whole world tick, the player's packets included. */
const turn = (f) => { f.connection.processTurnPackets(); h.core.World.process(); };
/** Kasonde's talk with the Temple key, on through its lines until `done`. */
async function talkKey(f, done) {
  await h.talk(f, npcs(f, KASONDE.freed)[0]);
  for (let i = 0; i < 80 && !done(); i++) h.shown(f) ? await h.continueLine(f) : turn(f);
}
/** In the temple with the key given, at the start of the fade into Kasonde's cutscene. */
async function atCutscene(t, ...items) {
  const f = await enterTemple(t, 18, [I.TEMPLE_KEY_3, ...items]);
  await talkKey(f, () => f.player.getAttribute(dt2("temple-key-given")) === true);
  while (h.shown(f)) await h.continueLine(f);
  return f;
}
/** Back in by the Entry: Kasonde plays the cutscene again, and the fight follows. */
async function fightsNextVisit(f) {
  at(f, 1174, 3427);
  await h.dispatch(f, { type: "object_option", id: 48723, x: 1174, y: 3428, clickType: 1 });
  h.ticks(f, 10);
  await talkKey(f, () => progress(f, "vardorvis") === 19);
  for (let i = 0; i < 5; i++) turn(f);
  assert.equal(npcs(f, KASONDE.fight).length, 1, "the fight");
}

test("the Stranglewood temple: a teleport tablet broken as Kasonde's cutscene starts ends the cutscene, and the next visit plays on to the fight", async (t) => {
  const f = await atCutscene(t, I.VARROCK_TELEPORT);
  const temple = () => areaOf(f, "stranglewood-temple");
  const entry = temple();
  // The fade: a walk click ends the chat that waits for the scene, so the tablet can be broken on the next tick.
  await f.connection.dispatch([{ type: "move", worldX: f.player.getLocation().getX(), worldY: f.player.getLocation().getY() - 1, modifierFlags: 0, run: false }]);
  turn(f);
  await f.connection.dispatch([{ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(I.VARROCK_TELEPORT), itemId: I.VARROCK_TELEPORT, widgetId: 3214, option: "Break" }]);
  const inTemple = () => f.player.getPrivateArea() instanceof entry.constructor;
  let scene = entry;
  for (let i = 0; i < 10 && inTemple(); i++) { scene = temple(); turn(f); }
  assert.ok(scene !== entry && !inTemple(), "gone from the cutscene's copy of the temple");
  assert.ok(scene.isDestroyed());
  const doors = scene.templeDoors, landed = f.player.getLocation().clone();
  assert.equal(f.player.getPacketSender().getVarbit(542), 0, "cutscene_status");
  for (let i = 0; i < 20; i++) {
    turn(f);
    assert.equal(h.shown(f), null, "no argument with Kasonde in Varrock");
  }
  assert.ok(f.player.getLocation().equals(landed));
  assert.ok(scene.templeDoors === doors, "no doors placed in the copy that is gone");
  assert.equal(npcs(f, KASONDE.scene).length, 0);

  await fightsNextVisit(f);
});

test("the Stranglewood temple: a death as Kasonde's cutscene plays ends it with its chat, and the next visit plays on to the fight", async (t) => {
  for (let wait = 5; wait <= 11; wait++) {
    const what = `died ${wait} ticks after the fade began`;
    const f = await atCutscene(t);
    for (let i = 0; i < wait; i++) turn(f);
    assert.equal(f.player.getPacketSender().getVarbit(542), 1, `${what}: in the cutscene`);
    f.player.setHitpoints(0);
    for (let i = 0; i < 20; i++) turn(f);
    assert.equal(f.player.getPrivateArea(), null, `${what}: respawned`);
    assert.equal(h.shown(f), null, `${what}: no argument with Kasonde where they respawn`);
    assert.equal(f.player.getPacketSender().getVarbit(542), 0, what);
    await fightsNextVisit(f);
  }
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
    assert.deepEqual(await walk(f, x, y + 3), opens ? [x, y + 3] : [x, y - 1], `through them at ${stage}`);
  }
  const back = await enterTemple(t, 19), area = areaOf(back, "stranglewood-temple");
  const leaves = [7, 8].flatMap((x) => h.core.MapObjects.getObjectsAt(area.tile(x, 28, 0), area)).map((object) => object.getId()).filter((id) => id >= 48724 && id <= 48729);
  assert.deepEqual(leaves, [48729, 48728], "rsprox 1703 [3999]: the fight's pair has no option, on a return to it too");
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

/** The padlocked gate opens its lock only for a lockpick, and only from 22. */
async function pickPadlock(f) {
  const beside = prisonTile(f, 2945, 6388, 2);
  at(f, beside.getX(), beside.getY(), 2);
  f.calls.length = 0;
  await search(f, 49120, [2945, 6389, 2]);
  return f.calls.some((call) => /sendInterface|sendSubInterface/.test(call.name) && call.args.includes(811));
}

test("the Assassin outside the cell: left before the talk ended, he is there to hear out, and gives the lockpick once", async (t) => {
  // A save from that moment: out of the cell, no lockpick, and nothing of the prison begun.
  const f = enterPrison(t, { "sucellus-cell-escaped": true, "sucellus-cell-progress": 6 });
  assert.equal(npcs(f, ASSASSIN).length, 1, "beside the cell, once");
  await h.talk(f, npcs(f, ASSASSIN)[0]);
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  const from = f.player.getLocation();
  await walk(f, from.getX() + 1, from.getY());
  assert.equal(h.shown(f), null, "walked away from");
  assert.deepEqual([count(f, I.LOCKPICK_4), progress(f, "sucellus-prison")], [0, 0]);

  fill(f);
  await h.converse(f, () => h.talk(f, npcs(f, ASSASSIN)[0]));
  h.ticks(f, 8);
  assert.deepEqual([count(f, I.LOCKPICK_4), progress(f, "sucellus-prison")], [0, 0], "no room for it: he keeps it, and nothing moves on");
  assert.equal(f.messages.at(-1)?.text, "You don't have enough inventory space.");
  assert.equal(npcs(f, ASSASSIN).length, 1, "and waits");

  free(f);
  const said = await h.converse(f, () => h.talk(f, npcs(f, ASSASSIN)[0]));
  assert.ok(said.some((line) => line.endsWith("The assassin gives you a lockpick.")), said.join("\n"));
  h.ticks(f, 8);
  assert.deepEqual([count(f, I.LOCKPICK_4), progress(f, "sucellus-prison")], [1, 22]);
  assert.equal(npcs(f, ASSASSIN).length, 0, "and he is gone");
  assert.equal(await pickPadlock(f), true, "the padlock can be picked");
});

test("the Assassin outside the cell: he is not there once his talk was heard, with or without the lockpick", async (t) => {
  for (const [stage, items] of [[22, [I.LOCKPICK_4]], [22, []], [24, []], [30, []]]) {
    const f = enterPrison(t, { "sucellus-cell-escaped": true, "sucellus-cell-progress": 7, "sucellus-prison-progress": stage });
    for (const item of items) f.player.getInventory().adds(item, 1);
    h.ticks(f, 3);
    assert.equal(npcs(f, ASSASSIN).length, 0, `at ${stage}`);
  }
});

test("the Assassin's lockpick, lost before the padlocked gate, is found under the cell's bed and picks the padlock", async (t) => {
  // Also the save of a player whose pack was full when he gave it: 22, and no lockpick.
  const f = enterPrison(t, { "sucellus-cell-escaped": true, "sucellus-cell-progress": 7, "sucellus-prison-progress": 22, "sucellus-assassin-gone": true });
  assert.equal(await pickPadlock(f), false, "not without a lockpick");
  // The cell's door shut behind the player: it opens again from outside.
  const outside = prisonTile(f, 2921, 6375, 2);
  const inCell = () => f.player.getLocation().getX() > outside.getX();
  at(f, outside.getX(), outside.getY(), 2);
  await search(f, 49120, [2921, 6375, 2]);
  assert.equal(inCell(), true, "through the cell's door");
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
  await dismiss(f);
  await search(f, 49120, [2921, 6375, 2]);
  assert.equal(inCell(), false, "and out again");
  assert.equal(await pickPadlock(f), true);
});

test("in the cell, the bed keeps its lockpick while there is no room for it", async (t) => {
  const f = enterPrison(t, { "sucellus-cell-progress": 6, "sucellus-knife-passed": true });
  fill(f);
  await search(f, 49514, [3041, 6367, 0]);
  assert.deepEqual([text(f), count(f, I.LOCKPICK_4)], [NO_ROOM, 0]);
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

/** Each item lying in Lassar: its tile, the state that ends its use, and the side a player can take it from (most lie on scenery). */
const GROUND = () => [
  [I.SHADOW_BLOCKER_SCHEMATIC, BLOCKER, "blockerDesigned", [0, 1]], [I.SHADOW_KEY_5, GREEN, "greenKeyUsed", [-1, 0]],
  [I.SHADOW_KEY, [2593, 6352], "doorUnlocked", [-1, 0]], [I.BASIC_SHADOW_TORCH_SCHEMATIC, [2609, 6367], "torchSchematic", [-1, 0]],
  [I.REVITALISING_IDOL_SCHEMATIC, [2677, 6422], "idolSchematic", [0, -1]], [I.SHADOW_KEY_2, [2672, 6443], "pubOpened", [1, 0]],
  [I.SUPERIOR_SHADOW_TORCH_SCHEMATIC, [2637, 6423], "superiorTorchSchematic", [-1, 0]], [I.ANIMA_PORTAL_SCHEMATIC, [2580, 6402], "animaSchematic", [-1, 0]],
  [I.SHADOW_KEY_3, [2597, 6392], "fakeSchematicFound", [1, 0]], [I.SHADOW_KEY_4, RED, "redKeyUsed", [0, -1]],
];
const twin = ([x, y]) => [x - 256, y];

test("Lassar: each key and schematic stays where it lies while there is no room for it, and is taken once there is", async (t) => {
  for (const [id, tile, , [dx, dy]] of GROUND()) {
    const f = inLassar(t, [tile[0] + dx, tile[1] + dy]);
    turns(3);
    fill(f);
    await take(f, id, ...tile);
    assert.deepEqual([count(f, id), Boolean(lassar(f).taken?.[id])], [0, false], `${id} refused`);
    assert.deepEqual([laid(f, id, tile), laid(f, id, twin(tile))], [true, true], `${id} still there, in both realms`);
    free(f);
    await take(f, id, ...tile);
    assert.deepEqual([count(f, id), Boolean(lassar(f).taken?.[id])], [1, true], `${id} taken`);
    turns(3);
    assert.deepEqual([laid(f, id, tile), laid(f, id, twin(tile))], [false, false], `${id}: only one`);
  }
});

const KETLA = 12399;
const FRAGMENT = { ringShown: true, blackstone: true, fragmentShown: true, sanity: 100 };
/** In Ketla's camp, with the blackstone fragment she would otherwise give first. */
function byKetla(t, state, items = [I.BLACKSTONE_FRAGMENT_2]) {
  const f = inLassar(t, [2647, 6441], { ...FRAGMENT, ...state });
  for (const item of items) f.player.getInventory().adds(item, 1);
  turns(3);
  return f;
}
/** Her whole talk, leaving by each menu's last option ("I'd better get going."). */
async function talkKetla(f) {
  await dismiss(f);
  f.said.length = 0;
  await h.talk(f, npcs(f, KETLA)[0]);
  assert.ok(h.shown(f), "she talks");
  for (let i = 0; i < 80 && h.shown(f); i++) {
    const line = h.shown(f);
    if (line.who === "menu") await h.choose(f, line.text.split("|").at(-1));
    else await h.continueLine(f);
  }
  assert.equal(h.shown(f), null, "the talk ends");
  return f.said.filter((line) => /^Ketla gives you /.test(line.text)).map((line) => line.text);
}

test("Lassar: Ketla gives back a lost key or schematic, once, and none that is still carried or has done its work", async (t) => {
  for (const [id, , used] of GROUND()) {
    const f = byKetla(t, { taken: { [id]: true } }, [I.BLACKSTONE_FRAGMENT_2, id]);
    assert.deepEqual(await talkKetla(f), [], `${id} is carried`);
    if (count(f, id)) await destroy(f, id); // a schematic may have been handed to her in that talk
    f.player.setAttribute(dt2("lassar"), { ...IN_LASSAR, ...FRAGMENT, taken: { [id]: true } });
    assert.equal((await talkKetla(f)).length, 1, `${id} in one box`);
    assert.equal(count(f, id) + (lassar(f)[used] ? 1 : 0), 1, `${id} given back`);
    if (count(f, id)) await destroy(f, id);
    f.player.setAttribute(dt2("lassar"), { ...IN_LASSAR, ...FRAGMENT, taken: { [id]: true }, [used]: true, perfectSchematicGiven: true });
    assert.deepEqual(await talkKetla(f), [], `${id}: ${used}`);
    assert.equal(count(f, id), 0);
  }
});

test("Lassar: Ketla gives back what the chests held and the strange icon, until each is used", async (t) => {
  const icon = { strangeIcon: true, iconPresented: true };
  for (const [id, held, used] of [
    [I.PERFECTED_SHADOW_TORCH_SCHEMATIC_2, { fakeSchematicFound: true }, { perfectSchematicGiven: true }],
    [I.ICON_SEGMENT, { redKeyUsed: true, iconSegment1: true }, { ...icon, iconUsed: true }],
    [I.ICON_SEGMENT_2, { greenKeyUsed: true, iconSegment2: true }, { ...icon, iconUsed: true }],
    [I.STRANGE_ICON_2, { iconSegment1: true, iconSegment2: true, ...icon }, { iconUsed: true }]]) {
    const f = byKetla(t, held);
    assert.equal((await talkKetla(f)).length, 1, `${id} in one box`);
    if (count(f, id)) await destroy(f, id);
    f.player.setAttribute(dt2("lassar"), { ...IN_LASSAR, ...FRAGMENT, ...held, ...used });
    assert.deepEqual(await talkKetla(f), [], `${id} once used`);
  }
});

test("Lassar: Ketla gives nothing the player still has elsewhere, and no room loses nothing", async (t) => {
  const lost = () => ({ taken: { [I.SHADOW_KEY_4]: true } });
  const banked = byKetla(t, lost());
  banked.player.getBank(0).add(new h.core.Item(I.SHADOW_KEY_4, 1), false);
  assert.deepEqual(await talkKetla(banked), [], "in the bank");
  const grave = byKetla(t, lost());
  grave.player.setAttribute("gravestones:grave", { x: 3222, y: 3218, z: 0, items: [{ id: I.SHADOW_KEY_4, amount: 1 }] });
  assert.deepEqual(await talkKetla(grave), [], "in the grave");

  const full = byKetla(t, lost());
  fill(full);
  assert.deepEqual(await talkKetla(full), [], "no room");
  assert.ok(full.messages.some((message) => message.text === "You don't have enough inventory space."));
  free(full);
  assert.equal((await talkKetla(full)).length, 1, "and given once there is");
  assert.equal(count(full, I.SHADOW_KEY_4), 1);

  // The last slot goes to the fragment, without which there is no Shadow Realm.
  const last = byKetla(t, lost(), []);
  fill(last);
  free(last);
  await talkKetla(last);
  assert.deepEqual([count(last, I.BLACKSTONE_FRAGMENT_2), count(last, I.SHADOW_KEY_4)], [1, 0]);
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
