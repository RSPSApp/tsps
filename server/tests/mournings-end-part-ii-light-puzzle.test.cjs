// Run after `yarn build`: node --test tests/mournings-end-part-ii-light-puzzle.test.cjs
//
// The Temple of Light's light puzzle (Mourning's End Part II): the dispenser hands out the earned mirrors and
// crystals without opening anything, mirrors rotate through interface 635, beams light the doors for the
// complementary colour, the final pillar lights the altar door, chests give their parts once, and a save already
// past the puzzle keeps the solved temple. Solutions: OSRS Wiki "Mourning's End Part II" chest list and Quest
// Helper's pillar steps; ids and varbits from the cache.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const createBeams = require("../plugins/quests/mourningsendpartii/LightBeams.MourningsEndPartII");

const STATE = "mournings-end-part-ii:light-puzzle";
const PANEL = 635, ROTATE = 18;
const DOOR_2_16_WEST = 1162, DOOR_2_16_NORTH = 1161, DOOR_1_C = 1158, DOOR_1_B = 1157;
const TRAY_MIRRORS = 1106, PARTS_2 = 1113, LIGHT_DOOR_PASSED = 1330, BEAM_2_7_9 = 1203;
const CROSS_2_12 = 1271, BEAM_1_D_WEST = 1251; // mourning_pillar_light_cross_2_12, mourning_light_temple_1_d_west
let beams, MIRROR, YELLOW, CYAN, random;

before(async () => {
  h.key = "mournings_end_part_ii";
  await h.setup([[1792, 4608], [1856, 4608], [1792, 4672], [1856, 4672]]);
  const { CacheDefinitions, ItemIdentifiers, Misc } = h.core;
  beams = createBeams(CacheDefinitions.getVarbitNames());
  MIRROR = ItemIdentifiers.HAND_MIRROR;
  YELLOW = ItemIdentifiers.YELLOW_CRYSTAL;
  CYAN = ItemIdentifiers.CYAN_CRYSTAL;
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

const SOLVED = {
  pillars: {
    "2_9": 1, "2_7": 3, "1_7": 6, "1_6": "fractured_v", "1_3": 5, "1_11": "fractured_h", "1_10": 4, "1_12": 6,
    "2_3": "yellow", "3_3": 4, "3_1": 2, "3_8": 1, "1_b": 6, "3_6": 1, "3_5": "blue", "3_10": 4, "3_11": 1, "3_12": 4,
  },
  opened: { 1113: 1, 1114: 1, 1115: 1, 1116: 1, 1117: 1 }, rope: false, seeded: true,
};

test("the dispenser hands out the first set and opens nothing by itself", async (t) => {
  const f = actor(t, { stage: 5 });
  const tray = collectTray(f);
  assert.equal(tray.title, "There are 4 mirrors and 1 crystal in the tray...");
  assert.equal(varbit(f, TRAY_MIRRORS), 4);
  assert.equal(varbit(f, DOOR_1_C), 0);
  assert.equal(varbit(f, DOOR_1_B), 0);
  await h.choose(f, "Take everything.");
  assert.equal(amount(f, MIRROR), 4);
  assert.equal(amount(f, YELLOW), 1);
  assert.equal(varbit(f, TRAY_MIRRORS), 0);
  // Pulling the lever resets the beams, crossings included, and puts the placed pieces back in the tray.
  // 2_11 turning the beam east sends it across the broken pillar at 2_12.
  await placeMirror(f, "2_9", 1);
  assert.equal(varbit(f, BEAM_2_7_9), 7);
  await placeMirror(f, "2_7", 1);
  await placeMirror(f, "2_6", 2);
  await placeMirror(f, "2_11", 1);
  assert.equal(varbit(f, CROSS_2_12), 14, "white light east-west across 2_12");
  await press(f, 1);
  collectTray(f);
  await h.choose(f, "Pull the lever.");
  await h.choose(f, "Pull it.");
  for (const pillar of ["2_9", "2_7", "2_6", "2_11"]) assert.equal(standing(f, pillar), undefined, pillar);
  assert.equal(varbit(f, BEAM_2_7_9) || 0, 0);
  assert.equal(varbit(f, CROSS_2_12) || 0, 0, "the crossing goes out with its beam");
  assert.equal(amount(f, MIRROR), 0);
  // The four placed mirrors are back in the tray.
  assert.equal(h.shown(f).title, "There are 4 mirrors in the tray...");
  assert.equal(varbit(f, TRAY_MIRRORS), 4);
});

test("the first chest's setting opens only the blue door, and relogging keeps it", async (t) => {
  const f = actor(t, { stage: 5, items: [MIRROR, MIRROR, MIRROR, MIRROR, YELLOW] });
  assert.equal(varbit(f, DOOR_2_16_WEST), 0);
  await placeMirror(f, "2_9", 1);
  assert.equal(varbit(f, DOOR_2_16_WEST), 0, "one mirror lights no door");
  await placeMirror(f, "2_7", 1);
  await placeMirror(f, "2_6", 2);
  await placeMirror(f, "2_15", 1);
  assert.equal(varbit(f, DOOR_2_16_WEST), 0, "no yellow crystal, no blue door");
  placeCrystal(f, "2_11", YELLOW);
  assert.equal(varbit(f, DOOR_2_16_WEST), 1, "yellow light opens the blue door");
  assert.equal(varbit(f, DOOR_2_16_NORTH), 0);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f, DOOR_2_16_WEST), 1, "still open after relog");
  assert.equal(standing(f, "2_15"), 1);
  // The lever puts the blue door back out.
  await press(f, 1);
  collectTray(f);
  await h.choose(f, "Pull the lever.");
  await h.choose(f, "Pull it.");
  assert.equal(varbit(f, DOOR_2_16_WEST), 0, "the blue door closes on a reset");
});

test("the solved setting lights the altar door, passes it, and stays per player", async (t) => {
  const f = actor(t, { stage: 5, attributes: { [STATE]: SOLVED } });
  assert.equal(h.stage(f), 6, "solving advances the quest to the puzzle stage");
  assert.equal(varbit(f, DOOR_1_C), 1);
  assert.equal(varbit(f, DOOR_1_B), 0, "the red light goes west, not east");
  // Another player in the same temple sees their own, unsolved beams.
  const g = actor(t, { stage: 5 });
  assert.equal(varbit(g, DOOR_1_C), 0);
  // East of the altar door, through it to the altar side.
  f.player.setLocation(loc(f, 1866, 4639, 0));
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9788, [1865, 4639, 0], { clickType: 1, option: "Pass-through" })), true);
  h.tick(f);
  assert.equal(f.player.getLocation().getX(), 1864);
  assert.equal(varbit(f, LIGHT_DOOR_PASSED), 1);
  assert.equal(varbit(f, BEAM_1_D_WEST), 7);
  // Turning the central mirror east (Quest Helper's "turn the pillar's mirror east") sends the red light to the
  // cyan door instead: it opens, and the final beam and the altar door go out.
  search(f, "1_b");
  await press(f, ROTATE);
  assert.equal(standing(f, "1_b"), 4);
  assert.equal(varbit(f, DOOR_1_B), 1);
  assert.equal(varbit(f, DOOR_1_C), 0);
  assert.equal(varbit(f, BEAM_1_D_WEST) || 0, 0);
});

test("a save already past the puzzle keeps the solved temple on login", async (t) => {
  const f = actor(t, { stage: 7 });
  assert.equal(varbit(f, DOOR_1_C), 1);
  assert.equal(standing(f, "2_9"), 1);
  assert.equal(varbit(f, PARTS_2), 1);
});

test("a chest of light parts gives its contents once", async (t) => {
  const f = actor(t, { stage: 5, at: [1916, 4613, 1] });
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9754, [1917, 4613, 1], { clickType: 1, option: "Open" })), true);
  h.tick(f);
  assert.equal(amount(f, MIRROR), 2);
  assert.equal(amount(f, CYAN), 1);
  assert.equal(varbit(f, PARTS_2), 1);
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9754, [1917, 4613, 1], { clickType: 1, option: "Open" })), true);
  h.tick(f);
  assert.equal(amount(f, MIRROR), 2);
  assert.equal(amount(f, CYAN), 1);
});

test("searching the blackened crystal shows its detail", async (t) => {
  const f = actor(t, { stage: 3, at: [1908, 4639, 2] });
  assert.equal(PM.emitObjectInteraction(objectEvent(f, 9750, [1908, 4638, 2], { clickType: 1, option: "Search" })), true);
  h.tick(f);
  assert.equal(h.shown(f)?.text, "A blackened crystal sample.");
});

test("the wall supports cross at 91 agility and drop a faller to the ground floor", async (t) => {
  const strong = actor(t, { stage: 5, at: [1901, 4613, 1] });
  strong.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 99);
  strong.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, 99, false);
  assert.equal(PM.emitObjectInteraction(objectEvent(strong, 10033, [1905, 4612, 1], { clickType: 1, option: "Climb" })), true);
  h.tick(strong);
  assert.deepEqual([strong.player.getLocation().getX(), strong.player.getLocation().getY(), strong.player.getLocation().getZ()], [1911, 4613, 1]);

  const weak = actor(t, { stage: 5, at: [1901, 4613, 1] });
  weak.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 20);
  weak.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 20, false);
  const roll = Math.random;
  Math.random = () => 0.99;
  try {
    assert.equal(PM.emitObjectInteraction(objectEvent(weak, 10033, [1905, 4612, 1], { clickType: 1, option: "Climb" })), true);
  } finally { Math.random = roll; }
  h.tick(weak);
  assert.deepEqual([weak.player.getLocation().getX(), weak.player.getLocation().getY(), weak.player.getLocation().getZ()], [1905, 4613, 0]);
  assert.equal(weak.player.getHitpoints(), 15);
});
