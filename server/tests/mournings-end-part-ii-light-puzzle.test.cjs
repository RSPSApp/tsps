// Run after `yarn build`: node --test tests/mournings-end-part-ii-light-puzzle.test.cjs
//
// The Temple of Light's light puzzle (Mourning's End Part II): the dispenser hands out the earned mirrors and
// crystals from the moment the temple is found without opening anything, mirrors rotate through interface 635,
// beams light the doors for the complementary colour, the final pillar lights the altar door, chests give their
// parts once, and a save already past the puzzle keeps the solved temple with the door from the stairs open.
// Solutions: OSRS Wiki "Mourning's End Part II" chest list and Quest Helper's pillar steps; ids and varbits from the
// cache; lines, tiles and beam rules from rsprox_transcripts/243/960001.txt as quoted in the review of PR #10641.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const createBeams = require("../plugins/quests/mourningsendpartii/LightBeams.MourningsEndPartII");

const STATE = "mournings-end-part-ii:light-puzzle";
const PANEL = 635, ROTATE = 18, REMOVE = 19;
const DOOR_2_16_WEST = 1162, DOOR_2_16_NORTH = 1161, DOOR_1_C = 1158, DOOR_1_B = 1157;
const TRAY_MIRRORS = 1106, PARTS_2 = 1113, LIGHT_DOOR_PASSED = 1330, BEAM_2_7_9 = 1203, BEAM_2_9_UP = 1220;
const CROSS_2_12 = 1271, BEAM_1_D_WEST = 1251; // mourning_pillar_light_cross_2_12, mourning_light_temple_1_d_west
const BEAM_1_6_WEST = 1168, BEAM_1_6_11 = 1170, ROPE_VARBIT = 1328;
const WHITE = 7, CYAN_LIGHT = 4;
let beams, MIRROR, YELLOW, CYAN, ROPE, random;

before(async () => {
  h.key = "mournings_end_part_ii";
  await h.setup([[1792, 4608], [1856, 4608], [1792, 4672], [1856, 4672]]);
  const { CacheDefinitions, ItemIdentifiers, Misc } = h.core;
  beams = createBeams(CacheDefinitions.getVarbitNames());
  MIRROR = ItemIdentifiers.HAND_MIRROR;
  YELLOW = ItemIdentifiers.YELLOW_CRYSTAL;
  CYAN = ItemIdentifiers.CYAN_CRYSTAL;
  ROPE = ItemIdentifiers.ROPE;
  random = Misc.getRandom;
});
after(() => { h.core.Misc.getRandom = random; return h.teardown(); });

function actor(t, { stage = 5, at = [1909, 4638, 1], items = [], attributes = {} } = {}) {
  const f = h.actor(t, { at, stage, done: [], items, attributes });
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const standing = (f, pillar) => f.player.getAttribute(STATE)?.pillars?.[pillar];
const loc = (f, x, y, z) => new h.core.Location(x, y, z);
const xyz = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const said = (f) => f.messages.map(({ text }) => text);
/** A recorded mesbox line: the message box's text, logged to chat as a mesbox line. */
const boxed = (f, text) => f.messages.some((message) => message.text === text && message.type === h.core.ChatType.MESBOX);
/** A game message, not a box. */
const game = (f, text) => f.messages.some((message) => message.text === text && message.type === undefined);
const varbitId = (name) => [...h.core.CacheDefinitions.getVarbitNames()].find(([, n]) => n === name)[0];

function objectEvent(f, id, [x, y, z], extra) {
  const location = loc(f, x, y, z);
  return { player: f.player, objectId: id, location: { x, y, z }, definition: h.core.ObjectDefinition.forPlayer(id, f.player),
    object: new h.core.GameObject(id, location, 10, 0, null), handled: false, ...extra };
}
const pillarLocId = (pillar) => h.core.CacheDefinitions.getLocId(`mourning_temple_pillar_${pillar}`);

function stand(f, pillar) {
  const [x, y, z] = beams.TILES[pillar];
  f.player.setLocation(loc(f, x, y - 1, z));
  return [x, y, z];
}
function search(f, pillar) {
  const tile = stand(f, pillar);
  assert.equal(PM.emitObjectInteraction(objectEvent(f, pillarLocId(pillar), tile, { clickType: 1, option: "Search" })), true);
}
async function press(f, child) {
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (PANEL << 16) | child, childIndex: -1 }]);
  h.tick(f);
}
/** Places a mirror in a pillar, then rotates it through the panel until it shows the wanted picture. */
async function placeMirror(f, pillar, picture) {
  const tile = stand(f, pillar);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === MIRROR);
  assert.ok(slot >= 0, "has a mirror");
  assert.equal(PM.emitItemOnObject(objectEvent(f, pillarLocId(pillar), tile,
    { itemId: MIRROR, item: f.player.getInventory().getItems()[slot], itemSlot: slot, interfaceType: 0 })), true);
  for (let i = 0; i < 6 && standing(f, pillar) !== picture; i++) {
    if (f.player.getPacketSender().getChatboxGroupId() !== PANEL) search(f, pillar);
    await press(f, ROTATE);
  }
  assert.equal(standing(f, pillar), picture, `${pillar} picture`);
}
function placeCrystal(f, pillar, itemId) {
  const tile = stand(f, pillar);
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  assert.ok(slot >= 0, "has the crystal");
  assert.equal(PM.emitItemOnObject(objectEvent(f, pillarLocId(pillar), tile,
    { itemId, item: f.player.getInventory().getItems()[slot], itemSlot: slot, interfaceType: 0 })), true);
  h.tick(f);
}
function collectTray(f) {
  stand(f, "2_9");
  f.player.setLocation(loc(f, 1912, 4639, 1));
  PM.emitObjectInteraction(objectEvent(f, 9749, [1913, 4639, 1], { clickType: 1, option: "Collect" }));
  return h.shown(f);
}

/** The death-altar setting: Quest Helper's final pillars, with 2_9's picture 5 turning the light from below north. */
const SOLVED_PILLARS = {
  "2_9": 5, "2_7": 3, "1_7": 6, "1_6": "fractured_v", "1_3": 5, "1_11": "fractured_h", "1_10": 4, "1_12": 6,
  "2_3": "yellow", "3_3": 4, "3_1": 2, "3_8": 1, "1_b": 6, "3_6": 1, "3_5": "blue", "3_10": 4, "3_11": 1, "3_12": 4,
};
const ALL_CHESTS = { 1113: 1, 1114: 1, 1115: 1, 1116: 1, 1117: 1 };
const SOLVED = { pillars: SOLVED_PILLARS, opened: ALL_CHESTS, rope: false, seeded: true };

test("the dispenser hands out the first set and opens nothing by itself", async (t) => {
  const f = actor(t, { stage: 5 });
  assert.equal(varbit(f, BEAM_2_9_UP), WHITE, "an empty 2_9 sends the light from below up into the roof (tick 697)");
  const tray = collectTray(f);
  assert.equal(tray.title, "There are 4 mirrors and 1 crystal in the tray...");
  assert.equal(varbit(f, TRAY_MIRRORS), 4);
  assert.equal(varbit(f, DOOR_1_C), 0);
  assert.equal(varbit(f, DOOR_1_B), 0);
  await h.choose(f, "Take everything.");
  assert.equal(amount(f, MIRROR), 4);
  assert.equal(amount(f, YELLOW), 1);
  assert.equal(varbit(f, TRAY_MIRRORS), 0);
  assert.ok(boxed(f, "You take 5 items from the tray."), said(f).join(" | "));
  // Pulling the lever resets the beams, crossings included, and puts the placed pieces back in the tray.
  // 2_9's picture 5 turns the light north (tick 1105); 2_11 turning it east sends it across the broken pillar at 2_12.
  await placeMirror(f, "2_9", 5);
  assert.equal(varbit(f, BEAM_2_7_9), WHITE);
  assert.equal(varbit(f, BEAM_2_9_UP) || 0, 0);
  await placeMirror(f, "2_7", 1);
  await placeMirror(f, "2_6", 2);
  await placeMirror(f, "2_11", 1);
  assert.equal(varbit(f, CROSS_2_12), 14, "white light east-west across 2_12");
  await press(f, 1);
  collectTray(f);
  await h.choose(f, "Pull the lever.");
  assert.equal(h.shown(f).title, "Pulling the lever will reset the light maze.");
  await h.choose(f, "Pull it.");
  assert.ok(boxed(f, "You pull the lever."));
  for (const pillar of ["2_9", "2_7", "2_6", "2_11"]) assert.equal(standing(f, pillar), undefined, pillar);
  assert.equal(varbit(f, BEAM_2_7_9) || 0, 0);
  assert.equal(varbit(f, CROSS_2_12) || 0, 0, "the crossing goes out with its beam");
  assert.equal(amount(f, MIRROR), 0);
  // The four placed mirrors are back in the tray.
  assert.equal(collectTray(f).title, "There are 4 mirrors in the tray...");
  assert.equal(varbit(f, TRAY_MIRRORS), 4);
});

test("the tray gives what fits in the pack and says what is left", async (t) => {
  const f = actor(t, { stage: 5, items: Array(18).fill(0).map(() => h.core.ItemIdentifiers.BRONZE_BAR),
    attributes: { [STATE]: { pillars: {}, opened: ALL_CHESTS, rope: false, seeded: true } } });
  assert.equal(f.player.getInventory().getFreeSlots(), 10);
  assert.equal(collectTray(f).title, "There are 13 mirrors and 5 crystals in the tray...");
  await h.choose(f, "Take the mirrors.");
  assert.equal(amount(f, MIRROR), 10);
  assert.ok(said(f).includes("You take 10 mirrors from the tray. There are 3 mirrors left in the tray."), said(f).join(" | "));
  assert.equal(varbit(f, TRAY_MIRRORS), 3);
});

test("taking both kinds counts items, and what is left too (ticks 1082, 3740)", async (t) => {
  const f = actor(t, { stage: 5, items: Array(18).fill(0).map(() => h.core.ItemIdentifiers.BRONZE_BAR),
    attributes: { [STATE]: { pillars: {}, opened: ALL_CHESTS, rope: false, seeded: true } } });
  collectTray(f);
  await h.choose(f, "Take everything.");
  assert.ok(boxed(f, "You take 10 items from the tray. There are 8 items left in the tray."), said(f).join(" | "));
});

test("the temple's mirrors and crystals stay out of the bank, so the tray cannot hand out more", async (t) => {
  const f = actor(t, { stage: 5 });
  collectTray(f);
  await h.choose(f, "Take everything.");
  const inventory = f.player.getInventory();
  for (const id of [MIRROR, YELLOW]) h.core.Bank.deposit(f.player, id, inventory.getSlotForItemId(id), 4, true);
  assert.equal(amount(f, MIRROR), 4);
  assert.equal(amount(f, YELLOW), 1);
  assert.equal(f.player.getBank(0).getAmount(MIRROR), 0);
  assert.ok(said(f).includes("A magical force prevents you from banking this item!"));
  assert.equal(collectTray(f).title, "There is nothing in the tray...");
});

test("the dispenser works from the temple found; solving early counts once Eluned's crystal is made", async (t) => {
  const f = actor(t, { stage: 3 });
  assert.equal(collectTray(f).title, "There are 4 mirrors and 1 crystal in the tray...");
  const early = actor(t, { stage: 3, attributes: { [STATE]: SOLVED } });
  assert.equal(varbit(early, DOOR_1_C), 1, "the light is the light");
  assert.equal(h.stage(early), 3, "but the quest does not skip the sample and the new crystal");
  h.quest().setStage(early.player, 5);
  assert.equal(h.stage(early), 6, "Eluned's crystal made, the solved temple moves it on");
});

test("the solved setting lights the altar door, passes it, and stays per player", async (t) => {
  const f = actor(t, { stage: 5, attributes: { [STATE]: SOLVED } });
  assert.equal(h.stage(f), 6, "solving advances the quest to the puzzle stage");
  assert.equal(varbit(f, DOOR_1_C), 1);
  assert.equal(varbit(f, DOOR_1_B), 0, "the red light goes west, not east");
  assert.equal(varbit(f, BEAM_1_D_WEST), WHITE);
  // Another player in the same temple sees their own, unsolved beams.
  const g = actor(t, { stage: 5 });
  assert.equal(varbit(g, DOOR_1_C), 0);
  // East of the altar door, through it to the altar side.
  f.player.setLocation(loc(f, 1866, 4639, 0));
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9788, [1865, 4639, 0], { clickType: 1, option: "Pass-through" })), true);
  h.tick(f);
  assert.equal(f.player.getLocation().getX(), 1864);
  assert.ok(game(f, "You step through the white light."));
  assert.equal(varbit(f, LIGHT_DOOR_PASSED), 1);
  // Turning the central mirror east (Quest Helper's "turn the pillar's mirror east") sends the red light to the
  // cyan door instead: it opens, the altar door goes out, and the final beam shows the two arms left (ticks 4089, 4167).
  search(f, "1_b");
  await press(f, ROTATE);
  assert.equal(standing(f, "1_b"), 4);
  assert.equal(varbit(f, DOOR_1_B), 1);
  assert.equal(varbit(f, DOOR_1_C), 0);
  assert.equal(varbit(f, BEAM_1_D_WEST), CYAN_LIGHT);
  // The mirror is fused in place.
  await press(f, REMOVE);
  assert.equal(standing(f, "1_b"), 4);
  assert.ok(said(f).includes("There is a mirror trapped in this pillar. It appears to have been fused in place."));
});

test("a save at the puzzle stage gets the door from the stairs open, turns the central mirror itself, and the lever turns it back", async (t) => {
  const f = actor(t, { stage: 6 });
  assert.equal(standing(f, "2_9"), 5);
  assert.equal(standing(f, "1_b"), undefined, "the central mirror stands as the temple has it");
  assert.equal(varbit(f, DOOR_1_B), 1, "the door from the stairs is open");
  assert.equal(varbit(f, DOOR_1_C), 0);
  assert.equal(varbit(f, PARTS_2), 1);
  // The cyan door says white light too: every light door does (20 passes in the recording).
  const [x, y] = doorTile(9787);
  f.player.setLocation(loc(f, x + 1, y, 0));
  f.messages.length = 0;
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9787, [x, y, 0], { clickType: 1, option: "Pass-through" })), true);
  assert.equal(f.player.getLocation().getX(), x - 1);
  assert.deepEqual(said(f), ["You step through the white light."]);
  search(f, "1_b");
  await press(f, ROTATE);
  assert.equal(standing(f, "1_b"), 6);
  assert.equal(varbit(f, DOOR_1_C), 1, "turned west inside, the altar door lights");
  await press(f, 1);
  collectTray(f);
  await h.choose(f, "Pull the lever.");
  await h.choose(f, "Pull it.");
  assert.equal(standing(f, "1_b"), undefined, "the lever turns the central mirror back");
  assert.equal(beams.PREPLACED["1_b"], 4);
});

test("the beams follow the recording: fractured crystals each split one axis, and 2_4's south door stays shut", () => {
  const solved = beams.trace(SOLVED_PILLARS);
  assert.equal(solved.solved, true);
  const lit = (result, id) => result.beams.some(({ varbit: lit }) => lit === id);
  assert.ok(lit(solved, BEAM_1_6_WEST) && lit(solved, BEAM_1_6_11), "6647 in 1_6 splits the light from 1_7");
  const blocked = beams.trace({ ...SOLVED_PILLARS, "1_6": "fractured_h", "1_11": "fractured_v" });
  assert.equal(blocked.solved, false);
  assert.ok(!lit(blocked, BEAM_1_6_WEST) && !lit(blocked, BEAM_1_6_11), "6646 in 1_6 stops it (ticks 3844-3860)");
  const magentaRoom = beams.trace({ "2_9": 5, "2_7": 1, "2_6": "cyan", "2_5": 1, "2_2": 2, "2_3": "yellow" });
  const door = (short) => magentaRoom.doors.find(({ varbit: id }) => id === beams.doorVarbit[short]).value;
  assert.equal(door("door_2_4_west"), 1);
  assert.equal(door("door_2_4_south"), 0, "tick 1702");
});

test("the final pillar joins its arms by the stronger part, and a lone white arm lights nothing (ticks 3498-4648)", () => {
  const BEAM = varbitId("mourning_light_temple_1_d_west");
  const westOf = (contents) => beams.trace(contents).beams.find(({ varbit: id }) => id === BEAM)?.value ?? 0;
  const without = (...pillars) => Object.fromEntries(Object.entries(SOLVED_PILLARS).filter(([p]) => !pillars.includes(p)));
  // SOLVED_PILLARS: blue from the south (3_5's crystal), green from the north (2_10's), red from the east (1_b west).
  assert.equal(westOf(SOLVED_PILLARS), WHITE, "blue + green + red (4281)");
  assert.equal(westOf({ ...SOLVED_PILLARS, "1_b": 4 }), CYAN_LIGHT, "blue + green (4167)");
  assert.equal(westOf({ ...without("3_5"), "1_b": 4 }), 3, "white + green: green (4138)");
  assert.equal(westOf({ ...without("3_5", "3_10"), "1_b": 4 }), 0, "white alone: nothing (3498)");
  assert.equal(beams.trace(without("3_5")).solved, false, "white + green + red is not white");
});

test("the roof and the middle floor's broken pillars show no light going up; 3_4 and 3_14 show their north-south beam", () => {
  const lit = (contents, name) => beams.trace(contents).beams.find(({ varbit: id }) => id === varbitId(name))?.value ?? 0;
  // The solved setting sends light up through 1_12 into the broken pillar 2_12 and on to 3_12; without 3_10's mirror
  // the light from 2_10 rises into the roof.
  const settings = [SOLVED_PILLARS, Object.fromEntries(Object.entries(SOLVED_PILLARS).filter(([p]) => p !== "3_10")), {}];
  const never = [...h.core.CacheDefinitions.getVarbitNames().values()]
    .filter((name) => /^mourning_light_temple_(3_\d+|2_1|2_12|2_13|2_14)_up$/.test(name));
  assert.ok(never.length >= 15, never.join());
  for (const contents of settings) for (const name of never) assert.equal(lit(contents, name), 0, `${JSON.stringify(contents)}: ${name}`);
  assert.equal(lit(settings[0], "mourning_light_temple_2_10_up"), 3, "the light still rises through 2_10");
  assert.equal(lit({ ...SOLVED_PILLARS, "3_10": 3 }, "mourning_pillar_light_cross_3_14"), 3, "green from 3_10 south (4085)");
  assert.equal(lit({ ...SOLVED_PILLARS, "3_11": 2, "3_12": 4, "3_15": 1, "3_16": 2 }, "mourning_pillar_light_cross_3_4"), WHITE,
    "white from 3_16 north (3545)");
});

test("pillars: nothing in it, something already in it, and a crystal comes straight out", async (t) => {
  const f = actor(t, { stage: 5, items: [MIRROR, YELLOW] });
  search(f, "2_7");
  assert.ok(boxed(f, "There is nothing in the pillar."));
  placeCrystal(f, "2_10", YELLOW);
  assert.ok(boxed(f, "There's already something in this pillar."));
  assert.equal(amount(f, YELLOW), 1);
  placeCrystal(f, "2_11", YELLOW);
  assert.equal(standing(f, "2_11"), "yellow");
  search(f, "2_11");
  assert.equal(standing(f, "2_11"), undefined);
  assert.equal(amount(f, YELLOW), 1);
  assert.ok(boxed(f, "You take the yellow crystal from the pillar."));
  await placeMirror(f, "2_7", 1);
  await press(f, REMOVE);
  assert.equal(amount(f, MIRROR), 1);
  assert.ok(boxed(f, "You take the mirror from the pillar."));
});

test("a chest of light parts gives its contents once", async (t) => {
  const f = actor(t, { stage: 5, at: [1916, 4613, 1] });
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9754, [1917, 4613, 1], { clickType: 1, option: "Open" })), true);
  h.tick(f);
  assert.equal(amount(f, MIRROR), 2);
  assert.equal(amount(f, CYAN), 1);
  assert.equal(varbit(f, PARTS_2), 1);
  assert.ok(boxed(f, "You find a cyan crystal and two mirrors."));
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9754, [1917, 4613, 1], { clickType: 1, option: "Open" })), true);
  h.tick(f);
  assert.equal(amount(f, MIRROR), 2);
  assert.equal(amount(f, CYAN), 1);
  assert.ok(boxed(f, "The chest is empty."));
});

test("searching the blackened crystal says it needs chipping off (tick 756)", async (t) => {
  const f = actor(t, { stage: 3, at: [1908, 4639, 2] });
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9750, [1908, 4638, 2], { clickType: 1, option: "Search" })), true);
  h.tick(f);
  assert.ok(boxed(f, "There are many blackened crystal shards here. They are firmly attached. You'll need something suitable to chip one off."));
});

test("the rope is secured on one click and climbed on the next (ticks 2305-2368)", async (t) => {
  const f = actor(t, { stage: 5, at: [1876, 4621, 1] });
  const climbDown = () => PM.emitObjectInteraction(objectEvent(f, 10036, [1876, 4620, 1], { clickType: 1, option: "Climb-down" }));
  assert.equal(climbDown(), true);
  assert.ok(boxed(f, "You need to secure a rope here before you can climb down."));
  assert.deepEqual(xyz(f), [1876, 4621, 1]);
  f.player.getInventory().add(new h.core.Item(ROPE, 1), false);
  climbDown();
  assert.equal(h.shown(f).title, "Do you want to secure a rope here?");
  await h.choose(f, "Yes.");
  assert.equal(h.shown(f)?.text, "You secure some rope to the rock.");
  assert.deepEqual(xyz(f), [1876, 4621, 1], "securing it does not climb down");
  assert.equal(amount(f, ROPE), 0);
  assert.equal(varbit(f, ROPE_VARBIT), 1);
  f.player.getDialogueManager().reset();
  climbDown();
  h.ticks(f, 3);
  assert.deepEqual(xyz(f), [1878, 4620, 0]);
  assert.ok(f.animations.some(({ id }) => id === 827));
  assert.ok(game(f, "You climb down the rope."));
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 10040, [1877, 4620, 0], { clickType: 1, option: "Climb-up" })), true);
  h.ticks(f, 3);
  assert.deepEqual(xyz(f), [1876, 4619, 1]);
  assert.ok(f.animations.some(({ id }) => id === 828));
  assert.ok(game(f, "You climb up the rope."));
});

test("using a rope on the rocks secures it in the same box", (t) => {
  const f = actor(t, { stage: 5, at: [1876, 4621, 1], items: [ROPE] });
  assert.equal(PM.emitItemOnObject(objectEvent(f, 10036, [1876, 4620, 1], { itemId: ROPE, item: f.player.getInventory().getItems()[0],
    itemSlot: 0, interfaceType: 0 })), true);
  assert.equal(h.shown(f)?.text, "You secure some rope to the rock.");
  assert.equal(varbit(f, ROPE_VARBIT), 1);
  assert.deepEqual(xyz(f), [1876, 4621, 1]);
});

test("the low wall is an exact move between 1884 and 1882 (ticks 2297, 2374)", async (t) => {
  const f = actor(t, { stage: 5, at: [1884, 4620, 1] });
  const over = () => PM.emitObjectInteraction(objectEvent(f, 10035, [1883, 4620, 1], { clickType: 1, option: "Climb-over" }));
  assert.equal(over(), true);
  h.ticks(f, 4);
  assert.deepEqual(xyz(f), [1882, 4620, 1]);
  assert.ok(f.animations.some(({ id }) => id === 839));
  assert.ok(game(f, "You climb over the wall."));
  over();
  h.ticks(f, 4);
  assert.deepEqual(xyz(f), [1884, 4620, 1]);
});

test("the wall supports move a handhold every two ticks, and a fall lands under the handhold reached", async (t) => {
  const strong = actor(t, { stage: 5, at: [1901, 4613, 1] });
  strong.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99);
  strong.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, 99, false);
  assert.equal(PM.emitObjectInteraction(objectEvent(strong, 10033, [1905, 4612, 1], { clickType: 1, option: "Climb" })), true);
  h.ticks(strong, 6);
  const part = xyz(strong);
  assert.ok(part[0] > 1901 && part[0] < 1911 && part[1] === 4612 && part[2] === 1, `part way along: ${part}`);
  h.ticks(strong, 24);
  assert.deepEqual(xyz(strong), [1911, 4612, 1]);
  const played = strong.animations.map(({ id }) => id);
  assert.deepEqual([played.filter((id) => id === 1121).length, played.filter((id) => id === 1122).length,
    played.filter((id) => id === 1124).length], [1, 8, 1], "first, middle and last handholds");

  const weak = actor(t, { stage: 5, at: [1901, 4613, 1] });
  weak.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 20);
  weak.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 20, false);
  const roll = Math.random;
  Math.random = () => 0.99;
  try {
    assert.equal(PM.emitObjectInteraction(objectEvent(weak, 10033, [1905, 4612, 1], { clickType: 1, option: "Climb" })), true);
  } finally { Math.random = roll; }
  h.ticks(weak, 10);
  assert.deepEqual(xyz(weak), [1902, 4612, 0], "the first leap fails: down under the first handhold");
  assert.ok(weak.animations.some(({ id }) => id === 1123), "the fall");
  weak.player.getCombat().getHitQueue().process();
  assert.equal(weak.player.getHitpoints(), 15);
});

/** The tile of a light door's loc on the ground floor. */
function doorTile(id) {
  for (let x = 1850; x <= 1920; x++) for (let y = 4605; y <= 4675; y++) {
    if (h.core.MapObjects.getObjectsAt(new h.core.Location(x, y, 0), null).some((o) => o.getId() === id)) return [x, y];
  }
  throw new Error(`no loc ${id}`);
}
