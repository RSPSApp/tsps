// Run after `yarn build`: node --test tests/medallion-of-the-deep.test.cjs
// The Medallion of the Deep (plugins/items/MedallionOfTheDeep.plugin.js, docs/medallion-of-the-deep.md): where its eight
// fragments come from, the waterlogged journal and its crate, putting it together, and what it does when worn. The
// texts are the Wiki's transcripts, pasted here. Every click is the packet a client sends, with every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MEDALLION = 32386, JOURNAL = 32396;
const fragment = (number) => 32387 + number;
const ALL = [1, 2, 3, 4, 5, 6, 7, 8].map(fragment);
const READ = "medallion-of-the-deep:journal-read", CRAFTED = "medallion-of-the-deep:crafted";
const VARBIT_READ = 19538, VARBIT_CRAFTED = 19539; // motd_journal_read, motd_crafted
const NOTHING_OF_NOTE = "You search the crate, but find nothing of note.";
const NO_ROOM = "You don't have enough inventory space.";
const LOG = 1511; // fills a pack

const CRATE = { id: 59982, at: [3048, 2979], from: [3047, 2979, 0] };
const CORAL = { id: 59983, at: [3285, 8859], from: [3286, 8859, 1] };
const CAULDRON = { id: 59984, at: [2532, 2540], from: [2533, 2540, 0] };
const SILVER_STALL = { id: 58104, at: [1866, 3288], from: [1865, 3288, 0] };
const TEAK = { id: 40758, at: [1542, 2800], from: [1541, 2800, 0] };
const CRAB_MONUMENT = { id: 59313, at: [2066, 2608], from: [2065, 2607, 0] };
const PIRATE = 14933, ONYX_CREST = [2980, 2284, 0], PRIFDDINAS = [2095, 3684, 0];
const RACCOON = 15395, RACCOON_AT = [1893, 2986, 0];

let core, I;
before(async () => {
  await h.setup([CRATE.at, CORAL.at, CAULDRON.at, SILVER_STALL.at, TEAK.at, CRAB_MONUMENT.at, ONYX_CREST, PRIFDDINAS, RACCOON_AT, [3732, 10281], [3790, 10255]],
    { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function withRandom(t, value) {
  const random = Math.random;
  Math.random = typeof value === "function" ? value : () => value;
  t.after(() => { Math.random = random; });
}

/** A player in this place, past the login's busy ticks. */
function player(t, at, { items = [], worn = {}, attributes = {}, levels = {}, done = [] } = {}) {
  const f = h.actor(t, { at, items, done, attributes });
  for (const [skill, level] of Object.entries(levels)) {
    f.player.getSkillManager().setMaxLevels(core.Skill[skill], level);
    f.player.getSkillManager().setCurrentLevel(core.Skill[skill], level, false);
  }
  for (const [slot, id] of Object.entries(worn)) f.player.getEquipment().setItem(core.Equipment[slot], new core.Item(id, 1));
  h.ticks(f, 6);
  f.calls.length = f.messages.length = f.said.length = 0;
  f.held = (id) => f.player.getInventory().getAmount(id);
  f.lines = () => f.messages.map(({ text }) => text);
  f.close = () => { f.player.getDialogueManager().reset(); f.player.getPacketSender().sendInterfaceRemoval(); };
  return f;
}
const MADE = { attributes: { [READ]: true, [CRAFTED]: true } };
const fill = (f, free = 0) => {
  const pack = f.player.getInventory();
  while (pack.getFreeSlots() > free) pack.add(new core.Item(LOG, 1), false);
};
/** Everything the player has said to them by this click: chat lines and boxes, in one text. */
const told = (f) => [...f.lines(), ...f.said.map(({ text }) => text)].join(" | ");
const click = async (f, { id, at }, clickType = 1) => { await h.clickObject(f, id, at, clickType); h.ticks(f, 2); };
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const use = (f, a, b, slots = [slotOf(f, a), slotOf(f, b)]) => h.dispatch(f, {
  type: "inventory_use_on", slot: slots[0], itemId: a, target: { kind: "inventory", slot: slots[1], itemId: b },
});
const itemOption = (f, id, option, optionIndex) => h.dispatch(f, { type: "inventory_action", slot: slotOf(f, id), itemId: id, widgetId: 149 << 16, option, optionIndex });
const varbit = (f, id) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === id).map(({ args }) => args[1]);
const xp = (f, skill) => f.player.getSkillManager().getExperience(core.Skill[skill]);

// --- The journal and the crate

test("the crate gives a journal once, and it reads as a book of five entries", async (t) => {
  const f = player(t, CRATE.from);
  assert.equal(varbit(f, VARBIT_READ).length, 0);
  await click(f, CRATE);
  assert.equal(f.held(JOURNAL), 1);
  assert.match(told(f), /waterlogged journal/);
  f.messages.length = 0;
  await click(f, CRATE);
  assert.equal(f.held(JOURNAL), 1, "one journal");
  assert.deepEqual(f.lines(), [NOTHING_OF_NOTE]);

  await itemOption(f, JOURNAL, "Read", 1);
  assert.equal(f.player.getInterfaceId(), 680, "the indexed book");
  const written = f.calls.filter(({ name }) => name === "sendString").map(({ args }) => args.join(" ")).join(" | ");
  for (const text of ["Entry 1", "Entry 5"]) assert.match(written, new RegExp(text));
  assert.equal(f.player.getAttribute(READ), true);
  assert.deepEqual(varbit(f, VARBIT_READ), [1]);
});

test("a full pack leaves the journal in the crate", async (t) => {
  const f = player(t, CRATE.from);
  fill(f);
  await click(f, CRATE);
  assert.equal(f.held(JOURNAL), 0);
  assert.deepEqual(f.lines(), [NO_ROOM]);
});

test("once made, a lost medallion comes back from the crate, and only a lost one", async (t) => {
  const lost = /Against all common sense, the Medallion of the Deep has somehow found its way into this crate\. You quickly grab it before you lose it again\./;
  const f = player(t, CRATE.from, MADE);
  await click(f, CRATE);
  assert.equal(f.held(MEDALLION), 1);
  assert.match(told(f), lost);
  f.close();
  f.messages.length = f.said.length = 0;
  await click(f, CRATE);
  assert.equal(f.held(MEDALLION), 1);
  assert.deepEqual(f.lines(), [NOTHING_OF_NOTE]);
  // Worn, or in the bank, it is still the player's.
  const worn = player(t, CRATE.from, { ...MADE, worn: { AMULET_SLOT: MEDALLION } });
  await click(worn, CRATE);
  const banked = player(t, CRATE.from, MADE);
  banked.player.getBank(0).add(new core.Item(MEDALLION, 1), false);
  await click(banked, CRATE);
  for (const each of [worn, banked]) {
    assert.equal(each.held(MEDALLION), 0);
    assert.deepEqual(each.lines(), [NOTHING_OF_NOTE]);
  }
});

// --- The fragments

for (const [name, place, number, found, nothing] of [
  ["the coral reef", CORAL, 2, "You find a mysterious piece of a medallion nestled within the coral.",
    "You inspect the coral, but nothing seems to be out of the ordinary."],
  ["the Isle of Bones' cauldron", CAULDRON, 7, "You find a mysterious piece of a medallion floating within the cauldron.",
    "You inspect the cauldron. The mixture within smells horrible, but you can't work out what it is."],
]) {
  test(`${name}: a fragment for a player without it, and nothing for one with it or with the medallion made`, async (t) => {
    const f = player(t, place.from, { worn: { AMULET_SLOT: MEDALLION } });
    fill(f);
    await click(f, place);
    assert.equal(f.held(fragment(number)), 0);
    assert.deepEqual(f.lines(), [NO_ROOM]);
    f.player.getInventory().deleteNumber(LOG, 1);
    await click(f, place);
    assert.equal(f.held(fragment(number)), 1);
    assert.equal(f.said.at(-1).text, found);
    assert.equal(logged(f, fragment(number)), 1);
    f.close();
    f.player.getInventory().deleteNumber(LOG, 1);
    await click(f, place);
    assert.equal(f.held(fragment(number)), 1);
    assert.equal(f.said.at(-1).text, nothing);

    const made = player(t, place.from, { ...MADE, worn: { AMULET_SLOT: MEDALLION } });
    await click(made, place);
    assert.equal(made.held(fragment(number)), 0);
    assert.equal(made.said.at(-1).text, nothing);
  });
}

test("a fragment in the bank or on the ground is one the player has", async (t) => {
  const f = player(t, CAULDRON.from);
  f.player.getBank(0).add(new core.Item(fragment(7), 1), false);
  await click(f, CAULDRON);
  assert.equal(f.held(fragment(7)), 0);
  const dropped = player(t, CAULDRON.from);
  core.ItemOnGroundManager.registers(dropped.player, new core.Item(fragment(7), 1));
  await click(dropped, CAULDRON);
  assert.equal(dropped.held(fragment(7)), 0);
});

/** One pickpocket of a pirate here, always successful, with `roll` for every other chance. */
/** How many of this item the player's collection log has. */
const logged = (f, itemId) => require("../plugins/achievements/collectionlog/Progress.CollectionLog").obtained(f.player, itemId);

async function pick(t, f, tile, roll = 0) {
  const pirate = h.spawn(f, PIRATE, tile);
  h.tick(f);
  Math.random = () => roll;
  await f.connection.dispatch([{ type: "npc_option", index: pirate.getIndex(), clickType: 3 }]);
  for (let i = 0; i < 8; i++) h.tick(f);
  core.World.getNpcs().remove(pirate);
}

test("The Onyx Crest's pirates have the third fragment in their pockets, one time in ten, in place of the coins", async (t) => {
  withRandom(t, 0);
  const levels = { THIEVING: 99 };
  const beside = ([x, y, z]) => [x + 1, y, z];
  const f = player(t, beside(ONYX_CREST), { levels });
  await pick(t, f, ONYX_CREST);
  assert.equal(f.held(fragment(3)), 1, told(f));
  assert.equal(f.player.getInventory().getFreeSlots(), 27, "nothing else");
  assert.equal(logged(f, fragment(3)), 1);
  await pick(t, f, ONYX_CREST);
  assert.equal(f.held(fragment(3)), 1);
  assert.equal(f.player.getInventory().getFreeSlots(), 26, "the usual loot for one who has it");

  // The chance is one in ten: 0.0999 finds it and 0.1 doesn't.
  for (const [roll, found] of [[0.0999, 1], [0.1, 0]]) {
    const g = player(t, beside(ONYX_CREST), { levels });
    await pick(t, g, ONYX_CREST, roll);
    assert.equal(g.held(fragment(3)), found, `roll ${roll}`);
  }
  const elsewhere = player(t, beside(PRIFDDINAS), { levels });
  await pick(t, elsewhere, PRIFDDINAS);
  assert.equal(elsewhere.held(fragment(3)), 0, "Prifddinas' pirates have none");
  assert.equal(elsewhere.player.getInventory().getFreeSlots(), 27, "but were picked");
});

test("rogue clothing never makes two of the fragment", async (t) => {
  withRandom(t, 0);
  const worn = { HEAD_SLOT: I.ROGUE_MASK, BODY_SLOT: I.ROGUE_TOP, LEG_SLOT: I.ROGUE_TROUSERS, HANDS_SLOT: I.ROGUE_GLOVES, FEET_SLOT: I.ROGUE_BOOTS };
  const f = player(t, [2981, 2284, 0], { levels: { THIEVING: 99 }, worn });
  await pick(t, f, ONYX_CREST);
  assert.equal(f.held(fragment(3)), 1);
  assert.doesNotMatch(told(f), /twice as much loot/);
  await pick(t, f, ONYX_CREST);
  assert.match(told(f), /twice as much loot/, "the coins after it are doubled");
});

test("a killed pirate drops the third fragment on The Onyx Crest alone, for a player without it", async (t) => {
  withRandom(t, 0);
  const kill = (f, tile) => {
    const pirate = h.spawn(f, PIRATE, tile);
    h.PM.emitNpcDeath({ npc: pirate, npcId: PIRATE, killer: f.player });
    core.World.getNpcs().remove(pirate);
  };
  const dropped = (f) => core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((ground) => ground.getItem().getId() === fragment(3)).length;
  const f = player(t, [2981, 2284, 0]);
  kill(f, ONYX_CREST);
  assert.equal(dropped(f), 1);
  await null; // the log reads a roll after its handlers
  assert.equal(logged(f, fragment(3)), 1);
  kill(f, ONYX_CREST);
  assert.equal(dropped(f), 1, "it still lies there, so no second one");
  const elsewhere = player(t, [2096, 3684, 0]);
  kill(elsewhere, PRIFDDINAS);
  assert.equal(dropped(elsewhere), 0);
  assert.ok(core.ItemOnGroundManager.ownedBy(elsewhere.player.getUsername()).length > 0, "its other loot is there");
  const made = player(t, [2981, 2284, 0], MADE);
  kill(made, ONYX_CREST);
  assert.equal(dropped(made), 0);
});

test("Vatrachos Island's raccoon swaps the fourth fragment for a fruit, once", async (t) => {
  const f = player(t, [1892, 2986, 0], { items: [I.LOGS, I.BANANA, I.STRAWBERRY] });
  const raccoon = h.spawn(f, RACCOON, RACCOON_AT);
  const give = (id) => h.dispatch(f, { type: "item_on_npc", targetIndex: raccoon.getIndex(), itemId: id, slot: slotOf(f, id), widgetId: 149 << 16 });
  await give(I.LOGS); h.ticks(f, 3);
  assert.equal(f.held(I.LOGS), 1);
  assert.equal(f.held(fragment(4)), 0, "not for logs");
  await give(I.BANANA); h.ticks(f, 3);
  assert.equal(f.held(I.BANANA), 0);
  assert.equal(f.held(fragment(4)), 1);
  assert.equal(logged(f, fragment(4)), 1);
  assert.equal(f.said.at(-1).text, "The raccoon takes your fruit and drops a mysterious piece of a medallion it was holding. You take it.");
  f.close();
  f.messages.length = 0;
  await give(I.STRAWBERRY); h.ticks(f, 3);
  assert.equal(f.held(I.STRAWBERRY), 1, "the fruit is kept");
  assert.equal(f.held(fragment(4)), 1);
  assert.deepEqual(f.lines(), ["The raccoon doesn't seem hungry right now."]);
});

test("the raccoon takes every fruit its Wiki page names", async (t) => {
  const FRUIT = [1963, 5980, 1869, 5974, 22929, 5976, 247, 5972, 6883, 1984, 3162, 9994, 5504, 5982, 5984, 6469];
  for (const id of FRUIT) {
    const f = player(t, [1892, 2986, 0], { items: [id] });
    const raccoon = h.spawn(f, RACCOON, RACCOON_AT);
    await h.dispatch(f, { type: "item_on_npc", targetIndex: raccoon.getIndex(), itemId: id, slot: 0, widgetId: 149 << 16 });
    h.ticks(f, 3);
    assert.deepEqual([f.held(id), f.held(fragment(4))], [0, 1], core.ItemDefinition.forId(id).getName());
    core.World.getNpcs().remove(raccoon);
  }
});

test("a fragment is there while the medallion still needs it, wherever another plugin has it (the chest, the monument)", (t) => {
  const due = (f, itemId) => {
    const query = { player: f.player, itemId, due: null };
    h.PM.emitCustomEvent("medallion-of-the-deep:fragment-due", query);
    return query.due;
  };
  const { rollLoot, setRandom, KINDS } = require("../plugins/skills/thieving/PicklockChests.Thieving")._test;
  const kind = KINDS.find(({ key }) => key === "rusty");
  const chest = (f) => rollLoot(f.player, { kind, name: "rusty_pirate_thieving_chest_dognose" })?.getId();
  setRandom(() => 0.2); // under 1 in 4
  t.after(() => setRandom(null));
  const nothing = player(t, CRATE.from);
  assert.deepEqual([due(nothing, ALL[0]), chest(nothing)], [true, ALL[0]]);
  const has = player(t, CRATE.from, { items: [ALL[0]] });
  assert.deepEqual([due(has, ALL[0]), due(has, ALL[7])], [false, true]);
  assert.notEqual(chest(has), ALL[0]);
  const made = player(t, CRATE.from, { attributes: { [CRAFTED]: true } });
  assert.equal(due(made, ALL[0]), false, "made, and lost since");
  assert.notEqual(chest(made), ALL[0]);
});

test("preset copies are refused, by the raccoon and in the assembly", async (t) => {
  const REFUSAL = "Preset items cannot be used for this.";
  const preset = (f, id) => f.player.getInventory().getItems()[slotOf(f, id)].setMetaValue(core.Item.PRESET_META, true);
  const fed = player(t, [1892, 2986, 0], { items: [I.BANANA] });
  preset(fed, I.BANANA);
  const raccoon = h.spawn(fed, RACCOON, RACCOON_AT);
  await h.dispatch(fed, { type: "item_on_npc", targetIndex: raccoon.getIndex(), itemId: I.BANANA, slot: 0, widgetId: 149 << 16 });
  h.ticks(fed, 3);
  assert.deepEqual([fed.held(I.BANANA), fed.held(fragment(4)), fed.lines()], [1, 0, [REFUSAL]]);

  const maker = player(t, CRATE.from, { items: ALL, attributes: { [READ]: true } });
  preset(maker, ALL[3]);
  await use(maker, ALL[0], ALL[7]);
  assert.deepEqual([maker.held(MEDALLION), ALL.every((id) => maker.held(id) === 1), xp(maker, "SAILING"), maker.lines()], [0, true, 0, [REFUSAL]]);
});

test("Port Roberts' silver stall: the fifth fragment with a theft, besides the silver", async (t) => {
  const f = player(t, SILVER_STALL.from, { levels: { THIEVING: 99 } });
  // A Market Guard looks at the stall for ten ticks in thirty: these thefts fit in the twenty after he moves on.
  const { guardAt } = require("../plugins/skills/thieving/PortRobertsMarket.Thieving.js");
  const watched = () => Boolean(guardAt({ getId: () => SILVER_STALL.id }));
  for (const there of [true, false]) for (let i = 0; i < 30 && watched() !== there; i++) h.tick(f);
  const steal = async () => {
    await h.dispatch(f, { type: "object_option", id: SILVER_STALL.id, x: SILVER_STALL.at[0], y: SILVER_STALL.at[1], clickType: 2 });
    h.ticks(f, 3);
  };
  // Room for the silver alone: the fragment waits for the next theft.
  fill(f, 1);
  const line = "You find a mysterious piece of a medallion tucked away between all the silver!";
  await steal();
  assert.equal(f.player.getInventory().getFreeSlots(), 0, told(f));
  assert.equal(f.held(fragment(5)), 0);
  assert.ok(!f.lines().includes(line));
  h.ticks(f, 5); // the same click's next theft finds the pack full, and ends the stealing
  f.player.getInventory().deleteNumber(LOG, 3);
  await steal();
  assert.equal(f.held(fragment(5)), 1, told(f));
  assert.equal(logged(f, fragment(5)), 1);
  assert.equal(f.player.getInventory().getFreeSlots(), 1, "and the stall's own loot");
  assert.equal(f.lines().filter((text) => text === line).length, 1);
  h.ticks(f, 5); // and its next theft gives silver alone
  assert.equal(f.player.getInventory().getFreeSlots(), 0, told(f));
  assert.equal(f.held(fragment(5)), 1);
  assert.equal(f.lines().filter((text) => text === line).length, 1);
});

test("Shimmering Atoll's teaks: the sixth fragment with the first log", async (t) => {
  withRandom(t, 0.01);
  const f = player(t, TEAK.from, { levels: { WOODCUTTING: 99 }, items: [I.RUNE_AXE] });
  await click(f, TEAK);
  for (let i = 0; i < 12 && !f.held(I.TEAK_LOGS); i++) h.tick(f);
  assert.equal(f.held(I.TEAK_LOGS), 1, told(f));
  assert.equal(f.held(fragment(6)), 1);
  assert.equal(logged(f, fragment(6)), 1);
  assert.match(f.said.at(-1).text, /^You find a mysterious piece of a medallion\.$/);
});

test("a teak anywhere else has none", (t) => {
  const f = player(t, TEAK.from);
  const chop = (x, y) => h.PM.emitCustomEvent("woodcutting:success", { player: f.player, skill: core.Skill.WOODCUTTING, logId: I.TEAK_LOGS, location: new core.Location(x, y, 0) });
  chop(2335, 3048); // south-west of Castle Wars
  assert.equal(f.held(fragment(6)), 0);
  chop(...TEAK.at);
  assert.equal(f.held(fragment(6)), 1);
});

test("Wintumber Island's crab monument gives a lost eighth fragment again once charted", async (t) => {
  const Common = require("../plugins/skills/sailing/charting/Common.Charting");
  t.mock.method(Common, "isCharted", () => true);
  const f = player(t, CRAB_MONUMENT.from);
  fill(f);
  await click(f, CRAB_MONUMENT);
  assert.deepEqual(f.lines(), [NO_ROOM]);
  f.player.getInventory().deleteNumber(LOG, 2);
  await click(f, CRAB_MONUMENT);
  assert.equal(f.held(fragment(8)), 1);
  assert.match(f.said.at(-1).text, /presses a mysterious piece of a medallion into your hands!/);
  f.close();
  f.messages.length = 0;
  await click(f, CRAB_MONUMENT);
  assert.equal(f.held(fragment(8)), 1);
  assert.deepEqual(f.lines(), ["You have already charted this and can get no further information from it."]);
  const made = player(t, CRAB_MONUMENT.from, MADE);
  await click(made, CRAB_MONUMENT);
  assert.equal(made.held(fragment(8)), 0);
});

// --- Putting it together

test("two fragments: a riddle before the journal is read, a count after it", async (t) => {
  const f = player(t, CRATE.from, { items: [fragment(1), fragment(8), JOURNAL] });
  await use(f, fragment(1), fragment(8));
  assert.equal(h.shown(f)?.text, "You aren't really sure what you're meant to do with these fragments.");
  f.close();
  await itemOption(f, JOURNAL, "Read", 1);
  f.player.getPacketSender().sendInterfaceRemoval();
  await use(f, fragment(8), fragment(1));
  assert.equal(h.shown(f)?.text, "Based on the contents of the waterlogged journal you found, you think there should be eight pieces of the medallion in total. You'll need to find the remaining 6.");
  assert.equal(f.held(fragment(1)) + f.held(fragment(8)), 2, "both kept");
});

test("all eight make the medallion, for 750 Sailing and 500 Crafting experience, once", async (t) => {
  const f = player(t, CRATE.from, { items: ALL, attributes: { [READ]: true } });
  const before = [xp(f, "SAILING"), xp(f, "CRAFTING")];
  await use(f, ALL[0], ALL[7]);
  assert.equal(f.held(MEDALLION), 1);
  assert.equal(f.player.getInventory().getFreeSlots(), 27, "the eight are gone");
  assert.deepEqual([xp(f, "SAILING") - before[0], xp(f, "CRAFTING") - before[1]], [750, 500]);
  assert.equal(h.shown(f)?.text, "Using the knowledge from the waterlogged journal you found on the Pandemonium, you assemble the Medallion of the Deep!");
  assert.deepEqual(varbit(f, VARBIT_CRAFTED), [1]);
  assert.equal(f.player.getAttribute(CRAFTED), true);

  // Used twice in one tick, the pieces still make one.
  const twice = player(t, CRATE.from, { items: ALL, attributes: { [READ]: true } });
  const packet = { type: "inventory_use_on", slot: 0, itemId: ALL[0], target: { kind: "inventory", slot: 7, itemId: ALL[7] } };
  await twice.connection.dispatch([packet, packet]);
  h.ticks(twice, 2);
  assert.deepEqual([twice.held(MEDALLION), twice.player.getInventory().getFreeSlots(), xp(twice, "SAILING")], [1, 27, 750]);
});

test("with experience locked the fragments are kept", async (t) => {
  const f = player(t, CRATE.from, { items: ALL, attributes: { [READ]: true } });
  t.mock.method(f.player.getSkillManager(), "canGainExperience", () => false);
  await use(f, ALL[0], ALL[1]);
  assert.equal(f.held(MEDALLION), 0);
  assert.equal(f.player.getInventory().getFreeSlots(), 20);
  assert.deepEqual(f.lines(), ["You cannot gain experience in that skill right now."]);
});

test("both states are saved, and sent at login", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  for (const key of [READ, CRAFTED]) assert.ok(PlayerSave.persistentAttributeKeys.has(key), key);
  const f = h.actor(t, { at: CRATE.from, done: [], attributes: { [READ]: true, [CRAFTED]: true } });
  f.calls.length = 0;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([varbit(f, VARBIT_READ).at(-1), varbit(f, VARBIT_CRAFTED).at(-1)], [1, 1]);
});

test("each of the ten items asks with its Wiki page's note before it is destroyed", () => {
  const notes = require("../plugins/interface/data/destroy-notes.json").items;
  const lucky = "You might be able to find it again, if you're lucky.", pandemonium = "You might be able to find it again on the Pandemonium.";
  const name = (id) => Object.keys(notes).find((key) => core.CacheDefinitions.getObjId(key) === id);
  for (const id of ALL) assert.equal(notes[name(id)], lucky, String(id));
  for (const id of [JOURNAL, MEDALLION]) assert.equal(notes[name(id)], pandemonium, String(id));
});

// --- Worn

const Underwater = () => require("../plugins/areas/FossilIslandUnderwater.plugin")._test;
/** On the sea floor at this tile, dressed so. */
function diver(t, at, options) {
  const f = player(t, at, options);
  Underwater().followWater(f.player);
  assert.equal(Underwater().oxygen.get(f.player), 1000, "in the water");
  t.after(() => Underwater().oxygen.delete(f.player));
  return f;
}
const LANDING = [3732, 10281, 1], PAST_THE_WRECK = [3790, 10255, 1];

test("Fossil Island's sea floor: the bar stays full by the landing and drains at a fifth past the wreck", (t) => {
  const { inTrainingArea, oxygen } = Underwater();
  const { spots } = require("../plugins/areas/data/fossil-island-underwater.json").tears;
  const training = (x, y) => inTrainingArea(new core.Location(x, y, 1));
  // The landing, the seaweed patches' Mernia and the wreck's Mairin; then every chest and clam.
  for (const [x, y] of [[3732, 10281], [3733, 10270], [3764, 10290]]) assert.equal(training(x, y), false, `${x},${y}`);
  for (const [, x, y] of spots) assert.equal(training(x, y), true, `${x},${y}`);

  /** The oxygen lost in 30 ticks there: ten breaths of 10 without gear. */
  const lost = (at, worn) => {
    const f = diver(t, at, { worn });
    h.ticks(f, 30);
    return 1000 - oxygen.get(f.player);
  };
  assert.equal(lost(PAST_THE_WRECK, {}), 100);
  assert.equal(lost(PAST_THE_WRECK, { AMULET_SLOT: MEDALLION }), 20);
  assert.equal(lost(LANDING, {}), 100);
  assert.equal(lost(LANDING, { AMULET_SLOT: MEDALLION }), 0);
  assert.equal(lost(PAST_THE_WRECK, { HEAD_SLOT: I.FISHBOWL_HELMET, CAPE_SLOT: I.DIVING_APPARATUS }), 0, "the helmet's own set is as it was");
});

test("the drift net cavern isn't Underwater Agility and Thieving: the medallion keeps the bar full there", async (t) => {
  const TUNNEL = { id: 30958, at: [3729, 10295] }; // beside Ceto
  const f = diver(t, [3729, 10294, 1], {
    worn: { AMULET_SLOT: MEDALLION }, done: ["bone_voyage"], levels: { HUNTER: 44, FISHING: 47 },
    attributes: { "hunter.drift-nets": { nets: {}, stored: 0, until: -1 } },
  });
  await h.converse(f, () => click(f, TUNNEL), []);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [3737, 10299, 1], told(f));
  assert.ok(f.player.getPrivateArea(), "in a cavern of their own");
  h.ticks(f, 30);
  assert.equal(Underwater().oxygen.get(f.player), 1000);
  f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(-1, 0));
  h.ticks(f, 30);
  assert.equal(Underwater().oxygen.get(f.player), 900, "ten breaths without it");
  f.player.moveTo(new core.Location(3729, 10294, 1));
  h.ticks(f, 2);
});

test("a nibble past the wreck costs a fifth of its 2%", (t) => {
  const { changeOxygen, oxygen } = Underwater();
  for (const [worn, cost] of [[{}, 20], [{ AMULET_SLOT: MEDALLION }, 4]]) {
    const f = diver(t, PAST_THE_WRECK, { worn });
    changeOxygen(f.player, -20);
    assert.equal(1000 - oxygen.get(f.player), cost);
    oxygen.set(f.player, 500);
    changeOxygen(f.player, 150);
    assert.equal(oxygen.get(f.player), 650, "what is gained is whole");
  }
});

test("a pufferfish can't be puffed in a helmet or with the medallion on (Wiki: Pufferfish)", async (t) => {
  const HELMET = "You ineffectually squash the poor puffer fish against your helmet.";
  for (const [worn, line] of [
    [{ HEAD_SLOT: I.FISHBOWL_HELMET }, HELMET],
    [{ AMULET_SLOT: MEDALLION }, "That didn't help."],
    [{ HEAD_SLOT: I.FISHBOWL_HELMET, AMULET_SLOT: MEDALLION }, HELMET],
  ]) {
    const f = diver(t, LANDING, { worn, items: [I.PUFFERFISH] });
    await itemOption(f, I.PUFFERFISH, "Puff", 1);
    assert.deepEqual([f.lines(), f.held(I.PUFFERFISH)], [[line], 1]);
  }
  const bare = diver(t, LANDING, { items: [I.PUFFERFISH] });
  await itemOption(bare, I.PUFFERFISH, "Puff", 1);
  assert.equal(bare.held(I.PUFFERFISH), 0);
});

test("a merfolk trident isn't channelled with the medallion on, past the wreck either (Wiki: as with a pufferfish)", async (t) => {
  const CHARGES = "fossil-island:merfolk-trident-charges";
  const channel = async (at, worn) => {
    const f = diver(t, at, { worn, items: [I.MERFOLK_TRIDENT], attributes: { [CHARGES]: 5 } });
    Underwater().oxygen.set(f.player, 500);
    await itemOption(f, I.MERFOLK_TRIDENT, "Channel", 4);
    return [f.player.getAttribute(CHARGES), Underwater().oxygen.get(f.player) > 500, f.lines()[0]];
  };
  const HELMET = "You don't need to do that with your helmet on.";
  assert.deepEqual(await channel(PAST_THE_WRECK, { AMULET_SLOT: MEDALLION }), [5, false, HELMET]);
  assert.deepEqual((await channel(LANDING, { AMULET_SLOT: MEDALLION })).slice(0, 1), [5]);
  assert.deepEqual(await channel(PAST_THE_WRECK, {}), [4, true, "You channel the power of your trident, restoring some of your puff."]);
});

test("Murphy takes a diver with the medallion on to the Mogre Camp, and sends one without gear on to dress", async (t) => {
  const talk = async (options) => {
    const f = player(t, [2668, 3161, 0], options);
    h.quest("recipe_for_disaster").setStage(f.player, 4);
    f.player.setAttribute("recipe-for-disaster:pirate-state", 2);
    const murphy = h.spawn(f, core.NpcIdentifiers.MURPHY, [2669, 3161, 0]);
    f.text = (await h.converse(f, () => h.talk(f, murphy), ["Talk about Recipe for Disaster.", "Yes, Let's go diving."])).join(" | ");
    h.ticks(f, 30);
    return f;
  };
  const undressed = await talk({ items: [I.FISHBOWL_HELMET, I.DIVING_APPARATUS] });
  assert.match(undressed.text, /Well I can't take you out until you are properly geared up\./);
  assert.equal(undressed.player.getLocation().getZ(), 0);
  const dressed = await talk({ worn: { AMULET_SLOT: MEDALLION } });
  assert.match(dressed.text, /Ok, let's be off then\./);
  assert.deepEqual([dressed.held(I.FISHBOWL_HELMET), dressed.held(I.DIVING_APPARATUS)], [0, 0], "no spares");
  const at = dressed.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [2964, 9478, 1], "the sea bed");
});
