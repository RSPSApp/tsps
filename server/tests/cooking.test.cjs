// Run after `yarn build`: node --test tests/cooking.test.cjs
// Cooking against rsprox captures: the cook menu, its lines, the burnt items and the animations.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const { ItemIds } = require("../dist/util/IdEnums");

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const Cooking = require("../plugins/skills/Cooking.plugin");

before(() => CachePipeline.initialize());

const noop = () => {};
const submittedCookingTasks = [];
const hooks = { object: {}, itemOnObject: [], itemOnItem: [], custom: {} };
Cooking.register(new Proxy({
  core,
  getTaskManager: () => ({ submit: task => submittedCookingTasks.push(task) }),
  emitCustomEvent: (name, request) => {
    if (name === "quest:is-complete") request.complete = true;
    if (name === "skills:actions-per-cycle") hooks.actions?.(request);
    if (name === "skills:produced") hooks.produced?.(request);
  },
  onObjectInteraction: (name, actions) => { hooks.object[name] = actions; },
  onItemOnObject: (handler, filter) => hooks.itemOnObject.push({ handler, filter }),
  onItemOnItem: (handler) => hooks.itemOnItem.push(handler),
  onCustomEvent: (name, handler) => { hooks.custom[name] = handler; },
}, { get: (target, key) => target[key] ?? noop }));

function player(cooking, carried) {
  const slots = [];
  for (const [id, amount] of carried) for (let i = 0; i < amount; i++) slots.push({ getId: () => id });
  const sent = { spam: [], varbits: new Map(), menu: null, statements: [] };
  const attributes = new Map();
  const packet = new Proxy({
    sendCreationMenu: (menu) => { sent.menu = menu; return packet; },
    sendTypedMessage: (type, text) => { sent.spam.push([type, text]); return packet; },
    sendVarbit: (id, value) => { sent.varbits.set(id, value); return packet; },
  }, { get: (target, key) => target[key] ?? (() => packet) });
  const inventory = {
    getItems: () => slots,
    getAmount: (id) => slots.filter((item) => item.getId() === id).length,
    contains: (id) => slots.some((item) => item.getId() === id),
  };
  return {
    sent,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => inventory,
    getStatus: () => null,
    getPacketSender: () => packet,
    worn: [],
    getEquipment() { return { getItems: () => this.worn.map((id) => ({ getId: () => id })), contains: (id) => this.worn.includes(id) }; },
    getSkillManager: () => ({ getCurrentLevel: () => cooking }),
    getDialogueManager: () => ({ startDialogues: (chain) => sent.statements.push(chain) }),
    performAnimation: noop,
  };
}

function cooker(name) {
  return {
    getId: () => 1,
    getType: () => 10,
    getFace: () => 0,
    getDefinition: () => ({ getName: () => name, getInteractions: () => name === "Fire" ? [] : ["Cook"] }),
    getLocation: () => new core.Location(3222, 3218, 0),
    getPrivateArea: () => null,
  };
}

function statementText(chain) {
  return JSON.stringify(chain, (key, value) => value instanceof Map ? [...value.values()] : value).match(/You [^"]+/)?.[0];
}

test("the captured success and burn lines", () => {
  const line = (raw) => Cooking._test.successMessage(Cooking.COOKABLE_BY_RAW.get(raw));
  assert.equal(line(ItemIds.RAW_SHARK), "You successfully cook a shark.");
  assert.equal(line(ItemIds.RAW_ANGLERFISH), "You successfully cook an anglerfish.");
  assert.equal(line(ItemIds.RAW_SHRIMPS), "You successfully cook some shrimps.");
  assert.equal(line(ItemIds.RAW_BASS), "You cook a bass.");
  // rsprox.com d1b4ac363f014e87bfe3a96ee29a6fde, ticks 503 and 500.
  assert.equal(line(ItemIds.RAW_LOBSTER), "You roast a lobster.");
  assert.equal(Cooking._test.burnMessage(Cooking.COOKABLE_BY_RAW.get(ItemIds.RAW_LOBSTER)), "You accidentally burn the lobster.");
  assert.equal(line(ItemIds.RAW_TUNA), "You manage to cook a tuna.");
  assert.equal(line(ItemIds.RAW_RABBIT), "You cook the rabbit.");
  assert.equal(line(ItemIds.BREAD_DOUGH), "You successfully bake some bread.");
  // rsprox 227/01858.txt:370990 (stick; the shaft is assumed the same), and the Wiki's "stop burning
  // entirely at Cooking level 48" on both pages.
  for (const name of ["spider on stick", "spider on shaft"]) {
    const spider = [...Cooking.COOKABLE_BY_RAW.values()].find((cookable) => cookable.name === name);
    assert.equal(Cooking._test.successMessage(spider), "You cook a spider.", name);
    // Its Wiki chart (91, 438 on a fire or range) stops burning at that level.
    assert.equal(Cooking._test.stopBurnLevel({}, spider, undefined, "fire"), 48, name);
    assert.equal(Cooking._test.stopBurnLevel({}, spider, undefined, "range"), 48, name);
  }
  assert.equal(Cooking._test.burnMessage(Cooking.COOKABLE_BY_RAW.get(ItemIds.RAW_HERRING)), "You accidentally burn the herring.");
  assert.equal(Cooking._test.burnMessage(Cooking.COOKABLE_BY_RAW.get(ItemIds.RAW_KARAMBWAN)), "You accidentally burn the karambwan.");
});

test("burnt items are the captured and Wiki ones", () => {
  const burnt = (raw) => Cooking.COOKABLE_BY_RAW.get(raw).burnt;
  const id = (name) => core.CacheDefinitions.getObjId(name);
  assert.equal(burnt(ItemIds.RAW_HERRING), id("burntfish3"));
  assert.equal(burnt(ItemIds.RAW_MACKEREL), id("burntfish3"));
  assert.equal(burnt(ItemIds.RAW_BASS), id("burntfish4"));
  assert.equal(burnt(ItemIds.RAW_TUNA), id("burntfish4"));
  for (const raw of [ItemIds.RAW_TROUT, ItemIds.RAW_COD, ItemIds.RAW_PIKE, ItemIds.RAW_SALMON]) assert.equal(burnt(raw), id("burntfish2"));
  assert.equal(burnt(ItemIds.RAW_SARDINE), id("burntfish5"));
  assert.equal(burnt(ItemIds.RAW_ANCHOVIES), id("burntfish1"));
  assert.equal(burnt(ItemIds.RAW_RABBIT), id("burnt_meat"));
});

test("fires and the house's stoves play human_firecooking, other ranges and ovens human_cooking", () => {
  core.ObjectDefinition.init();
  const locId = (name) => core.CacheDefinitions.getLocId(name);
  const { FIREPIT_WITH_HOOK, SMALL_OVEN } = core.ObjectIdentifiers;
  const fires = [[locId("fire"), "Fire"], [FIREPIT_WITH_HOOK, "Firepit with hook"], [SMALL_OVEN, "Small oven"]];
  const ranges = [[locId("fai_varrock_range"), "Range"], [locId("cooksquestrange"), "Cooking range"], [locId("fortis_stove"), "Oven"]];
  const seq = (id) => Cooking._test.cookAnimationFor(core.ObjectDefinition.forId(id)).getId();
  for (const [id, name] of [...fires, ...ranges]) assert.equal(core.ObjectDefinition.forId(id).getName(), name, String(id));
  for (const [id, name] of fires) assert.equal(seq(id), core.CacheDefinitions.getSeqId("human_firecooking"), name);
  for (const [id, name] of ranges) assert.equal(seq(id), core.CacheDefinitions.getSeqId("human_cooking"), name);
});

test("one raw food opens the how-many menu on the raw item; several open the what menu on the cooked ones", () => {
  const one = player(50, [[ItemIds.RAW_TROUT, 3]]);
  hooks.object.Range.Cook({ player: one, object: cooker("Range") });
  assert.equal(one.sent.menu.getTitle(), "How many would you like to cook?");
  assert.deepEqual(one.sent.menu.getItems(), [ItemIds.RAW_TROUT]);
  assert.deepEqual(one.sent.menu.getOptions(), { mode: 6, maxAmount: 3, lastAmount: 3 });

  const many = player(50, [[ItemIds.RAW_SHRIMPS, 2], [ItemIds.RAW_TROUT, 5]]);
  hooks.object.Oven.Cook({ player: many, object: cooker("Oven") });
  assert.equal(many.sent.menu.getTitle(), "What would you like to cook?");
  assert.deepEqual(many.sent.menu.getItems(), [ItemIds.SHRIMPS, ItemIds.TROUT]);
  assert.equal(many.sent.menu.getOptions().maxAmount, 5);
});

test("Cook on the Rogues' Den fire offers food that can cook on a fire", () => {
  const id = core.ObjectIdentifiers.FIRE_44;
  const definition = core.CacheDefinitions.getObject(id);
  assert.equal(definition.actions[0], "Cook");
  const fire = { ...cooker(definition.name), getId: () => id };

  const p = player(50, [[ItemIds.BREAD_DOUGH, 2], [ItemIds.RAW_TROUT, 3]]);
  assert.equal(typeof hooks.object.Fire?.Cook, "function");
  hooks.object.Fire.Cook({ player: p, object: fire });
  assert.equal(p.sent.menu.getTitle(), "How many would you like to cook?");
  assert.deepEqual(p.sent.menu.getItems(), [ItemIds.RAW_TROUT]);
  assert.equal(p.sent.menu.getOptions().maxAmount, 3);
});

test("the what menu shows the karambwan the player will get: poison until Tinsay's training", () => {
  const untaught = player(50, [[ItemIds.RAW_KARAMBWAN, 2], [ItemIds.RAW_TROUT, 2]]);
  hooks.object.Range.Cook({ player: untaught, object: cooker("Range") });
  assert.deepEqual(untaught.sent.menu.getItems(), [ItemIds.POISON_KARAMBWAN, ItemIds.TROUT]);
  untaught.sent.menu.execute(ItemIds.POISON_KARAMBWAN, 2);
  assert.equal(Cooking.isCookingActive(untaught), true, "the poison karambwan entry starts the raw karambwan recipe");

  const taught = player(50, [[ItemIds.RAW_KARAMBWAN, 2], [ItemIds.RAW_TROUT, 2]]);
  taught.setAttribute("quest.tai_bwo_wannai_trio.tinsay", 8);
  hooks.object.Range.Cook({ player: taught, object: cooker("Range") });
  assert.deepEqual(taught.sent.menu.getItems(), [ItemIds.COOKED_KARAMBWAN, ItemIds.TROUT]);
});

test("a single raw item cooks without a menu", () => {
  const p = player(50, [[ItemIds.RAW_TROUT, 1]]);
  const event = { player: p, object: cooker("Fire"), itemId: ItemIds.RAW_TROUT, handled: false };
  hooks.itemOnObject.find(({ filter }) => !filter.fallback).handler(event);
  assert.equal(event.handled, true);
  assert.equal(p.sent.menu, null);
  assert.equal(Cooking.isCookingActive(p), true);
});

test("refusals are message boxes", () => {
  const low = player(50, [[ItemIds.RAW_SHARK, 2]]);
  hooks.itemOnObject.find(({ filter }) => !filter.fallback).handler({ player: low, object: cooker("Fire"), itemId: ItemIds.RAW_SHARK });
  assert.equal(statementText(low.sent.statements[0]), "You need a Cooking level of 80 to cook a shark.");

  const empty = player(50, []);
  hooks.object.Range.Cook({ player: empty, object: cooker("Range") });
  assert.equal(statementText(empty.sent.statements[0]), "You haven't got anything to cook.");

  const bucket = player(50, [[ItemIds.BUCKET, 1]]);
  const refuse = hooks.itemOnObject.find(({ filter }) => filter.fallback);
  const event = { player: bucket, object: cooker("Range"), itemId: ItemIds.BUCKET, handled: false };
  refuse.handler(event);
  assert.equal(event.handled, true);
  assert.equal(statementText(bucket.sent.statements[0]), "You can't cook that.");
});

test("the Gauntlet's cooks move cooking_success_count", () => {
  const p = player(50, []);
  const varbit = core.CacheDefinitions.getVarbitId("cooking_success_count");
  hooks.custom["cooking:count"]({ player: p, burnt: false });
  hooks.custom["cooking:count"]({ player: p, burnt: false });
  assert.equal(p.sent.varbits.get(varbit), 2);
  hooks.custom["cooking:count"]({ player: p, burnt: true });
  assert.equal(p.sent.varbits.get(varbit), 0);
});

const obj = (name) => core.CacheDefinitions.getObjId(name);

test("every food, dough, recipe and wine in cooking.json names a cache item", () => {
  const data = require("../plugins/skills/data/cooking.json");
  const names = new Set();
  for (const row of data.cookables) for (const key of ["raw", "cooked", "burnt"]) names.add(row[key]);
  for (const pair of [data.doughs.flour, ...data.doughs.waters]) for (const name of pair) names.add(name);
  for (const row of data.doughs.products) names.add(row.product);
  const ref = (entry) => Array.isArray(entry) ? entry[0] : entry;
  for (const row of data.recipes) for (const name of [ref(row.product), ...row.ingredients.map(ref), ...(row.returns ?? []).map(ref)]) names.add(name);
  for (const row of data.wines) for (const key of ["grapes", "unfermented", "wine", "bad"]) names.add(row[key]);
  for (const name of names) assert.ok(Number.isInteger(typeof name === "number" ? name : obj(name)), name);
  assert.equal(Cooking.COOKABLE_BY_RAW.size, data.cookables.length, "one row per raw item");
});

test("the Sailing fish cook with their captured lines (recording 4103)", () => {
  const line = (raw) => Cooking._test.successMessage(Cooking.COOKABLE_BY_RAW.get(obj(raw)));
  assert.equal(line("raw_giant_krill"), "You successfully cook the giant krill.");
  assert.equal(line("raw_haddock"), "You successfully cook the haddock.");
  assert.equal(line("raw_marlin"), "You successfully cook the marlin.");
  assert.equal(line("raw_swordtip_squid"), "You successfully cook a swordtip squid.");
  assert.equal(line("raw_jumbo_squid"), "You successfully cook a jumbo squid.");
  assert.equal(Cooking._test.burnMessage(Cooking.COOKABLE_BY_RAW.get(obj("raw_bluefin"))), "You accidentally burn the bluefin.");
  assert.equal(Cooking.COOKABLE_BY_RAW.get(obj("raw_halibut")).xp, 212.5);
});

test("pies and pizzas bake on a range with the captured lines, never on a fire", () => {
  const line = (raw) => Cooking._test.successMessage(Cooking.COOKABLE_BY_RAW.get(obj(raw)));
  assert.equal(line("uncooked_apple_pie"), "You successfully bake a traditional apple pie.");
  assert.equal(line("uncooked_redberry_pie"), "You successfully bake a delicious redberry pie.");
  assert.equal(line("uncooked_pizza"), "You successfully bake a pizza.");
  assert.equal(Cooking.COOKABLE_BY_RAW.get(obj("uncooked_summer_pie")).burnt, obj("burnt_pie"));

  const onFire = player(99, [[obj("uncooked_apple_pie"), 2]]);
  const event = { player: onFire, object: cooker("Fire"), itemId: obj("uncooked_apple_pie"), handled: false };
  hooks.itemOnObject.find(({ filter }) => !filter.fallback).handler(event);
  assert.equal(event.handled, false, "left to the fallback's \"You can't cook that.\"");
  const onRange = player(99, [[obj("uncooked_apple_pie"), 2]]);
  hooks.object.Range.Cook({ player: onRange, object: cooker("Range") });
  assert.deepEqual(onRange.sent.menu.getItems(), [obj("uncooked_apple_pie")]);
});

test("raw food works on house ovens and ranges even with only Remove or Take-kettle", () => {
  core.ObjectDefinition.init();
  const use = hooks.itemOnObject.find(({ filter }) => !filter.fallback).handler;
  for (const id of [13533, 13534, 13535, 13536, 13539, 13542]) {
    const definition = core.ObjectDefinition.forId(id);
    const object = { ...cooker(definition.getName()), getId: () => id, getDefinition: () => definition };
    const p = player(18, [[ItemIds.RAW_SHRIMPS, 3]]);
    const event = { player: p, object, itemId: ItemIds.RAW_SHRIMPS, handled: false };
    use(event);
    assert.equal(event.handled, true, String(id));
    assert.deepEqual(p.sent.menu.getItems(), [ItemIds.RAW_SHRIMPS]);
    assert.equal(Cooking._test.cookAnimationFor(definition).getId(), core.CacheDefinitions.getSeqId("human_firecooking"));
  }
});

test("a lit fireplace cooks like a fire (Wiki: Fireplace; rsprox capture 1001621 tick 627)", () => {
  core.ObjectDefinition.init();
  core.RegionManager.init();
  const id = core.CacheDefinitions.getLocId("fireplace");
  assert.equal(id, 24969);
  // The Draynor Village fireplace the capture cooks raw shrimps on.
  const placed = core.MapObjects.get(id, new core.Location(3100, 3256, 0), null);
  assert.ok(placed, "fireplace 24969 at 3100,3256");
  const definition = placed.getDefinition();
  assert.equal(definition.getName(), "Fireplace");
  assert.equal(Cooking.isCooker(definition), true);
  const fireplace = {
    getId: () => id, getType: () => 10, getFace: () => 0, getDefinition: () => definition,
    getLocation: () => new core.Location(3100, 3256, 0), getPrivateArea: () => null,
  };
  const use = hooks.itemOnObject.find(({ filter }) => !filter.fallback).handler;

  const shrimps = player(18, [[ItemIds.RAW_SHRIMPS, 9]]);
  const event = { player: shrimps, object: fireplace, itemId: ItemIds.RAW_SHRIMPS, handled: false };
  use(event);
  assert.equal(event.handled, true);
  assert.equal(shrimps.sent.menu.getTitle(), "How many would you like to cook?");
  assert.deepEqual(shrimps.sent.menu.getItems(), [ItemIds.RAW_SHRIMPS]);
  assert.equal(Cooking._test.cookAnimationFor(definition).getId(), core.CacheDefinitions.getSeqId("human_firecooking"));
  // A fire's burn rates, not a range's.
  const trout = Cooking.COOKABLE_BY_RAW.get(ItemIds.RAW_TROUT);
  assert.equal(Cooking._test.stopBurnLevel({}, trout, id), Cooking._test.stopBurnLevel({}, trout, undefined, "fire"));

  // No range food (Wiki: no bread, stews, cakes, pies or pizzas), and no sinew from meat.
  const pie = player(99, [[obj("uncooked_apple_pie"), 1]]);
  const pieEvent = { player: pie, object: fireplace, itemId: obj("uncooked_apple_pie"), handled: false };
  use(pieEvent);
  assert.equal(pieEvent.handled, false, "left to the fallback's \"You can't cook that.\"");
  const beef = player(99, [[obj("raw_beef"), 1]]);
  use({ player: beef, object: fireplace, itemId: obj("raw_beef"), handled: false });
  assert.equal(beef.sent.menu, null, "one raw beef cooks straight away, without the range's Sinew choice");
  Cooking._test.activeSessions.clear();

  // The op-less pot over the Lumbridge farmhouse fireplace cooks as a fire too (captures 911358, 1001342).
  const pot = core.ObjectDefinition.forId(core.CacheDefinitions.getLocId("fireplacecookingpot"));
  assert.equal(pot.getName(), "Cooking pot");
  assert.equal(Cooking.isCooker(pot), true);
  assert.equal(Cooking.isFire(pot), true);
  assert.equal(Cooking.isCooker(core.ObjectDefinition.forId(core.CacheDefinitions.getLocId("fai_varrock_shanty_cookingpot"))), false);

  // Every listed gameval resolves, to a "Fireplace" or the pot.
  for (const name of Cooking._test.FIRE_LOC_GAMEVALS) {
    assert.match(core.ObjectDefinition.forId(core.CacheDefinitions.getLocId(name)).getName(), /^(Fireplace|Cooking pot)$/, name);
  }

  // Misthalin Mystery's riddle fireplace and the unlit ones stay out.
  for (const other of [30136, 30137, 9441, 61732]) assert.equal(Cooking.isCooker(core.ObjectDefinition.forId(other)), false, String(other));
});

test("Mor Ul Rek's sulphur vents cook like a fire (Wiki: Sulphur vent)", () => {
  core.ObjectDefinition.init();
  core.RegionManager.init();
  // Both cache objects the Wiki lists, and only those: Mount Karuulm's vent is not a cooker.
  assert.equal(core.CacheDefinitions.getLocId("tzhaar_sulphar_vent"), 11851);
  assert.equal(core.CacheDefinitions.getLocId("sos_death_sulphar_vent"), 23725);
  const id = core.CacheDefinitions.getLocId("tzhaar_sulphar_vent");
  // The vent the report used, next to the Mor Ul Rek inner-city bank.
  const placed = core.MapObjects.get(id, new core.Location(2451, 5171, 0), null);
  assert.ok(placed, "sulphur vent 11851 at 2451,5171");
  const definition = placed.getDefinition();
  assert.equal(definition.getName(), "Sulphur vent");
  assert.equal(definition.getInteractions()?.some((action) => action === "Cook") ?? false, false, "no Cook option");
  assert.equal(placed.getType(), 22, "ground decoration");
  assert.equal(Cooking.isCooker(definition), true);
  assert.equal(Cooking.isFire(definition), true);
  const vent = placed;
  const use = hooks.itemOnObject.find(({ filter }) => !filter.fallback).handler;

  const shrimps = player(18, [[ItemIds.RAW_SHRIMPS, 9]]);
  const event = { player: shrimps, object: vent, itemId: ItemIds.RAW_SHRIMPS, handled: false };
  use(event);
  assert.equal(event.handled, true);
  assert.equal(shrimps.sent.menu.getTitle(), "How many would you like to cook?");
  assert.deepEqual(shrimps.sent.menu.getItems(), [ItemIds.RAW_SHRIMPS]);
  assert.equal(Cooking._test.cookAnimationFor(definition).getId(), core.CacheDefinitions.getSeqId("human_firecooking"));
  // A fire's burn rates, not a range's: raw swordfish has different values on the two.
  const swordfish = Cooking.COOKABLE_BY_RAW.get(obj("raw_swordfish"));
  const onFire = Cooking._test.stopBurnLevel({}, swordfish, id);
  assert.equal(onFire, Cooking._test.stopBurnLevel({}, swordfish, undefined, "fire"));
  assert.notEqual(onFire, Cooking._test.stopBurnLevel({}, swordfish, undefined, "range"));

  // No range food (the report's note; pies, bread and pizzas are range-only recipes).
  const pie = player(99, [[obj("uncooked_apple_pie"), 1]]);
  const pieEvent = { player: pie, object: vent, itemId: obj("uncooked_apple_pie"), handled: false };
  use(pieEvent);
  assert.equal(pieEvent.handled, false, "left to the fallback's \"You can't cook that.\"");
  // A fire offers no Sinew and takes one raw beef straight away.
  const beef = player(99, [[obj("raw_beef"), 1]]);
  use({ player: beef, object: vent, itemId: obj("raw_beef"), handled: false });
  assert.equal(beef.sent.menu, null, "one raw beef cooks straight away, without the range's Sinew choice");
  Cooking._test.activeSessions.clear();

  // The Wiki's second id is the same cache definition, so it cooks the same way. Mount Karuulm's
  // unrelated "Sulphur Vent" stays out.
  const duplicate = core.ObjectDefinition.forId(core.CacheDefinitions.getLocId("sos_death_sulphar_vent"));
  assert.equal(duplicate.getName(), "Sulphur vent");
  assert.equal(Cooking.isCooker(duplicate), true);
  assert.equal(Cooking.isFire(duplicate), true);
  const karuulm = core.ObjectDefinition.forId(core.CacheDefinitions.getLocId("brimstone_lava_crater"));
  assert.equal(karuulm.getName(), "Sulphur Vent");
  assert.equal(Cooking.isCooker(karuulm), false);
  assert.equal(Cooking.isFire(karuulm), false);

  // Both listed gamevals resolve to a "Sulphur vent" (not the Karuulm one).
  for (const name of Cooking._test.SULPHUR_VENT_GAMEVALS) {
    assert.equal(core.ObjectDefinition.forId(core.CacheDefinitions.getLocId(name)).getName(), "Sulphur vent", name);
  }
});

/** A player whose inventory really changes, for the item-on-item recipes. */
function maker(cooking, carried) {
  const p = player(cooking, []);
  const slots = new Array(28).fill(null);
  let next = 0;
  for (const [id, amount] of carried) for (let i = 0; i < amount; i++) slots[next++] = { getId: () => id };
  const item = (id) => ({ getId: () => id });
  const amount = (id) => slots.filter((slot) => slot?.getId() === id).length;
  const inventory = {
    getItems: () => slots,
    getAmount: amount,
    contains: (id) => amount(id) > 0,
    getFreeSlots: () => slots.filter((slot) => !slot).length,
    full: () => { p.sent.spam.push(["normal", "Not enough space in your inventory."]); return inventory; },
    deleteNumber: (id, count) => { for (let i = 0; i < slots.length && count > 0; i++) if (slots[i]?.getId() === id) { slots[i] = null; count--; } },
    addItem: (added) => { for (let i = 0; i < added.getAmount(); i++) slots[slots.indexOf(null)] = item(added.getId()); },
    setItem: (slot, added) => { slots[slot] = item(added.getId()); },
    forceAdd: (_player, added) => inventory.addItem(added),
    refreshItems: noop,
  };
  const xp = [];
  const effects = [];
  return Object.assign(p, {
    xp, effects,
    getIndex: () => 1,
    isRegistered: () => true,
    getHitpoints: () => 10,
    getMovementQueue: () => ({ size: () => 0 }),
    getForceMovement: () => null,
    getLocation: () => new core.Location(3221, 3218, 0),
    getPrivateArea: () => null,
    getInventory: () => inventory,
    getStatus: () => null,
    getBanks: () => [],
    getSkillManager: () => ({ getCurrentLevel: () => cooking, addExperiences: (_skill, gained) => xp.push(gained) }),
    performAnimation: (animation) => effects.push(["seq", animation.getId()]),
    performGraphic: (graphic) => effects.push(["spotanim", graphic.getId()]),
  });
}

function useItems(p, used, usedWith) {
  const id = (value) => typeof value === "number" ? value : obj(value);
  const event = { player: p, usedItemId: id(used), usedWithItemId: id(usedWith), handled: false };
  for (const handler of hooks.itemOnItem) if (!event.handled) handler(event);
  return event;
}

const ticks = (count) => { for (let i = 0; i < count; i++) core.TaskManager.process(); };

test("flour on water opens the four-dough menu; pastry dough comes a tick after the choice, then a tick, then every 2", () => {
  const p = maker(1, [["pot_flour", 3], ["bucket_water", 3]].map(([name, n]) => [obj(name), n]));
  assert.equal(useItems(p, "pot_flour", "bucket_water").handled, true);
  assert.equal(p.sent.menu.getTitle(), "What sort of dough do you wish to make?");
  assert.deepEqual(p.sent.menu.getItems(), ["bread_dough", "pastry_dough", "pizza_base", "uncooked_pitta_bread"].map(obj));
  assert.deepEqual(p.sent.menu.getOptions(), { mode: 0, maxAmount: 3, lastAmount: 3 });
  p.sent.menu.execute(obj("pastry_dough"), 3);
  const doughs = () => p.getInventory().getAmount(obj("pastry_dough"));
  ticks(1); assert.equal(doughs(), 1);
  ticks(1); assert.equal(doughs(), 2);
  ticks(1); assert.equal(doughs(), 2);
  ticks(1); assert.equal(doughs(), 3);
  assert.equal(p.getInventory().getAmount(obj("pot_empty")), 3);
  assert.equal(p.getInventory().getAmount(obj("bucket_empty")), 3);
  assert.ok(p.sent.spam.some(([, text]) => text === "You mix the water and flour to make some pastry dough."));
});

// Isolated recipe checks: the native free-world fixture covers actual world configuration.
test("free-world dough choices still make bread, pastry and pizza bases", (t) => {
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
  for (const product of ["bread_dough", "pastry_dough", "pizza_base"]) {
    const p = maker(35, [[obj("pot_flour"), 1], [obj("bucket_water"), 1]]);
    assert.equal(useItems(p, "pot_flour", "bucket_water").handled, true);
    p.sent.menu.execute(obj(product), 1);
    ticks(1);
    assert.equal(p.getInventory().getAmount(obj(product)), 1, product);
    assert.deepEqual(p.xp, []);
  }
});

test("a queued members recipe rechecks world admission before consuming ingredients", (t) => {
  let membersWorld = true;
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => membersWorld);
  const p = maker(34, [[obj("tomato"), 1], [obj("pie_shell"), 1]]);
  assert.equal(useItems(p, "tomato", "pie_shell").handled, true);
  membersWorld = false; // Isolate the execution-time guard; world configuration is normally fixed.
  ticks(1);
  assert.deepEqual([p.getInventory().getAmount(obj("tomato")), p.getInventory().getAmount(obj("pie_shell")),
    p.getInventory().getAmount(obj("unfinished_garden_pie_1"))], [1, 1, 0]);
  assert.deepEqual(p.xp, []);
});

test("the gnome chocolate-bomb steps use the Wiki materials, XP and four-tick bakes", (t) => {
  Cooking._test.activeSessions.clear();
  core.ObjectDefinition.init();
  const range = new core.GameObject(core.CacheDefinitions.getLocId('fai_varrock_range'), new core.Location(3222, 3218), 10, 0);
  core.MapObjects.add(range);
  t.after(() => core.MapObjects.remove(range));
  const HALF_MADE = 9563, UNFINISHED = 9564;
  const p = maker(42, [
    [obj("gianne_dough"), 1], [obj("gnomebowl_mould"), 1], [obj("chocolate_bar"), 4],
    [obj("equa_leaves"), 1], [obj("chocolate_dust"), 1], [obj("pot_of_cream"), 2],
  ]);
  useItems(p, "gianne_dough", "gnomebowl_mould"); ticks(1);
  assert.equal(p.getInventory().getAmount(obj("raw_gnomebowl")), 1);
  assert.equal(p.xp.length, 0, "the raw bowl gives no XP");
  assert.equal(p.getInventory().getAmount(obj("gnomebowl_mould")), 0, "the raw bowl still holds the mould");

  const cookTask = submittedCookingTasks.find(task => Number.isInteger(task.cycle));
  cookTask.setRunning(true);
  const cookTicks = (count) => { for (let i = 0; i < count; i++) cookTask.tick(); };
  const cook = (itemId) => {
    const event = { player: p, object: range, itemId, handled: false };
    hooks.itemOnObject.find(({ filter }) => !filter.fallback).handler(event);
  };
  cook(obj("raw_gnomebowl")); cookTicks(3);
  assert.equal(p.getInventory().getAmount(obj("half_baked_bowl")), 0, "four ticks, not two");
  cookTicks(1);
  assert.equal(p.getInventory().getAmount(obj("half_baked_bowl")), 1);
  assert.equal(p.xp.at(-1), 30);

  useItems(p, obj("half_baked_bowl"), "chocolate_bar"); ticks(1);
  assert.equal(p.getInventory().getAmount(HALF_MADE), 1);
  assert.equal(p.getInventory().getAmount(obj("gnomebowl_mould")), 1, "preparing releases the reusable mould");
  assert.equal(p.xp.at(-1), 50);

  const xpBeforeBake = p.xp.length;
  cook(HALF_MADE); cookTicks(3);
  assert.equal(p.getInventory().getAmount(UNFINISHED), 0, "four ticks again");
  cookTicks(1);
  assert.equal(p.getInventory().getAmount(UNFINISHED), 1);
  assert.equal(p.xp.length, xpBeforeBake, "the second bake gives no XP");
  Cooking._test.activeSessions.clear();
  cookTask.setRunning(false);

  useItems(p, UNFINISHED, "chocolate_dust"); ticks(1);
  assert.equal(p.getInventory().getAmount(obj("chocolate_bomb")), 1);
  assert.equal(p.getInventory().getAmount(obj("pot_of_cream")), 0);
  assert.equal(p.xp.at(-1), 110);
});

test("flour on swamp tar makes raw swamp paste and leaves the empty pot", () => {
  const p = maker(1, [[obj("pot_flour"), 1], [obj("swamp_tar"), 1]]);
  assert.equal(useItems(p, "pot_flour", "swamp_tar").handled, true);
  ticks(1);
  assert.equal(p.getInventory().getAmount(obj("rawswamppaste")), 1, "raw swamp paste");
  assert.equal(p.getInventory().getAmount(obj("pot_empty")), 1, "the pot is left");
  assert.equal(p.getInventory().getAmount(obj("swamp_tar")), 0);
  assert.equal(p.getInventory().getAmount(obj("pot_flour")), 0);
});

test("flour on the last swamp tar still fits with no free slot", () => {
  const p = maker(1, [[obj("pot_flour"), 1], [obj("swamp_tar"), 1]]);
  for (let slot = 2; slot < 28; slot++) p.getInventory().setItem(slot, { getId: () => obj("logs") });
  assert.equal(p.getInventory().getFreeSlots(), 0, "full inventory");
  useItems(p, "pot_flour", "swamp_tar");
  ticks(1);
  assert.equal(p.getInventory().getAmount(obj("rawswamppaste")), 1, "the two freed slots hold the paste and pot");
  assert.equal(p.getInventory().getAmount(obj("pot_empty")), 1);
  assert.equal(p.getInventory().getAmount(obj("swamp_tar")), 0);
  assert.equal(p.getInventory().getAmount(obj("pot_flour")), 0);
});

test("a pizza base needs 35 Cooking", () => {
  const p = maker(20, [[obj("pot_flour"), 1], [obj("jug_water"), 1]]);
  useItems(p, "jug_water", "pot_flour");
  p.sent.menu.execute(obj("pizza_base"), 1);
  assert.equal(statementText(p.sent.statements[0]), "You need a Cooking level of 35 to make a pizza base.");
  ticks(2);
  assert.equal(p.getInventory().getAmount(obj("pizza_base")), 0);
});

test("a pie shell, then a filling: how-many menu on the product, a tick after the choice then every 2", () => {
  const p = maker(30, [[obj("pie_shell"), 3], [obj("cooking_apple"), 3]]);
  useItems(p, "cooking_apple", "pie_shell");
  assert.equal(p.sent.menu.getTitle(), "How many do you wish to make?");
  assert.deepEqual(p.sent.menu.getItems(), [obj("uncooked_apple_pie")]);
  p.sent.menu.execute(obj("uncooked_apple_pie"), 3);
  const pies = () => p.getInventory().getAmount(obj("uncooked_apple_pie"));
  ticks(1); assert.equal(pies(), 1);
  ticks(1); assert.equal(pies(), 1);
  ticks(1); assert.equal(pies(), 2);
  ticks(2); assert.equal(pies(), 3);
  assert.deepEqual(p.effects, [], "no animation");
});

test("a mud pie's part pies give the buckets back", () => {
  const p = maker(29, [[obj("pie_shell"), 1], [obj("bucket_compost"), 1], [obj("bucket_water"), 1], [obj("clay"), 1]]);
  useItems(p, "bucket_compost", "pie_shell"); ticks(1);
  useItems(p, "bucket_water", "unfinished_mud_pie_1"); ticks(1);
  useItems(p, "clay", "unfinished_mud_pie_2"); ticks(1);
  assert.equal(p.getInventory().getAmount(obj("uncooked_mud_pie")), 1);
  assert.equal(p.getInventory().getAmount(obj("bucket_empty")), 2);
});

test("the pizza steps have the captured lines; a topping gives its XP", () => {
  const p = maker(65, [[obj("pizza_base"), 1], [obj("tomato"), 1], [obj("cheese"), 1], [obj("plain_pizza"), 1], [obj("pineapple_ring"), 1]]);
  useItems(p, "tomato", "pizza_base"); ticks(1);
  useItems(p, "cheese", "incomplete_pizza"); ticks(1);
  assert.equal(p.getInventory().getAmount(obj("uncooked_pizza")), 1);
  assert.deepEqual(p.sent.spam.map(([, text]) => text), ["You add the tomato to the pizza.", "You add the cheese to the pizza."]);
  useItems(p, "pineapple_ring", "plain_pizza"); ticks(1);
  assert.equal(p.getInventory().getAmount(obj("pineapple_pizza")), 1);
  assert.deepEqual(p.xp, [45]);
});

test("a chocolate bar or chocolate dust on a cake, either way round: a chocolate cake, 30 XP (Wiki) and Lost City's line", () => {
  for (const [chocolate, used, usedWith] of [
    ["chocolate_bar", "chocolate_bar", "cake"],
    ["chocolate_bar", "cake", "chocolate_bar"],
    ["chocolate_dust", "chocolate_dust", "cake"],
    ["chocolate_dust", "cake", "chocolate_dust"],
  ]) {
    const p = maker(50, [[obj("cake"), 1], [obj(chocolate), 1]]);
    assert.equal(useItems(p, used, usedWith).handled, true, `${used} on ${usedWith}`);
    assert.equal(p.sent.menu, null, "one cake makes without a menu");
    ticks(1);
    assert.deepEqual([p.getInventory().getAmount(obj("chocolate_cake")), p.getInventory().getAmount(obj("cake")),
      p.getInventory().getAmount(obj(chocolate))], [1, 0, 0], `${used} on ${usedWith}`);
    assert.equal(p.getInventory().getItems().filter(Boolean).length, 1, "nothing else comes back");
    assert.deepEqual(p.sent.spam.map(([, text]) => text), ["You make a chocolate cake."]);
    assert.deepEqual(p.xp, [30]);
  }
});

test("a chocolate cake needs 50 Cooking, with a chocolate bar or chocolate dust", () => {
  for (const chocolate of ["chocolate_bar", "chocolate_dust"]) {
    const p = maker(49, [[obj("cake"), 1], [obj(chocolate), 1]]);
    useItems(p, chocolate, "cake");
    assert.equal(statementText(p.sent.statements[0]), "You need a Cooking level of 50 to make a chocolate cake.", chocolate);
    ticks(2);
    assert.deepEqual([p.getInventory().getAmount(obj("chocolate_cake")), p.getInventory().getAmount(obj("cake")),
      p.getInventory().getAmount(obj(chocolate))], [0, 1, 1], chocolate);
    assert.deepEqual(p.xp, [], chocolate);
  }
});

test("several cakes open the how-many menu on the chocolate cake, every 2 ticks; a free world makes them too", (t) => {
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
  for (const chocolate of ["chocolate_bar", "chocolate_dust"]) {
    const p = maker(50, [[obj("cake"), 3], [obj(chocolate), 3]]);
    useItems(p, chocolate, "cake");
    assert.equal(p.sent.menu.getTitle(), "How many do you wish to make?", chocolate);
    assert.deepEqual(p.sent.menu.getItems(), [obj("chocolate_cake")], chocolate);
    assert.deepEqual(p.sent.menu.getOptions(), { mode: 0, maxAmount: 3, lastAmount: 3 }, chocolate);
    p.sent.menu.execute(obj("chocolate_cake"), 3);
    const made = () => p.getInventory().getAmount(obj("chocolate_cake"));
    ticks(1); assert.equal(made(), 1, chocolate);
    ticks(1); assert.equal(made(), 1, chocolate);
    ticks(1); assert.equal(made(), 2, chocolate);
    ticks(1); assert.equal(made(), 2, chocolate);
    ticks(1); assert.equal(made(), 3, chocolate);
    assert.deepEqual(p.xp, [30, 30, 30], chocolate);
  }
});

test("chocolate on a partly eaten cake does nothing (no source adds it to a 2/3 cake or a slice)", () => {
  for (const partial of ["partial_cake", "cake_slice"]) {
    for (const chocolate of ["chocolate_bar", "chocolate_dust"]) {
      const p = maker(50, [[obj(partial), 1], [obj(chocolate), 1]]);
      assert.equal(useItems(p, chocolate, partial).handled, false, `${chocolate} on ${partial}`);
    }
  }
});

test("butter on a baked potato: the captured line two ticks after the use, 40 XP (recording 1105)", () => {
  const p = maker(39, [[obj("potato_baked"), 1], [obj("pot_of_butter"), 1]]);
  assert.equal(useItems(p, "potato_baked", "pot_of_butter").handled, true);
  assert.equal(p.sent.menu, null, "one potato makes without a menu");
  ticks(1); assert.equal(p.getInventory().getAmount(obj("potato_butter")), 0);
  ticks(1);
  assert.equal(p.getInventory().getAmount(obj("potato_butter")), 1);
  assert.equal(p.getInventory().getAmount(obj("potato_baked")), 0);
  assert.equal(p.getInventory().getAmount(obj("pot_of_butter")), 0);
  assert.deepEqual(p.sent.spam.map(([, text]) => text), ["You add the butter to the potato."]);
  assert.deepEqual(p.xp, [40]);
  assert.deepEqual(p.effects, [], "no animation");
});

test("not garlic butter butters a potato too; several open the how-many menu and go every 2 ticks", () => {
  const p = maker(39, [[obj("potato_baked"), 3], [obj("pot_of_not_garlic_butter"), 3]]);
  useItems(p, "pot_of_not_garlic_butter", "potato_baked");
  assert.equal(p.sent.menu.getTitle(), "How many do you wish to make?");
  assert.deepEqual(p.sent.menu.getItems(), [obj("potato_butter")]);
  p.sent.menu.execute(obj("potato_butter"), 3);
  const made = () => p.getInventory().getAmount(obj("potato_butter"));
  ticks(2); assert.equal(made(), 1);
  ticks(1); assert.equal(made(), 1);
  ticks(1); assert.equal(made(), 2);
  ticks(2); assert.equal(made(), 3);
});

test("potato toppings: the Wiki's levels and XP; the bowl toppings give the bowl back", () => {
  const toppings = [
    ["cheese", "potato_cheese", 47, 40, false],
    ["bowl_chilli+carne", "potato_chilli+carne", 41, 15, true],
    ["bowl_egg+tomato", "potato_egg+tomato", 51, 45, true],
    ["bowl_mushroom+onion", "potato_mushroom+onion", 64, 55, true],
    ["bowl_tuna+sweetcorn", "potato_tuna+sweetcorn", 68, 10, true],
  ];
  for (const [topping, product, level, xp, bowl] of toppings) {
    const low = maker(level - 1, [[obj("potato_butter"), 1], [obj(topping), 1]]);
    useItems(low, topping, "potato_butter"); ticks(2);
    assert.equal(low.getInventory().getAmount(obj(product)), 0, `${product} needs ${level}`);
    assert.match(statementText(low.sent.statements[0]), new RegExp(`Cooking level of ${level} `));
    const p = maker(level, [[obj("potato_butter"), 1], [obj(topping), 1]]);
    useItems(p, "potato_butter", topping); ticks(2);
    assert.equal(p.getInventory().getAmount(obj(product)), 1, product);
    assert.equal(p.getInventory().getAmount(obj("potato_butter")), 0);
    assert.equal(p.getInventory().getAmount(obj("bowl_empty")), bowl ? 1 : 0, `${product} bowl`);
    assert.deepEqual(p.xp, [xp], product);
  }
});

const KNIFE = ItemIds.KNIFE;

test("a knife chops onion, mushroom, tomato, garlic, tuna, meat and ugthanki into a bowl: no level, no XP, knife kept", () => {
  const chops = [
    ["onion", "bowl_onion"], ["bittercap_mushroom", "bowl_mushroom_raw"], ["tomato", "bowl_tomato"],
    ["garlic", "bowl_garlic"], ["tuna", "bowl_tuna"], ["cooked_meat", "bowl_carne"], ["cooked_ugthanki_meat", "bowl_ugthanki"],
  ];
  for (const [food, product] of chops) {
    const p = maker(1, [[KNIFE, 1], [obj(food), 1], [obj("bowl_empty"), 1]]);
    assert.equal(useItems(p, "bowl_empty", food).handled, true, product);
    assert.equal(p.sent.menu, null, "one bowl makes without a menu");
    ticks(1);
    assert.equal(p.getInventory().getAmount(obj(product)), 1, product);
    assert.equal(p.getInventory().getAmount(obj(food)), 0, food);
    assert.equal(p.getInventory().getAmount(obj("bowl_empty")), 0, `${product} uses the bowl`);
    assert.equal(p.getInventory().getAmount(KNIFE), 1, "the knife stays");
    assert.deepEqual(p.xp, [], product);
    assert.deepEqual(p.sent.spam, [], `${product}: no Wiki line`);
  }
});

test("without a knife a bowl and an onion do nothing here", () => {
  const p = maker(99, [[obj("onion"), 1], [obj("bowl_empty"), 1]]);
  assert.equal(useItems(p, "onion", "bowl_empty").handled, false);
  ticks(2);
  assert.equal(p.getInventory().getAmount(obj("bowl_onion")), 0);
  assert.equal(p.getInventory().getAmount(obj("onion")), 1);
  const sauce = maker(99, [[obj("bowl_chilli"), 1], [obj("cooked_meat"), 1]]);
  assert.equal(useItems(sauce, "bowl_chilli", "cooked_meat").handled, false, "cooked meat needs a knife for chilli");
});

test("potato topping bowls and kebab mix: the Wiki's levels, XP, knives and returned bowls", () => {
  // [used, used with, product, level, xp, knife, bowl back]
  const mixes = [
    ["bowl_garlic", "gnome_spice", "bowl_chilli", 9, 25, false, false],
    ["bowl_chilli", "cooked_meat", "bowl_chilli+carne", 11, 0, true, false],
    ["bowl_chilli", "bowl_carne", "bowl_chilli+carne", 11, 0, false, true],
    ["tomato", "bowl_egg_scrambled", "bowl_egg+tomato", 23, 0, false, false],
    ["bowl_mushroom_fried", "bowl_onion_fried", "bowl_mushroom+onion", 57, 0, false, true],
    ["bowl_sweetcorn", "tuna", "bowl_tuna+sweetcorn", 67, 0, true, false],
    ["bowl_sweetcorn", "bowl_tuna", "bowl_tuna+sweetcorn", 67, 0, false, true],
    ["sweetcorn_cooked", "bowl_tuna", "bowl_tuna+sweetcorn", 67, 0, false, false],
    ["sweetcorn_cooked", "bowl_empty", "bowl_sweetcorn", 1, 0, false, false],
    ["bowl_onion", "tomato", "bowl_oniontomato", 1, 0, true, false],
    ["bowl_tomato", "onion", "bowl_oniontomato", 1, 0, true, false],
    ["bowl_onion", "cooked_ugthanki_meat", "bowl_ugthankionion", 1, 0, true, false],
    ["bowl_ugthanki", "onion", "bowl_ugthankionion", 1, 0, true, false],
    ["bowl_tomato", "cooked_ugthanki_meat", "bowl_ugthankitomato", 1, 0, true, false],
    ["bowl_ugthanki", "tomato", "bowl_ugthankitomato", 1, 0, true, false],
    ["bowl_oniontomato", "cooked_ugthanki_meat", "bowl_oniontomugthanki", 1, 0, true, false],
    ["bowl_ugthankionion", "tomato", "bowl_oniontomugthanki", 1, 0, true, false],
    ["bowl_ugthankitomato", "onion", "bowl_oniontomugthanki", 1, 0, true, false],
  ];
  for (const [used, usedWith, product, level, xp, knife, bowl] of mixes) {
    const carried = (lvl) => maker(lvl, [...(knife ? [[KNIFE, 1]] : []), [obj(used), 1], [obj(usedWith), 1]]);
    if (level > 1) {
      const low = carried(level - 1);
      useItems(low, used, usedWith); ticks(2);
      assert.equal(low.getInventory().getAmount(obj(product)), 0, `${product} needs ${level}`);
      assert.match(statementText(low.sent.statements[0]), new RegExp(`Cooking level of ${level} `));
    }
    const p = carried(level);
    assert.equal(useItems(p, usedWith, used).handled, true, `${usedWith} on ${used}`);
    ticks(1);
    assert.equal(p.getInventory().getAmount(obj(product)), 1, product);
    assert.equal(p.getInventory().getAmount(obj(used)), 0, used);
    assert.equal(p.getInventory().getAmount(obj(usedWith)), 0, usedWith);
    assert.equal(p.getInventory().getAmount(obj("bowl_empty")), bowl ? 1 : 0, `${product} from ${usedWith}: bowl`);
    assert.deepEqual(p.xp, xp ? [xp] : [], product);
  }
});

test("kebab mix on pitta bread makes an ugthanki kebab for 40 XP, or a bad one below level 37 (Wiki: Ugthanki kebab)", (t) => {
  const GOOD = 1885, BAD = 1883;
  let roll = 0;
  t.mock.method(Math, "random", () => roll);
  // [Cooking level, the last roll that makes a good one, the first that doesn't], in 256ths: 118 at 1, 492 at 99.
  for (const [level, good, bad] of [[1, 118, 119], [18, 183, 184], [36, 252, 253], [37, 255, null], [99, 255, null]]) {
    for (const [value, product, xp] of [[good, GOOD, [40]], [bad, BAD, []]]) {
      if (value === null) continue;
      roll = value / 256;
      const p = maker(level, [[obj("bowl_oniontomugthanki"), 1], [obj("pitta_bread"), 1]]);
      const produced = [];
      hooks.produced = (event) => produced.push(event.itemId);
      assert.equal(useItems(p, "bowl_oniontomugthanki", "pitta_bread").handled, true);
      ticks(1);
      delete hooks.produced;
      const label = `level ${level}, roll ${value}`;
      assert.deepEqual([GOOD, BAD].map((id) => p.getInventory().getAmount(id)), product === GOOD ? [1, 0] : [0, 1], label);
      assert.deepEqual(p.xp, xp, label);
      assert.deepEqual(produced, product === GOOD ? [GOOD] : [], `${label}: content that counts what Cooking makes`);
      for (const used of ["bowl_oniontomugthanki", "pitta_bread", "bowl_empty"]) assert.equal(p.getInventory().getAmount(obj(used)), 0, used);
    }
  }
});

test("several kebabs ask how many and roll each one", (t) => {
  const rolls = [0, 0.99, 0];
  t.mock.method(Math, "random", () => rolls.shift() ?? 0);
  const p = maker(1, [[obj("bowl_oniontomugthanki"), 3], [obj("pitta_bread"), 3]]);
  useItems(p, "pitta_bread", "bowl_oniontomugthanki");
  assert.deepEqual(p.sent.menu.getItems(), [1885]);
  p.sent.menu.execute(1885, 3);
  ticks(6);
  assert.deepEqual([1885, 1883].map((id) => p.getInventory().getAmount(id)), [2, 1]);
  assert.deepEqual(p.xp, [40, 40]);
});

test("a worn Fletching knife is the knife for tuna and corn only (Wiki: Tuna and corn)", () => {
  const FLETCHING = obj("fletching_knife");
  const wearing = (items) => { const p = maker(67, items); p.worn = [FLETCHING]; return p; };
  const p = wearing([[obj("tuna"), 1], [obj("bowl_sweetcorn"), 1]]);
  assert.equal(useItems(p, "bowl_sweetcorn", "tuna").handled, true, "worn Fletching knife, no plain knife");
  ticks(1);
  assert.equal(p.getInventory().getAmount(obj("bowl_tuna+sweetcorn")), 1);
  assert.equal(p.getInventory().getAmount(obj("tuna")), 0);
  const carried = maker(67, [[FLETCHING, 1], [obj("tuna"), 1], [obj("bowl_sweetcorn"), 1]]);
  assert.equal(useItems(carried, "bowl_sweetcorn", "tuna").handled, false, "a carried Fletching knife does not count");
  const chop = wearing([[obj("onion"), 1], [obj("bowl_empty"), 1]]);
  assert.equal(useItems(chop, "bowl_empty", "onion").handled, false, "other bowl foods keep the plain knife");
});

test("chilli con carne goes every tick (Wiki: 1 tick); chopping every 2 and stops when the knife goes", () => {
  const chilli = maker(11, [[obj("bowl_chilli"), 3], [obj("bowl_carne"), 3]]);
  useItems(chilli, "bowl_chilli", "bowl_carne");
  chilli.sent.menu.execute(obj("bowl_chilli+carne"), 3);
  const made = () => chilli.getInventory().getAmount(obj("bowl_chilli+carne"));
  ticks(1); assert.equal(made(), 1);
  ticks(1); assert.equal(made(), 2);
  ticks(1); assert.equal(made(), 3);
  const p = maker(1, [[KNIFE, 1], [obj("onion"), 3], [obj("bowl_empty"), 3]]);
  useItems(p, "onion", "bowl_empty");
  assert.deepEqual(p.sent.menu.getItems(), [obj("bowl_onion")]);
  p.sent.menu.execute(obj("bowl_onion"), 3);
  const chopped = () => p.getInventory().getAmount(obj("bowl_onion"));
  ticks(1); assert.equal(chopped(), 1);
  ticks(1); assert.equal(chopped(), 1);
  p.getInventory().deleteNumber(KNIFE, 1);
  ticks(1); assert.equal(chopped(), 1, "no knife, no more chopping");
  ticks(4); assert.equal(chopped(), 1);
  assert.equal(p.getInventory().getAmount(obj("onion")), 2);
});

test("wine: a jug every 2 ticks with the captured animation, graphic and sound; the line on the last", () => {
  const Wine = Cooking._test.wine;
  const p = maker(99, [[obj("grapes"), 2], [obj("jug_water"), 2]]);
  const sounds = [];
  p.getPacketSender().sendSound = (id, volume, delay) => { sounds.push([id, delay]); return p.getPacketSender(); };
  useItems(p, "grapes", "jug_water");
  assert.deepEqual(p.sent.menu.getItems(), [obj("jug_unfermented_wine")]);
  p.sent.menu.execute(obj("jug_unfermented_wine"), 2);
  const seq = core.CacheDefinitions.getSeqId("human_make_wine");
  const spotanim = core.CacheDefinitions.getSpotanimId("cooking_make_wine_spotanim");
  assert.deepEqual(p.effects, [["seq", seq], ["spotanim", spotanim]], "as the menu closes");
  const jugs = () => p.getInventory().getAmount(obj("jug_unfermented_wine"));
  ticks(1); assert.equal(jugs(), 0);
  ticks(1); assert.equal(jugs(), 1);
  assert.equal(p.effects.length, 4, "again for the second jug");
  ticks(2); assert.equal(jugs(), 2);
  assert.equal(p.effects.length, 4, "not after the last");
  assert.deepEqual(sounds, [[2489, 2], [2489, 2]]);
  assert.deepEqual(p.sent.spam.map(([, text]) => text), ["You squeeze the grapes into the jug. The wine begins to ferment."]);
  assert.equal(Wine.fermenting.get(p), Wine.FERMENT_TICKS);
  Wine.fermenting.delete(p);
});

// Wiki (Production Master): jugs of wine, pies and pizzas are made all at once.
test("a production relic's batch is asked for wine and pies by their own kinds", () => {
  const Recipes = require("../plugins/skills/cooking/Common.Cooking");
  const kind = (name) => Recipes.recipeForProduct(obj(name)).kind;
  assert.deepEqual(["pie_shell", "uncooked_apple_pie", "meat_pizza", "bowl_onion"].map(kind), ["pie", "pie", "pie", "make"]);
  const asked = [];
  const p = maker(99, [[obj("grapes"), 3], [obj("jug_water"), 3]]);
  useItems(p, "grapes", "jug_water");
  hooks.actions = (request) => { asked.push(request.kind); request.actions = 28; };
  p.sent.menu.execute(obj("jug_unfermented_wine"), 3);
  ticks(2);
  assert.equal(p.getInventory().getAmount(obj("jug_unfermented_wine")), 3, "all three in the first cycle");
  assert.deepEqual(asked, ["wine"]);
  Cooking._test.wine.fermenting.delete(p);
  delete hooks.actions;
});

/** maker()'s player with a real bank (every tab a native Bank), `fill` slots of it taken by other items. */
function bankedMaker(cooking, carried, banked, fill) {
  const { Bank } = require("../dist/game/model/container/impl/Bank");
  const p = maker(cooking, carried);
  const tabs = Array.from({ length: Bank.TOTAL_BANK_TABS }, () => new Bank(p));
  Object.assign(p, {
    getBanks: () => tabs,
    getBank: (tab) => tabs[tab],
    setBank: (tab, bank) => { tabs[tab] = bank; return p; },
    isSearchingBank: () => false,
    getCurrentBankTab: () => 0,
  });
  Bank.withoutLimit(p, () => {
    for (let id = 0, added = 0; added < fill; id++) {
      if ([...banked.map(([itemId]) => itemId), obj("jug_wine"), obj("jug_bad_wine")].includes(id)) continue;
      tabs[0].add(new core.Item(id, 1), false);
      added++;
    }
    for (const [id, amount] of banked) tabs[0].add(new core.Item(id, amount), false);
  });
  return { p, tabs, Bank };
}

test("wine ferments 20 ticks after the last jug, carried and banked at once, with all its XP", () => {
  const Wine = Cooking._test.wine;
  const { p, tabs } = bankedMaker(99, [[obj("grapes"), 1], [obj("jug_water"), 1]], [[obj("jug_unfermented_wine"), 40]], 0);
  const amount = (id) => tabs.reduce((sum, tab) => sum + tab.getAmount(id), 0);
  useItems(p, "grapes", "jug_water");
  ticks(2);
  assert.equal(p.getInventory().getAmount(obj("jug_unfermented_wine")), 1);
  for (let i = 0; i < Wine.FERMENT_TICKS - 1; i++) Wine.fermentTick();
  assert.equal(p.getInventory().getAmount(obj("jug_wine")), 0);
  Wine.fermentTick();
  assert.equal(p.getInventory().getAmount(obj("jug_wine")), 1);
  assert.equal(amount(obj("jug_unfermented_wine")), 0);
  assert.equal(amount(obj("jug_wine")), 40);
  assert.deepEqual(p.xp, [41 * 200]);
});

// Wiki (Jug of wine): no more than 60,000 unfermented jugs at once.
test("wine stops at 60000 pending jugs across inventory and bank without spending the next ingredients", () => {
  const Wine = Cooking._test.wine;
  const pending = obj("jug_unfermented_wine");
  const { p, tabs } = bankedMaker(99, [[obj("grapes"), 3], [obj("jug_water"), 3], [pending, 1]], [[pending, 59998]], 0);
  tabs[2] = null; // Player banks are initialized lazily.
  tabs[core.Bank.BANK_SEARCH_TAB_INDEX].add(new core.Item(pending, 60000), false);
  useItems(p, "grapes", "jug_water");
  p.sent.menu.execute(pending, 3);
  ticks(2);
  assert.equal(tabs[0].getAmount(pending) + p.getInventory().getAmount(pending), 60000);
  const timer = Wine.fermenting.get(p);
  ticks(4);
  assert.equal(tabs[0].getAmount(pending) + p.getInventory().getAmount(pending), 60000);
  assert.equal(p.getInventory().getAmount(obj("grapes")), 2);
  assert.equal(p.getInventory().getAmount(obj("jug_water")), 2);
  assert.deepEqual(p.xp, []);
  assert.equal(Wine.fermenting.get(p), timer, "the refused jug does not reset fermentation");
  Wine.fermenting.delete(p);
});

test("wine at the pending cap preserves single-jug ingredients and resumes after fermentation", () => {
  const Wine = Cooking._test.wine;
  const pending = obj("jug_unfermented_wine");
  const { p, tabs } = bankedMaker(99, [[obj("grapes"), 1], [obj("jug_water"), 1]], [[pending, 60000]], 0);
  Wine.fermenting.set(p, 7);
  useItems(p, "jug_water", "grapes");
  ticks(2);
  assert.equal(p.getInventory().getAmount(pending), 0);
  assert.equal(p.getInventory().getAmount(obj("grapes")), 1);
  assert.equal(p.getInventory().getAmount(obj("jug_water")), 1);
  assert.equal(Wine.fermenting.get(p), 7);
  assert.deepEqual(p.xp, []);
  for (let i = 0; i < 7; i++) Wine.fermentTick();
  assert.equal(tabs[0].getAmount(pending), 0);
  assert.equal(tabs[0].getAmount(obj("jug_wine")), 60000);
  assert.deepEqual(p.xp, [12000000]);
  useItems(p, "grapes", "jug_water");
  ticks(2);
  assert.equal(p.getInventory().getAmount(pending), 1);
  assert.equal(p.getInventory().getAmount(obj("grapes")), 0);
  assert.equal(Wine.fermenting.get(p), Wine.FERMENT_TICKS);
  Wine.fermenting.delete(p);
});

test("wine rechecks the pending cap when a previously opened quantity menu is submitted", () => {
  const Wine = Cooking._test.wine;
  const pending = obj("jug_unfermented_wine");
  const { p, tabs } = bankedMaker(99, [[obj("grapes"), 2], [obj("jug_water"), 2]], [[pending, 59998]], 0);
  useItems(p, "grapes", "jug_water");
  tabs[1].add(new core.Item(pending, 2), false);
  Wine.fermenting.set(p, 5);
  p.sent.menu.execute(pending, 2);
  ticks(4);
  assert.equal(p.getInventory().getAmount(pending), 0);
  assert.equal(p.getInventory().getAmount(obj("grapes")), 2);
  assert.equal(p.getInventory().getAmount(obj("jug_water")), 2);
  assert.equal(Wine.fermenting.get(p), 5);
  Wine.fermenting.delete(p);
});

test("a full bank's wine ferments without losing any: the outcome takes the unfermented stack's slot", () => {
  const Wine = Cooking._test.wine;
  const { Bank } = require("../dist/game/model/container/impl/Bank");
  const unfermented = obj("jug_unfermented_wine");
  // One stack of 2 and nothing else free: room for one new stack only.
  const { p, tabs } = bankedMaker(35, [], [[unfermented, 2]], Bank.getCapacity({}) - 1);
  assert.equal(Bank.freeSlots(p), 0);
  const random = Math.random;
  let roll = 0;
  Math.random = () => (roll++ === 0 ? 0 : 0.99); // one jug good, one bad
  try { Wine.ferment(p); } finally { Math.random = random; }
  const amount = (id) => tabs.reduce((sum, tab) => sum + tab.getAmount(id), 0);
  assert.equal(amount(unfermented), 2, "no room for both wine and bad wine: the jugs wait");
  assert.equal(amount(obj("jug_wine")) + amount(obj("jug_bad_wine")), 0);
  assert.deepEqual(p.xp, []);
  assert.equal(Bank.freeSlots(p), 0);
});

test("a bank with one more free slot ferments a mixed result into two new stacks", () => {
  const Wine = Cooking._test.wine;
  const { Bank } = require("../dist/game/model/container/impl/Bank");
  const unfermented = obj("jug_unfermented_wine");
  const { p, tabs } = bankedMaker(35, [], [[unfermented, 2]], Bank.getCapacity({}) - 2);
  const random = Math.random;
  let roll = 0;
  Math.random = () => (roll++ === 0 ? 0 : 0.99);
  try { Wine.ferment(p); } finally { Math.random = random; }
  const amount = (id) => tabs.reduce((sum, tab) => sum + tab.getAmount(id), 0);
  assert.equal(amount(unfermented), 0);
  assert.equal(amount(obj("jug_wine")), 1);
  assert.equal(amount(obj("jug_bad_wine")), 1);
  assert.deepEqual(p.xp, [200]);
});

test("a full bank that already holds wine and bad wine stacks onto them", () => {
  const Wine = Cooking._test.wine;
  const { Bank } = require("../dist/game/model/container/impl/Bank");
  const unfermented = obj("jug_unfermented_wine");
  const { p, tabs } = bankedMaker(35, [], [[unfermented, 2], [obj("jug_wine"), 5], [obj("jug_bad_wine"), 5]], Bank.getCapacity({}) - 3);
  assert.equal(Bank.freeSlots(p), 0);
  const random = Math.random;
  let roll = 0;
  Math.random = () => (roll++ === 0 ? 0 : 0.99);
  try { Wine.ferment(p); } finally { Math.random = random; }
  const amount = (id) => tabs.reduce((sum, tab) => sum + tab.getAmount(id), 0);
  assert.equal(amount(unfermented), 0);
  assert.equal(amount(obj("jug_wine")), 6);
  assert.equal(amount(obj("jug_bad_wine")), 6);
});

test("wine's success chance is the Wiki's: about 60% at 35, sure at 68; stacks roll in 15 batches", () => {
  const { successChance, successes } = Cooking._test.wine;
  const wine = { chance: [48, 352] };
  assert.equal(successChance(maker(35, []), wine), 154 / 256);
  assert.equal(successChance(maker(68, []), wine), 1);
  assert.equal(successChance(maker(98, []), { chance: [-125, 260] }), 1, "wine of Zamorak is sure at 98");
  let rolls = 0;
  assert.equal(successes(32, 0.5, () => (rolls++ % 2 === 0 ? 0 : 1)), 8 * 2 + 1, "15 batches of 2 and 2 jugs left over");
  assert.equal(rolls, 17);
});

// Native cache, Player/inventory, named cooker dispatch and the registered cooking
// task consume the same canonical row used by range menus and gathering plugins.
test('Gnome cooker accepts native item use and Cook like an ordinary range', async t => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { UseItemPacketListener } = require('../dist/net/packet/impl/UseItemPacketListener');
  const players = [], tasks = new Set(), errors = [];
  const previousSubmit = core.TaskManager.submit, previousError = console.error;
  core.TaskManager.submit = function(task, ...args) { tasks.add(task); return previousSubmit.call(this, task, ...args); };
  console.error = (...args) => { errors.push(args.map(String).join(' ')); previousError(...args); };
  t.after(() => {
    try {
      for (const p of players) if (p.isRegistered()) core.World.getPlayers().removes(p);
      for (const task of tasks) if (task.isRunning()) task.stop();
      core.World.process();
    } finally { core.TaskManager.submit = previousSubmit; console.error = previousError; }
    assert.deepEqual(errors, [], 'no required gameplay/cleanup hook errors');
  });
  Cooking._test.activeSessions.clear(); // retire the legacy recording fixtures above
  Cooking.register(PluginManager.createApi('NativeGnomeCooking'));
  const priorRunner = submittedCookingTasks.find(task => Number.isInteger(task.cycle));
  if (priorRunner) { tasks.add(priorRunner); core.TaskManager.submit(priorRunner); }
  core.RegionManager.init();
  const cookerId = core.CacheDefinitions.getLocId('aluft_gnome_cooker');
  const cooker = core.MapObjects.get(cookerId, new core.Location(2447, 3510, 1), null);
  const ordinary = core.MapObjects.get(core.CacheDefinitions.getLocId('range'), new core.Location(2482, 3479, 1), null);
  assert.ok(cooker); assert.equal(cooker.getDefinition().getName(), 'Gnome cooker');
  assert.ok(ordinary); assert.equal(ordinary.getDefinition().getName(), 'Range');
  for (const [object, mode] of [[ordinary, 'use'], [cooker, 'use'], [cooker, 'Cook']]) await t.test(`${object.getDefinition().getName()} ${mode}`, async () => {
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const session = new PlayerSession(channel), p = new Player(session); session.setPlayer(p);
    const client = new ClientConnection(channel); client.player = p;
    p.setUsername('cookalias' + players.length); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
    p.setAttribute('bot-skip-persistence', true); p.setLocation(object.getLocation().clone().add(object === ordinary ? -1 : 1, 0));
    players.push(p); assert.equal(core.World.getPlayers().add(p), true); p.needsPlacement = false;
    p.getSkillManager().setExperiences(core.Skill.COOKING, core.SkillManager.getExperienceForLevel(99), false);
    p.getSkillManager().setMaxLevel(core.Skill.COOKING, 99); p.getSkillManager().setCurrentLevels(core.Skill.COOKING, 99);
    p.getInventory().adds(9579, 1); const beforeXp = p.getSkillManager().getExperience(core.Skill.COOKING), at = object.getLocation();
    if (mode === 'use') UseItemPacketListener.itemOnObject(p, core.Inventory.INTERFACE_ID, object.getId(), 9579, 0, at.getX(), at.getY());
    else { await client.dispatch([{ type: 'object_option', id: object.getId(), x: at.getX(), y: at.getY(), clickType: 1 }]); client.processTurnPackets(); }
    for (let tick = 0; tick < 20 && p.getInventory().getAmount(9580) === 0; tick++) core.World.process();
    assert.equal(p.getInventory().getAmount(9580), 1, 'native path produced the unfinished dish');
    assert.equal(p.getInventory().getAmount(9579), 0); assert.equal(p.getInventory().getAmount(obj('crunchy_tray')), 1);
    assert.equal(p.getSkillManager().getExperience(core.Skill.COOKING), beforeXp, 'second bake gives no XP');
  });
});

test('Brutus t-bone steaks cook on native ranges and fires with the correct level, products and XP', async t => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { SkillManager } = require('../dist/game/content/skill/SkillManager');
  core.ObjectDefinition.init();
  core.RegionManager.init();
  Cooking._test.activeSessions.clear(); // legacy recording fixtures above never tick their cook sessions
  Cooking.register(PluginManager.createApi('NativeSteakCooking'));
  const cookTask = submittedCookingTasks.find(task => Number.isInteger(task.cycle));
  assert.ok(cookTask, 'the original registration submitted its actual cooking runner');
  core.TaskManager.submit(cookTask);
  t.after(() => cookTask.stop());
  const raw = obj('raw_tbone_steak'), cooked = obj('tbone_steak'), burnt = obj('tbone_steak_burned');
  assert.deepEqual([raw, cooked, burnt], [33106, 33109, 33112]);
  const rangeId = core.CacheDefinitions.getLocId('fai_varrock_range');
  const fireId = core.CacheDefinitions.getLocId('fire');
  const range = new core.GameObject(rangeId, new core.Location(3222, 3218), 10, 0);
  const fire = new core.GameObject(fireId, new core.Location(3224, 3218), 10, 0);
  assert.equal(range.getDefinition().getName(), 'Range');
  assert.ok(range.getDefinition().getActions().includes('Cook'));
  assert.equal(fire.getDefinition().getName(), 'Fire');
  for (const object of [range, fire]) core.MapObjects.add(object);
  t.after(() => { for (const object of [range, fire]) core.MapObjects.remove(object); });
  let index = 2800;
  function actor(t, level, object, item = raw, amount = 1) {
    const p = new Player(new PlayerSession({ kind: 'test', isOpen: () => true, send: () => true }))
      .setUsername(`steakcook${index}`).setIndex(index++);
    p.setRegistered(true); p.setLocation(object.getLocation().clone().add(-1, 0)); p.setNeedsPlacement(false);
    const skills = p.getSkillManager();
    skills.setCurrentLevel(core.Skill.COOKING, level, false).setMaxLevels(core.Skill.COOKING, level, false)
      .setExperience(core.Skill.COOKING, SkillManager.getExperienceForLevel(level));
    p.getInventory().adds(item, amount);
    const experience = skills.getExperience(core.Skill.COOKING);
    t.after(() => { p.setRegistered(false); Cooking._test.activeSessions.delete(p); core.TaskManager.cancelTasks(p.getIndex()); });
    return { p, experience };
  }
  const xpGained = ({ p, experience }) => p.getSkillManager().getExperience(core.Skill.COOKING) - experience;
  const successXp = 90 * core.GameConstants.EXPERIENCE_MULTIPLIER;
  function use(p, object, item = raw) {
    return PluginManager.emitItemOnObject({ player: p, object, objectId: object.getId(), itemId: item,
      item: p.getInventory().get(0), slot: 0, handled: false });
  }
  function tick(roll) {
    const previous = Math.random;
    Math.random = () => roll;
    try { for (let n = 0; n < 3; n++) core.TaskManager.process(); }
    finally { Math.random = previous; }
  }
  for (const object of [range, fire]) {
    const name = object.getDefinition().getName();
    await t.test(`${name}: level 13 succeeds for 90 XP and can also burn for 0 XP`, t => {
      const good = actor(t, 13, object);
      assert.equal(use(good.p, object), true);
      assert.equal(Cooking.isCookingActive(good.p), true, 'the raw steak reaches the ordinary cooking session');
      tick(0.99);
      assert.equal(good.p.getInventory().getAmount(raw), 0);
      assert.equal(good.p.getInventory().getAmount(cooked), 1);
      assert.equal(xpGained(good), successXp, '90 base XP passes through the real skill manager and world rate');
      const failed = actor(t, 13, object);
      assert.equal(use(failed.p, object), true); tick(0);
      assert.equal(failed.p.getInventory().getAmount(raw), 0);
      assert.equal(failed.p.getInventory().getAmount(burnt), 1);
      assert.equal(xpGained(failed), 0);
    });
  }
  await t.test('level 12 refuses without consuming raw steak or awarding XP', t => {
    const f = actor(t, 12, range), { p } = f;
    assert.equal(use(p, range), true);
    assert.equal(p.getDialogueManager().getCurrent().getText(), 'You need a Cooking level of 13 to cook a t-bone steak.');
    tick(0.99); assert.equal(p.getInventory().getAmount(raw), 1); assert.equal(xpGained(f), 0);
    assert.equal(Cooking.isCookingActive(p), false);
  });
  await t.test('49 can still burn, while 50 stops burning on either cooker', t => {
    for (const object of [range, fire]) {
      const low = actor(t, 49, object); use(low.p, object); tick(0);
      assert.equal(low.p.getInventory().getAmount(burnt), 1);
      const high = actor(t, 50, object); use(high.p, object); tick(0);
      assert.equal(high.p.getInventory().getAmount(cooked), 1);
      assert.equal(xpGained(high), successXp);
    }
  });
  await t.test('range Cook menus include steak alongside other food; noted steaks remain excluded', t => {
    const { p } = actor(t, 99, range, raw, 2);
    p.getInventory().adds(obj('raw_trout'), 1);
    const definition = range.getDefinition();
    assert.equal(PluginManager.emitObjectInteraction({ player: p, object: range, objectId: rangeId, definition,
      location: { x: 3222, y: 3218, z: 0 }, clickType: definition.getActions().indexOf('Cook') + 1, handled: false }), true);
    assert.ok(p.getCreationMenu(), 'steak and trout are both offered in the mixed-food menu');
    assert.deepEqual(p.getCreationMenu().getItems(), [cooked, obj('trout')]);
    p.getCreationMenu().execute(cooked, 1); tick(0);
    assert.equal(p.getInventory().getAmount(cooked), 1);
    const note = obj('cert_raw_tbone_steak'), noted = actor(t, 99, range, note);
    assert.equal(use(noted.p, range, note), false);
    tick(0.99); assert.equal(noted.p.getInventory().getAmount(note), 1);
    assert.equal(Cooking.isCookingActive(noted.p), false);
  });
  // A short route can be consumed in the player's turn, before the next global
  // cook pass. Keep the existing runner active and use the real epoch/reset
  // boundaries; an animation update alone is not evidence that cooking started.
  core.RegionManager.loadMapFiles(3222, 3218);
  const busyId = core.CacheDefinitions.getVarbitId('busy');
  assert.ok(Number.isInteger(busyId), 'the native cache defines the cooking busy varbit');
  function cookingTurn(p, input = () => {}) {
    p.resetUpdating(); // the prior turn's post-sync boundary, deferred for observation
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    const cycle = cookTask.cycle;
    core.TaskManager.process();
    assert.equal(cookTask.cycle, cycle + 1, 'one shared cook-runner step per global pass');
    input();
    const movement = p.getMovementQueue();
    movement.beginCycle();
    movement.processEntityPursuit();
    if (movement.hasPendingWork()) movement.process();
    core.TaskManager.processWalkTo(p.getIndex());
  }

  for (const walk of [false, true]) {
    await t.test(walk
      ? 'a one-step walk after the first native cook cancels the pending second item'
      : 'without movement the second native cook debits one more raw item and grants its output and XP', t => {
      const f = actor(t, 50, range, raw, 2), { p } = f;
      const inventory = p.getInventory(), movement = p.getMovementQueue();
      const sender = p.getPacketSender();
      const busy = [], messages = [], restore = [];
      function watch(target, name, capture) {
        const own = Object.getOwnPropertyDescriptor(target, name);
        const original = target[name];
        assert.equal(typeof original, 'function', 'native observer method exists: ' + name);
        target[name] = function (...args) {
          capture(args);
          return Reflect.apply(original, this, args);
        };
        restore.push(() => own
          ? Object.defineProperty(target, name, own)
          : delete target[name]);
      }
      t.after(() => { for (const reset of restore.reverse()) reset(); });
      watch(sender, 'sendVarbit', ([id, value]) => {
        if (id === busyId) {
          busy.push(value);
          if (busy.length > 8) busy.shift();
        }
      });
      const recordMessage = text => {
        if (messages.length < 8) messages.push(String(text).slice(0, 140));
      };
      watch(p, 'sendMessage', ([text]) => recordMessage(text));
      watch(sender, 'sendTypedMessage', ([, text]) => recordMessage(text));
      const position = () => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
      const yieldState = () => ({
        raw: inventory.getAmount(raw), cooked: inventory.getAmount(cooked),
        burnt: inventory.getAmount(burnt), xp: xpGained(f),
      });
      const state = () => ({
        ...yieldState(), position: position(), queued: movement.size(),
        moving: movement.isMovings(), active: Cooking.isCookingActive(p),
        animation: p.getAnimation()?.getId(), busy: busy.at(-1),
        cookCycle: cookTask.cycle, busyCalls: busy, messages,
      });
      const diagnostic = label => label + ': ' + JSON.stringify(state());

      assert.equal(use(p, range), true, 'registered cooker handles the real raw steak');
      const menu = p.getCreationMenu();
      assert.ok(menu, 'two raw items open the native quantity menu');
      assert.deepEqual(menu.getItems(), [raw]);
      menu.execute(raw, 2);
      assert.equal(Cooking.isCookingActive(p), true, 'real menu selection admits a cook session');
      assert.equal(busy.at(-1), 1, 'the actual cook start sends busy=1');
      assert.deepEqual(yieldState(), { raw: 2, cooked: 0, burnt: 0, xp: 0 });
      cookingTurn(p);
      assert.deepEqual(yieldState(), { raw: 2, cooked: 0, burnt: 0, xp: 0 },
        diagnostic('SETUP: the first item is not cooked on the first pass'));
      cookingTurn(p);
      const first = { raw: 1, cooked: 1, burnt: 0, xp: successXp };
      assert.deepEqual(yieldState(), first, diagnostic('SETUP: first actual cook and debit'));
      assert.equal(busy.at(-1), 0, diagnostic('SETUP: first cook released busy'));
      assert.equal(Cooking.isCookingActive(p), true);
      assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.COOKING), 50,
        'no level-up or temporary boost changes the ordinary level-50 control');
      assert.equal(p.getDialogueManager().isActive(), false, 'no level-up dialogue pauses this session');

      cookingTurn(p, () => {
        if (walk) movement.requestWalk(new core.Location(3220, 3218, 0), false);
      });
      assert.deepEqual(yieldState(), first, diagnostic('SETUP: no second cook before the walk'));
      if (walk) {
        assert.deepEqual(position(), [3220, 3218, 0],
          diagnostic('SETUP: native requestWalk must actually move one tile'));
        assert.equal(movement.size(), 0, diagnostic('SETUP: the one-step route drained'));
        assert.equal(movement.isMovings(), true,
          diagnostic('SETUP: processed movement survives until the next global pass'));
        assert.equal(range.isWithinInteractionDistance(p.getLocation()), true,
          diagnostic('SETUP: this is movement cancellation, not an out-of-range stop'));
      } else {
        assert.deepEqual(position(), [3221, 3218, 0]);
        assert.equal(movement.isMovings(), false);
      }
      // The second item is due three passes after the first, not two.
      cookingTurn(p);
      assert.deepEqual(yieldState(), first, diagnostic('SETUP: ordinary second-cook cadence'));
      for (let n = 0; n < 3; n++) cookingTurn(p);
      assert.deepEqual(yieldState(), walk
        ? first
        : { raw: 0, cooked: 2, burnt: 0, xp: successXp * 2 },
      diagnostic(walk
        ? 'no further debit, output or XP after the accepted one-step walk'
        : 'the no-move control completes the second actual cook'));
    });
  }
  await t.test('outside-range item use settles before native autocook and quantity-menu cooking', t => {
    const { UseItemPacketListener } = require('../dist/net/packet/impl/UseItemPacketListener');
    const { Inventory } = require('../dist/game/model/container/impl/Inventory');
    for (const amount of [1, 2]) {
      const f = actor(t, 50, range, raw, amount), { p } = f;
      p.setLocation(new core.Location(3218, 3218, 0));
      const movement = p.getMovementQueue(), sender = p.getPacketSender();
      const messages = [], trace = [], restore = [];
      let lastBusy;
      function watch(target, name, capture) {
        const own = Object.getOwnPropertyDescriptor(target, name), original = target[name];
        assert.equal(typeof original, 'function');
        target[name] = function (...args) {
          capture(args);
          return Reflect.apply(original, this, args);
        };
        restore.push(() => own ? Object.defineProperty(target, name, own) : delete target[name]);
      }
      t.after(() => { for (const reset of restore.reverse()) reset(); });
      watch(sender, 'sendVarbit', ([id, value]) => { if (id === busyId) lastBusy = value; });
      const message = text => { if (messages.length < 8) messages.push(String(text).slice(0, 140)); };
      watch(p, 'sendMessage', ([text]) => message(text));
      watch(sender, 'sendTypedMessage', ([, text]) => message(text));
      const position = () => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
      const yieldState = () => ({
        raw: p.getInventory().getAmount(raw), cooked: p.getInventory().getAmount(cooked),
        burnt: p.getInventory().getAmount(burnt), xp: xpGained(f),
      });
      const state = () => ({
        amount, position: position(), queued: movement.size(), moving: movement.isMovings(),
        didMove: movement.didMoveThisCycle(), active: Cooking.isCookingActive(p),
        menu: !!p.getCreationMenu(), ...yieldState(), busy: lastBusy, trace, messages,
      });
      const diagnostic = label => label + ': ' + JSON.stringify(state());
      assert.deepEqual(position(), [3218, 3218, 0]);
      assert.equal(range.isWithinInteractionDistance(p.getLocation()), false,
        'SETUP: this actor really starts outside the cooker footprint range');
      let ready = false;
      for (let turn = 1; turn <= 8 && !ready; turn++) {
        cookingTurn(p, () => {
          if (turn === 1) UseItemPacketListener.itemOnObject(p, Inventory.INTERFACE_ID,
            rangeId, raw, 0, range.getLocation().getX(), range.getLocation().getY());
        });
        trace.push({ turn, position: position(), queued: movement.size(), moving: movement.isMovings(),
          didMove: movement.didMoveThisCycle(), active: Cooking.isCookingActive(p), menu: !!p.getCreationMenu() });
        ready = amount === 1 ? Cooking.isCookingActive(p) : !!p.getCreationMenu();
      }
      assert.equal(ready, true, diagnostic('SETUP: the real route must reach autocook or its quantity menu'));
      assert.notDeepEqual(position(), [3218, 3218, 0], diagnostic('SETUP: approach actually moved'));
      assert.equal(range.isWithinInteractionDistance(p.getLocation()), true);
      assert.equal(movement.size(), 0, diagnostic('SETUP: approach route is drained'));
      assert.equal(movement.isMovings(), false, diagnostic('SETUP: native item-use admission is settled'));
      assert.equal(movement.didMoveThisCycle(), false, diagnostic('SETUP: this is not the arrival movement turn'));
      assert.deepEqual(yieldState(), { raw: amount, cooked: 0, burnt: 0, xp: 0 },
        diagnostic('SETUP: reaching the cooker has not already cooked an item'));
      if (amount === 2) {
        assert.equal(Cooking.isCookingActive(p), false, 'the menu is not an admitted cook session');
        const menu = p.getCreationMenu();
        assert.deepEqual(menu.getItems(), [raw]);
        cookingTurn(p, () => menu.execute(raw, 2)); // a real selection in the next input phase
      }
      assert.equal(Cooking.isCookingActive(p), true, diagnostic('native autocook/menu starts its session'));
      assert.equal(lastBusy, 1, diagnostic('the admitted session sent busy=1'));
      cookingTurn(p);
      assert.deepEqual(yieldState(), { raw: amount, cooked: 0, burnt: 0, xp: 0 },
        diagnostic('the first cook still waits two global passes from admission'));
      cookingTurn(p);
      const first = { raw: amount - 1, cooked: 1, burnt: 0, xp: successXp };
      assert.deepEqual(yieldState(), first, diagnostic('first legitimate approach cook completes'));
      assert.equal(lastBusy, 0);
      assert.equal(p.getSkillManager().getCurrentLevel(core.Skill.COOKING), 50);
      assert.equal(p.getDialogueManager().isActive(), false);
      cookingTurn(p);
      assert.deepEqual(yieldState(), first);
      cookingTurn(p);
      assert.deepEqual(yieldState(), first, 'the second item is not cooked before its ordinary interval');
      cookingTurn(p);
      assert.deepEqual(yieldState(), { raw: 0, cooked: amount, burnt: 0, xp: successXp * amount },
        diagnostic('autocook and menu both complete normally after their real approach'));
    }
  });
  await t.test('choosing Cook 1 from a multi-item range menu keeps the captured first-food delay', t => {
    const f = actor(t, 99, range, raw, 2), { p } = f;
    hooks.object.Range.Cook({ player: p, object: range });
    const menu = p.getCreationMenu();
    assert.ok(menu);
    cookingTurn(p, () => menu.execute(raw, 1));
    assert.equal(p.getInventory().getAmount(cooked), 0);
    cookingTurn(p);
    assert.equal(p.getInventory().getAmount(cooked), 0);
    cookingTurn(p);
    assert.equal(p.getInventory().getAmount(cooked), 1);
    assert.equal(p.getInventory().getAmount(raw), 1);
    assert.equal(xpGained(f), successXp);
  });
  await t.test('native ground pickup then single-item range Cook repeats every two turns without a menu', t => {
    const { DropItemPacketListener } = require('../dist/net/packet/impl/DropItemPacketListener');
    const { PickupItemPacketListener } = require('../dist/net/packet/impl/PickupItemPacketListener');
    const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
    const { Inventory } = require('../dist/game/model/container/impl/Inventory');
    const tuna = ItemIds.RAW_TUNA, cookedTuna = ItemIds.TUNA;
    const f = actor(t, 99, range, tuna, 4), { p } = f, inventory = p.getInventory();
    const click = new ObjectActionPacketListener();
    cookingTurn(p, () => click.executeAction(p, rangeId, range.getLocation().getX(), range.getLocation().getY(), 0, 'Cook'));
    for (let i = 0; i < 8 && !p.getCreationMenu(); i++) cookingTurn(p);
    assert.ok(p.getCreationMenu(), 'SETUP: native range routing found a reachable standing tile');
    p.closeInterruptibleInterfaces();
    const originalItems = core.World.getItems().slice();
    t.after(() => core.World.getItems().splice(0, core.World.getItems().length, ...originalItems));
    let clock = Date.now();
    t.mock.method(Date, 'now', () => clock);
    for (let slot = 0; slot < 4; slot++) DropItemPacketListener.drop(p, tuna, Inventory.INTERFACE_ID, slot);
    assert.equal(inventory.getAmount(tuna), 0, 'real Drop moves every raw tuna out of inventory');
    const animations = [];
    const animate = p.performAnimation.bind(p);
    t.mock.method(p, 'performAnimation', animation => { animations.push(animation.getId()); return animate(animation); });
    const turns = [];
    for (let done = 1; done <= 4; done++) {
      clock += 600;
      cookingTurn(p, () => PickupItemPacketListener.pickup(p, tuna, p.getLocation().getX(), p.getLocation().getY()));
      assert.equal(inventory.getAmount(tuna), 1, 'native ground pickup supplies exactly one raw tuna');
      assert.equal(inventory.getAmount(cookedTuna), done - 1);
      clock += 600;
      cookingTurn(p, () => click.executeAction(p, rangeId, range.getLocation().getX(), range.getLocation().getY(), 0, 'Cook'));
      assert.equal(p.getCreationMenu(), null, 'single raw tuna skips the quantity menu');
      assert.equal(inventory.getAmount(tuna), 0, 'Cook consumes the picked-up tuna in its input turn');
      assert.equal(inventory.getAmount(cookedTuna), done, 'one output per two-turn pickup/Cook pair');
      assert.equal(xpGained(f), done * 100 * core.GameConstants.EXPERIENCE_MULTIPLIER);
      assert.equal(Cooking.isCookingActive(p), false, 'no pending cook can consume the next pickup');
      turns.push(core.World.processCycle);
    }
    assert.deepEqual(turns.slice(1).map((turn, i) => turn - turns[i]), [2, 2, 2]);
    assert.deepEqual(animations, Array(4).fill(core.CacheDefinitions.getSeqId('human_cooking')),
      'each Cook replays its animation without an intervening reset from the batch runner');
    for (let i = 0; i < 5; i++) cookingTurn(p);
    assert.equal(inventory.getAmount(cookedTuna), 4, 'no delayed duplicate output');
    assert.equal(xpGained(f), 400 * core.GameConstants.EXPERIENCE_MULTIPLIER);
  });
  await t.test('manual raw karambwan re-use on each tick cooks one per tick (Wiki 1-tick Cooking)', t => {
    const rawK = obj('tbwt_raw_karambwan'), cookedK = obj('tbwt_cooked_karambwan');
    for (const object of [range, fire]) {
      const f = actor(t, 99, object, rawK, 8), { p } = f;
      p.setAttribute('quest.tai_bwo_wannai_trio.tinsay', 8);
      const inventory = p.getInventory();
      const yields = [];
      for (let turn = 0; turn < 7; turn++) {
        cookingTurn(p, () => {
          const carried = inventory.getAmount(rawK);
          assert.equal(use(p, object, rawK), true);
          if (carried > 1) p.getCreationMenu().execute(rawK, carried);
        });
        yields.push({ raw: inventory.getAmount(rawK), cooked: inventory.getAmount(cookedK), xp: xpGained(f) });
      }
      // The first karambwan keeps its ordinary two-tick delay; re-using the
      // cooker on later ticks then cooks the next one each tick.
      assert.deepEqual(yields.slice(0, 2), [
        { raw: 8, cooked: 0, xp: 0 },
        { raw: 8, cooked: 0, xp: 0 },
      ], object.getDefinition().getName());
      for (let i = 2; i < yields.length; i++) {
        assert.deepEqual(yields[i], {
          raw: 8 - (i - 1), cooked: i - 1, xp: 190 * (i - 1),
        }, object.getDefinition().getName() + ': one raw karambwan per tick from the first cook');
      }
    }
  });
  await t.test('same-tick karambwan doubleclicks preserve the first delay and never cook twice per tick', t => {
    const rawK = obj('tbwt_raw_karambwan'), cookedK = obj('tbwt_cooked_karambwan');
    const f = actor(t, 99, fire, rawK, 4), { p } = f;
    p.setAttribute('quest.tai_bwo_wannai_trio.tinsay', 8);
    const inventory = p.getInventory();
    const doubleClick = () => {
      for (let click = 0; click < 2; click++) {
        const carried = inventory.getAmount(rawK);
        if (!carried) return;
        assert.equal(use(p, fire, rawK), true);
        if (carried > 1) p.getCreationMenu().execute(rawK, carried);
      }
    };
    doubleClick();
    assert.equal(inventory.getAmount(cookedK), 0);
    for (let pass = 1; pass <= 6; pass++) {
      cookingTurn(p, doubleClick);
      const done = Math.min(4, Math.max(0, pass - 1));
      assert.equal(inventory.getAmount(cookedK), done, 'at most one cook per global tick after initial delay');
      assert.equal(inventory.getAmount(rawK), 4 - done);
      assert.equal(xpGained(f), done * 190);
    }
    assert.equal(Cooking.isCookingActive(p), false, 'depletion stops the session');
  });
  await t.test('queued karambwan retains the ordinary 2/3/4-tick cadence without manual repeats', t => {
    const rawK = obj('tbwt_raw_karambwan'), cookedK = obj('tbwt_cooked_karambwan');
    const f = actor(t, 99, range, rawK, 4), { p } = f;
    p.setAttribute('quest.tai_bwo_wannai_trio.tinsay', 8);
    assert.equal(use(p, range, rawK), true);
    p.getCreationMenu().execute(rawK, 4);
    for (const done of [0, 1, 1, 1, 2, 2, 2, 2, 3]) {
      cookingTurn(p);
      assert.equal(p.getInventory().getAmount(cookedK), done);
      assert.equal(p.getInventory().getAmount(rawK), 4 - done);
      assert.equal(xpGained(f), done * 190);
    }
  });
  for (const cancel of ['walk', 'disconnect']) {
    await t.test('manual karambwan pending cook is cancelled by ' + cancel, t => {
      const rawK = obj('tbwt_raw_karambwan'), cookedK = obj('tbwt_cooked_karambwan');
      const f = actor(t, 99, range, rawK, 4), { p } = f;
      p.setAttribute('quest.tai_bwo_wannai_trio.tinsay', 8);
      assert.equal(use(p, range, rawK), true);
      p.getCreationMenu().execute(rawK, 4);
      cookingTurn(p);
      cookingTurn(p, () => {
        assert.equal(use(p, range, rawK), true);
        p.getCreationMenu().execute(rawK, 3);
        if (cancel === 'walk') p.getMovementQueue().requestWalk(p.getLocation().clone().add(-1, 0), false);
        else PluginManager.emitPlayerDisconnect({ player: p, username: p.getUsername() });
      });
      assert.equal(p.getInventory().getAmount(cookedK), 1);
      if (cancel === 'walk') assert.equal(p.getMovementQueue().isMovings(), true, 'accepted one-step walk actually moved');
      if (cancel === 'walk') assert.equal(range.isWithinInteractionDistance(p.getLocation()), true,
        'the walk remains within cooking range so movement itself cancels');
      for (let i = 0; i < 4; i++) cookingTurn(p);
      assert.equal(p.getInventory().getAmount(cookedK), 1, 'no pending accelerated cook after cancellation');
      assert.equal(p.getInventory().getAmount(rawK), 3);
      assert.equal(xpGained(f), 190);
      assert.equal(Cooking.isCookingActive(p), false);
    });
  }
  await t.test('ordinary fish re-use keeps its queued timing, not the karambwan 1-tick slice', t => {
    const f = actor(t, 99, range, raw, 8), { p } = f;
    const inventory = p.getInventory();
    for (let turn = 0; turn < 7; turn++) {
      cookingTurn(p, () => {
        const carried = inventory.getAmount(raw);
        assert.equal(use(p, range), true);
        if (carried > 1) p.getCreationMenu().execute(raw, carried);
      });
    }
    assert.equal(inventory.getAmount(cooked), 0,
      'the supported 1-tick slice covers raw karambwan only; ordinary fish re-use is unchanged');
  });
});


// These two cases create their pending jug through the real recipe listener and
// bank it before the original shared fermentation task reaches its deadline.
test("native queued wine conserves banked jugs at the output stack limit", async t => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { SkillManager } = require("../dist/game/content/skill/SkillManager");
  const { Bank } = require("../dist/game/model/container/impl/Bank");
  const { MAX_STACK_AMOUNT } = require("../dist/game/model/container/StackType");
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  const pending = Cooking._test.wine.fermenting; // observation and teardown only
  const captured = submittedCookingTasks.filter(task => !Number.isInteger(task.cycle));
  assert.equal(captured.length, 1, "SETUP: one original Wine task was captured by legacy registration");
  const wineTask = captured[0];
  assert.equal(wineTask.isRunning(), false, "SETUP: the captured Wine task has not already been submitted");
  assert.equal(wineTask.key, core.Task.DEFAULT_KEY);
  assert.equal(pending.size, 0, "SETUP: legacy Wine cases left no pending players");
  assert.equal(MAX_STACK_AMOUNT, 2147483647);
  assert.equal(core.GameConstants.EXPERIENCE_MULTIPLIER, 1, "SETUP: literal base-XP checks need the ordinary world rate");

  const execute = wineTask.execute, descriptor = Object.getOwnPropertyDescriptor(wineTask, "execute");
  let passes = 0;
  t.after(() => {
    wineTask.stop();
    if (descriptor) Object.defineProperty(wineTask, "execute", descriptor);
    else delete wineTask.execute;
    core.TaskManager.process(); // retire stopped tasks after the material observations
  });
  wineTask.execute = function (...args) {
    passes++;
    return Reflect.apply(execute, this, args);
  };
  core.TaskManager.submit(wineTask); // the actual captured task, activated exactly once
  function turn(p) {
    p.resetUpdating();
    core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
    const before = passes;
    core.TaskManager.process();
    assert.equal(passes, before + 1, "SETUP: exactly one Wine-task execution per global pass");
  }

  const grapes = obj("grapes"), water = obj("jug_water");
  const unfermented = obj("jug_unfermented_wine"), wine = obj("jug_wine"), bad = obj("jug_bad_wine");
  assert.equal(new Set([grapes, water, unfermented, wine, bad]).size, 5);
  let index = 3000;
  for (const full of [false, true]) {
    await t.test(full
      ? "a newly banked pending jug conserves its unit and credited XP beside a saturated wine stack"
      : "a newly banked pending jug matures normally when one output-stack unit fits", t => {
      const p = new Player(new PlayerSession({ kind: "test", isOpen: () => true, send: () => true }))
        .setUsername("winebank" + index).setIndex(index++);
      p.setRegistered(true);
      p.setLocation(new core.Location(3221, 3218, 0));
      p.setNeedsPlacement(false);
      t.after(() => {
        p.getPacketSender().sendInterfaceRemoval();
        p.setRegistered(false);
        core.TaskManager.cancelTasks(p.getIndex());
        pending.delete(p);
      });
      const skills = p.getSkillManager();
      skills.setCurrentLevel(core.Skill.COOKING, 68, false).setMaxLevels(core.Skill.COOKING, 68, false)
        .setExperience(core.Skill.COOKING, SkillManager.getExperienceForLevel(68));
      const startXp = skills.getExperience(core.Skill.COOKING);
      const inventory = p.getInventory(), bank = p.getBank(0);
      const initialWine = MAX_STACK_AMOUNT - (full ? 0 : 1);
      bank.add(new core.Item(wine, initialWine), false);
      inventory.adds(grapes, 1).adds(water, 1);
      const tabs = p.getBanks().filter((tab, i) => tab && i !== Bank.BANK_SEARCH_TAB_INDEX);
      const total = id => inventory.getAmount(id) + tabs.reduce((sum, tab) => sum + tab.getAmount(id), 0);
      const state = () => ({
        grapes: total(grapes), water: total(water), pending: total(unfermented),
        wine: total(wine), delivered: total(wine) - initialWine, bad: total(bad),
        xp: skills.getExperience(core.Skill.COOKING) - startXp,
        timer: pending.get(p) ?? null, bankOpen: Bank.isOpen(p), passes,
      });
      const diagnostic = label => label + ": " + JSON.stringify(state());
      assert.equal(bank.getAmount(wine), initialWine, "SETUP: one legal plain output stack");
      assert.equal(bank.getAddableAmount(new core.Item(wine, 1)), full ? 0 : 1);
      assert.ok(Bank.freeSlots(p) > 1, "SETUP: this is a stack-amount limit, not a full-slot bank");
      assert.equal(total(unfermented), 0);
      assert.equal(total(bad), 0);

      UseItemPacketListener.itemOnItem(p, inventory.getSlotForItemId(grapes), inventory.getSlotForItemId(water));
      assert.ok(p.getCreationMenu() == null, "SETUP: one jug uses the native automatic recipe without a menu");
      turn(p);
      assert.deepEqual([total(grapes), total(water), total(unfermented), state().xp], [1, 1, 0, 0]);
      turn(p);
      assert.deepEqual([total(grapes), total(water), total(unfermented), state().xp], [0, 0, 1, 0],
        diagnostic("SETUP: actual ingredient debit produced one pending jug and no XP"));
      assert.equal(pending.get(p), 20, "SETUP: the real made callback armed the full twenty-pass timer");
      assert.equal(skills.getCurrentLevel(core.Skill.COOKING), 68);

      bank.open();
      assert.equal(Bank.isOpen(p), true, "SETUP: native bank admission");
      Bank.deposits(p, unfermented, inventory.getSlotForItemId(unfermented), 1);
      assert.equal(inventory.getAmount(unfermented), 0, "SETUP: the actual pending jug left inventory");
      assert.equal(tabs.reduce((sum, tab) => sum + tab.getAmount(unfermented), 0), 1);
      assert.equal(Bank.handleWidgetAction(p, {
        groupId: Bank.MAIN_INTERFACE_ID, childId: Bank.FRAME_CHILD, buttonNum: 1, option: "Close",
      }), true);
      assert.equal(Bank.isOpen(p), false, "SETUP: close through the real native bank interface path");
      assert.equal(pending.get(p), 20, "SETUP: no timer pass was invented during banking");
      for (let n = 0; n < 19; n++) turn(p);
      assert.deepEqual([total(unfermented), total(wine), total(bad), state().xp], [1, initialWine, 0, 0],
        diagnostic("SETUP: no fermentation or XP before the deadline"));
      assert.equal(pending.get(p), 1);
      turn(p);
      const observed = state();
      if (!full) assert.equal(observed.delivered, 1, diagnostic("the fitting-output positive control must actually mature"));
      // Count the existing Wine consumer's inventory/bank contents. A pending
      // or actually credited jug conserves the unit; no repair is selected here.
      assert.deepEqual({
        units: observed.pending + observed.delivered + observed.bad,
        bad: observed.bad, xp: observed.xp,
      }, { units: 1, bad: 0, xp: observed.delivered * 200 },
      diagnostic("pending-wine conservation and XP only for actual credited wine"));
    });
  }
});

test('native cooking on a live fire', async suite => {
  const path = require('node:path');
  const previousBots = process.env.DISABLE_PLAYER_BOTS;
  process.env.DISABLE_PLAYER_BOTS = '1';
  let started = false;
  suite.after(() => {
    if (started) PluginManager.emitServerShutdown({});
    if (previousBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = previousBots;
  });
  assert.equal(core.WorldDefinition.isMembersWorld(), true, 'SETUP: real members world before plugin loading');
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3226, 3218);
  started = true;
  PluginManager.emitServerStartup({});
  await suite.test('cooked chicken and cooked meat can be deliberately burned on a live fire', async t => {
    const { Player } = require('../dist/game/entity/impl/player/Player');
    const { PlayerSession } = require('../dist/net/PlayerSession');
    const { ClientConnection } = require('../dist/net/NetworkBuilder');
    const { SkillManager } = require('../dist/game/content/skill/SkillManager');
    const Firemaking = require('../plugins/skills/Firemaking.plugin');
    const I = core.ItemIdentifiers, fireId = core.ObjectIdentifiers.FIRE_23;
    assert.equal(fireId, 26185);
    assert.equal(core.WorldDefinition.isMembersWorld(), true);
    const cookTask = submittedCookingTasks.find(task => Number.isInteger(task.cycle));
    assert.ok(cookTask && cookTask.isStopped(), 'the existing native cooking runner is stopped after its earlier test');
    assert.equal(Cooking._test.activeSessions.size, 0, 'earlier cooking sessions are retired');
    core.TaskManager.submit(cookTask);
    t.after(() => { cookTask.stop(); core.TaskManager.process(); });
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel));
    p.setIndex(3190); p.setUsername('cookfire'); p.setRegistered(true);
    p.setLocation(new core.Location(3226, 3218, 0)); p.needsPlacement = false;
    const c = new ClientConnection(channel); c.player = p;
    const anchor = p.getLocation().clone(), inventory = p.getInventory(), skills = p.getSkillManager();
    for (const skill of [core.Skill.COOKING, core.Skill.FIREMAKING]) {
      skills.setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false)
        .setExperience(skill, SkillManager.getExperienceForLevel(99));
      assert.equal(skills.getCurrentLevel(skill), 99);
    }
    const fires = () => core.ObjectManager.objectsAt(anchor).filter(o =>
      o.getId() === fireId && o.getPrivateArea() === p.getPrivateArea());
    const ownedGround = () => core.World.getItems().filter(g => !g.isPendingRemoval()
      && g.getOwner() === p.getUsername() && g.getPrivateArea() === p.getPrivateArea());
    t.after(() => {
      PluginManager.emitPlayerDisconnect({ player: p, username: p.getUsername() });
      PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() });
      p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); core.TaskManager.cancelTasks(p);
      for (const g of ownedGround()) core.ItemOnGroundManager.deregister(g);
      for (const fire of fires()) core.ObjectManager.deregister(fire, true);
    });
    const actions = [], emitItemOnObject = PluginManager.emitItemOnObject;
    t.mock.method(PluginManager, 'emitItemOnObject', event => {
      const result = emitItemOnObject.call(PluginManager, event);
      if (event.player === p) actions.push({ itemId: event.itemId, item: event.item, object: event.object,
        slot: event.itemSlot, handled: event.handled, result });
      return result;
    });
    let turns = 0;
    const turn = () => {
      assert.ok(++turns <= 75, 'bounded native phase budget');
      p.resetUpdating(); core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process(); c.processTurnPackets();
      const q = p.getMovementQueue(); q.beginCycle(); q.processEntityPursuit();
      if (q.hasPendingWork()) q.process();
      core.TaskManager.processWalkTo(p.getIndex());
    };
    for (const id of [I.LOGS, I.TINDERBOX]) inventory.add(new core.Item(id, 1), false);
    assert.equal(fires().length, 0);
    await c.dispatch([{ type: 'inventory_use_on', itemId: I.TINDERBOX, slot: inventory.getSlotForItemId(I.TINDERBOX),
      target: { kind: 'inventory', id: I.LOGS, slot: inventory.getSlotForItemId(I.LOGS) } }]);
    turn();
    assert.equal(Firemaking.isFiremakingActive(p), true, 'real tinderbox/log use starts lighting');
    assert.equal(inventory.getAmount(I.LOGS), 0);
    assert.equal(ownedGround().filter(g => g.getItem().getId() === I.LOGS).length, 1);
    for (let n = 0; n < 8; n++) turn();
    assert.equal(Firemaking.isFiremakingActive(p), false);
    assert.equal(fires().length, 1, 'lighting produced a registered fire');
    const fire = fires()[0];
    assert.equal(core.MapObjects.get(fireId, anchor, p.getPrivateArea()), fire);
    assert.equal(fire.getDefinition().getName(), 'Fire');
    assert.equal(p.getLocation().equals(anchor), false, 'real lighting stepped away');
    turn(); turn();
    assert.equal(p.getMovementQueue().size(), 0);
    assert.equal(p.getMovementQueue().isMovings(), false);
    assert.equal(fire.isWithinInteractionDistance(p.getLocation()), true);
    const useFire = async id => {
      const slot = inventory.getSlotForItemId(id);
      assert.ok(slot >= 0 && inventory.getItems()[slot].getId() === id, 'owned input slot is current');
      const selected = inventory.getItems()[slot], before = actions.length;
      assert.equal(selected.getAmount(), 1);
      assert.equal(selected.isPresetItem(), false);
      assert.equal(core.MapObjects.get(fireId, anchor, p.getPrivateArea()), fire, 'same live fire remains');
      await c.dispatch([{ type: 'item_on_object', widgetId: core.Inventory.INTERFACE_ID,
        objectId: fireId, itemId: id, slot, x: anchor.getX(), y: anchor.getY() }]);
      for (let n = 0; n < 8 && actions.length === before; n++) turn();
      assert.deepEqual(actions.slice(before), [{ itemId: id, item: selected, object: fire, slot, handled: true, result: true }],
        'decoded use reaches the registered consumer with the selected item and live fire');
    };
    const awaitOutput = id => { for (let n = 0; n < 8 && inventory.getAmount(id) === 0; n++) turn(); };
    inventory.add(new core.Item(I.RAW_BEEF, 1), false);
    await useFire(I.RAW_BEEF); assert.equal(Cooking.isCookingActive(p), true, 'raw beef admits cooking');
    awaitOutput(I.COOKED_MEAT);
    assert.equal(inventory.getAmount(I.RAW_BEEF), 0);
    assert.equal(inventory.getAmount(I.COOKED_MEAT), 1, 'native raw beef produced cooked meat');
    turn();
    const meatXp = skills.getExperience(core.Skill.COOKING);
    await useFire(I.COOKED_MEAT); assert.equal(Cooking.isCookingActive(p), true, 'cooked meat admits reburning');
    awaitOutput(I.BURNT_MEAT);
    assert.equal(inventory.getAmount(I.COOKED_MEAT), 0);
    assert.equal(inventory.getAmount(I.BURNT_MEAT), 1, 'same fire burns cooked meat');
    assert.equal(skills.getExperience(core.Skill.COOKING), meatXp, 'existing deliberate-meat path awards no XP');
    turn();
    inventory.add(new core.Item(I.RAW_CHICKEN, 1), false);
    await useFire(I.RAW_CHICKEN); assert.equal(Cooking.isCookingActive(p), true, 'raw chicken admits cooking');
    awaitOutput(I.COOKED_CHICKEN);
    assert.equal(inventory.getAmount(I.RAW_CHICKEN), 0);
    assert.equal(inventory.getAmount(I.COOKED_CHICKEN), 1, 'native raw chicken produced cooked chicken');
    assert.equal(inventory.getAmount(I.BURNT_CHICKEN), 0);
    turn();
    const chickenXp = skills.getExperience(core.Skill.COOKING);
    const sender = p.getPacketSender(), sendTypedMessage = sender.sendTypedMessage;
    const chickenMessages = [];
    t.mock.method(sender, 'sendTypedMessage', function (type, text, ...rest) {
      if (type === core.ChatType.SPAM) chickenMessages.push(text);
      return sendTypedMessage.call(this, type, text, ...rest);
    });
    await useFire(I.COOKED_CHICKEN);
    awaitOutput(I.BURNT_CHICKEN);
    assert.deepEqual([inventory.getAmount(I.COOKED_CHICKEN), inventory.getAmount(I.BURNT_CHICKEN)], [0, 1],
      'cooked chicken used on a fire becomes burnt chicken');
    assert.equal(skills.getExperience(core.Skill.COOKING), chickenXp, 'deliberately burnt chicken awards no Cooking XP');
    assert.equal(chickenMessages.filter(text => text === 'You deliberately burn the nicely cooked chicken.').length, 1,
      'the chicken burn message is sent on the spam channel');
  });
  await suite.test('ordinary seaweed used on a live fire produces soda ash', async t => {
    const { Player } = require('../dist/game/entity/impl/player/Player');
    const { PlayerSession } = require('../dist/net/PlayerSession');
    const { ClientConnection } = require('../dist/net/NetworkBuilder');
    const { SkillManager } = require('../dist/game/content/skill/SkillManager');
    const Firemaking = require('../plugins/skills/Firemaking.plugin');
    const I = core.ItemIdentifiers, fireId = core.ObjectIdentifiers.FIRE_23;
    assert.equal(fireId, 26185);
    assert.equal(core.WorldDefinition.isMembersWorld(), true);
    const cookTask = submittedCookingTasks.find(task => Number.isInteger(task.cycle));
    assert.ok(cookTask && cookTask.isStopped(), 'the existing native cooking runner is stopped after its earlier test');
    assert.equal(Cooking._test.activeSessions.size, 0, 'earlier cooking sessions are retired');
    core.TaskManager.submit(cookTask);
    t.after(() => { cookTask.stop(); core.TaskManager.process(); });
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel));
    p.setIndex(3191); p.setUsername('seaweed'); p.setRegistered(true);
    p.setLocation(new core.Location(3226, 3218, 0)); p.needsPlacement = false;
    const c = new ClientConnection(channel); c.player = p;
    const anchor = p.getLocation().clone(), inventory = p.getInventory(), skills = p.getSkillManager();
    for (const skill of [core.Skill.COOKING, core.Skill.FIREMAKING]) {
      skills.setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false)
        .setExperience(skill, SkillManager.getExperienceForLevel(99));
      assert.equal(skills.getCurrentLevel(skill), 99);
    }
    const fires = () => core.ObjectManager.objectsAt(anchor).filter(o =>
      o.getId() === fireId && o.getPrivateArea() === p.getPrivateArea());
    const ownedGround = () => core.World.getItems().filter(g => !g.isPendingRemoval()
      && g.getOwner() === p.getUsername() && g.getPrivateArea() === p.getPrivateArea());
    t.after(() => {
      PluginManager.emitPlayerDisconnect({ player: p, username: p.getUsername() });
      PluginManager.emitPlayerLogout({ player: p, username: p.getUsername() });
      p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); core.TaskManager.cancelTasks(p);
      for (const g of ownedGround()) core.ItemOnGroundManager.deregister(g);
      for (const fire of fires()) core.ObjectManager.deregister(fire, true);
    });
    const actions = [], emitItemOnObject = PluginManager.emitItemOnObject;
    t.mock.method(PluginManager, 'emitItemOnObject', event => {
      const result = emitItemOnObject.call(PluginManager, event);
      if (event.player === p) actions.push({ itemId: event.itemId, item: event.item, object: event.object,
        slot: event.itemSlot, handled: event.handled, result });
      return result;
    });
    let turns = 0;
    const turn = () => {
      assert.ok(++turns <= 75, 'bounded native phase budget');
      p.resetUpdating(); core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process(); c.processTurnPackets();
      const q = p.getMovementQueue(); q.beginCycle(); q.processEntityPursuit();
      if (q.hasPendingWork()) q.process();
      core.TaskManager.processWalkTo(p.getIndex());
    };
    for (const id of [I.LOGS, I.TINDERBOX]) inventory.add(new core.Item(id, 1), false);
    assert.equal(fires().length, 0);
    await c.dispatch([{ type: 'inventory_use_on', itemId: I.TINDERBOX, slot: inventory.getSlotForItemId(I.TINDERBOX),
      target: { kind: 'inventory', id: I.LOGS, slot: inventory.getSlotForItemId(I.LOGS) } }]);
    turn();
    assert.equal(Firemaking.isFiremakingActive(p), true, 'real tinderbox/log use starts lighting');
    assert.equal(inventory.getAmount(I.LOGS), 0);
    assert.equal(ownedGround().filter(g => g.getItem().getId() === I.LOGS).length, 1);
    for (let n = 0; n < 8; n++) turn();
    assert.equal(Firemaking.isFiremakingActive(p), false);
    assert.equal(fires().length, 1, 'lighting produced a registered fire');
    const fire = fires()[0];
    assert.equal(core.MapObjects.get(fireId, anchor, p.getPrivateArea()), fire);
    assert.equal(fire.getDefinition().getName(), 'Fire');
    assert.equal(p.getLocation().equals(anchor), false, 'real lighting stepped away');
    turn(); turn();
    assert.equal(p.getMovementQueue().size(), 0);
    assert.equal(p.getMovementQueue().isMovings(), false);
    assert.equal(fire.isWithinInteractionDistance(p.getLocation()), true);
    const useFire = async id => {
      const slot = inventory.getSlotForItemId(id);
      assert.ok(slot >= 0 && inventory.getItems()[slot].getId() === id, 'owned input slot is current');
      const selected = inventory.getItems()[slot], before = actions.length;
      assert.equal(selected.getAmount(), 1);
      assert.equal(selected.isPresetItem(), false);
      assert.equal(core.MapObjects.get(fireId, anchor, p.getPrivateArea()), fire, 'same live fire remains');
      await c.dispatch([{ type: 'item_on_object', widgetId: core.Inventory.INTERFACE_ID,
        objectId: fireId, itemId: id, slot, x: anchor.getX(), y: anchor.getY() }]);
      for (let n = 0; n < 8 && actions.length === before; n++) turn();
      assert.deepEqual(actions.slice(before), [{ itemId: id, item: selected, object: fire, slot, handled: true, result: true }],
        'decoded use reaches the registered consumer with the selected item and live fire');
    };
    const awaitOutput = id => { for (let n = 0; n < 8 && inventory.getAmount(id) === 0; n++) turn(); };
    inventory.add(new core.Item(I.RAW_BEEF, 1), false);
    await useFire(I.RAW_BEEF); assert.equal(Cooking.isCookingActive(p), true, 'raw beef admits cooking');
    awaitOutput(I.COOKED_MEAT);
    assert.equal(inventory.getAmount(I.RAW_BEEF), 0);
    assert.equal(inventory.getAmount(I.COOKED_MEAT), 1, 'native raw beef produced cooked meat on this fire');
    turn();
    assert.equal(I.SEAWEED, 401);
    assert.equal(I.SODA_ASH, 1781);
    for (const [id, name] of [[I.SEAWEED, 'Seaweed'], [I.SODA_ASH, 'Soda ash']]) {
      const definition = new core.Item(id, 1).getDefinition();
      assert.equal(definition.getName(), name, 'the active cache resolves the ordinary item');
      assert.equal(definition.isNoted(), false);
      assert.equal(definition.isStackable(), false);
    }
    inventory.add(new core.Item(I.SEAWEED, 1), false);
    assert.equal(inventory.getAmount(I.SEAWEED), 1);
    assert.equal(inventory.getAmount(I.SODA_ASH), 0);
    assert.ok(inventory.getAddableAmount(new core.Item(I.SODA_ASH, 1)) >= 1, 'soda ash has inventory room');
    const seaweedXp = skills.getExperience(core.Skill.COOKING);
    await useFire(I.SEAWEED);
    awaitOutput(I.SODA_ASH);
    assert.deepEqual([inventory.getAmount(I.SEAWEED), inventory.getAmount(I.SODA_ASH)], [0, 1],
      'ordinary seaweed used on a fire becomes soda ash');
    assert.equal(skills.getExperience(core.Skill.COOKING), seaweedXp, 'producing soda ash awards no Cooking XP');
  });
  // The members-world control confirms the same range recipe remains available.
await suite.test('a members-world range cooks raw mackerel', async t => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  const PM = PluginManager;
  const world = core.WorldDefinition;
  const Cooking = require('../plugins/skills/Cooking.plugin');
  assert.equal(world.isMembersWorld(), true, 'SETUP: separately configured members world');
  const runner = submittedCookingTasks.find(task => Number.isInteger(task.cycle));
  assert.ok(runner && runner.isStopped(), 'SETUP: previous native cooking runner is retired');
  assert.equal(Cooking._test.activeSessions.size, 0, 'SETUP: no previous cooking actors');
  core.TaskManager.submit(runner);
  t.after(() => { runner.stop(); core.TaskManager.process(); });
  assert.equal(core.GameConstants.EXPERIENCE_MULTIPLIER, 1, 'SETUP: ordinary XP rate');
  const ids = ['raw_mackerel', 'mackerel', 'burntfish3', 'raw_shrimp', 'shrimp', 'burnt_shrimp']
    .map(name => core.CacheDefinitions.getObjId(name));
  assert.deepEqual(ids, [353, 355, 357, 317, 315, 7954], 'SETUP: active item identities');
  for (const [id, members] of [[353, true], [355, true], [357, false], [317, false], [315, false]]) {
    assert.equal(core.CacheDefinitions.getItem(id).isMembers, members, 'SETUP: active membership');
    assert.equal(core.ItemDefinition.forId(id).isNoted(), false, 'SETUP: ordinary item');
    assert.equal(core.ItemDefinition.forId(id).isStackable(), false, 'SETUP: single item');
  }
  for (const id of [353, 317]) assert.equal(core.CacheDefinitions.getItem(id).isTradable, true);

  // The configured free-land rectangle contains Al Kharid. Its map, not a manufactured loc,
  // must supply a non-quest public range whose first option is Cook.
  const [minX, maxX, minY, maxY] = [3264, 3327, 3136, 3199];
  assert.equal(world.isMembersArea(minX, minY), false, 'SETUP: configured free land');
  core.RegionManager.loadMapFiles(minX, minY);
  assert.equal(core.RegionManager.getRegion(minX, minY)?.isLoaded(), true, 'SETUP: real map region loaded');
  const candidates = [...core.MapObjects.mapObjects.values()].flat().filter(object => {
    const loc = object.getLocation(), def = object.getDefinition();
    return object.getPrivateArea() == null && loc.getZ() === 0 && loc.getX() >= minX && loc.getX() <= maxX
      && loc.getY() >= minY && loc.getY() <= maxY && object.getId() !== core.ObjectIdentifiers.COOKING_RANGE
      && def?.getName() === 'Range' && def.getInteractions()?.[0]?.toLowerCase() === 'cook'
      && !world.isMembersArea(loc.getX(), loc.getY());
  }).sort((a, b) => a.getLocation().getX() - b.getLocation().getX()
    || a.getLocation().getY() - b.getLocation().getY() || a.getId() - b.getId());
  const range = candidates[0];
  assert.ok(range, 'SETUP: actual indexed non-quest free-land Range with Cook');
  const loc = range.getLocation(), x = loc.getX(), y = loc.getY(), objectId = range.getId();
  const start = [[-4, 0], [4, 0], [0, -4], [0, 4], [-3, 0], [3, 0], [0, -3], [0, 3]]
    .map(([dx, dy]) => new core.Location(x + dx, y + dy, 0))
    .find(tile => !world.isMembersArea(tile.getX(), tile.getY()) && !core.RegionManager.blocked(tile, null)
      && !range.isWithinInteractionDistance(tile));
  assert.ok(start, 'SETUP: unblocked free-land approach tile outside range');

  async function cook(child, name, index, raw, cooked, burnt, expectedXp, freeControlTurns = 0) {
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
      send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel));
    p.setIndex(index); p.setUsername(name); p.setRegistered(true); p.setLocation(start.clone()); p.needsPlacement = false;
    const c = new ClientConnection(channel), inv = p.getInventory(), skills = p.getSkillManager(); c.player = p;
    PM.emitPlayerLogin({ player: p, username: p.getUsername() });
    p.closeInterruptibleInterfaces();
    child.after(() => {
      p.closeInterruptibleInterfaces();
      PM.emitPlayerDisconnect({ player: p, username: p.getUsername() });
      PM.emitPlayerLogout({ player: p, username: p.getUsername() });
      p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); core.TaskManager.cancelTasks(p);
    });
    assert.ok(p.isRegistered() && p.getHitpoints() > 0 && !p.busy(), 'SETUP: living idle actor');
    assert.equal(core.RegionManager.blocked(start, p.getPrivateArea()), false);
    assert.equal(core.MapObjects.getPrivateArea(p, objectId, loc), range, 'SETUP: actual indexed actor-visible range');
    assert.equal(core.MapObjects.stillStands(p, objectId, loc, range), true, 'SETUP: actual range remains');
    const xp = core.SkillManager.getExperienceForLevel(99), skill = core.Skill.COOKING;
    skills.setExperience(skill, xp).setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
    assert.deepEqual([skills.getExperience(skill), skills.getMaxLevel(skill), skills.getCurrentLevel(skill)], [xp, 99, 99]);
    assert.deepEqual([inv.getAmount(raw), inv.getAmount(cooked), inv.getAmount(burnt)], [0, 0, 0]);
    inv.add(new core.Item(raw, 1), false);
    assert.equal(inv.getItems()[inv.getSlotForItemId(raw)].getMeta(), null, 'SETUP: plain owned input');
    assert.deepEqual(inv.getItems().filter(item => Cooking.COOKABLE_BY_RAW.has(item.getId())).map(item => item.getId()),
      [raw], 'SETUP: exactly one cookable item');
    assert.ok(inv.getAddableAmount(new core.Item(cooked, 1)) >= 1, 'SETUP: output room');
    assert.equal(Cooking.isCookingActive(p), false);
    const calls = [], produced = [], objectDispatch = PM.emitObjectInteraction.bind(PM), custom = PM.emitCustomEvent.bind(PM);
    child.mock.method(PM, 'emitObjectInteraction', event => {
      const result = objectDispatch(event);
      if (event.player === p) calls.push({ object: event.object, option: event.option, result });
      return result;
    });
    child.mock.method(PM, 'emitCustomEvent', (name, event) => {
      if (name === 'skills:produced' && event?.player === p && event.skill === skill) produced.push(event);
      return custom(name, event);
    });
    // OBJECT_OPTION_1: shortAdd x, shortLE y, byteNeg modifier, shortAddLE id.
    const frame = Buffer.from([96, (x + 128) & 255, x >> 8, y & 255, y >> 8, 0, objectId >> 8, (objectId + 128) & 255]);
    const decoded = decodeClientPackets(frame);
    assert.deepEqual(decoded, [{ type: 'object_option', id: objectId, x, y, clickType: 1 }], 'SETUP: decoded Cook click');
    let turns = 0;
    const turn = () => {
      assert.ok(++turns <= 64, 'SETUP: bounded real task and movement phases');
      p.resetUpdating(); core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process(); c.processTurnPackets();
      const movement = p.getMovementQueue(); movement.beginCycle(); movement.processEntityPursuit();
      if (movement.hasPendingWork()) movement.process();
      core.TaskManager.processWalkTo(p.getIndex());
    };
    await c.dispatch(decoded, true);
    for (let n = 0; n < 30 && calls.length === 0; n++) turn();
    assert.equal(calls.length, 1, 'SETUP: actual object dispatch reached');
    assert.equal(calls[0].object, range, 'SETUP: same indexed range');
    assert.equal(String(calls[0].option).toLowerCase(), 'cook');
    assert.equal(calls[0].result, true, 'SETUP: registered Cook option handled');
    assert.equal(p.getLocation().equals(start), false, 'SETUP: actual approach moved');
    assert.equal(range.isWithinInteractionDistance(p.getLocation()), true);
    assert.equal(p.getMovementQueue().size(), 0, 'SETUP: native approach settled');
    const admissionTurn = turns;
    const admitted = Cooking.isCookingActive(p);
    const session = Cooking._test.activeSessions.get(p);
    const snapshot = { raw: inv.getAmount(raw), cooked: inv.getAmount(cooked), burnt: inv.getAmount(burnt),
      xp: skills.getExperience(skill), events: produced.length, admitted,
      range: [objectId, x, y, loc.getZ(), range.getType(), range.getFace()],
      start: [start.getX(), start.getY(), start.getZ()], turn: turns };
    assert.deepEqual([snapshot.raw, snapshot.cooked, snapshot.burnt, snapshot.xp, snapshot.events],
      expectedXp > 0 ? [0, 1, 0, xp + expectedXp, 1] : [1, 0, 0, xp, 0],
      `single-item Cook result ${JSON.stringify(snapshot)}`);
    if (session) {
      assert.equal(session.cookable.raw, raw, 'SETUP: admitted session uses the selected raw food');
      assert.equal(session.objectId, objectId, 'SETUP: admitted session uses the resolved range');
    }
    if (expectedXp > 0) {
      assert.equal(Cooking.isCookingActive(p), false, 'single-item range Cook already completed');
      for (let n = 0; n < 20 && inv.getAmount(cooked) === 0; n++) turn();
      assert.deepEqual([inv.getAmount(raw), inv.getAmount(cooked), inv.getAmount(burnt)], [0, 1, 0]);
      assert.equal(skills.getExperience(skill) - xp, expectedXp);
      assert.deepEqual(produced.map(event => [event.itemId, event.amount, event.xp, event.kind]),
        [[cooked, 1, expectedXp, 'cook']], 'SETUP: native produced-event payload');
      return turns - admissionTurn;
    }
    for (let n = 0; n < Math.max(8, freeControlTurns + 2); n++) turn();
    assert.deepEqual([inv.getAmount(raw), inv.getAmount(cooked)], [1, 0],
      `members food stays raw on a free world (cooking admission: ${admitted})`);
    assert.equal(inv.getAmount(burnt), 0);
    assert.equal(skills.getExperience(skill), xp);
    assert.deepEqual(produced, []);
  }

  await cook(t, 'memrange', 3172, 353, 355, 357, 60);
});

});
