// Run after `yarn build`: node --test tests/herblore.test.cjs
const assert = require("node:assert/strict");
const path = require("path");
const { test, before, beforeEach } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const DATA = require("../plugins/skills/data/herblore.json");
const Herblore = require("../plugins/skills/Herblore.plugin");
const Zahur = require("../plugins/npcs/Zahur.plugin");
const Potions = require("../plugins/items/Potions.plugin");
const AmuletOfChemistry = require("../plugins/items/AmuletOfChemistry.plugin");

let core;
const hooks = { firstAction: [], itemOnItem: [], itemActions: new Map(), customEvents: new Map() };
const world = { quests: new Map(), cape: false, diaries: new Set(), unlocks: new Map(), pouch: new Map() };

const api = new Proxy({
  onItemFirstAction(handler) { hooks.firstAction.push(handler); },
  onItemOnItem(handler) { hooks.itemOnItem.push(handler); },
  onItemAction(name, actions) { hooks.itemActions.set(name, actions); },
  onCustomEvent(name, handler) { hooks.customEvents.set(name, [...(hooks.customEvents.get(name) ?? []), handler]); },
  sendMultiChatboxPrompt(who, title, ...pairs) { who.sent.prompt = { title, pick: (label) => pairs[pairs.indexOf(label) + 1](who) }; return true; },
  emitCustomEvent(name, request) {
    for (const handler of hooks.customEvents.get(name) ?? []) handler(request);
    if (name === "quest:is-complete") request.complete = world.quests.get(request.key) ?? true;
    if (name === "quest:is-started") request.started = world.quests.get(`${request.key}:started`) ?? true;
    if (name === "skillcape:has-perk") request.result = world.cape;
    if (name === "diary:is-complete") request.complete = world.diaries.has(`${request.diary}:${request.tier}`);
    if (name === "herblore:unlocked" && world.unlocks.has(request.unlock)) request.allowed = world.unlocks.get(request.unlock);
    if (name === "reagent-pouch:supply") request.amount = world.pouch.get(request.id) ?? 0;
    if (name === "reagent-pouch:take") {
      const held = world.pouch.get(request.id) ?? 0;
      const taken = Math.min(held, Math.max(0, request.count | 0));
      world.pouch.set(request.id, held - taken);
      request.taken = taken;
    }
  },
}, { get: (target, key) => (key === "core" ? core : key in target ? target[key] : () => {}) });

before(async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  Herblore.register(api);
  require("../plugins/minigames/impetuousimpulses/Supplies.ImpetuousImpulses")(api);
  Zahur.register(api);
  Potions.register(api);
  AmuletOfChemistry.register(api);
  AmuletOfChemistry._test.initialize(api);
});

beforeEach(() => {
  world.quests.clear();
  world.cape = false;
  world.diaries.clear();
  world.unlocks.clear();
  world.pouch.clear();
});

const obj = (name) => core.CacheDefinitions.getObjId(name);

function inventory(contents) {
  const slots = Array(28).fill(null);
  contents.forEach(([name, amount = 1], index) => { slots[index] = new core.Item(obj(name), amount); });
  const self = {
    getFreeSlots: () => slots.filter((item) => !item).length,
    getAddableAmount(item) {
      const held = self.getAmount(item.getId());
      return held > 0 && core.ItemDefinition.forId(item.getId()).isStackable()
        ? Math.min(item.getAmount(), 2 ** 31 - 1 - held)
        : self.getFreeSlots() > 0 ? Math.min(item.getAmount(), 2 ** 31 - 1) : 0;
    },
    full() { return self; },
    getItems: () => slots.map((item) => item ?? new core.Item(-1, 0)),
    getCopiedItems: () => self.getItems().map((item) => item.clone()),
    contains: (id) => slots.some(item => item?.getId() === id),
    getAmount: (id) => slots.filter((item) => item?.getId() === id).reduce((sum, item) => sum + item.getAmount(), 0),
    setItem(slot, item) { slots[slot] = item; return self; },
    refreshItems() { return self; },
    addItem(item) {
      const stack = core.ItemDefinition.forId(item.getId()).isStackable();
      const existing = stack && slots.find((slot) => slot?.getId() === item.getId());
      // Trim like ItemContainer.add: a stack caps at 2^31-1 and a non-stackable item takes one slot.
      if (existing) existing.setAmount(Math.min(2 ** 31 - 1, existing.getAmount() + item.getAmount()));
      else if (stack && slots.includes(null)) slots[slots.indexOf(null)] = new core.Item(item.getId(), Math.min(item.getAmount(), 2 ** 31 - 1));
      else for (let n = 0; n < item.getAmount() && slots.includes(null); n++) slots[slots.indexOf(null)] = new core.Item(item.getId(), 1);
      return self;
    },
    deleteAtSlot(slot, amount = 1) {
      const item = slots[slot];
      if (item) { if (item.getAmount() <= amount) slots[slot] = null; else item.setAmount(item.getAmount() - amount); }
      return self;
    },
    deleteNumber(id, amount) {
      for (let slot = 0; slot < slots.length && amount > 0; slot++) {
        const item = slots[slot];
        if (item?.getId() !== id) continue;
        const taken = Math.min(amount, item.getAmount());
        amount -= taken;
        if (item.getAmount() === taken) slots[slot] = null; else item.setAmount(item.getAmount() - taken);
      }
      return self;
    },
    deleteAtSlot(slot, amount = 1) {
      const item = slots[slot];
      if (!item) return self;
      if (item.getAmount() <= amount) slots[slot] = null; else item.setAmount(item.getAmount() - amount);
      return self;
    },
    adds(id, amount) { return self.addItem(new core.Item(id, amount)); },
    count: (name) => self.getAmount(obj(name)),
  };
  return self;
}

function player(contents, level = 99, { amulet = null, attributes = {}, baseLevel = level } = {}) {
  const sent = { messages: [], spam: [], sounds: [], animations: [], xp: 0 };
  const worn = new Map(amulet ? [[core.Equipment.AMULET_SLOT, new core.Item(obj(amulet), 1)]] : []);
  const attrs = new Map(Object.entries(attributes));
  const inv = inventory(contents);
  const sender = new Proxy({
    sendCreationMenu(menu) { sent.menu = menu; return sender; },
    sendTypedMessage(type, text) { sent.spam.push(text); return sender; },
    sendSound(id) { sent.sounds.push(id); return sender; },
    sendEnterAmountPrompt(title) { sent.amountPrompt = title; return sender; },
  }, { get: (target, key) => key in target ? target[key] : () => sender });
  return {
    sent, inv,
    setEnteredAmountAction(action) { sent.amountAction = action; },
    getInventory: () => inv,
    getPacketSender: () => sender,
    getSkillManager: () => ({
      getCurrentLevel: () => level,
      getMaxLevel: () => baseLevel,
      addExperiences(skill, xp) { assert.equal(skill, core.Skill.HERBLORE); sent.xp += xp; },
    }),
    sendMessage(text) { sent.messages.push(text); },
    getDialogueManager: () => ({ startDialogues(chain) { sent.dialogue = JSON.stringify(chain, (key, value) => value instanceof Map ? [...value.values()] : value); } }),
    performAnimation(animation) { sent.animations.push(animation.getId()); },
    getIndex: () => 1, isRegistered: () => true, isLeavingWorld() { return this.leaving === true; }, getHitpoints: () => 99,
    getEquipment: () => ({
      get: (slot) => worn.get(slot) ?? null,
      set(slot, item) { if (item.getId() > 0) worn.set(slot, item); else worn.delete(slot); },
      refreshItems() {},
    }),
    getUpdateFlag: () => ({ flag() {} }),
    getAttribute: (key) => attrs.get(key),
    setAttribute(key, value) { attrs.set(key, value); },
    worn,
  };
}

function click(who, name) {
  const itemId = obj(name);
  const slot = who.inv.getItems().findIndex((item) => item.getId() === itemId);
  const event = { player: who, itemId, slot, clickType: 1 };
  return hooks.firstAction.some((handler) => handler(event) !== false);
}

/**
 * Game cycles. A click is handled in the player's turn, after that cycle's tasks have run, so the
 * first cycle after it is the tick the capture calls 1, the second tick 2, and so on.
 */
function ticks(count) {
  for (let i = 0; i < count; i++) core.TaskManager.process();
}

/** Picks an amount in the open skillmulti menu, as the client's resume_pausebutton does. */
function choose(who, amount) {
  const menu = who.sent.menu;
  who.sent.menu = null;
  menu.execute(menu.getItems()[0], amount);
}

function use(who, used, usedWith) {
  const event = { player: who, usedItemId: obj(used), usedWithItemId: obj(usedWith), handled: false };
  for (const handler of hooks.itemOnItem) handler(event);
  return event.handled;
}

test("every herb and recipe names a cache item", () => {
  for (const herb of DATA.herbs) for (const name of [herb.grimy, herb.clean]) assert.ok(Number.isInteger(obj(name)), name);
  for (const recipe of DATA.recipes) {
    for (const name of [recipe.product, ...recipe.ingredients.map(([n]) => n), ...(recipe.returns ?? []).map(([n]) => n)]) {
      assert.ok(Number.isInteger(obj(name)), `${recipe.product}: ${name}`);
    }
  }
});

/** Herblore in table 213's skill column, which numbers skills as the skill guide does. */
const SKILL_GUIDE_HERBLORE = 9;

test("levels agree with the cache's Herblore skill guide (table 213)", () => {
  const { CacheDefinitions } = core;
  const text = CacheDefinitions.getDbColumn(213, "text");
  const skill = CacheDefinitions.getDbColumn(213, "skill");
  const name = (gameval) => CacheDefinitions.getItem(obj(gameval)).name.replace(/ ?\(\d\)$/, "").replace(/ \(unf\)$/, "").toLowerCase();
  const potions = new Map(DATA.recipes.map((recipe) => [name(recipe.product), recipe.level]));
  const herbs = new Map(DATA.herbs.map((herb) => [name(herb.clean), herb.level]));
  let compared = 0;
  for (const row of CacheDefinitions.getDbTableRows(213)) {
    const [skillId, level, subsection] = row.columns.get(skill) ?? [];
    if (Number(skillId) !== SKILL_GUIDE_HERBLORE || ![1, 2].includes(Number(subsection))) continue;
    const label = String(row.columns.get(text)?.[0] ?? "").split("<br>")[0].toLowerCase();
    const ours = (Number(subsection) === 2 ? herbs : potions).get(label);
    if (ours === undefined) continue;
    assert.equal(ours, Number(level), label);
    compared++;
  }
  assert.ok(compared >= 25, `only ${compared} skill guide rows matched`);
});

test("cleaning swaps the herb in its slot with the captured message, a cleaning sound and XP", () => {
  const who = player([["unidentified_ranarr"], ["unidentified_ranarr"]]);
  assert.equal(click(who, "unidentified_ranarr"), true);
  assert.equal(click(who, "unidentified_ranarr"), true, "a second clean in the same tick");
  assert.equal(who.inv.count("ranarr_weed"), 2);
  assert.equal(who.inv.getItems()[0].getId(), obj("ranarr_weed"));
  assert.deepEqual(who.sent.spam, ["You clean the Grimy ranarr weed.", "You clean the Grimy ranarr weed."]);
  assert.ok(who.sent.sounds.every((id) => id >= 3920 && id <= 3923));
  assert.equal(who.sent.xp, 15);
});

test("cleaning below the level names the herb and the level", () => {
  const who = player([["unidentified_torstol"]], 74);
  click(who, "unidentified_torstol");
  assert.deepEqual(who.sent.messages, ["You need level 75 Herblore to clean the Grimy torstol."]);
  assert.equal(who.inv.count("unidentified_torstol"), 1);
});

test("Herblore needs Druidic Ritual", () => {
  world.quests.set("druidic_ritual", false);
  const who = player([["unidentified_guam"], ["guam_leaf"], ["vial_water"]]);
  click(who, "unidentified_guam");
  assert.equal(use(who, "guam_leaf", "vial_water"), true);
  assert.equal(who.inv.count("unidentified_guam"), 1);
  assert.equal(who.inv.count("guamvial"), 0);
  assert.deepEqual(who.sent.messages, Array(2).fill("You must complete the Druidic Ritual quest to unlock the Herblore skill."));
});

test("a herb in a vial of water makes the unfinished potion, with no XP", () => {
  const who = player([["ranarr_weed"], ["vial_water"]]);
  assert.equal(use(who, "vial_water", "ranarr_weed"), true);
  assert.equal(who.inv.count("ranarrvial"), 1);
  assert.equal(who.sent.xp, 0);
  assert.deepEqual(who.sent.spam, ["You put the Ranarr Weed into the vial of water."]);
  assert.deepEqual(who.sent.sounds, [2608]);
  assert.deepEqual(who.sent.animations, [core.CacheDefinitions.getSeqId("human_herbing_vial")]);
});

test("a secondary finishes the potion at the Wiki's level and XP", () => {
  const low = player([["guamvial"], ["eye_of_newt"]], 2);
  use(low, "eye_of_newt", "guamvial");
  // rsprox_transcripts/227/910269.txt tick 22640: a messagebox, not a plain chat line.
  assert.deepEqual(low.sent.messages, []);
  assert.match(low.sent.dialogue, /"You need a Herblore level of 3 to combine those\."/);
  const who = player([["ranarrvial"], ["snape_grass"]], 38);
  use(who, "snape_grass", "ranarrvial");
  assert.equal(who.inv.count("3doseprayerrestore"), 1);
  assert.equal(who.sent.xp, 87.5);
  assert.deepEqual(who.sent.spam, ["You mix the snape grass into your potion."]);
});

test("items that make nothing are left to other plugins", () => {
  const who = player([["snape_grass"], ["vial_water"]]);
  assert.equal(use(who, "snape_grass", "vial_water"), false);
});

test("the Herblore cape puts a grimy herb straight into the vial", () => {
  world.cape = true;
  const who = player([["unidentified_marentill"], ["vial_water"]]);
  use(who, "unidentified_marentill", "vial_water");
  assert.equal(who.inv.count("marrentillvial"), 1);
  assert.deepEqual(who.sent.spam, ["You clean the Grimy marrentill.", "You put the Marrentill into the vial of water."]);
  assert.equal(who.sent.xp, 3.8);
  world.cape = false;
  const without = player([["unidentified_marentill"], ["vial_water"]]);
  assert.equal(use(without, "unidentified_marentill", "vial_water"), false);
});

// Wiki (Herblore cape): grimy herbs make unfinished potions only; the clean herb's finishing recipes took them too.
test("the Herblore cape's grimy herbs never finish a potion", () => {
  world.cape = true;
  const venom = player([["unidentified_torstol"], ["antivenom4"]]);
  assert.equal(use(venom, "unidentified_torstol", "antivenom4"), false, "nothing interesting happens");
  assert.equal(venom.inv.count("antivenom+4"), 0);
  assert.equal(venom.inv.count("unidentified_torstol"), 1);
  assert.equal(venom.inv.count("antivenom4"), 1);
  const combat = player([["unidentified_torstol"], ["4dose2attack"], ["4dose2defense"], ["4dose2strength"]]);
  assert.equal(use(combat, "unidentified_torstol", "4dose2attack"), false);
  assert.equal(combat.inv.count("4dose2combat"), 0);
  // The grimy torstol still goes straight into a vial of water.
  const vial = player([["unidentified_torstol"], ["vial_water"]]);
  use(vial, "unidentified_torstol", "vial_water");
  assert.equal(vial.inv.count("torstolvial"), 1);
  world.cape = false;
});

test("herblore:unfinished answers Zahur with the herb's unfinished potion", () => {
  const request = { herbId: obj("toadflax"), potion: null };
  hooks.customEvents.get("herblore:unfinished")[0](request);
  assert.equal(request.potion, obj("toadflaxvial"));
});

test("more than one opens the captured skillmulti menu", () => {
  const who = player([...Array(14).fill(["ranarr_weed"]), ...Array(14).fill(["vial_water"])]);
  use(who, "vial_water", "ranarr_weed");
  const menu = who.sent.menu;
  assert.equal(menu.getTitle(), "How many do you wish to make?");
  assert.deepEqual(menu.getItems(), [obj("ranarrvial")]);
  assert.deepEqual(menu.getOptions(), { mode: 0, maxAmount: 14, lastAmount: 14 });
  assert.equal(who.inv.count("ranarrvial"), 0);
});

test("amylase and crushed crystal open the upgrade menu on the potion they upgrade", () => {
  const who = player([...Array(3).fill(["4dose2energy"]), ["amylase", 12]], 77);
  use(who, "amylase", "4dose2energy");
  const menu = who.sent.menu;
  assert.equal(menu.getTitle(), "How many would you like to upgrade?");
  assert.deepEqual(menu.getItems(), [obj("4dose2energy")]);
  assert.deepEqual(menu.getOptions(), { mode: 15, maxAmount: 3, lastAmount: 3 });
  choose(who, 3);
  ticks(5);
  assert.equal(who.inv.count("4dosestamina"), 3);
  const fins = player([...Array(2).fill(["4dose2energy"]), ["yellow_fin", 8]], 77);
  use(fins, "yellow_fin", "4dose2energy");
  assert.equal(fins.sent.menu.getTitle(), "How many do you wish to make?");
  assert.deepEqual(fins.sent.menu.getItems(), [obj("4dose3energy")]);
});

test("unfinished potions come a tick after the menu closes, then one a tick", () => {
  const who = player([...Array(14).fill(["ranarr_weed"]), ...Array(14).fill(["vial_water"])]);
  use(who, "vial_water", "ranarr_weed");
  choose(who, 14);
  assert.deepEqual(who.sent.sounds, [2608], "the animation and sound as the menu closes");
  assert.equal(who.inv.count("ranarrvial"), 0, "tick 0");
  ticks(1);
  assert.equal(who.inv.count("ranarrvial"), 1, "tick 1");
  ticks(13);
  assert.equal(who.inv.count("ranarrvial"), 14);
  assert.equal(who.sent.spam.length, 14);
  ticks(2);
  assert.equal(who.sent.sounds.length, 15);
});

test("an open pouch is used before the last inventory secondary", () => {
  const grass = obj("snape_grass");
  world.pouch.set(grass, 26);
  const who = player([["snape_grass", 1], ["ranarrvial", 25]], 38);
  use(who, "snape_grass", "ranarrvial");
  choose(who, 25);
  ticks(49);
  assert.equal(who.inv.count("3doseprayerrestore"), 25);
  assert.equal(who.inv.count("snape_grass"), 1);
  assert.equal(world.pouch.get(grass), 1);
});

test("finished potions come every two ticks, and stop at the amount chosen", () => {
  const who = player([...Array(5).fill(["ranarrvial"]), ...Array(5).fill(["snape_grass"])]);
  use(who, "snape_grass", "ranarrvial");
  choose(who, 3);
  ticks(1);
  assert.equal(who.inv.count("3doseprayerrestore"), 1, "tick 1");
  ticks(1);
  assert.equal(who.inv.count("3doseprayerrestore"), 1, "tick 2");
  ticks(1);
  assert.equal(who.inv.count("3doseprayerrestore"), 2, "tick 3");
  ticks(10);
  assert.equal(who.inv.count("3doseprayerrestore"), 3);
  assert.equal(who.inv.count("ranarrvial"), 2);
});

test("the Herblore cape's grimy herbs start at once and go every tick", () => {
  world.cape = true;
  const who = player([...Array(3).fill(["unidentified_marentill"]), ...Array(3).fill(["vial_water"])]);
  use(who, "unidentified_marentill", "vial_water");
  choose(who, 3);
  assert.equal(who.inv.count("marrentillvial"), 1, "tick 0");
  ticks(1);
  assert.equal(who.inv.count("marrentillvial"), 2, "tick 1");
  ticks(1);
  assert.equal(who.inv.count("marrentillvial"), 3, "tick 2");
  assert.deepEqual(who.sent.animations, []);
});

test("stackable secondaries go in one per dose", () => {
  const who = player([["4dose2energy"], ["amylase", 10]], 77);
  use(who, "amylase", "4dose2energy");
  assert.equal(who.inv.count("4dosestamina"), 1);
  assert.equal(who.inv.count("amylase"), 6);
  assert.equal(who.sent.xp, 102);
  assert.deepEqual(who.sent.spam, ["You mix 4 crystals of amylase into your potion."]);
  const scales = player([["antidote++3"], ["snakeboss_scale", 100]], 87);
  use(scales, "antidote++3", "snakeboss_scale");
  assert.equal(scales.inv.count("antivenom3"), 1);
  assert.equal(scales.inv.count("snakeboss_scale"), 85);
});

test("too few secondaries lists what the potion takes, as captured", () => {
  const who = player([["4dose2energy"], ["amylase", 1]], 77);
  assert.equal(use(who, "amylase", "4dose2energy"), true);
  assert.match(who.sent.dialogue, /You don't have the right ingredients: 1 x Super energy\(4\) 4 x Amylase crystal/);
  assert.equal(who.inv.count("amylase"), 1);
  const venom = player([["antivenom+4"], ["araxyte_venom_sack", 1]], 94);
  use(venom, "araxyte_venom_sack", "antivenom+4");
  assert.match(venom.sent.dialogue, /You don't have the right ingredients: 1 x Anti-venom\+\(4\) 4 x Araxyte venom sac/);
});

test("upgrading a finished potion below the level says so", () => {
  const who = player([["4dose2energy"], ["amylase", 4]], 76);
  use(who, "amylase", "4dose2energy");
  assert.deepEqual(who.sent.messages, ["You need level 77 Herblore to upgrade the potion."]);
});

test("super combat takes the three super potions and torstol, leaving two vials", () => {
  const who = player([["4dose2attack"], ["4dose2strength"], ["4dose2defense"], ["torstol"]], 90);
  use(who, "torstol", "4dose2attack");
  assert.equal(who.inv.count("4dose2combat"), 1);
  assert.equal(who.inv.count("vial_empty"), 2);
  assert.equal(who.inv.count("torstol"), 0);
  assert.deepEqual(who.sent.spam, ["You carefully mix the potions and torstol together."]);
  const missing = player([["4dose2attack"], ["torstol"]], 90);
  use(missing, "torstol", "4dose2attack");
  assert.match(missing.sent.dialogue, /You don't have the right ingredients: 1 x Super attack\(4\) 1 x Super defence\(4\) 1 x Super strength\(4\) 1 x Torstol/);
});

// Wiki (Super antifire potion 15364835, Extended super antifire 15434122): Dragon Slayer II and Primula's lesson.
test("super antifire and its extended form need Dragon Slayer II and Primula's lesson", () => {
  const recipes = [["4dose1antidragon", "crushed_dragon_bones", "4dose3antidragon"], ["4dose2antidragon", "crushed_dragon_bones", "4dose4antidragon"],
    ...[1, 2, 3, 4].map((dose) => [`${dose}dose3antidragon`, "lava_shard", `${dose}dose4antidragon`])];
  for (const [potion, secondary, product] of recipes) {
    for (const [quest, taught] of [[false, false], [false, true], [true, false]]) {
      world.quests.set("dragon_slayer_ii", quest);
      world.unlocks.set("super_antifire", taught);
      const who = player([[potion], [secondary, secondary === "lava_shard" ? 4 : 1]], 98);
      use(who, secondary, potion);
      assert.deepEqual(who.sent.messages, ["You don't know how to make super antifire potions yet. Maybe someone can teach you."], `${product}: quest ${quest}, taught ${taught}`);
      assert.equal(who.inv.count(product), 0);
      assert.equal(who.inv.count(potion), 1);
    }
    world.quests.set("dragon_slayer_ii", true);
    world.unlocks.set("super_antifire", true);
    const who = player([[potion], [secondary, secondary === "lava_shard" ? 4 : 1]], 98);
    use(who, secondary, potion);
    assert.equal(who.inv.count(product), 1, product);
  }
  world.unlocks.set("super_antifire", true);
  const who = player([["4dose1antidragon"], ["crushed_dragon_bones"]], 92);
  use(who, "crushed_dragon_bones", "4dose1antidragon");
  assert.deepEqual(who.sent.spam, ["You mix the crushed superior dragon bones into your antifire potion."]);
});

// Wiki (Relicym's balm): Herblore 8, 40 XP, a 3-dose balm from the rogue's purse potion and snake weed (or the snakeweed
// mixture and a rogue's purse), once Sithik has told the player the cure; (Unfinished potion (Rogue's Purse)): 0 XP and
// "You're not sure what effect this might have." before that.
test("Relicym's balm and its unfinished potion wait for Sithik's cure", () => {
  world.unlocks.set("relicyms_balm", false);
  const early = player([["rogues_purse"], ["vial_water"]], 8);
  assert.equal(use(early, "rogues_purse", "vial_water"), true);
  assert.deepEqual(early.sent.messages, ["You're not sure what effect this might have."]);
  assert.equal(early.inv.count("rogues_purse_sol"), 0);
  assert.equal(early.inv.count("rogues_purse"), 1);
  const zahur = { herbId: obj("rogues_purse"), baseId: obj("vial_water"), player: early, potion: null };
  for (const handler of hooks.customEvents.get("herblore:unfinished")) handler(zahur);
  assert.equal(zahur.potion, null, "Zahur makes none either");

  world.unlocks.set("relicyms_balm", true);
  const who = player([["rogues_purse"], ["vial_water"], ["snake_weed"]], 8);
  use(who, "vial_water", "rogues_purse");
  assert.equal(who.inv.count("rogues_purse_sol"), 1);
  assert.equal(who.sent.xp, 0);
  use(who, "snake_weed", "rogues_purse_sol");
  ticks(2);
  assert.equal(who.inv.count("relicyms_balm3"), 1);
  assert.equal(who.sent.xp, 40);
  const mixture = player([["snakeweed_sol"], ["rogues_purse"]], 8);
  use(mixture, "rogues_purse", "snakeweed_sol");
  ticks(2);
  assert.equal(mixture.inv.count("relicyms_balm3"), 1);
  assert.equal(mixture.sent.xp, 40);
});

test("sanfew serum is made in three steps", () => {
  const who = player([["3dose2restore"], ["unicorn_horn_dust"], ["snake_weed"], ["nail_beast_nail"]], 65);
  use(who, "unicorn_horn_dust", "3dose2restore");
  use(who, "snake_weed", "sanfew_salve_step_1_3_dose");
  use(who, "nail_beast_nail", "sanfew_salve_step_2_3_dose");
  assert.equal(who.inv.count("sanfew_salve_3_dose"), 1);
  assert.equal(who.sent.xp, 47.5 + 52.5 + 60);
  assert.deepEqual(who.sent.spam, [
    "You mix the unicorn horn dust into your potion.",
    "You mix the snake weed into your potion.",
    "You mix the nail beast nail into your potion and make a 3-dose Sanfew Serum.",
  ]);
});

// Sanfew steps are manual even with spare ingredients (Wiki); never open Make-X or auto-repeat.
for (let dose = 1; dose <= 4; dose++) {
  const steps = [
    [`${dose}dose2restore`, "unicorn_horn_dust", `sanfew_salve_step_1_${dose}_dose`, 9.5 * (dose + 2)],
    [`sanfew_salve_step_1_${dose}_dose`, "snake_weed", `sanfew_salve_step_2_${dose}_dose`, 10.5 * (dose + 2)],
    [`sanfew_salve_step_2_${dose}_dose`, "nail_beast_nail", `sanfew_salve_${dose}_dose`, 12 * (dose + 2)],
  ];
  for (const [base, secondary, product, xp] of steps) {
    for (const reverse of [false, true]) {
      test(`Sanfew ${product}: one manual make per click (${reverse ? "base first" : "secondary first"})`, () => {
        const who = player([[base], [base], [secondary], [secondary]], 65);
        assert.equal(use(who, reverse ? base : secondary, reverse ? secondary : base), true);
        assert.equal(who.sent.menu, undefined, "no Make-X menu with spare ingredients");
        assert.equal(who.inv.count(product), 1);
        assert.equal(who.inv.count(base), 1);
        assert.equal(who.inv.count(secondary), 1);
        assert.equal(who.sent.xp, xp);
        assert.deepEqual(who.sent.sounds, [2608]);
        assert.deepEqual(who.sent.animations, [core.CacheDefinitions.getSeqId("human_herbing_vial")]);
        ticks(8);
        assert.equal(who.inv.count(product), 1, "no automatic second potion");
        assert.equal(who.sent.xp, xp);
        assert.equal(use(who, secondary, base), true);
        assert.equal(who.inv.count(product), 2, "another click makes another potion");
        assert.equal(who.sent.xp, 2 * xp);
      });
    }
  }
  test(`Sanfew step 1(${dose}) refuses horn dust already added, in both directions`, () => {
    const base = `sanfew_salve_step_1_${dose}_dose`;
    for (const reverse of [false, true]) {
      const who = player([[base], ["unicorn_horn_dust"]], 65);
      assert.equal(use(who, reverse ? base : "unicorn_horn_dust", reverse ? "unicorn_horn_dust" : base), true);
      assert.deepEqual(who.sent.messages, ["I've already used this item in the mixture. I don't need to use it again."]);
      assert.equal(who.inv.count(base), 1);
      assert.equal(who.inv.count("unicorn_horn_dust"), 1);
      assert.equal(who.sent.xp, 0);
      assert.deepEqual(who.sent.sounds, []);
      assert.deepEqual(who.sent.animations, []);
      assert.equal(who.sent.menu, undefined);
    }
  });
}

test("Sanfew manual mixing preserves the Herblore and quest requirements", () => {
  const low = player([["4dose2restore"], ["unicorn_horn_dust"]], 64);
  use(low, "unicorn_horn_dust", "4dose2restore");
  assert.equal(low.inv.count("4dose2restore"), 1);
  assert.equal(low.sent.xp, 0);
  assert.deepEqual(low.sent.messages, ["You need level 65 Herblore to upgrade the potion."]);
  world.quests.set("zogre_flesh_eaters:started", false);
  const unstarted = player([["4dose2restore"], ["unicorn_horn_dust"]], 65);
  use(unstarted, "unicorn_horn_dust", "4dose2restore");
  assert.equal(unstarted.inv.count("4dose2restore"), 1);
  assert.equal(unstarted.sent.xp, 0);
  world.quests.set("zogre_flesh_eaters:started", true);
  world.quests.set("zogre_flesh_eaters", false);
  const unfinished = player([["sanfew_salve_step_2_4_dose"], ["nail_beast_nail"]], 65);
  use(unfinished, "nail_beast_nail", "sanfew_salve_step_2_4_dose");
  assert.equal(unfinished.inv.count("sanfew_salve_4_dose"), 0);
  assert.equal(unfinished.sent.xp, 0);
});

test("divine potions take a crystal dust per dose", () => {
  const who = player([["2dose2attack"], ["prif_crystal_shard_crushed", 50]], 70);
  use(who, "prif_crystal_shard_crushed", "2dose2attack");
  assert.equal(who.inv.count("2dosedivineattack"), 1);
  assert.equal(who.inv.count("prif_crystal_shard_crushed"), 48);
  assert.deepEqual(who.sent.spam, ["You mix 2 pieces of crushed crystal into your potion."]);
});

test("a pestle and mortar grinds at once, two ticks later, then every three", () => {
  const who = player([["pestle_and_mortar"], ...Array(4).fill(["unicorn_horn"])]);
  assert.equal(use(who, "pestle_and_mortar", "unicorn_horn"), true);
  assert.equal(who.inv.count("unicorn_horn_dust"), 1);
  assert.deepEqual(who.sent.animations, [core.CacheDefinitions.getSeqId("human_herbing_grind")]);
  assert.deepEqual(who.sent.spam, ["You grind the unicorn horn to dust."]);
  ticks(1);
  assert.equal(who.inv.count("unicorn_horn_dust"), 1, "tick 1");
  ticks(1);
  assert.equal(who.inv.count("unicorn_horn_dust"), 2, "tick 2");
  ticks(2);
  assert.equal(who.inv.count("unicorn_horn_dust"), 2, "tick 4");
  ticks(1);
  assert.equal(who.inv.count("unicorn_horn_dust"), 3, "tick 5");
  ticks(10);
  assert.equal(who.inv.count("unicorn_horn_dust"), 4);
  assert.equal(who.sent.xp, 0);
});

/** Item-on-item through every registered hook, with the slots the client sends. */
function pairOn(actor, first, second) {
  const items = actor.inv.getItems();
  const usedItemSlot = items.findIndex(item => item.getId() === obj(first));
  const usedWithItemSlot = items.findIndex(item => item.getId() === obj(second));
  const event = { player: actor, usedItem: items[usedItemSlot], usedWithItem: items[usedWithItemSlot],
    usedItemId: obj(first), usedWithItemId: obj(second), usedItemSlot, usedWithItemSlot, handled: false };
  for (const handler of hooks.itemOnItem) { handler(event); if (event.handled) break; }
  return event;
}

test("paste on the sieve takes 8 paste and the vial, oil in the first free slot (rec 468 tick 4567)", () => {
  // Rec 468: 10 paste in slot 9, sieve in 10, slot 11 held, the vial in 21; the oil went to 12.
  const who = player([["ii_anchovy_paste", 10], ["mourning_sieve"], ["bones"]]);
  who.inv.setItem(20, new core.Item(obj("vial_empty"), 1));
  who.leaving = true;
  pairOn(who, "ii_anchovy_paste", "mourning_sieve");
  assert.equal(who.inv.count("ii_anchovy_paste"), 10);
  assert.equal(who.inv.count("vial_empty"), 1);
  who.leaving = false;
  assert.equal(pairOn(who, "ii_anchovy_paste", "mourning_sieve").handled, true);
  assert.equal(who.inv.count("ii_anchovy_paste"), 2);
  assert.equal(who.inv.count("vial_empty"), 0);
  assert.equal(who.inv.getItems()[3].getId(), obj("ii_anchovy_oil"), "first free slot, not the vial's");
  assert.equal(who.inv.count("mourning_sieve"), 1);
  assert.deepEqual([who.sent.messages, who.sent.spam, who.sent.animations, who.sent.sounds], [[], [], [], []]);
});

test("too little paste refuses with the captured line in every order (rec 468 tick 4686)", () => {
  const TOO_FEW = "You need 8 lots of anchovy paste to make anchovy oil.";
  for (const [first, second] of [["mourning_sieve", "ii_anchovy_paste"], ["ii_anchovy_paste", "mourning_sieve"], ["ii_anchovy_paste", "vial_empty"]]) {
    const who = player([["ii_anchovy_paste", 2], ["mourning_sieve"], ["vial_empty"]]);
    assert.equal(pairOn(who, first, second).handled, true, `${first} on ${second}`);
    assert.deepEqual(who.sent.messages, [TOO_FEW], `${first} on ${second}`);
    assert.equal(who.inv.count("ii_anchovy_paste"), 2);
    assert.equal(who.inv.count("vial_empty"), 1);
  }
});

test("sieve on paste and paste on vial also make the oil; vial on paste does nothing", () => {
  for (const [first, second] of [["mourning_sieve", "ii_anchovy_paste"], ["ii_anchovy_paste", "vial_empty"]]) {
    const who = player([["ii_anchovy_paste", 8], ["vial_empty"], ["mourning_sieve"]]);
    assert.equal(pairOn(who, first, second).handled, true, `${first} on ${second}`);
    assert.equal(who.inv.count("ii_anchovy_paste"), 0);
    assert.equal(who.inv.count("vial_empty"), 0);
    assert.equal(who.inv.count("ii_anchovy_oil"), 1);
    assert.equal(who.inv.count("mourning_sieve"), 1);
  }
  const who = player([["ii_anchovy_paste", 8], ["vial_empty"], ["mourning_sieve"]]);
  assert.equal(pairOn(who, "vial_empty", "ii_anchovy_paste").handled, false);
  assert.equal(pairOn(who, "ii_anchovy_paste", "ii_anchovy_paste").handled, false);
  assert.equal(who.inv.count("ii_anchovy_paste"), 8);
});

test("paste on the sieve skips a preset vial for a normal one", () => {
  const who = player([["ii_anchovy_paste", 8], ["mourning_sieve"], ["vial_empty"], ["vial_empty"]]);
  who.inv.getItems()[2].setMetaValue(core.Item.PRESET_META, true);
  assert.equal(pairOn(who, "ii_anchovy_paste", "mourning_sieve").handled, true);
  assert.deepEqual(who.sent.messages, []);
  assert.equal(who.inv.count("ii_anchovy_oil"), 1);
  assert.equal(who.inv.getItems()[2].getId(), obj("vial_empty"), "the preset vial stays");
  const only = player([["ii_anchovy_paste", 8], ["mourning_sieve"], ["vial_empty"]]);
  only.inv.getItems()[2].setMetaValue(core.Item.PRESET_META, true);
  pairOn(only, "ii_anchovy_paste", "mourning_sieve");
  assert.deepEqual(only.sent.messages, ["Preset items cannot be used for this."]);
  assert.equal(only.inv.count("ii_anchovy_oil"), 0);
});

test("a missing sieve or vial keeps the paste", () => {
  const noSieve = player([["ii_anchovy_paste", 8], ["vial_empty"]]);
  pairOn(noSieve, "ii_anchovy_paste", "vial_empty");
  assert.deepEqual(noSieve.sent.messages, ["You need a sieve to make anchovy oil."]);
  assert.equal(noSieve.inv.count("ii_anchovy_paste"), 8);
  const noVial = player([["ii_anchovy_paste", 8], ["mourning_sieve"]]);
  pairOn(noVial, "ii_anchovy_paste", "mourning_sieve");
  assert.deepEqual(noVial.sent.messages, ["You need an empty vial to make anchovy oil."]);
  assert.equal(noVial.inv.count("ii_anchovy_paste"), 8);
  assert.equal(noVial.inv.count("ii_anchovy_oil"), 0);
});

test("anchovies grind into paste and every supported flower makes imp repellent", () => {
  const ground = player([["anchovies"], ["pestle_and_mortar"]]);
  assert.equal(use(ground, "pestle_and_mortar", "anchovies"), true);
  assert.equal(ground.inv.count("ii_anchovy_paste"), 1);
  assert.equal(ground.inv.count("pestle_and_mortar"), 1);
  assert.deepEqual(ground.sent.spam, ["You grind the anchovies into a fishy, sticky paste."], "rec 468 tick 4470");
  for (const flower of ["marigold", "nasturtium", "rosemary", "flowers_waterfall_quest", "flowers_waterfall_quest_black", "flowers_waterfall_quest_blue", "flowers_waterfall_quest_mixed", "flowers_waterfall_quest_orange", "flowers_waterfall_quest_purple", "flowers_waterfall_quest_red", "flowers_waterfall_quest_white", "flowers_waterfall_quest_yellow"]) {
    const who = player([["ii_anchovy_oil"], [flower]], 3);
    assert.equal(use(who, "ii_anchovy_oil", flower), true, flower);
    assert.equal(who.inv.count("ii_imp_repellent"), 1, flower);
    assert.equal(who.sent.xp, 5, flower);
    assert.deepEqual(who.sent.spam, ["You mix the flower petals with the anchovy oil to make a very strange-smelling concoction."], `${flower}: rec 468 tick 4774`);
  }
  const low = player([["ii_anchovy_oil"], ["marigold"]], 5, { baseLevel: 2 });
  assert.equal(use(low, "ii_anchovy_oil", "marigold"), true);
  assert.equal(low.inv.count("ii_anchovy_oil"), 1);
  assert.equal(low.inv.count("marigold"), 1);
  assert.equal(low.sent.xp, 0);
});

test("lava scales grind into 3 to 6 shards, half as many again with the hard Wilderness Diary", () => {
  const who = player([["pestle_and_mortar"], ["lava_scale"]]);
  use(who, "lava_scale", "pestle_and_mortar");
  const shards = who.inv.count("lava_shard");
  assert.ok(shards >= 3 && shards <= 6);
  assert.deepEqual(who.sent.spam, [`You grind the lava dragon scale into ${shards} shards.`]);
  world.diaries.add("wilderness:hard");
  const diary = player([["pestle_and_mortar"], ["lava_scale"]]);
  use(diary, "lava_scale", "pestle_and_mortar");
  assert.ok([4, 6, 7, 9].includes(diary.inv.count("lava_shard")));
});

test("crystal shards wait for a quantity, then crush only that many immediately", () => {
  const who = player([["pestle_and_mortar"], ["prif_crystal_shard", 5]]);
  assert.equal(use(who, "pestle_and_mortar", "prif_crystal_shard"), true);
  assert.equal(who.sent.amountPrompt, "How many shards would you like to crush? (0 - 5)");
  assert.equal(who.inv.count("prif_crystal_shard"), 5);
  assert.equal(who.inv.count("prif_crystal_shard_crushed"), 0);
  assert.deepEqual(who.sent.animations, []);
  assert.deepEqual(who.sent.sounds, []);
  assert.deepEqual(who.sent.spam, []);
  who.sent.amountAction.execute(2);
  assert.equal(who.inv.count("prif_crystal_shard"), 3);
  assert.equal(who.inv.count("prif_crystal_shard_crushed"), 20);
  assert.deepEqual(who.sent.spam, ["You crush some of your crystal shards down to a powdery form."]);
  assert.deepEqual(who.sent.animations, [core.CacheDefinitions.getSeqId("human_herbing_grind")]);
  assert.deepEqual(who.sent.sounds, [2608]);
  ticks(10);
  assert.equal(who.inv.count("prif_crystal_shard"), 3, "no auto-repeat after a quantity selection");
  assert.equal(who.sent.xp, 0);
});

test("crystal grinding accepts reverse use and caps the quantity to the held stack", () => {
  const who = player([["pestle_and_mortar"], ["prif_crystal_shard", 5]]);
  use(who, "prif_crystal_shard", "pestle_and_mortar");
  who.sent.amountAction.execute(50);
  assert.equal(who.inv.count("prif_crystal_shard_crushed"), 50);
  assert.equal(who.inv.count("prif_crystal_shard"), 0);
  assert.deepEqual(who.sent.spam, ["You crush your crystal shards down to a powdery form."]);
});

test("zero or invalid crystal quantities preserve the shards", () => {
  for (const amount of [0, -1, NaN, Infinity, 1.5]) {
    const who = player([["pestle_and_mortar"], ["prif_crystal_shard", 5]]);
    use(who, "pestle_and_mortar", "prif_crystal_shard");
    who.sent.amountAction.execute(amount);
    assert.equal(who.inv.count("prif_crystal_shard"), 5);
    assert.equal(who.inv.count("prif_crystal_shard_crushed"), 0);
  }
});

test("crystal quantity callbacks recheck supplies before spending anything", () => {
  for (const removed of ["pestle_and_mortar", "prif_crystal_shard"]) {
    const who = player([["pestle_and_mortar"], ["prif_crystal_shard", 5]]);
    use(who, "pestle_and_mortar", "prif_crystal_shard");
    who.inv.deleteNumber(obj(removed), 5);
    who.sent.amountAction.execute(2);
    assert.equal(who.inv.count("prif_crystal_shard_crushed"), 0);
  }
});

test("nihil shards grind one at a time: at once, two ticks later, then every three", () => {
  const who = player([["pestle_and_mortar"], ["nihil_shard", 4]]);
  use(who, "pestle_and_mortar", "nihil_shard");
  assert.equal(who.inv.count("nihil_dust"), 1);
  assert.equal(who.inv.count("nihil_shard"), 3);
  ticks(1);
  assert.equal(who.inv.count("nihil_dust"), 1);
  ticks(1);
  assert.equal(who.inv.count("nihil_dust"), 2);
  ticks(2);
  assert.equal(who.inv.count("nihil_dust"), 2);
  ticks(1);
  assert.equal(who.inv.count("nihil_dust"), 3);
  core.TaskManager.cancelTasks(who.getIndex());
  ticks(6);
  assert.equal(who.inv.count("nihil_shard"), 1);
  assert.equal(who.sent.xp, 0);
});

test("partial stack grinding preserves ingredients when a full inventory cannot accept the dust", () => {
  for (const ingredient of ["prif_crystal_shard", "nihil_shard"]) {
    const who = player([["pestle_and_mortar"], [ingredient, 5], ...Array(26).fill(["unicorn_horn"])]);
    use(who, "pestle_and_mortar", ingredient);
    if (ingredient === "prif_crystal_shard") who.sent.amountAction.execute(2);
    assert.equal(who.inv.count(ingredient), 5);
    assert.deepEqual(who.sent.animations, []);
    ticks(6);
    assert.equal(who.inv.count(ingredient), 5);
  }
});

test("crystal grinding can reuse the consumed shard slot or an existing dust stack in a full inventory", () => {
  for (const existingDust of [false, true]) {
    const contents = [["pestle_and_mortar"], ["prif_crystal_shard", 5], ...Array(existingDust ? 25 : 26).fill(["unicorn_horn"])];
    if (existingDust) contents.push(["prif_crystal_shard_crushed", 10]);
    const who = player(contents);
    use(who, "pestle_and_mortar", "prif_crystal_shard");
    who.sent.amountAction.execute(existingDust ? 2 : 5);
    assert.equal(who.inv.count("prif_crystal_shard_crushed"), existingDust ? 30 : 50);
    assert.equal(who.inv.count("prif_crystal_shard"), existingDust ? 3 : 0);
  }
});

test("grinding keeps going in a full inventory that already holds the product (issue 6895)", () => {
  const who = player([
    ["pestle_and_mortar"], ["chocolate_bar"], ["chocolate_bar"], ["chocolate_dust"],
    ...Array(24).fill(["unicorn_horn"]),
  ]);
  assert.equal(who.inv.getFreeSlots(), 0);
  use(who, "pestle_and_mortar", "chocolate_bar");
  assert.equal(who.inv.count("chocolate_dust"), 2);
  assert.equal(who.inv.count("chocolate_bar"), 1);
  ticks(2);
  assert.equal(who.inv.count("chocolate_dust"), 3);
  assert.equal(who.inv.count("chocolate_bar"), 0);
  core.TaskManager.cancelTasks(who.getIndex());
});

test("a whole-stack grind beside a near-full product stack keeps the ingredient", () => {
  const cases = [
    { ingredient: "prif_crystal_shard", product: "prif_crystal_shard_crushed", stack: 5, existing: 2 ** 31 - 3, request: 5 },
    { ingredient: "nihil_shard", product: "nihil_dust", stack: 1, existing: 2 ** 31 - 1 },
  ];
  for (const { ingredient, product, stack, existing, request } of cases) {
    const who = player([["pestle_and_mortar"], [ingredient, stack], [product, existing]]);
    use(who, "pestle_and_mortar", ingredient);
    who.sent.amountAction?.execute(request ?? stack);
    assert.equal(who.inv.count(ingredient), stack, `${ingredient} kept`);
    assert.equal(who.inv.count(product), existing, `${product} unchanged`);
  }
});

test("an over-max whole-stack grind is refused even with a free slot", () => {
  const who = player([["pestle_and_mortar"], ["prif_crystal_shard", 214748365]]);
  assert.ok(who.inv.getFreeSlots() > 0);
  use(who, "pestle_and_mortar", "prif_crystal_shard");
  who.sent.amountAction.execute(214748365);
  assert.equal(who.inv.count("prif_crystal_shard"), 214748365);
  assert.equal(who.inv.count("prif_crystal_shard_crushed"), 0);
});

test("grinding does not spend shards when the dust would overflow its stack", () => {
  const who = player([["pestle_and_mortar"], ["prif_crystal_shard", 5], ["prif_crystal_shard_crushed", 2 ** 31 - 6]]);
  use(who, "pestle_and_mortar", "prif_crystal_shard");
  who.sent.amountAction.execute(2);
  assert.equal(who.inv.count("prif_crystal_shard"), 5);
  assert.equal(who.inv.count("prif_crystal_shard_crushed"), 2 ** 31 - 6);
});

test("nihil auto-grinding stops when the pestle is removed", () => {
  const who = player([["pestle_and_mortar"], ["nihil_shard", 4]]);
  use(who, "pestle_and_mortar", "nihil_shard");
  who.inv.deleteNumber(obj("pestle_and_mortar"), 1);
  ticks(10);
  assert.equal(who.inv.count("nihil_dust"), 1);
  assert.equal(who.inv.count("nihil_shard"), 3);
});

test("a pestle and mortar on anything else is left to other plugins", () => {
  const who = player([["pestle_and_mortar"], ["ashes"]]);
  assert.equal(use(who, "pestle_and_mortar", "ashes"), false);
});

test("Zahur cleans every grimy herb for 200 coins each, with no XP", () => {
  const who = player([["unidentified_ranarr"], ["unidentified_ranarr"], ["unidentified_torstol"], ["coins", 500]], 1);
  Zahur._test.cleanHerbs({ player: who, npcId: 4753 });
  assert.equal(who.sent.prompt.title, "Clean all your herbs at 200 coins each?");
  who.sent.prompt.pick("Yes");
  assert.equal(who.inv.count("ranarr_weed"), 2);
  assert.equal(who.inv.count("unidentified_torstol"), 1, "only as many as she is paid for");
  assert.equal(who.inv.count("coins"), 100);
  assert.equal(who.sent.xp, 0);
  assert.match(who.sent.dialogue, /There, all done\./);
  const broke = player([["unidentified_ranarr"], ["coins", 199]]);
  Zahur._test.cleanHerbs({ player: broke, npcId: 4753 });
  assert.match(broke.sent.dialogue, /I'll want 200 coins to clean each herb\./);
  const nothing = player([["coins", 1000]]);
  Zahur._test.cleanAll(nothing, 4753);
  assert.match(nothing.sent.dialogue, /I didn't find anything that I could clean\./);
});

test("Zahur does not clean a preset grimy herb into a plain one", () => {
  const who = player([["unidentified_ranarr"], ["unidentified_ranarr"], ["unidentified_ranarr"], ["coins", 1000]], 1);
  const grimy = obj("unidentified_ranarr");
  who.inv.getItems().slice(0, 2).forEach((item) => item.setMetaValue(core.Item.PRESET_META, true));
  Zahur._test.cleanAll(who, 4753);
  assert.equal(who.inv.count("ranarr_weed"), 1, "only the plain copy is cleaned");
  assert.equal(who.inv.getItems().filter((item) => item?.getId() === grimy && item.isPresetItem()).length, 2, "both preset copies stay grimy");
  assert.equal(who.inv.count("coins"), 800, "and are not charged for");
});

test("Zahur does not make an unfinished potion from a preset herb or vial", () => {
  world.diaries.add("desert:hard");
  const who = player([["ranarr_weed"], ["ranarr_weed"], ["vial_water"], ["vial_water"], ["coins", 1000]], 1);
  const items = who.inv.getItems();
  items[0].setMetaValue(core.Item.PRESET_META, true);
  items[3].setMetaValue(core.Item.PRESET_META, true);
  Zahur._test.makeUnfinished({ player: who, npcId: 4753 });
  assert.equal(who.inv.count("ranarrvial"), 1, "one plain herb with one plain vial makes one");
  assert.equal(who.inv.count("ranarr_weed"), 1, "the preset herb is kept");
  assert.equal(who.inv.count("vial_water"), 1, "the preset vial is kept");
  assert.equal(who.inv.count("coins"), 800, "and is not charged for");
  const onlyPreset = player([["ranarr_weed"], ["vial_water"], ["coins", 1000]], 1);
  onlyPreset.inv.getItems().slice(0, 2).forEach((item) => item.setMetaValue(core.Item.PRESET_META, true));
  Zahur._test.makeUnfinished({ player: onlyPreset, npcId: 4753 });
  assert.equal(onlyPreset.inv.count("ranarrvial"), 0);
  assert.equal(onlyPreset.inv.count("coins"), 1000);
});

test("Zahur's unfinished potions tell the league how many he made (Have Zahur make 1,000 Unfinished Potions)", () => {
  world.diaries.add("desert:hard");
  const made = [];
  hooks.customEvents.set("zahur:unfinished-made", [(event) => made.push(event.amount)]);
  const who = player([["ranarr_weed"], ["ranarr_weed"], ["ranarr_weed"], ["vial_water"], ["vial_water"], ["vial_water"], ["vial_water"], ["coins", 1000]], 1);
  Zahur._test.makeUnfinished({ player: who, npcId: 4753 });
  assert.equal(who.inv.count("ranarrvial"), 3);
  assert.deepEqual(made, [3]);
  made.length = 0;
  Zahur._test.makeUnfinished({ player: player([["coins", 1000]], 1), npcId: 4753 });
  assert.deepEqual(made, [], "nothing made, nothing said");
  hooks.customEvents.delete("zahur:unfinished-made");
});

// Amulet of chemistry (recordings 4211 and 4213, rev 238; Wiki Amulet_of_chemistry).
const CHARGES = AmuletOfChemistry._test.CHARGES_ATTRIBUTE;
const STOP = AmuletOfChemistry._test.STOP_ON_BREAK_ATTRIBUTE;
const FOUR_DOSE_SPAM = "Your amulet of chemistry helps you create a 4-dose potion.";

/** Runs `body` with every 5% roll landing (or, with false, none), as Math.random would. */
function rolling(lands, body) {
  const random = Math.random;
  Math.random = () => (lands ? 0 : 0.99);
  try { body(); } finally { Math.random = random; }
}

test("a worn amulet of chemistry sometimes gives a potion one dose more and spends a charge", () => {
  const extra = [];
  hooks.customEvents.set("herblore:extra-dose", [...(hooks.customEvents.get("herblore:extra-dose") ?? []), (event) => extra.push(event.itemId)]);
  rolling(true, () => {
    const who = player([["ranarrvial"], ["snape_grass"]], 38, { amulet: "amulet_of_chemistry" });
    use(who, "snape_grass", "ranarrvial");
    assert.equal(who.inv.count("4doseprayerrestore"), 1);
    assert.equal(extra.length, 1, "herblore:extra-dose for the 4-dose one (a league's 4 dose potion task)");
    assert.equal(who.inv.count("3doseprayerrestore"), 0);
    assert.equal(who.sent.xp, 87.5, "the extra dose gives no extra XP");
    assert.deepEqual(who.sent.spam, ["You mix the snape grass into your potion.", `${FOUR_DOSE_SPAM} It has 4 charges left.`]);
    assert.equal(who.getAttribute(CHARGES), 4);
  });
  rolling(false, () => {
    const who = player([["ranarrvial"], ["snape_grass"]], 38, { amulet: "amulet_of_chemistry" });
    use(who, "snape_grass", "ranarrvial");
    assert.equal(who.inv.count("3doseprayerrestore"), 1);
    assert.equal(who.getAttribute(CHARGES), undefined);
    assert.equal(extra.length, 1, "no extra dose, no event");
  });
  rolling(true, () => {
    const bare = player([["ranarrvial"], ["snape_grass"]], 38);
    use(bare, "snape_grass", "ranarrvial");
    assert.equal(bare.inv.count("3doseprayerrestore"), 1, "only a worn amulet works");
  });
});

test("an output modifier can add a dose after chemistry without adding or charging twice", (t) => {
  const output = "herblore:adjust-output";
  const experience = "skills:action-experience";
  api.onCustomEvent(output, (mix) => {
    if (mix.productId === obj("3doseantipoison")) mix.productId = obj("4doseantipoison");
  });
  api.onCustomEvent(experience, (award) => { award.multiplier *= 1.1; });
  t.after(() => { hooks.customEvents.delete(output); hooks.customEvents.delete(experience); });
  const random = t.mock.method(Math, "random", () => 0.055);
  const mix = () => {
    const who = player([["marrentillvial"], ["unicorn_horn_dust"]], 99, {
      amulet: "amulet_of_chemistry",
    });
    use(who, "unicorn_horn_dust", "marrentillvial");
    assert.equal(who.inv.count("4doseantipoison"), 1);
    assert.equal(who.inv.count("3doseantipoison"), 0);
    assert.equal(who.inv.count("unicorn_horn_dust"), 0);
    assert.equal(who.sent.xp, 37.5 * 1.10);
    return who;
  };
  assert.equal(mix().getAttribute(CHARGES), undefined);
  random.mock.mockImplementation(() => 0);
  assert.equal(mix().getAttribute(CHARGES), 4);
});

test("an ingredient modifier can retain a secondary when finishing a potion", (t) => {
  const consumption = "herblore:adjust-consumption";
  const experience = "skills:action-experience";
  api.onCustomEvent(consumption, ({ consume }) => { consume[1].count = 0; });
  api.onCustomEvent(experience, (award) => { award.multiplier *= 1.12; });
  t.after(() => { hooks.customEvents.delete(consumption); hooks.customEvents.delete(experience); });
  const who = player([["ranarrvial"], ["snape_grass"]], 38);
  use(who, "snape_grass", "ranarrvial");
  assert.equal(who.inv.count("ranarrvial"), 0);
  assert.equal(who.inv.count("snape_grass"), 1);
  assert.equal(who.inv.count("3doseprayerrestore"), 1);
  assert.ok(Math.abs(who.sent.xp - 98) < 1e-8);
});

test("the amulet leaves unfinished potions and 4-dose potions alone, and extends variable-dose upgrades", () => {
  const extra = AmuletOfChemistry._test.withExtraDose;
  assert.equal(extra(obj("ranarrvial")), null);
  assert.equal(extra(obj("4doseprayerrestore")), null);
  assert.equal(extra(obj("2dosestamina")), obj("3dosestamina"));
  rolling(true, () => {
    const who = player([["4dose2energy"], ["amylase", 4]], 77, { amulet: "amulet_of_chemistry" });
    use(who, "amylase", "4dose2energy");
    assert.equal(who.inv.count("4dosestamina"), 1);
    assert.equal(who.getAttribute(CHARGES), undefined, "a 4-dose product uses no charge");
  });
});

test("the amulet's message names the doses the brew came out with (a 1-dose input makes a 2-dose potion)", () => {
  rolling(true, () => {
    const who = player([["1dose2energy"], ["amylase"]], 77, { amulet: "amulet_of_chemistry" });
    use(who, "amylase", "1dose2energy");
    assert.equal(who.inv.count("2dosestamina"), 1);
    assert.equal(who.sent.spam.at(-1), "Your amulet of chemistry helps you create a 2-dose potion. It has 4 charges left.");
  });
});

// Wiki Amulet_of_chemistry: "Despite not being a potion, the amulet also affects Haemostatic dressing,
// creating 4 'doses' instead of 3."
test("the amulet gives a haemostatic dressing its fourth dose too", () => {
  assert.equal(AmuletOfChemistry._test.withExtraDose(obj("3dosehaemostaticdressing")), obj("4dosehaemostaticdressing"));
  rolling(true, () => {
    const who = player([["haemostatic_poultice"], ["cotton_yarn"]], 56, { amulet: "amulet_of_chemistry" });
    use(who, "cotton_yarn", "haemostatic_poultice");
    assert.equal(who.inv.count("4dosehaemostaticdressing"), 1);
    assert.equal(who.inv.count("3dosehaemostaticdressing"), 0);
    assert.equal(who.getAttribute(CHARGES), 4);
  });
});

test("the charges run 4, 3, 2, one (red) and then the amulet crumbles and the next starts from 5", () => {
  rolling(true, () => {
    const who = player([...Array(5).fill(["ranarrvial"]), ...Array(5).fill(["snape_grass"])], 38, { amulet: "amulet_of_chemistry" });
    use(who, "snape_grass", "ranarrvial");
    choose(who, 5);
    ticks(12);
    assert.equal(who.inv.count("4doseprayerrestore"), 5);
    assert.deepEqual(who.sent.spam.filter((text) => text.startsWith(FOUR_DOSE_SPAM)), [
      `${FOUR_DOSE_SPAM} It has 4 charges left.`,
      `${FOUR_DOSE_SPAM} It has 3 charges left.`,
      `${FOUR_DOSE_SPAM} It has 2 charges left.`,
    ]);
    assert.deepEqual(who.sent.messages, [
      `${FOUR_DOSE_SPAM} <col=ff0000>It has one charge left.</col>`,
      `${FOUR_DOSE_SPAM} <col=ff0000>It then crumbles to dust.</col>`,
    ]);
    assert.equal(who.worn.size, 0, "the amulet crumbled");
    assert.equal(who.getAttribute(CHARGES), 5);
  });
});

test("a crumbled amulet only ends the batch when the player chose to stop", () => {
  const batch = (stop) => {
    const who = player([...Array(4).fill(["ranarrvial"]), ...Array(4).fill(["snape_grass"])], 38,
      { amulet: "amulet_of_chemistry", attributes: { [CHARGES]: 1, [STOP]: stop } });
    use(who, "snape_grass", "ranarrvial");
    choose(who, 4);
    ticks(12);
    return who.inv.count("4doseprayerrestore") + who.inv.count("3doseprayerrestore");
  };
  rolling(true, () => {
    assert.equal(batch(true), 1, "stopped after the potion that broke it");
    assert.equal(batch(false), 4, "keeps mixing by default");
  });
});

test("Options checks the charges and sets what happens when the amulet breaks", () => {
  const who = player([["amulet_of_chemistry"]], 38, { attributes: { [CHARGES]: 3 } });
  const actions = hooks.itemActions.get("Amulet of chemistry");
  assert.equal(actions.Options({ player: who }), true);
  assert.equal(who.sent.prompt.title, "Select an option");
  who.sent.prompt.pick("Check charges.");
  assert.deepEqual(who.sent.messages, ["Your amulet of chemistry has 3 charges left."]);
  actions.Options({ player: who });
  who.sent.prompt.pick("Toggle action when amulet breaks.");
  assert.equal(who.sent.prompt.title, "When your amulet breaks, what would you like to do?");
  who.sent.prompt.pick("Stop making potions when my amulet breaks.");
  assert.equal(who.getAttribute(STOP), true);
  actions.Options({ player: who });
  who.sent.prompt.pick("Toggle action when amulet breaks.");
  who.sent.prompt.pick("Continue making potions when my amulet breaks.");
  assert.equal(who.getAttribute(STOP), false);
});

test("Break shatters the amulet and the next one starts afresh from 5 charges", () => {
  const who = player([["amulet_of_chemistry"]], 38, { attributes: { [CHARGES]: 5 } });
  const item = who.inv.getItems()[0];
  const deleteNumber = who.inv.deleteNumber;
  who.inv.deleteNumber = (...args) => { const result = deleteNumber(...args); item.setId(-1); return result; }; // the real container empties the Item it deletes
  hooks.itemActions.get("Amulet of chemistry").Break({ player: who, item });
  assert.equal(who.sent.prompt.title, "Status: 5 charges left.");
  who.sent.prompt.pick("Cancel.");
  assert.equal(who.inv.count("amulet_of_chemistry"), 1);
  who.setAttribute(CHARGES, 2);
  who.sent.prompt.pick("Break the amulet.");
  assert.equal(who.inv.count("amulet_of_chemistry"), 0);
  assert.equal(who.getAttribute(CHARGES), 5);
  assert.match(who.sent.dialogue, new RegExp(`"itemId":${obj("amulet_of_chemistry")}\\b`), "the object box shows the amulet");
  assert.match(who.sent.dialogue, /The amulet shatters\. Your next amulet of chemistry will<br>start afresh from 5 charges\./);
});

test("15 swamp tar and a herb make 15 herb tar after 3 ticks, and set the skilling timer 3 ticks for 3-tick mining", () => {
  const ids = core.ItemIdentifiers;
  const delays = [];
  hooks.customEvents.set("skills:delay", [...(hooks.customEvents.get("skills:delay") ?? []), (event) => delays.push(event.ticks)]);
  const swampTar = (extra) => [["swamp_tar", 15], ...extra];
  const make = (who, herb) => {
    assert.equal(use(who, "swamp_tar", herb), true);
    ticks(2);
    assert.equal(who.inv.getAmount(ids.GUAM_TAR) + who.inv.getAmount(ids.HARRALANDER_TAR), 0, "not before the third tick");
    ticks(2);
  };
  const guam = player(swampTar([["guam_leaf"], ["pestle_and_mortar"]]));
  make(guam, "guam_leaf");
  assert.equal(guam.inv.getAmount(ids.GUAM_TAR), 15);
  assert.deepEqual([guam.inv.count("swamp_tar"), guam.inv.count("guam_leaf"), guam.sent.xp], [0, 0, 30]);
  assert.deepEqual(delays, [3]);
  const low = player(swampTar([["harralander"], ["pestle_and_mortar"]]), 43);
  use(low, "swamp_tar", "harralander");
  ticks(4);
  assert.equal(low.inv.getAmount(ids.HARRALANDER_TAR), 0);
  const noPestle = player(swampTar([["harralander"]]));
  use(noPestle, "swamp_tar", "harralander");
  ticks(4);
  assert.equal(noPestle.inv.getAmount(ids.HARRALANDER_TAR), 0, "no pestle and mortar, rsprox 2348 tick 93");
  assert.match(noPestle.sent.dialogue, new RegExp(`"itemId":${obj("pestle_and_mortar")}\\b`), "the object box shows the pestle and mortar");
  assert.match(noPestle.sent.dialogue, /"You need a pestle & mortar to mix the herb into the swamp tar\."/);
  const few = player([["swamp_tar", 14], ["guam_leaf"], ["pestle_and_mortar"]]);
  use(few, "swamp_tar", "guam_leaf");
  ticks(4);
  assert.equal(few.inv.getAmount(ids.GUAM_TAR), 0);
  assert.deepEqual(delays, [3], "a refused make does not touch the timer");
  for (const [used, kept] of [["ground_guam", "guam_leaf"], ["guam_leaf", "ground_guam"]]) {
    const both = player(swampTar([["guam_leaf"], ["ground_guam"], ["pestle_and_mortar"]]));
    use(both, used, "swamp_tar");
    ticks(4);
    assert.equal(both.inv.getAmount(ids.GUAM_TAR), 15);
    assert.deepEqual([both.inv.count(used), both.inv.count(kept)], [0, 1], `${used} on the tar spends the ${used}`);
  }
});
