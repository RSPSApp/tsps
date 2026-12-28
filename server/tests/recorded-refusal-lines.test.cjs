// From server/: node --test tests/recorded-refusal-lines.test.cjs (after yarn build).
// Lines read off rsprox recordings (rsprox.com/recordings/<id>): what the game says when it turns an action down,
// and the attempt and result lines beside them. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LUMBRIDGE = [3222, 3218, 0];
let I, core;
before(async () => {
  await h.setup([[3222, 3218], [3262, 3297], [3080, 3250], [2660, 3300], [2890, 10200], [2330, 3530], [2370, 3590], [3369, 11501]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, { at = LUMBRIDGE, items = [], levels = {}, done = [], attributes = {} } = {}) {
  const f = h.actor(t, { at, items, done, attributes });
  for (const [skill, level] of Object.entries(levels)) {
    f.player.getSkillManager().setMaxLevels(core.Skill[skill], level, false).setCurrentLevels(core.Skill[skill], level, false);
  }
  h.ticks(f, 2); // the area's music unlocks
  f.messages.length = 0;
  return f;
}
const texts = (f) => f.messages.map((message) => message.text);
const slotOf = (f, item) => f.player.getInventory().getItems().findIndex((held) => held?.getId() === item);

async function castOn(f, type, target) {
  const spell = core.CacheDefinitions.getSpellByName("Wind Strike");
  await h.dispatch(f, { type, targetIndex: target.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId });
  for (let i = 0; i < 4; i++) { f.player.getCombat().preMovementProcess(); h.tick(f); f.player.getCombat().postMovementProcess(); }
}

async function wear(f, item) {
  await h.dispatch(f, { type: "inventory_action", widgetId: 149 << 16, itemId: item, slot: slotOf(f, item), option: "Wear", optionIndex: 2 });
  h.ticks(f, 2);
}

async function use(f, item, on) {
  await h.dispatch(f, { type: "inventory_use_on", slot: slotOf(f, item), itemId: item, target: { kind: "inventory", slot: slotOf(f, on), itemId: on } });
  h.ticks(f, 2);
}

async function steal(f, id, tile) {
  const option = core.ObjectDefinition.forId(id).getInteractions().findIndex((action) => /^steal/i.test(action ?? "")) + 1;
  await h.dispatch(f, { type: "object_option", id, x: tile[0], y: tile[1], clickType: option });
  h.ticks(f, 4);
}

test("a spell on a player outside the Wilderness names the Wilderness (25ee7e2c t7219)", async (t) => {
  const f = actor(t, { items: [I.AIR_RUNE, I.MIND_RUNE] }), other = actor(t, { at: [3224, 3218, 0] });
  await castOn(f, "spell_on_player", other.player);
  assert.deepEqual(texts(f), ["You can't attack players when you're not in the Wilderness."]);
  assert.equal(f.player.getInventory().getAmount(I.MIND_RUNE), 1, "no rune spent");
});

test("the Ides of Milk bull takes no spell (fd23b00f t33)", async (t) => {
  const f = actor(t, { at: [3260, 3297, 0], items: [I.AIR_RUNE, I.MIND_RUNE] });
  await castOn(f, "spell_on_npc", h.spawn(f, 15624, [3262, 3297, 0]));
  assert.deepEqual(texts(f), ["You cannot attack this NPC right now."]);
  assert.equal(f.player.getInventory().getAmount(I.MIND_RUNE), 1, "no rune spent");
});

test("Brutus, the same NPC once the quest is done, doesn't get the bull's line", async (t) => {
  const f = actor(t, { at: [3260, 3297, 0], items: [I.AIR_RUNE, I.MIND_RUNE] });
  const brutus = h.spawn(f, 15624, [3262, 3297, 0]);
  brutus.getContentId = () => 15626;
  await castOn(f, "spell_on_npc", brutus);
  assert.ok(!texts(f).includes("You cannot attack this NPC right now."), JSON.stringify(texts(f)));
});

const NOT_HIGH = "You are not a high enough level to use this item.<br>You need to have ";
for (const [name, item, levels, line] of [
  ["fire battlestaff, two skills (7cdbbe6c t352)", "FIRE_BATTLESTAFF", {}, `${NOT_HIGH}a Magic level of 30 and an Attack level of 30.`],
  ["wizard boots, one skill (7cdbbe6c t429)", "WIZARD_BOOTS", {}, `${NOT_HIGH}a Magic level of 20.`],
  ["serpentine helm, its own line (c3e72485 t5541)", "SERPENTINE_HELM", {}, "You need a Defence level of 75 to wear the serpentine helm."],
  ["max cape: only the first missing level (ours)", "MAX_CAPE", { ATTACK: 98 }, `${NOT_HIGH}an Attack level of 99.`],
]) {
  test(`equipping above your level: ${name}`, async (t) => {
    const f = actor(t, { items: [I[item]], levels });
    await wear(f, I[item]);
    assert.deepEqual(texts(f), [line]);
    assert.ok(f.player.getInventory().contains(I[item]), "still carried");
  });
}

for (const [name, id, tile, at, line] of [
  ["Draynor seed stall (80acaac9 t9160)", 7053, [3079, 3253], [3079, 3252, 0], "You attempt to steal some seeds from the seed merchant's stall."],
  ["Draynor wine stall (86a230fd t5050)", 14011, [3083, 3251], [3083, 3250, 0], "You attempt to steal some wine from the wine merchant's stall."],
  ["Ardougne spice stall (00e42ea4 t499)", 11733, [2658, 3297], [2658, 3296, 0], "You attempt to steal some spice from the spice stall."],
  ["Keldagrim baker's stall (f1c93c9e t22736)", 6163, [2891, 10210], [2890, 10210, 0], "You attempt to steal some bread from the baker's stall."],
  ["Ardougne baker's stall says nothing (0ced99ab t3922)", 11730, [2667, 3310], [2668, 3312, 0], null],
]) {
  test(`attempt line: ${name}`, async (t) => {
    const f = actor(t, { at, levels: { THIEVING: 99 } });
    await steal(f, id, tile);
    const attempts = f.messages.filter((message) => /attempt/.test(message.text));
    assert.deepEqual(attempts.map(({ text, type }) => [text, type]), line ? [[line, core.ChatType.SPAM]] : [], JSON.stringify(f.messages));
    assert.ok(f.messages.some((message) => /^You steal/.test(message.text)), "and the theft goes through");
  });
}

test("the spice stall refuses a low level in a message box, after the attempt line (b7fa5bfe t4517)", async (t) => {
  const f = actor(t, { at: [2658, 3296, 0], levels: { THIEVING: 64 } });
  await steal(f, 11733, [2658, 3297]);
  assert.deepEqual(f.messages.filter(({ type }) => type === core.ChatType.SPAM).map(({ text }) => text), ["You attempt to steal some spice from the spice stall."]);
  assert.equal(f.messages[0].type, core.ChatType.SPAM, "the attempt line comes first");
  assert.equal(h.shown(f)?.text, "You need to be level 65 to steal from the spice stall.");
  assert.equal(f.player.getInventory().getAmount(I.SPICE), 0);
});

test("logs above the Firemaking level are named (d197c6b7 t2109)", async (t) => {
  const f = actor(t, { items: [I.TINDERBOX, I.OAK_LOGS], levels: { FIREMAKING: 14 } });
  await use(f, I.TINDERBOX, I.OAK_LOGS);
  assert.deepEqual(texts(f), ["You need a Firemaking level of 15 to burn Oak logs."]);
});

for (const [name, tool, ingredient, output, line, animation, sound] of [
  ["cod (c6cf251c t26375)", "PESTLE_AND_MORTAR", "RAW_COD", "GROUND_COD", "You grind the Cod into a paste.", 364, true],
  ["kelp (c6cf251c t27478)", "PESTLE_AND_MORTAR", "KELP", "GROUND_KELP", "You grind the Kelp into flakes.", 364, true],
  ["giant crab meat (c6cf251c t27484)", "PESTLE_AND_MORTAR", "GIANT_CRAB_MEAT", "GROUND_GIANT_CRAB_MEAT", "You grind the giant crab meat into a paste.", 364, true],
  ["bread (c6cf251c t26382)", "KNIFE", "BREAD", "BREADCRUMBS", "You slice the bread into breadcrumbs.", 1248, false],
]) {
  test(`Pirate Pete's fishcake: ${name}`, async (t) => {
    const f = actor(t, { items: [I[tool], I[ingredient]] });
    h.quest("recipe_for_disaster").setStage(f.player, 4);
    f.player.setAttribute("recipe-for-disaster:pirate-stage", 100); // the Cook has explained the fishcake
    f.messages.length = 0;
    await use(f, I[tool], I[ingredient]);
    assert.deepEqual(f.messages.map(({ text, type }) => [text, type]), [[line, core.ChatType.SPAM]]);
    assert.deepEqual(f.animations.map(({ id }) => id), [animation]);
    assert.equal(f.calls.some((call) => call.name === "sendSoundEffect" && call.args[0] === 2608), sound);
    assert.equal(h.shown(f), null, "no chatbox line");
    assert.equal(f.player.getInventory().getAmount(I[output]), 1);
  });

  test(`Pirate Pete uses the selected copy of ${name}`, async (t) => {
    const f = actor(t, { items: [I[ingredient], I[tool], I[ingredient]] });
    h.quest("recipe_for_disaster").setStage(f.player, 4);
    const food = { itemId: I[ingredient], slot: 2 };
    const utensil = { itemId: I[tool], slot: 1 };
    const foodFirst = ingredient === "KELP" || ingredient === "BREAD";
    await h.dispatch(f, { type: "inventory_use_on", ...(foodFirst ? food : utensil),
      target: { kind: "inventory", ...(foodFirst ? utensil : food) } });
    assert.deepEqual(f.player.getInventory().getItems().slice(0, 3).map(item => item.getId()),
      [I[ingredient], I[tool], I[output]]);
  });
}

test("Pirate Pete mixes the selected kelp and crumbs with one of each other ingredient", async (t) => {
  const f = actor(t, { items: [I.GROUND_KELP, I.BREADCRUMBS, I.GROUND_KELP, I.BREADCRUMBS, I.GROUND_COD, I.GROUND_GIANT_CRAB_MEAT] });
  h.quest("recipe_for_disaster").setStage(f.player, 4);
  f.player.setAttribute("recipe-for-disaster:pirate-stage", 100);
  await h.dispatch(f, { type: "inventory_use_on", itemId: I.GROUND_KELP, slot: 2,
    target: { kind: "inventory", itemId: I.BREADCRUMBS, slot: 3 } });
  assert.deepEqual(f.player.getInventory().getItems().slice(0, 6).map(item => item.getId()),
    [I.GROUND_KELP, I.BREADCRUMBS, I.RAW_FISHCAKE, -1, -1, -1]);
});

test("the Giants' Foundry storage, Store-preform with nothing held or stored (97b98755 t202)", async (t) => {
  const f = actor(t, { at: [3369, 11499, 0] });
  await h.dispatch(f, { type: "object_option", id: 44778, x: 3369, y: 11501, clickType: 1 });
  h.ticks(f, 4);
  assert.deepEqual(texts(f), ["There is nothing in the storage area to take."]);
});

test("Hunter creatures above your level: kyatt, rabbits and kebbits (b92586b8 t1422, 73e60179 t2664, 73aacf94 t4111)", async (t) => {
  const kyatt = actor(t, { at: [3222, 3218, 0], items: [I.TEASING_STICK], levels: { HUNTER: 54 } });
  await h.dispatch(kyatt, { type: "npc_option", index: h.spawn(kyatt, core.NpcIdentifiers.SABRE_TOOTHED_KYATT, [3223, 3218, 0]).getIndex(), clickType: 1 });
  h.ticks(kyatt, 3);
  assert.deepEqual(texts(kyatt), ["You need a Hunter level of at least 55 to catch a sabre-toothed kyatt."]);

  const rabbits = actor(t, { at: [2329, 3536, 0], items: [I.FERRET], levels: { HUNTER: 26 } });
  await h.dispatch(rabbits, { type: "object_option", id: 19337, x: 2329, y: 3537, clickType: 1 });
  h.ticks(rabbits, 4);
  assert.deepEqual(texts(rabbits), ["You need a Hunter level of at least 27 to catch rabbits."]);

  const falconer = actor(t, { at: [2370, 3589, 0], levels: { HUNTER: 56 } });
  falconer.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.FALCONERS_GLOVE_2, 1));
  await h.dispatch(falconer, { type: "npc_option", index: h.spawn(falconer, 5532, [2370, 3587, 0]).getIndex(), clickType: 1 });
  h.ticks(falconer, 3);
  assert.deepEqual(texts(falconer), ["You need a Hunter level of at least 57 to catch this creature."]);
});
