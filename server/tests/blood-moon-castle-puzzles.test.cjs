// Run after `yarn build`: node --test tests/blood-moon-castle-puzzles.test.cjs
//
// The Blood Moon Rises: the lab refiner and basin, the chapel basins, and the clicks live answers with a recorded line
// (rsprox 4288 ticks 4683, 14029-14270, 14760, 14901, 15701-15704; other-submissions/Blood_moon_rises_p1.txt
// ticks 2447-2464, 5720-5744, 6085-6129; rsprox 226/1636 ticks 5137-5147). Real quest plugins, player, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const WATER = 33774, BLOOD = 33775, ESSENCE = 33776, ORE = 33777, CHEMICAL_VIAL = 33778;
const REFINER = 61709, LAB_BASIN = 61707;
const LAB_PANEL = 15534, REFINER_SLOT = 15544;
const SMOKE = 33769, SHADOW = 33770, BLOOD_POTION = 33771, ICE = 33772;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2520, 7385], [2383, 7390], [2482, 7412], [2583, 7850], [2585, 7861], [3535, 9768]], { definitions: true });
});
after(() => h.teardown());

const castleActor = (t, at, items = []) => h.actor(t, { at, stage: 40, items,
  attributes: { [`${Q}castle-native-stage`]: 74 } });
const varbits = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);

async function use(f, itemId, objectId, [x, y]) {
  await h.dispatch(f, { type: "item_on_object", itemId, slot: slotOf(f, itemId), widgetId: 149 << 16, objectId, x, y });
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  const text = h.shown(f)?.text;
  if (text) await h.continueLine(f);
  return text;
}

test("the refiner pairs two ingredients, refuses a second of the same, and the basin overflows past 53", async (t) => {
  const f = castleActor(t, [2520, 7384, 0],
    [WATER, WATER, WATER, WATER, BLOOD, BLOOD, BLOOD, BLOOD, ESSENCE, ESSENCE, ESSENCE, ESSENCE, ESSENCE, ORE]);
  const refiner = (item) => use(f, item, REFINER, [2520, 7385]);
  const pour = () => use(f, CHEMICAL_VIAL, LAB_BASIN, [2518, 7389]);

  assert.equal(await refiner(WATER), "You place a vial of water into the refiner.");
  assert.equal(await refiner(WATER), "You've already placed a vial of water into the refiner.");
  assert.equal(await refiner(ESSENCE),
    "You place a piece of pure essence into the refiner. After a moment, a slot opens with a chemical vial in it. You take it.");
  assert.equal(await refiner(BLOOD), "You place a vial of blood into the refiner.");
  assert.equal(await refiner(ORE),
    "You place a chunk of daeyalt ore into the refiner. After a moment, a slot opens with a chemical vial in it. You take it.");
  assert.deepEqual(varbits(f, REFINER_SLOT), [1, 0, 2, 0], "the slot shows water, empties, shows blood, empties");

  assert.equal(await pour(), "You pour the potion into the basin and the panel next to it updates to read 6/53 HP.");
  assert.equal(await pour(), "You pour the potion into the basin and the panel next to it updates to read 48/53 HP.");
  await refiner(WATER);
  await refiner(ESSENCE);
  assert.equal(await pour(),
    "You pour the potion into the basin, but it violently overflows and the panel next to it updates to read 0/53 HP.");
  assert.deepEqual(varbits(f, LAB_PANEL), [6, 48, 54, 0]);

  for (const pair of [[BLOOD, ESSENCE], [BLOOD, ESSENCE], [BLOOD, WATER], [WATER, ESSENCE]]) {
    for (const item of pair) await refiner(item);
  }
  assert.match(await pour(), /read 17\/53 HP/);
  assert.match(await pour(), /read 34\/53 HP/);
  assert.match(await pour(), /read 47\/53 HP/);
  assert.equal(await pour(), "You pour the potion into the basin and hear a click come from the nearby door as you do so.");
  assert.deepEqual(varbits(f, LAB_PANEL).slice(-4), [17, 34, 47, 53]);

  const relog = { calls: f.calls.length };
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(f.calls.slice(relog.calls).filter((c) => c.name === "sendVarbit" && [LAB_PANEL, REFINER_SLOT].includes(c.args[0]))
    .map((c) => c.args), [[LAB_PANEL, 53], [REFINER_SLOT, 0]], "login shows the panel as it was left");
});

test("the refiner's Inspect reads its two slots", async (t) => {
  const f = castleActor(t, [2520, 7384, 0]);
  await h.clickObject(f, REFINER, [2520, 7385]);
  assert.equal(h.shown(f).text,
    "The equipment here looks to be for refining chemicals. There are two slots that you can presumably put things into.");
});

test("each chapel basin fills its own varbit; a potion on another or a filled basin is not taken", async (t) => {
  const f = castleActor(t, [2383, 7390, 0], [BLOOD_POTION, BLOOD_POTION, SMOKE, ICE, SHADOW]);
  assert.equal(await use(f, BLOOD_POTION, 61702, [2380, 7384]), undefined, "no made-up refusal");
  assert.equal(f.player.getInventory().getAmount(BLOOD_POTION), 2, "the potion stays in the bag");
  assert.equal(await use(f, BLOOD_POTION, 61704, [2380, 7389]), "You pour the potion into the basin and hear a click as you do so.");
  await use(f, SMOKE, 61702, [2380, 7384]);
  await use(f, ICE, 61705, [2387, 7384]);
  assert.equal(await use(f, SHADOW, 61703, [2387, 7389]),
    "You pour the potion into the basin and hear a click come from the nearby altar as you do so.");
  assert.deepEqual([15529, 15527, 15530, 15528].map((id) => varbits(f, id)), [[1], [1], [1], [1]]);
  const before = f.messages.length;
  assert.equal(await use(f, BLOOD_POTION, 61704, [2380, 7389]), undefined);
  assert.equal(f.player.getInventory().getAmount(BLOOD_POTION), 1, "a filled basin takes no second potion");
  assert.ok(f.messages.slice(before).some((m) => m.text === "Nothing interesting happens."), "the engine's default answer");
});

test("Ranis's cracked wall reads its crack while unbroken", async (t) => {
  const f = castleActor(t, [2483, 7412, 0]);
  await h.clickObject(f, 61612, [2482, 7412]);
  assert.equal(h.shown(f).text,
    "The wall has a large crack in it. It might be possible to get through it, though it would take something rather strong to do so.");
});

const huntActor = (t, at, hunt = {}) => h.actor(t, { at, stage: 50, attributes: { [`${Q}blood-hunt`]: hunt } });

test("the Sangvesti bookshelf needs one free slot and can be searched again after making room", async (t) => {
  const f = huntActor(t, [2584, 7862, 0], { crankStarted: true, crankTurns: 4 });
  const inventory = f.player.getInventory();
  const { SPADE, DUSTY_BOOK } = h.core.ItemIdentifiers;
  inventory.adds(SPADE, 28);
  assert.equal(inventory.getFreeSlots(), 0);
  const search = () => h.clickObject(f, 61818, [2585, 7861]);
  await search();
  assert.equal(inventory.getAmount(DUSTY_BOOK), 0);
  assert.ok(!h.shown(f), "no book-taken dialogue when the pack is full");
  assert.ok(f.messages.some((m) => m.text === "You don't have enough inventory space."));

  inventory.deleteNumber(SPADE, 1);
  assert.equal(inventory.getFreeSlots(), 1);
  await search();
  assert.equal(inventory.getAmount(DUSTY_BOOK), 1);
  assert.match(h.shown(f)?.text ?? "", /You take the book from the shelf/);
  await h.continueLine(f);
  await search();
  assert.equal(h.shown(f)?.text, "There's nothing more to find here.");
  assert.equal(inventory.getAmount(DUSTY_BOOK), 1);
});

test("the Sangvesti door, bookshelf and chapel altar answer with the recorded lines", async (t) => {
  const door = huntActor(t, [2587, 7856, 0]);
  await h.dispatch(door, { type: "object_option", id: 61844, x: 2587, y: 7857, clickType: 1 });
  h.ticks(door, 5);
  assert.ok(door.messages.some((m) => m.text === "The door is securely locked, but perhaps you can find some way nearby to unlock it."),
    JSON.stringify(door.messages));

  // rsprox 239/4288: the book is taken at tick 14843, before the first click on the crank outside (tick 15065), so it does
  // not wait for the crank. Here the crank is part turned.
  const shelf = huntActor(t, [2584, 7862, 0], { crankStarted: true, crankTurns: 3 });
  await h.clickObject(shelf, 61818, [2585, 7861]);
  assert.match(h.shown(shelf)?.text ?? "", /^The bookshelf contains a number of dusty looking books/);
  assert.equal(shelf.player.getInventory().getAmount(h.core.ItemIdentifiers.DUSTY_BOOK), 1);
  await h.continueLine(shelf);
  await h.clickObject(shelf, 61818, [2585, 7861]);
  assert.equal(h.shown(shelf).text, "There's nothing more to find here.");

  const altar = huntActor(t, [2580, 7847, 0]);
  const skills = altar.player.getSkillManager();
  skills.setMaxLevels(h.core.Skill.PRAYER, 99);
  skills.setCurrentLevel(h.core.Skill.PRAYER, 94, false);
  await h.clickObject(altar, 61446, [2580, 7848]);
  assert.equal(h.shown(altar).title, "This altar seems dedicated to a very specific type of prayer...");
  await h.choose(altar, "Pray to the altar.");
  assert.ok(altar.messages.some((m) => m.text.includes("your faith isn't strong enough for this desolate place")));
  assert.equal(skills.getCurrentLevel(h.core.Skill.PRAYER), 71, "94 -> 71 as recorded");
  assert.ok(altar.animations.some((a) => a.id === 645));
});

const wallActor = (t, pickaxe, mining) => {
  const f = h.actor(t, { at: [3536, 9768, 0], items: [pickaxe] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.MINING, mining);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.MINING, mining, false);
  return f;
};

test("a pickaxe clears the strange wall's rubble for good; the cave then needs 93 Agility", async (t) => {
  const f = wallActor(t, h.core.ItemIdentifiers.BRONZE_PICKAXE, 86); // p1's Mining
  await h.clickObject(f, 43840, [3535, 9768]);
  assert.equal(h.shown(f).text, "A strange wall which appears to have rubble blocking it, perhaps it can be cleared away?");
  await h.continueLine(f);
  assert.equal(h.shown(f).title, "Would you like to swing your pick at this wall?");
  await h.choose(f, "Yes");
  assert.ok(f.messages.some((m) => m.text === "You swing your pick at the wall."));
  assert.ok(f.animations.some((a) => a.id === 6753), "the bronze pickaxe's wall animation");
  assert.deepEqual(varbits(f, 13719), []);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f).text, "You reveal a tunnel behind the wall.");
  assert.deepEqual(varbits(f, 13719), [1]);
  await h.continueLine(f);
  await h.clickObject(f, 43840, [3535, 9768]);
  assert.equal(h.shown(f).text, "You need an Agility level of 93 to do that.");
});

test("the strange wall needs 78 Mining to swing at it (the Wiki)", async (t) => {
  const f = wallActor(t, h.core.ItemIdentifiers.RUNE_PICKAXE, 77);
  await h.clickObject(f, 43840, [3535, 9768]);
  assert.equal(h.shown(f).text, "A strange wall which appears to have rubble blocking it, perhaps it can be cleared away?");
  await h.continueLine(f);
  assert.equal(h.shown(f), null, "no question below 78 Mining");
  h.ticks(f, 10);
  assert.deepEqual(varbits(f, 13719), []);
  assert.ok(!f.messages.some((m) => m.text === "You swing your pick at the wall."));
});

test("the infernal pickaxe swings at the strange wall with its wall animation", async (t) => {
  const f = wallActor(t, h.core.ItemIdentifiers.INFERNAL_PICKAXE, 99);
  await h.clickObject(f, 43840, [3535, 9768]);
  await h.continueLine(f);
  await h.choose(f, "Yes");
  // rsprox_transcripts/226/1636.txt tick 5140 (members world): human_mining_infernal_pickaxe_wall.
  assert.ok(f.animations.some((a) => a.id === 4481), JSON.stringify(f.animations));
});
