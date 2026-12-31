// Run after `yarn build`: node --test tests/quest-equipment.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { ItemIdentifiers: Items } = require("../dist/util/ItemIdentifiers");
const attachEquipment = require("../plugins/quests/Equipment.Quests");

const WIELD = new Set([Items.DRAGON_SCIMITAR, Items.DRAGON_HALBERD, Items.CRYSTAL_PICKAXE, Items.CRYSTAL_AXE, Items.CRYSTAL_PICKAXE_INACTIVE_, Items.CRYSTAL_AXE_INACTIVE_]);
const world = { pluginConfig: {}, pvpMode: false, complete: new Map(), waived: new Set(), canEquip: null };

attachEquipment({
  core: {
    ItemIdentifiers: Items,
    CacheDefinitions: { getItem: (id) => ({ inventoryActions: [null, WIELD.has(id) ? "Wield" : "Wear"] }) },
  },
  onCanEquip: (handler) => { world.canEquip = handler; },
  onCustomEvent: (name, handler) => { if (name === "quest:can-equip") world.checkEquipment = handler; },
  getPluginConfig: (key, fallback) => world.pluginConfig[key] ?? fallback,
  emitCustomEvent(name, request) {
    if (name === "pvp-mode:is-enabled" && world.pvpMode) request.enabled = true;
    if (name === "quest:equipment-waived" && world.waived.has(request.itemId)) request.waived = true;
    if (name === "quest:is-complete" && world.complete.has(request.name)) request.complete = world.complete.get(request.name);
  },
});

function equip(itemId, { bot = false } = {}) {
  const messages = [];
  const player = { sendMessage: (text) => messages.push(text), isPlayerBot: () => bot };
  const event = { player, slot: 3, item: { getId: () => itemId }, allow: null };
  world.canEquip(event);
  return { allow: event.allow, messages };
}

function reset({ equipmentRequirements, pvpMode = false, complete = {}, waived = [] } = {}) {
  world.waived = new Set(waived);
  world.pluginConfig = equipmentRequirements === undefined ? {} : { "quests:equipment-requirements": equipmentRequirements };
  world.pvpMode = pvpMode;
  world.complete = new Map(Object.entries(complete));
}

test("every listed item resolves to an id", () => {
  assert.ok(attachEquipment._test.requirements().size > 90);
});

test("quest equipment requirements are on when the config is missing", () => {
  for (const pvpMode of [false, true]) {
    reset({ pvpMode, complete: { "Lost City": false } });
    assert.equal(equip(Items.DRAGON_DAGGER).allow, false);
  }
});

test("a rune platebody without Dragon Slayer I is refused with live OSRS's two lines", () => {
  reset({ complete: { "Dragon Slayer I": false } });
  assert.deepEqual(equip(Items.RUNE_PLATEBODY), {
    allow: false,
    messages: ["You have not earned the right to wear this yet.", "You need to complete the Dragon Slayer I quest first."],
  });
});

test("a rune platebody goes on once Dragon Slayer I is complete", () => {
  reset({ complete: { "Dragon Slayer I": true } });
  assert.deepEqual(equip(Items.RUNE_PLATEBODY), { allow: null, messages: [] });
});

test("the config can enable requirements independently of PvP mode", () => {
  for (const pvpMode of [false, true]) {
    reset({ equipmentRequirements: true, pvpMode, complete: { "Lost City": false } });
    assert.equal(equip(Items.DRAGON_DAGGER).allow, false);
  }
});

test("explicit false still turns requirements off independently of PvP mode", () => {
  for (const pvpMode of [false, true]) {
    reset({ equipmentRequirements: false, pvpMode, complete: { "Lost City": false } });
    assert.deepEqual(equip(Items.DRAGON_DAGGER), { allow: null, messages: [] });
  }
});

test("a weapon says wield", () => {
  reset({ equipmentRequirements: true, complete: { "Monkey Madness I": false } });
  assert.equal(equip(Items.DRAGON_SCIMITAR).messages[0], "You have not earned the right to wield this yet.");
});

test("the quest done, the item goes on", () => {
  reset({ equipmentRequirements: true, complete: { "Monkey Madness I": true } });
  assert.deepEqual(equip(Items.DRAGON_SCIMITAR), { allow: null, messages: [] });
});

test("a crystal pickaxe or axe without Song of the Elves is refused with the two wield lines", () => {
  reset({ equipmentRequirements: true, complete: { "Song of the Elves": false } });
  for (const id of [Items.CRYSTAL_PICKAXE, Items.CRYSTAL_PICKAXE_INACTIVE_, Items.CRYSTAL_AXE, Items.CRYSTAL_AXE_INACTIVE_]) {
    assert.deepEqual(equip(id), {
      allow: false,
      messages: ["You have not earned the right to wield this yet.", "You need to complete the Song of the Elves quest first."],
    }, `item ${id}`);
  }
  reset({ equipmentRequirements: true, complete: { "Song of the Elves": true } });
  assert.deepEqual(equip(Items.CRYSTAL_PICKAXE), { allow: null, messages: [] });
});

test("an item's own message replaces the two lines", () => {
  reset({ equipmentRequirements: true, complete: { "Zogre Flesh Eaters": false } });
  assert.deepEqual(equip(Items.INOCULATION_BRACELET).messages, [
    "You need to have completed the Zogre Flesh Eaters quest to wear a bracelet of inoculation.",
  ]);
});

test("the heavy ballista refuses with the Wiki's line", () => {
  reset({ equipmentRequirements: true, complete: { "Monkey Madness II": false } });
  // Wiki: Heavy ballista.
  for (const id of [Items.HEAVY_BALLISTA, Items.HEAVY_BALLISTA_OR_]) {
    assert.deepEqual(equip(id).messages, [
      "You must have completed Monkey Madness II and the advanced combat training from Duke to be able to wield this weapon.",
    ]);
  }
});

test("ungated items are left alone, and bots are held to quests like any player", () => {
  reset({ equipmentRequirements: true, complete: { "Lost City": false } });
  assert.equal(equip(Items.DRAGON_DAGGER, { bot: true }).allow, false);
  assert.equal(equip(Items.DRAGON_DAGGER_3).allow, null);
  assert.equal(equip(Items.RUNE_CHAINBODY).allow, null);
});

test("disabled or missing quests leave equipment wearable with requirements enabled", () => {
  reset({ equipmentRequirements: true });
  assert.deepEqual(equip(Items.DRAGON_DAGGER), { allow: null, messages: [] });
});

test("quest eligibility queries return refusal text without messaging or equipping the player", () => {
  reset({ equipmentRequirements: true, complete: { "Lost City": false } });
  const request = {
    player: { sendMessage: () => assert.fail("a query must not send messages") },
    item: { getId: () => Items.DRAGON_DAGGER }, allow: true, messages: [],
  };
  world.checkEquipment(request);
  assert.equal(request.allow, false);
  assert.equal(request.messages[1], "You need to complete the Lost City quest first.");
  reset({ equipmentRequirements: false, complete: { "Lost City": false } });
  request.allow = true;
  request.messages = [];
  world.checkEquipment(request);
  assert.equal(request.allow, true);
  assert.deepEqual(request.messages, []);
});

test("what a game hands out for its own fights needs no quest, and only that", () => {
  reset({ complete: { "Lost City": false }, waived: [Items.DRAGON_DAGGER] });
  assert.notEqual(equip(Items.DRAGON_DAGGER).allow, false);
  assert.equal(equip(Items.DRAGON_LONGSWORD).allow, false);
});
