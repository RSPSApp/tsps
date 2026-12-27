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
const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");

const STATE = "mournings-end-part-ii:light-puzzle";
const PANEL = 635, ROTATE = 18, REMOVE = 19;
const DOOR_2_16_WEST = 1162, DOOR_2_16_NORTH = 1161, DOOR_1_C = 1158, DOOR_1_B = 1157;
const TRAY_MIRRORS = 1106, TRAY_FILLED = 1112, PARTS_2 = 1113, LIGHT_DOOR_PASSED = 1330, BEAM_2_7_9 = 1203, BEAM_2_9_UP = 1220;
const CROSS_2_12 = 1271, BEAM_1_D_WEST = 1251; // mourning_pillar_light_cross_2_12, mourning_light_temple_1_d_west
const BEAM_1_6_WEST = 1168, BEAM_1_6_11 = 1170, ROPE_VARBIT = 1328;
const WHITE = 7, CYAN_LIGHT = 4;
let beams, MIRROR, YELLOW, CYAN, BLUE, ROPE, random;

before(async () => {
  h.key = "mournings_end_part_ii";
  await h.setup([[1792, 4608], [1856, 4608], [1792, 4672], [1856, 4672]]);
  const { CacheDefinitions, ItemIdentifiers, Misc } = h.core;
  beams = createBeams(CacheDefinitions.getVarbitNames());
  MIRROR = ItemIdentifiers.HAND_MIRROR;
  YELLOW = ItemIdentifiers.YELLOW_CRYSTAL;
  CYAN = ItemIdentifiers.CYAN_CRYSTAL;
  BLUE = ItemIdentifiers.BLUE_CRYSTAL;
  ROPE = ItemIdentifiers.ROPE;
  random = Misc.getRandom;
});
after(() => { h.core.Misc.getRandom = random; return h.teardown(); });

function actor(t, { stage = 5, at = [1909, 4638, 1], items = [], attributes = {} } = {}) {
  const f = h.actor(t, { at, stage, done: [], items, attributes });
  // Every sound the player is sent, as [id, loops, delay] (sendSound goes through sendSoundEffect).
  const sender = f.player.getPacketSender();
  f.soundArgs = [];
  const original = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (...args) => {
    f.soundArgs.push(args);
    return original(...args);
  };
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
/** The first pull of the dispenser's lever, which fills the tray (ticks 690-697). */
async function firstPull(f) {
  collectTray(f);
  await h.choose(f, "Pull the lever.");
  await h.choose(f, "Pull it.");
  await h.continueLine(f);
}
/** A box with "Click here to continue": it shows the line, and a continue click closes it. */
async function continues(f, text) {
  assert.equal(h.shown(f)?.text, text);
  await h.continueLine(f);
  assert.notEqual(h.shown(f)?.text, text, `continue closes "${text}"`);
}
const sounds = (f) => f.soundArgs.map(([id]) => id);
/** The kind of box open: a plain, item or two-item box. */
const boxKind = (f) => f.player.getDialogueManager().getCurrent?.()?.constructor?.name;

/** The death-altar setting: Quest Helper's final pillars, with 2_9's picture 5 turning the light from below north. */
const SOLVED_PILLARS = {
  "2_9": 5, "2_7": 3, "1_7": 6, "1_6": "fractured_v", "1_3": 5, "1_11": "fractured_h", "1_10": 4, "1_12": 6,
  "2_3": "yellow", "3_3": 4, "3_1": 2, "3_8": 1, "1_b": 6, "3_6": 1, "3_5": "blue", "3_10": 4, "3_11": 1, "3_12": 4,
};
const ALL_CHESTS = { 1113: 1, 1114: 1, 1115: 1, 1116: 1, 1117: 1 };
const SOLVED = { pillars: SOLVED_PILLARS, opened: ALL_CHESTS, rope: false, seeded: true };

test("the tray is empty until the lever's first pull, which fills it; it opens nothing by itself (ticks 690-697)", async (t) => {
  const f = actor(t, { stage: 5 });
  assert.equal(varbit(f, BEAM_2_7_9), WHITE, "until the first pull the light runs from 2_9 to 2_7 (tick 656)");
  // A chest opened before the first pull gives its parts, but it is no pull: the tray stays empty and the light stays
  // put, also after a relog.
  const { MapObjects, Location } = h.core;
  const blueAt = new Location(1858, 4613, 0);
  const chestClick = (id, option) => PM.emitObjectInteraction({ ...objectEvent(f, id, [1858, 4613, 0], { clickType: 1, option }),
    object: MapObjects.get(id, blueAt, null) });
  f.player.setLocation(loc(f, 1857, 4613, 0));
  assert.equal(chestClick(9758, "Open"), true);
  h.tick(f);
  assert.equal(amount(f, BLUE), 1);
  await continues(f, "You find a blue crystal.");
  assert.ok(MapObjects.get(9757, blueAt, null), "the blue crystal's chest stands open");
  assert.equal(chestClick(9757, "Shut"), true);
  assert.ok(MapObjects.get(9758, blueAt, null) && !MapObjects.get(9757, blueAt, null), "and shut again");
  assert.equal(varbit(f, TRAY_FILLED) || 0, 0, "a chest does not fill the tray");
  assert.equal(varbit(f, BEAM_2_7_9), WHITE, "nor turn the light round");
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f, TRAY_FILLED) || 0, 0, "nor does it after a relog");
  assert.equal(varbit(f, BEAM_2_7_9), WHITE);
  assert.equal(varbit(f, BEAM_2_9_UP) || 0, 0);
  const locAnims = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendObjectAnimation", (object, animation) => {
    const at = object.getLocation();
    locAnims.push([object.getId(), at.getX(), at.getY(), at.getZ(), animation.getId(), f.tick]);
    return sender;
  });
  const empty = collectTray(f);
  assert.equal(empty.title, "There is nothing in the tray...");
  assert.equal(empty.text, "Pull the lever.|Do nothing.");
  assert.equal(varbit(f, TRAY_FILLED) || 0, 0);
  await h.choose(f, "Pull the lever.");
  assert.equal(h.shown(f).title, "Pulling the lever will reset the light maze.");
  await h.choose(f, "Pull it.");
  await continues(f, "You pull the lever.");
  assert.equal(varbit(f, BEAM_2_7_9) || 0, 0, "the pull turns the light round (697)");
  assert.equal(varbit(f, BEAM_2_9_UP), WHITE, "an empty 2_9 then sends the light from below up into the roof (697)");
  const pulledOn = f.animations.find(({ id }) => id === 2140)?.tick;
  assert.deepEqual(locAnims, [[9749, 1913, 4639, 1, 2734, pulledOn]], "the lever loc moves with the player's pull (697)");
  assert.equal(varbit(f, TRAY_FILLED), 1);
  const tray = collectTray(f);
  assert.equal(tray.title, "There are 4 mirrors and 1 crystal in the tray...");
  assert.equal(varbit(f, TRAY_MIRRORS), 4);
  assert.equal(varbit(f, DOOR_1_C), 0);
  assert.equal(varbit(f, DOOR_1_B), 0);
  const before = sounds(f).length;
  await h.choose(f, "Take everything.");
  assert.equal(amount(f, MIRROR), 4);
  assert.equal(amount(f, YELLOW), 1);
  assert.equal(varbit(f, TRAY_MIRRORS), 0);
  await continues(f, "You take 5 items from the tray.");
  assert.deepEqual(sounds(f).slice(before), [], "taking from the tray makes no sound (1082)");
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
  await firstPull(f);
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

test("a death loses the mirrors and crystals rather than leaving them in a grave, and the tray hands them out again", async (t) => {
  const f = actor(t, { stage: 5 });
  await firstPull(f);
  collectTray(f);
  await h.choose(f, "Take everything.");
  for (const id of [MIRROR, YELLOW]) {
    const item = new h.core.Item(id, 1);
    assert.equal(PM.emitShouldKeepItemOnDeath(f.player, item), false, `${id} is not kept`);
    assert.equal(PM.emitPlayerDeathItemDrop({ player: f.player, item, kept: false }), true, `${id} is not dropped`);
  }
  const query = { player: f.player, item: new h.core.Item(MIRROR, 1) };
  PM.emitCustomEvent("items:never-kept-on-death", query);
  assert.equal(query.neverKept, true);
  // The death takes them from the pack; nothing of them is left anywhere, so the tray has the set again.
  for (const id of [MIRROR, YELLOW]) f.player.getInventory().deleteNumber(id, amount(f, id));
  assert.equal(collectTray(f).title, "There are 4 mirrors and 1 crystal in the tray...");
});

test("the dispenser works from the temple found; solving early counts once Eluned's crystal is made", async (t) => {
  const f = actor(t, { stage: 3 });
  await firstPull(f);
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
  const walked = [];
  t.mock.method(f.player, "setLocation", function (to) {
    walked.push([to.getX(), f.tick]);
    return Object.getPrototypeOf(f.player).setLocation.call(this, to);
  });
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9788, [1865, 4639, 0], { clickType: 1, option: "Pass-through" })), true);
  const busyUntil = [];
  for (let i = 0; i < 4; i++) {
    h.tick(f);
    if (ObstacleRunner.isBusy(f.player)) busyUntil.push(f.tick);
  }
  assert.equal(f.player.getLocation().getX(), 1864, "off the far side");
  assert.deepEqual(walked.map(([x]) => x), [1865, 1864], "the door's tile, then the far one");
  assert.equal(walked[0][1], walked[1][1], "both tiles in the same tick (1548)");
  assert.equal(busyUntil.at(-1), walked[0][1] + 1, "free again two ticks after the move (1550)");
  assert.ok(game(f, "You step through the white light."));
  assert.ok(sounds(f).includes(1305), "the door's sound");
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
  await continues(f, "There is a mirror trapped in this pillar. It appears to have been fused in place.");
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
  h.ticks(f, 3);
  assert.equal(f.player.getLocation().getX(), x - 1);
  assert.deepEqual(said(f).filter((text) => text.startsWith("You step through")), ["You step through the white light."]);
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

test("pillars: nothing in it, something already in it, and what comes out, each in its recorded box and sounds", async (t) => {
  const f = actor(t, { stage: 5, items: [MIRROR, YELLOW] });
  search(f, "2_7");
  await continues(f, "There is nothing in the pillar.");
  placeCrystal(f, "2_10", YELLOW);
  await continues(f, "There's already something in this pillar.");
  assert.equal(amount(f, YELLOW), 1);
  placeCrystal(f, "2_11", YELLOW);
  assert.equal(standing(f, "2_11"), "yellow");
  await h.continueLine(f);
  let before = sounds(f).length;
  search(f, "2_11");
  assert.equal(standing(f, "2_11"), undefined);
  assert.equal(amount(f, YELLOW), 1);
  assert.equal(boxKind(f), "ItemStatementDialogue", "beside the crystal (1101)");
  await continues(f, "You take the yellow crystal from the pillar.");
  assert.deepEqual(sounds(f).slice(before), [1298, 1306], "1101");
  await placeMirror(f, "2_7", 1);
  before = sounds(f).length;
  await press(f, REMOVE);
  assert.equal(amount(f, MIRROR), 1);
  await continues(f, "You take the mirror from the pillar.");
  assert.deepEqual(sounds(f).slice(before), [2581, 1306], "1661");
});

test("Rotate goes 1 to 6 through what a pillar offers; a pillar with one picture opens the panel and cannot be rotated", async (t) => {
  assert.deepEqual(beams.facings("2_6"), [1, 2, 3, 4, 5, 6], "2_6 turns 1-2-3-4 (1153-3433)");
  const offered = { "3_3": [1, 3, 4, 5, 6], "3_1": [2, 3, 6], "3_13": [1, 5, 6], "3_16": [2, 4, 5, 6], "3_8": [1, 2, 3, 5],
    "1_1": [4, 5], "3_12": [4] };
  for (const [pillar, pictures] of Object.entries(offered)) assert.deepEqual(beams.facings(pillar), pictures, pillar);
  const f = actor(t, { stage: 5, items: [MIRROR] });
  const tile = stand(f, "1_12");
  assert.equal(PM.emitItemOnObject(objectEvent(f, pillarLocId("1_12"), tile,
    { itemId: MIRROR, item: f.player.getInventory().getItems()[0], itemSlot: 0, interfaceType: 0 })), true);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), PANEL, "placing it opens the panel (4104)");
  await press(f, ROTATE);
  assert.equal(standing(f, "1_12"), 6);
  await continues(f, "This mirror cannot be rotated.");
});

test("a fractured crystal fits 1_10 and not 1_3, and every fractured-crystal line is an item box (ticks 3931, 3884)", async (t) => {
  const { FRACTURED_CRYSTAL: FRACTURED, FRACTURED_CRYSTAL_2: FRACTURED_2 } = h.core.ItemIdentifiers;
  const pictured = (f) => f.player.getDialogueManager().getCurrent?.()?.getItemId?.();
  const f = actor(t, { stage: 5, items: [FRACTURED] });
  const before = sounds(f).length;
  placeCrystal(f, "1_10", FRACTURED);
  assert.equal(standing(f, "1_10"), "fractured_h");
  assert.deepEqual(sounds(f).slice(before, before + 2), [1294, 1306], "3846");
  assert.equal(boxKind(f), "ItemStatementDialogue");
  assert.equal(pictured(f), FRACTURED);
  await continues(f, "This crystal only fits the pillar with the clear side facing north.");
  search(f, "1_10");
  assert.equal(pictured(f), FRACTURED, "3934");
  await continues(f, "You take the fractured crystal from the pillar.");
  placeCrystal(f, "1_11", FRACTURED);
  assert.equal(pictured(f), FRACTURED);
  await continues(f, "The crystal only fits the pillar with the clear side facing north."); // 3968
  const g = actor(t, { stage: 5, items: [FRACTURED_2] });
  placeCrystal(g, "1_3", FRACTURED_2);
  assert.equal(standing(g, "1_3"), undefined);
  assert.equal(amount(g, FRACTURED_2), 1);
  assert.equal(pictured(g), FRACTURED, "the refusal shows 6646, also for 6647 (3809-3961)");
  await continues(g, "The fractured crystal doesn't seem to fit right in this pillar.");
  placeCrystal(g, "1_6", FRACTURED_2);
  assert.equal(pictured(g), FRACTURED_2);
  await continues(g, "This crystal only fits the pillar with the clear side facing east."); // 3860
  assert.ok(!f.messages.concat(g.messages).some(({ text, type }) => /fractured|crystal only fits/.test(text) && type === undefined),
    "none of them is a game message only");
});

test("Search on the green crystal's pillar shows its line in a box (Wiki transcript)", async (t) => {
  const f = actor(t, { stage: 5 });
  search(f, "2_10");
  assert.equal(boxKind(f), "StatementDialogue");
  await continues(f, "There is a green crystal fused into the pillar.");
});

test("Search on a pillar that turns the light by itself says its mirror is fused, on every floor (ticks 4295, 4310)", async (t) => {
  for (const tile of [[1869, 4650, 0], [1869, 4628, 0], [1869, 4628, 2]]) {
    const f = actor(t, { stage: 5, at: [tile[0], tile[1] - 1, tile[2]] });
    assert.equal(PM.emitObjectInteraction(objectEvent(f, 9973, tile, { clickType: 1, option: "Search" })), true, String(tile));
    await continues(f, "There is a mirror trapped in this pillar. It appears to have been fused in place.");
  }
});

test("a chest of light parts is one loc for everyone: open a tick after the click, each player's parts once, shut by Shut or 299 ticks later", async (t) => {
  const { MapObjects, Location } = h.core;
  const at = new Location(1917, 4613, 1);
  const closedLoc = () => MapObjects.get(9754, at, null), openLoc = () => MapObjects.get(9753, at, null);
  assert.ok(closedLoc() && !openLoc(), "the closed chest stands on the map");
  const click = (p, id, option) => PM.emitObjectInteraction({ ...objectEvent(p, id, [1917, 4613, 1], { clickType: 1, option }),
    object: id === 9754 ? closedLoc() : openLoc() });
  const f = actor(t, { stage: 5, at: [1916, 4613, 1] });
  assert.equal(click(f, 9754, "Open"), true);
  assert.ok(f.animations.some(({ id }) => id === 536), "sequence 536 (1554)");
  assert.ok(sounds(f).includes(52), "sound 52 (1554)");
  assert.equal(amount(f, MIRROR), 0, "the parts come a tick later");
  assert.ok(!openLoc(), "so does the open chest");
  click(f, 9754, "Open");
  h.tick(f);
  assert.ok(openLoc() && !closedLoc(), "the chest stands open (1555)");
  assert.equal(amount(f, MIRROR), 2);
  assert.equal(amount(f, CYAN), 1);
  assert.equal(varbit(f, PARTS_2), 1);
  assert.equal(boxKind(f), "DoubleItemStatementDialogue", "the crystal and a mirror (1555)");
  await continues(f, "You find a cyan crystal and two mirrors.");
  assert.equal(click(f, 9753, "Search"), true, "the open chest takes clicks");
  await continues(f, "The chest is empty.");
  assert.equal(amount(f, MIRROR), 2);
  // A player whose chest is still full gets their own parts from the chest another opened, once.
  const g = actor(t, { stage: 5, at: [1916, 4613, 1] });
  assert.equal(click(g, 9753, "Search"), true);
  assert.equal(amount(g, MIRROR), 2);
  assert.equal(amount(g, CYAN), 1);
  assert.equal(varbit(g, PARTS_2), 1);
  await continues(g, "You find a cyan crystal and two mirrors.");
  click(g, 9753, "Search");
  assert.equal(amount(g, MIRROR), 2);
  await continues(g, "The chest is empty.");
  // Shut closes it for everyone at once, and its timer does not swap it again.
  assert.equal(click(g, 9753, "Shut"), true);
  assert.ok(closedLoc() && !openLoc(), "shut");
  h.ticks(f, 300);
  assert.ok(closedLoc() && !openLoc(), "still shut after the open time");
  // An emptied chest opens the same way with no box, and shuts itself 299 ticks after it opened (3333-3334, 3650-3949).
  const animsBefore = f.animations.length, soundsBefore = sounds(f).length;
  click(f, 9754, "Open");
  assert.ok(f.animations.slice(animsBefore).some(({ id }) => id === 536));
  assert.ok(sounds(f).slice(soundsBefore).includes(52));
  assert.equal(h.shown(f), null, "no box (3333)");
  h.tick(f);
  assert.ok(openLoc(), "open a tick later (3334)");
  assert.equal(h.shown(f), null);
  assert.equal(amount(f, MIRROR), 2, "nothing more");
  h.ticks(f, 298);
  assert.ok(openLoc(), "open 298 ticks on");
  h.tick(f);
  assert.ok(closedLoc() && !openLoc(), "shut 299 ticks after it opened");
});

test("searching the blackened crystal says it needs chipping off (tick 756)", async (t) => {
  const f = actor(t, { stage: 3, at: [1908, 4639, 2] });
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9750, [1908, 4638, 2], { clickType: 1, option: "Search" })), true);
  h.tick(f);
  await continues(f, "There are many blackened crystal shards here. They are firmly attached. You'll need something suitable to chip one off.");
});

test("the rope is secured on one click and climbed on the next (ticks 2305-2368)", async (t) => {
  const f = actor(t, { stage: 5, at: [1876, 4621, 1] });
  const climbDown = () => PM.emitObjectInteraction(objectEvent(f, 10036, [1876, 4620, 1], { clickType: 1, option: "Climb-down" }));
  assert.equal(climbDown(), true);
  await continues(f, "You need to secure a rope here before you can climb down.");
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

test("the low wall is an exact move between 1884 and 1882, its line a tick after it starts (ticks 2297-2298, 2374)", async (t) => {
  const f = actor(t, { stage: 5, at: [1884, 4620, 1] });
  const over = () => PM.emitObjectInteraction(objectEvent(f, 10035, [1883, 4620, 1], { clickType: 1, option: "Climb-over" }));
  assert.equal(over(), true);
  h.ticks(f, 4);
  assert.deepEqual(xyz(f), [1882, 4620, 1]);
  const started = f.animations.find(({ id }) => id === 839)?.tick;
  assert.notEqual(started, undefined);
  assert.equal(f.messages.find(({ text }) => text === "You climb over the wall.")?.tick, started + 1, "a tick after the start (2298)");
  assert.ok(game(f, "You climb over the wall."));
  assert.deepEqual(f.soundArgs.find(([id]) => id === 2454)?.slice(0, 3), [2454, 3, 4], "3 loops, delay 4 (2297)");
  over();
  h.ticks(f, 4);
  assert.deepEqual(xyz(f), [1884, 4620, 1]);
});

test("the wall supports move a handhold every two ticks facing south, and a fall carries on to the next handhold and lands under it", async (t) => {
  const moves = (f) => {
    const seen = [];
    t.mock.method(f.player, "setForceMovement", function (movement) {
      if (movement) seen.push([movement.getSpeed(), movement.getDirection()]);
      return Object.getPrototypeOf(f.player).setForceMovement.call(this, movement);
    });
    return seen;
  };
  const strong = actor(t, { stage: 5, at: [1901, 4613, 1] });
  strong.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99);
  strong.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, 99, false);
  const seen = moves(strong);
  assert.equal(PM.emitObjectInteraction(objectEvent(strong, 10033, [1905, 4612, 1], { clickType: 1, option: "Climb" })), true);
  h.ticks(strong, 6);
  const part = xyz(strong);
  assert.ok(part[0] > 1901 && part[0] < 1911 && part[1] === 4612 && part[2] === 1, `part way along: ${part}`);
  h.ticks(strong, 24);
  assert.deepEqual(xyz(strong), [1911, 4612, 1]);
  const played = strong.animations.map(({ id }) => id);
  assert.deepEqual([played.filter((id) => id === 1121).length, played.filter((id) => id === 1122).length,
    played.filter((id) => id === 1124).length], [1, 8, 1], "first, middle and last handholds");
  assert.equal(seen.length, 10);
  assert.deepEqual(seen.map(([, dir]) => dir), Array(10).fill(2), "facing south all the way (angle 0)");
  assert.deepEqual(seen.map(([speed]) => speed), [0, ...Array(9).fill(46)], "only the first move takes the whole two ticks");

  const fall = (at) => {
    const weak = actor(t, { stage: 5, at });
    weak.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 20);
    weak.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 20, false);
    const roll = Math.random;
    Math.random = () => 0.99;
    try {
      assert.equal(PM.emitObjectInteraction(objectEvent(weak, 10033, [1905, 4612, 1], { clickType: 1, option: "Climb" })), true);
    } finally { Math.random = roll; }
    h.ticks(weak, 10);
    return weak;
  };
  const east = fall([1901, 4613, 1]);
  assert.deepEqual(xyz(east), [1903, 4612, 0], "the first leap fails: on to the second handhold, and down under it (1209-1211)");
  assert.ok(east.animations.some(({ id }) => id === 1123), "the fall");
  east.player.getCombat().getHitQueue().process();
  assert.equal(east.player.getHitpoints(), 15);
  const west = fall([1911, 4613, 1]);
  assert.deepEqual(xyz(west), [1909, 4612, 0]);
  assert.deepEqual(west.animations.map(({ id }) => id).filter((id) => id >= 1117 && id <= 1124), [1117, 1119],
    "westward: 1117 first, 1119 on the fall (1572, 1574)");
});

/** The tile of a light door's loc on the ground floor. */
function doorTile(id) {
  for (let x = 1850; x <= 1920; x++) for (let y = 4605; y <= 4675; y++) {
    if (h.core.MapObjects.getObjectsAt(new h.core.Location(x, y, 0), null).some((o) => o.getId() === id)) return [x, y];
  }
  throw new Error(`no loc ${id}`);
}
