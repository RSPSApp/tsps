// Run after `yarn build`: node --test tests/wgs-recorded-text.test.cjs
//
// While Guthix Sleeps against rsprox 226/01698: Movario's notes in the indexed book (ticks 1838-1863), the boxes and
// messages of Movario's base (ticks 1443-1722), the chasm's and the temple's boxes (lines 110800-130400), and the Wiki's
// journal (Transcript:While Guthix Sleeps/Journal). Real Player, session, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const A = (name) => `while-guthix-sleeps:${name}`;
const BOOK = 680, uid = (child) => (BOOK << 16) | child;
const NOTES_1 = 29525, NOTES_2 = 29526, BASKET = 29522, KEY = 29523, WEIGHT_5KG = 29529;
const AIR_RUNE = 556, MIND_RUNE = 558;

before(async () => {
  h.key = "while_guthix_sleeps";
  await h.setup([[2519, 3248], [4180, 4954], [4124, 4984], [4210, 4981], [4067, 4600], [4068, 4557], [4078, 4441], [4151, 4421], [2913, 3451], [1870, 4237], [4123, 4856], [4104, 4799]],
    { definitions: true });
});
after(() => h.teardown());

function inBase(t, tile, attributes = {}, items = []) {
  const f = h.actor(t, { stage: 100, at: [2519, 3248, 0], done: [], attributes, items });
  h.PM.emitCustomEvent("wgs:enter-movario", { player: f.player });
  h.tick(f);
  f.player.moveTo(new h.core.Location(...tile));
  h.ticks(f, 3);
  return f;
}
const position = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const carried = (f, id) => f.player.getInventory().getAmount(id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const said = (f) => h.shown(f)?.text;
/** The last text sent to a component of the indexed book. */
const bookText = (f, child) => f.calls.filter((c) => c.name === "sendString" && c.args[1] === uid(child)).at(-1)?.args[0];
async function read(f, itemId) {
  const optionIndex = h.core.CacheDefinitions.getItem(itemId).inventoryActions.indexOf("Read") + 1;
  await f.connection.dispatch([{ type: "inventory_action", widgetId: h.core.Inventory.INTERFACE_ID,
    slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option: "Read", optionIndex }]);
  h.tick(f);
}
const press = (f, child) => { h.PM.emitInterfaceActionClick({ player: f.player, buttonId: uid(child), groupId: BOOK, componentId: child, action: 1, slot: -1, itemId: -1, handled: false }); h.tick(f); };
async function useOn(f, itemId, id, [x, y]) {
  await h.dispatch(f, { type: "item_on_object", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), objectId: id, x, y });
  h.ticks(f, 3);
}
async function itemOption(f, itemId, option) {
  const optionIndex = h.core.CacheDefinitions.getItem(itemId).inventoryActions.indexOf(option) + 1;
  await f.connection.dispatch([{ type: "inventory_action", widgetId: h.core.Inventory.INTERFACE_ID,
    slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option, optionIndex }]);
  h.tick(f);
}

test("Read opens Movario's notes as the recorded indexed book: contents, page turns and a contents jump", async (t) => {
  const f = h.actor(t, { stage: 200, at: [2519, 3248, 0], done: [], items: [NOTES_1] });
  assert.equal(f.player.getAttribute(A("notes-read")) ?? 0, 0);
  await read(f, NOTES_1);
  assert.equal(f.player.getAttribute(A("notes-read")), 1, "opening volume 1 sets its bit");
  assert.equal(bookText(f, 6), "Research Notes (Volume 1)");
  assert.equal(bookText(f, 45), "<u>Entries</u>");
  assert.equal(bookText(f, 79), "The Wilderness");
  assert.equal(bookText(f, 88), "Wizards' Tower");
  assert.equal(bookText(f, 61), "<u>The Wilderness</u>");
  assert.equal(bookText(f, 75), "destruction of the region");
  assert.ok(f.animations.some((a) => a.id === 1350), "human_readbook");
  press(f, 110);
  assert.deepEqual([bookText(f, 10), bookText(f, 45), bookText(f, 61)], ["3", "likely to blame.", "<u>Morytania</u>"]);
  press(f, 9);
  press(f, 81); // The Temple of Ikov
  assert.deepEqual([bookText(f, 10), bookText(f, 61)], ["5", "<u>The Temple of Ikov</u>"]);
  f.player.getInventory().add(new h.core.Item(NOTES_2, 1), false);
  await read(f, NOTES_2);
  assert.equal(f.player.getAttribute(A("notes-read")), 3, "opening volume 2 sets its bit too");
  assert.equal(bookText(f, 6), "Research Notes (Volume 2)");
  assert.equal(bookText(f, 79), "Lucien");
  for (let spread = 1; spread < 12; spread++) press(f, 110);
  assert.deepEqual([bookText(f, 10), bookText(f, 45), bookText(f, 48)], ["23", "I have now discovered the", "Guthix. The Stone of Jas."]);
});

test("Thaerisk takes Movario's notes once both volumes are owned, read or not", async (t) => {
  const f = h.actor(t, { stage: 100, at: [2913, 3450, 1], done: [], items: [NOTES_1, NOTES_2] });
  const thaerisk = h.spawn(f, 13511, [2913, 3451, 1]);
  const lines = await h.converse(f, () => h.talk(f, thaerisk));
  assert.equal(f.player.getAttribute(A("notes-read")) ?? 0, 0, "neither volume was opened");
  assert.ok(lines.some((line) => line.endsWith("I found these interesting research notes inside that I think might be of use.")), lines.join("\n"));
  // rsprox 226/01698 tick 1869: between the player's line and Thaerisk's reply, a two-item box of both volumes.
  const shown = lines.indexOf("DoubleItemStatementDialogue: You show the research notes to Thaerisk who eagerly reads through them.");
  assert.ok(shown > 0 && lines[shown - 1].endsWith("might be of use.") && lines[shown + 1].startsWith("Thaerisk: Excellent work"), lines.join("\n"));
  assert.equal(h.stage(f), 200, "and the quest moves on");
});

test("the rune chest gives five of each rune in the recorded two-item box", async (t) => {
  const f = inBase(t, [4124, 4983, 0]);
  f.player.getInventory().add(new h.core.Item(AIR_RUNE, 10), false);
  await h.clickObject(f, 54117, [4124, 4984]);
  assert.deepEqual(h.shown(f), { who: "DoubleItemStatementDialogue", text: "You search the chest and find various runes.", npcId: undefined });
  assert.deepEqual([carried(f, AIR_RUNE), carried(f, MIND_RUNE)], [15, 5]);
});

test("the weighted floor, the staircase trap and the climb are the recorded ones", async (t) => {
  const f = inBase(t, [4210, 4975, 0], { [A("door-rune")]: 5, [A("door-passed")]: 1 }, [1127]);
  await h.clickObject(f, 54089, [4210, 4974]);
  assert.deepEqual(position(f), [4181, 4964, 0]);
  assert.ok(f.messages.some((m) => m.text === "As you enter the room, you feel the floor sink slightly under your weight."));
  assert.equal(varbit(f, 10771), 3, "wgs_mov_room_ticker: three tries");
  f.player.setAttribute(A("wires"), 7);
  f.player.moveTo(new h.core.Location(4181, 4952, 0));
  h.ticks(f, 2);
  await h.dispatch(f, { type: "object_option", id: 53924, x: 4181, y: 4950, clickType: 1 });
  assert.ok(f.messages.some((m) => m.text === "<col=e00a19>A trap activates as you step towards the staircase!"));
  assert.equal(f.player.getAttribute(A("stairs-safe")) ?? 0, 0);
  h.ticks(f, 6);
  assert.equal(f.player.getAttribute(A("stairs-safe")), 1);
  assert.ok(f.messages.some((m) => m.text === "You hear a grinding sound as the trap seems to come to a halt."));
  await h.clickObject(f, 53924, [4181, 4950]);
  h.ticks(f, 2);
  assert.deepEqual(position(f), [4181, 4952, 1]);
});

test("leaving the base mid-trap does not lock the staircase: back in, the climb sets the trap off again", async (t) => {
  const f = inBase(t, [4181, 4952, 0], { [A("wires")]: 6 });
  const trap = "<col=e00a19>A trap activates as you step towards the staircase!";
  const sprung = () => f.messages.filter((m) => m.text === trap).length;
  await h.dispatch(f, { type: "object_option", id: 53924, x: 4181, y: 4950, clickType: 1 });
  assert.equal(sprung(), 1);
  f.player.moveTo(new h.core.Location(2519, 3248, 0));
  h.ticks(f, 8);
  assert.equal(f.player.getAttribute(A("stairs-safe")) ?? 0, 0, "the trap's halt went with the base");
  h.PM.emitCustomEvent("wgs:enter-movario", { player: f.player });
  h.tick(f);
  f.player.moveTo(new h.core.Location(4181, 4952, 0));
  h.ticks(f, 3);
  await h.dispatch(f, { type: "object_option", id: 53924, x: 4181, y: 4950, clickType: 1 });
  assert.equal(sprung(), 2);
  h.ticks(f, 6);
  assert.equal(f.player.getAttribute(A("stairs-safe")), 1);
});

test("the study and the bedroom: desk, basket, ruby key, rising steps and the trapped bed chest", async (t) => {
  const f = inBase(t, [4178, 4954, 1], { [A("wires")]: 7, [A("stairs-safe")]: 1 });
  await h.clickObject(f, 53940, [4178, 4955]);
  assert.equal(said(f), "You search the desk and find a selection of research notes. However, the notes look to be incomplete.");
  assert.equal(carried(f, NOTES_1), 1);
  await h.continueLine(f);
  await h.clickObject(f, 53938, [4177, 4955]);
  assert.equal(said(f), "You pick up the waste-paper basket.");
  await h.continueLine(f);
  await itemOption(f, BASKET, "Search");
  assert.equal(said(f), "You search the waste-paper basket and find a small key with a tiny ruby embedded in it.");
  assert.deepEqual([carried(f, BASKET), carried(f, KEY)], [0, 1]);
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(4173, 4954, 1));
  h.ticks(f, 2);
  await h.clickObject(f, 53939, [4172, 4954]);
  assert.equal(said(f), "You search the bookcase and find a small hole with a red gem positioned above it.");
  await h.continueLine(f);
  await useOn(f, KEY, 53939, [4172, 4954]);
  const steps = "You place the ruby key into the hole in the bookcase and turn it, causing a set of steps to rise out of the floor.";
  const boxText = () => f.calls.filter((c) => c.name === "sendString" && c.args[1] === ((193 << 16) | 2)).at(-1)?.args[0];
  assert.equal(boxText(), steps, "the item box shows the steps rising, with no continue button");
  await h.continueLine(f);
  assert.equal(boxText(), steps, "the box cannot be continued while the steps rise");
  h.ticks(f, 11);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  f.player.moveTo(new h.core.Location(4174, 4956, 1));
  h.ticks(f, 2);
  await h.clickObject(f, 53947, [4173, 4956]);
  h.ticks(f, 2);
  assert.deepEqual(position(f), [4174, 4956, 2]);
  f.player.moveTo(new h.core.Location(4179, 4955, 2));
  h.ticks(f, 2);
  await h.clickObject(f, 53949, [4179, 4954]);
  assert.equal(said(f), "You search the bed and pull the sheets back, revealing a chest.");
  await h.continueLine(f);
  await useOn(f, KEY, 53950, [4179, 4954]);
  assert.equal(said(f), "You unlock the bed chest with the ruby key. However, you hear a suspicious click as you do so.");
  assert.equal(carried(f, KEY), 0, "the key stays in the lock");
  await h.continueLine(f);
  await h.clickObject(f, 53951, [4179, 4954], 1);
  assert.ok(f.messages.some((m) => m.text === "<col=e00a19>A trap activates as you attempt to open the chest!"));
  await h.clickObject(f, 53951, [4179, 4954], 2);
  assert.equal(said(f), "You carefully inspect the bed chest and find that it is linked to some sort of trap. However, you manage to disable it.");
  await h.continueLine(f);
  await h.clickObject(f, 53951, [4179, 4954], 1);
  assert.equal(said(f), "You open the bed chest.");
  await h.continueLine(f);
  await h.clickObject(f, 53952, [4179, 4954]);
  assert.equal(said(f), "You search the bed chest and find the remaining research notes.");
  assert.equal(carried(f, NOTES_2), 1);
});

test("the balanced weights let the player through the door to its twin below, with no message", async (t) => {
  const f = inBase(t, [4186, 4953, 1], { [A("pressure-gauge")]: 5, [A("painting-open")]: 1 });
  await h.clickObject(f, 53897, [4187, 4953]);
  assert.equal(varbit(f, 10771), 2, "a wrong weight counts a try down");
  f.player.getInventory().add(new h.core.Item(WEIGHT_5KG, 1), false);
  const before = f.messages.length;
  await h.clickObject(f, 53897, [4187, 4953]);
  assert.deepEqual(position(f), [4115, 4955, 0]);
  assert.equal(f.messages.length, before);
});

test("the chasm's remains and a wrong etching give the recorded boxes", async (t) => {
  const f = h.actor(t, { stage: 900, at: [4067, 4601, 0], done: [] });
  h.PM.emitCustomEvent("wgs:enter-chasm", { player: f.player, tile: new h.core.Location(4067, 4601, 0) });
  h.ticks(f, 2);
  await h.clickObject(f, 53809, [4067, 4600]);
  assert.deepEqual([h.shown(f)?.who, said(f)], ["DoubleItemStatementDialogue", "You search the skeleton and find a hammer and a chisel."]);
  await h.continueLine(f);
  f.player.getInventory().add(new h.core.Item(569, 1), false);
  f.player.moveTo(new h.core.Location(4068, 4558, 0));
  h.ticks(f, 2);
  await useOn(f, 569, 53617, [4068, 4557]);
  assert.equal(said(f), "You bring the orb towards the etching, but nothing happens.");
  assert.equal(carried(f, 569), 1);
});

test("the temple's remains and the balance statue give the recorded boxes", async (t) => {
  const puzzle = { types: [0, 2, 3, 4, 5, 6, 7, 1], ingredients: Array.from({ length: 8 }, () => []), finished: 0, placed: 0, revealed: 0 };
  const f = h.actor(t, { stage: 760, at: [4061, 4466, 0], done: [], attributes: { [A("temple-puzzle")]: puzzle } });
  h.PM.emitCustomEvent("wgs:enter-temple", { player: f.player });
  f.player.moveTo(new h.core.Location(4078, 4442, 0));
  h.ticks(f, 2);
  await h.clickObject(f, 54088, [4078, 4441]);
  assert.equal(said(f), "You search the skeleton and find a blessed silver sickle and a druid pouch.");
  await h.continueLine(f);
  f.player.moveTo(new h.core.Location(4151, 4422, 0));
  h.ticks(f, 2);
  await h.clickObject(f, 53642, [4151, 4421]);
  assert.equal(said(f), "This statue appears to depict balance. An empty bowl sits upon the statue.");
});

// rsprox 226/01698 tick 3974 (the tile's box; clicked at 3970), 4128 (the inner base door: wgs 490 -> 500) and 4524 (the key
// rack: 500 -> 510). The journal stays on the Wiki's catacombs paragraph (section 40) at 500 and 510.
test("the orb tile, the inner base door and the key rack give the recorded boxes and stages", async (t) => {
  const tile = h.actor(t, { stage: 400, at: [1869, 4237, 0], done: [] });
  await h.clickObject(tile, 54076, [1870, 4237]);
  assert.deepEqual([h.shown(tile)?.who, said(tile)], ["StatementDialogue", "You inspect the tile and notice that it has an orb symbol carved into it."]);
  assert.equal(tile.player.getAttribute(A("tile-inspected")), 1);

  const f = h.actor(t, { stage: 490, at: [4104, 4798, 2], done: [] });
  const E = h.core.Equipment;
  for (const [slot, id] of [[E.HEAD_SLOT, 29560], [E.BODY_SLOT, 29562], [E.LEG_SLOT, 29564]]) f.player.getEquipment().setItem(slot, new h.core.Item(id, 1));
  h.tick(f);
  assert.equal(varbit(f, 9653), 490);
  await h.clickObject(f, 53365, [4104, 4799]);
  assert.deepEqual(position(f), [4113, 4842, 1]);
  assert.equal(varbit(f, 9653), 500, "past the inner base door");
  const catacombs = /found some Catacombs beneath the Fortress\. I should explore them and see what I can find\.$/;
  const journal = () => h.quest().buildJournal(f.player).filter((line) => !line.startsWith("<str>")).join(" ");
  assert.match(journal(), catacombs, "the journal at 500");
  f.player.moveTo(new h.core.Location(4123, 4855, 1));
  h.ticks(f, 2);
  await h.clickObject(f, 54078, [4123, 4856]);
  assert.deepEqual([h.shown(f)?.who, said(f)], ["ItemStatementDialogue", "You search the key rack and find a key."]);
  assert.equal(carried(f, 29534), 1);
  assert.deepEqual([varbit(f, 9653), varbit(f, 10804)], [510, 1]);
  assert.match(journal(), catacombs, "the journal at 510");
});

/** A player at stage 500 in the inner base wearing the elite black armour, carrying `items`. */
function disguised(t, items = []) {
  const f = h.actor(t, { stage: 500, at: [4122, 4844, 1], done: [], items });
  const E = h.core.Equipment;
  for (const [slot, id] of [[E.HEAD_SLOT, 29560], [E.BODY_SLOT, 29562], [E.LEG_SLOT, 29564]]) f.player.getEquipment().setItem(slot, new h.core.Item(id, 1));
  h.tick(f);
  return f;
}
const at = (f, x, y) => { f.player.moveTo(new h.core.Location(x, y, 1)); h.ticks(f, 2); };
/** The box shown, its text and its item or items; then it is continued, so the next search opens its own. */
async function box(f) {
  const current = f.player.getDialogueManager().getCurrent();
  const shown = [h.shown(f)?.who, said(f), current?.getItemIds?.() ?? current?.getItemId?.()];
  await h.continueLine(f);
  return shown;
}
const ROOM = "However, you don't have enough room to take";
/** How many times sound 2582, live's with each find, has been sent. */
const takeSounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === 2582).length;

// rsprox 226/01698: the inner base's searches give live's item boxes (the elite wardrobe t4478, the desk t4510, the rune table
// t4568, the supply table t4594), and with too little room the box says so and nothing is taken (desk t4508, supply table t4579).
test("the inner base's wardrobe, desk and tables give the recorded item boxes, full packs included", async (t) => {
  const full = disguised(t, Array(28).fill(1351));
  await h.clickObject(full, 54077, [4119, 4844]);
  assert.deepEqual(await box(full), ["ItemStatementDialogue", `You search the desk and find a strange orb. ${ROOM} it.`, 29535]);
  assert.equal(carried(full, 29535), 0);
  at(full, 4124, 4850);
  await h.clickObject(full, 54079, [4124, 4851]);
  assert.deepEqual(await box(full), ["DoubleItemStatementDialogue", `You search the table and find a lobster and a restoration potion. ${ROOM} them.`, [379, 2430]]);
  assert.deepEqual([carried(full, 379), carried(full, 2430)], [0, 0]);

  const f = disguised(t);
  await h.clickObject(f, 54077, [4119, 4844]);
  assert.deepEqual(await box(f), ["ItemStatementDialogue", "You search the desk and find a strange orb.", 29535]);
  assert.equal(carried(f, 29535), 1);
  at(f, 4124, 4850);
  await h.clickObject(f, 54079, [4124, 4851]);
  assert.deepEqual(await box(f), ["DoubleItemStatementDialogue", "You search the table and find a lobster and a restoration potion.", [379, 2430]]);
  at(f, 4114, 4850);
  await h.clickObject(f, 54080, [4113, 4849]);
  assert.deepEqual(await box(f), ["DoubleItemStatementDialogue", "You search the table and find a law rune and a death rune.", [563, 560]]);
  assert.deepEqual([carried(f, 563), carried(f, 560)], [1, 1]);
  at(f, 4119, 4856);
  await h.clickObject(f, 53361, [4119, 4857]);
  await h.clickObject(f, 53362, [4119, 4857], 2);
  assert.deepEqual(await box(f), ["DoubleItemStatementDialogue", "You search the wardrobe and find some elite black armour.", [29562, 29564]]);
  assert.ok(!f.messages.some(({ text }) => /free inventory spaces/.test(text)));
});

// rsprox 233/00479: every find plays sound 2582 with its items (t220, t451, t841, t982; 226/01698 t4478-t4594) and a full pack none
// (the Dark Squall wardrobe t670, the desk t208); a search with nothing left is a game message and no box: the rune table t73, the
// desk t454, the wardrobe t845, the supply table t1354, the key rack t1806.
test("the Dark Squall wardrobe and the other finds play the take sound, a full pack none, and an emptied one has nothing of interest", async (t) => {
  const games = (f) => f.messages.filter(({ type }) => type === undefined).map(({ text }) => text);
  const full = disguised(t, Array(28).fill(1351));
  at(full, 4123, 4842);
  await h.clickObject(full, 53372, [4123, 4841]);
  await h.clickObject(full, 53374, [4123, 4841], 2);
  assert.deepEqual(await box(full), ["DoubleItemStatementDialogue", `You search the wardrobe and find some Dark Squall robes. ${ROOM} them.`, [29568, 29570]]);
  assert.deepEqual([29566, 29568, 29570].map((id) => carried(full, id)), [0, 0, 0]);
  at(full, 4119, 4845);
  await h.clickObject(full, 54077, [4119, 4844]);
  assert.equal((await box(full))[1], `You search the desk and find a strange orb. ${ROOM} it.`);
  assert.equal(takeSounds(full), 0, "a full pack takes nothing and plays no sound");

  const f = disguised(t);
  const take = async (id, tile, op, expected) => {
    const before = takeSounds(f);
    await h.clickObject(f, id, tile, op);
    assert.deepEqual(await box(f), expected);
    assert.equal(takeSounds(f), before + 1, `sound 2582 with "${expected[1]}"`);
  };
  const nothing = async (id, tile, op, what) => {
    const before = takeSounds(f);
    await h.clickObject(f, id, tile, op);
    assert.equal(h.shown(f), null, `no box once the ${what} is emptied`);
    assert.equal(games(f).at(-1), `You search the ${what}, but find nothing of interest.`);
    assert.equal(takeSounds(f), before, `no sound once the ${what} is emptied`);
  };
  at(f, 4123, 4842);
  await take(53374, [4123, 4841], 2, ["DoubleItemStatementDialogue", "You search the wardrobe and find some Dark Squall robes.", [29568, 29570]]);
  assert.deepEqual([29566, 29568, 29570].map((id) => carried(f, id)), [1, 1, 1]);
  await nothing(53374, [4123, 4841], 2, "wardrobe");
  await h.clickObject(f, 53374, [4123, 4841], 3);
  at(f, 4119, 4845);
  await take(54077, [4119, 4844], 1, ["ItemStatementDialogue", "You search the desk and find a strange orb.", 29535]);
  await nothing(54077, [4119, 4844], 1, "desk");
  at(f, 4123, 4855);
  await take(54078, [4123, 4856], 1, ["ItemStatementDialogue", "You search the key rack and find a key.", 29534]);
  await nothing(54078, [4123, 4856], 1, "key rack");
  at(f, 4124, 4850);
  await take(54079, [4124, 4851], 1, ["DoubleItemStatementDialogue", "You search the table and find a lobster and a restoration potion.", [379, 2430]]);
  await nothing(54079, [4124, 4851], 1, "table");
  at(f, 4114, 4850);
  await take(54080, [4113, 4849], 1, ["DoubleItemStatementDialogue", "You search the table and find a law rune and a death rune.", [563, 560]]);
  await nothing(54080, [4113, 4849], 1, "table");
});

// rsprox 226/01698 t6286: the rune table goes by its own taken flag (varbit 10854), not the pack; a player carrying 364 law runes
// gets the 365th and a death rune.
test("the rune table gives its runes onto the stacks held, and once its flag is set has nothing more even with no runes held", async (t) => {
  const f = disguised(t, Array(26).fill(1351));
  f.player.getInventory().add(new h.core.Item(563, 364));
  f.player.getInventory().add(new h.core.Item(560, 1));
  assert.equal(f.player.getInventory().getFreeSlots(), 0, "the pack is full, the runes only stack");
  at(f, 4114, 4850);
  await h.clickObject(f, 54080, [4113, 4849]);
  assert.deepEqual(await box(f), ["DoubleItemStatementDialogue", "You search the table and find a law rune and a death rune.", [563, 560]]);
  assert.deepEqual([carried(f, 563), carried(f, 560)], [365, 2]);
  assert.equal(varbit(f, 10854), 1);
  f.player.getInventory().deleteNumber(563, 365);
  f.player.getInventory().deleteNumber(560, 2);
  await h.clickObject(f, 54080, [4113, 4849]);
  assert.equal(h.shown(f), null);
  assert.equal(f.messages.at(-1)?.text, "You search the table, but find nothing of interest.");
  assert.deepEqual([carried(f, 563), carried(f, 560)], [0, 0], "the flag, not the pack, says the runes were taken");
});

// rsprox 226/01698 t4568: with one free slot and no runes held, live gives the law rune, puts the death rune at the player's feet
// for them alone (obj_add despawn=200, ownership=self, neverturnpublic=true) and shows the normal box with sound 2582.
test("the rune table with room for one rune gives the law rune and drops the death rune for the player alone", async (t) => {
  const M = h.core.ItemOnGroundManager;
  const f = disguised(t, Array(27).fill(1351));
  const other = h.actor(t, { stage: 500, at: [4115, 4850, 1], done: [] });
  at(f, 4114, 4850);
  await h.clickObject(f, 54080, [4113, 4849]);
  assert.deepEqual(await box(f), ["DoubleItemStatementDialogue", "You search the table and find a law rune and a death rune.", [563, 560]]);
  assert.deepEqual([carried(f, 563), carried(f, 560)], [1, 0]);
  assert.equal(takeSounds(f), 1);
  assert.equal(varbit(f, 10854), 1);
  const dropped = M.ownedBy(f.player.getUsername()).filter((stack) => stack.getItem().getId() === 560);
  assert.equal(dropped.length, 1, "one death rune on the floor");
  const [stack] = dropped, l = stack.getPosition();
  assert.deepEqual([l.getX(), l.getY(), l.getZ(), stack.getItem().getAmount(), stack.getDespawnDelay(), stack.getgoesGlobal()], [...position(f), 1, 200, false]);
  assert.ok(M.canSee(f.player, stack), "the searcher sees it");
  assert.ok(!M.canSee(other.player, stack), "nobody else does");

  const none = disguised(t, Array(28).fill(1351));
  at(none, 4114, 4850);
  await h.clickObject(none, 54080, [4113, 4849]);
  assert.equal((await box(none))[1], `You search the table and find a law rune and a death rune. ${ROOM} them.`);
  assert.deepEqual([carried(none, 563), carried(none, 560), takeSounds(none)], [0, 0, 0]);
  assert.equal(M.ownedBy(none.player.getUsername()).length, 0, "with no room at all nothing is dropped");
});

test("the journal tells the Wiki's paragraphs for the state", (t) => {
  const f = h.actor(t, { stage: 100, at: [2519, 3248, 0], done: [], attributes: { [A("in-base")]: 1 }, items: [NOTES_1] });
  const lines = h.quest().buildJournal(f.player);
  const latest = lines.filter((line) => !line.startsWith("<str>")).join(" ");
  assert.match(latest, /I found some Research Notes within the Base, but they seem to be incomplete\. I should see if I can find the rest\.$/);
  assert.ok(lines[0].startsWith("<str>I spoke to Ivy Sophista in Taverley."));
  h.quest().setStage(f.player, 900);
  assert.equal(h.quest().buildJournal(f.player).at(-1), "<col=ff0000>QUEST COMPLETE!");
});
