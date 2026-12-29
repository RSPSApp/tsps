// Run after `yarn build`: node --test tests/league-relic-effects-production.test.cjs
// The production relics (docs/leagues.md): Production Prodigy (Trailblazer Reloaded), Production
// Master and Friendly Forager (Raging Echoes). Each works for a character of its league who chose
// it, and for nobody else: not a character of that league without it, not the other league's
// character with the same slots, not a main character. Herblore's own herb lookup answers.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameConstants } = require("../dist/game/GameConstants");
const { Skill } = require("../dist/game/model/Skill");
const { Location } = require("../dist/game/model/Location");

let core;
const hooks = {};
const custom = {};
const itemActions = new Map();
const realRandom = Math.random;
let cycle = 100;
let realCycle;
let I;
let obj;
const { POUCH_STORE_ATTRIBUTE: FORAGER_STORE } = require("../plugins/modes/leaguerelics/FriendlyForager.LeagueRelics");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  obj = (name) => core.CacheDefinitions.getObjId(name);
  realCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
  GameConstants.setWorldProfile("league"); // a Trailblazer Reloaded world (the league type is the plugin config below)
  const lists = {};
  const on = (name) => (handler) => {
    (lists[name] ??= []).push(handler);
    hooks[name] = (event) => {
      for (const attached of lists[name]) attached(event);
    };
  };
  const api = new Proxy({
    core,
    persistAttribute() {},
    getPluginConfig: (key, fallback) => (key === "league:type" ? 4 : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    getAreaManager: () => ({ inMulti: () => false }),
    registerCommand: (name, handler) => (hooks[`command:${name}`] = handler),
    registerMagicAttackAccuracyModifier() {},
    registerMagicDamageBonusModifier() {},
    registerMeleeAttackAccuracyModifier() {},
    registerRangedAttackAccuracyModifier() {},
    registerMeleeDefenseModifier() {},
    registerMagicDefenseModifier() {},
    registerWeaponProfile() {},
    registerRangedAmmoHandler() {},
    onItemAction: (name, actions) => itemActions.set(name, { ...(itemActions.get(name) ?? {}), ...actions }),
    onInterfaceActionButton: (ids, handler) => {
      for (const id of [].concat(ids)) on(`button:${id}`)(handler);
    },
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: (name, payload) => {
      for (const handler of custom[name] ?? []) handler(payload);
    },
  }, { get: (target, key) => (key in target ? target[key] : on(String(key))) });
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Relics.LeagueMode").register(api);
  require("../plugins/skills/herblore/Events.Herblore")(api);
});

afterEach(() => {
  Math.random = realRandom;
});

test.after(() => {
  core.World.getProcessCycle = realCycle;
});

function emit(name, payload) {
  for (const handler of custom[name] ?? []) handler(payload);
  return payload;
}

/** A real player of `profile`, logged in, with the given relic picks (tier index -> slot). */
function character(name, profile, picks = {}, leagueType = 4) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  player.setLocation(new Location(3200, 3200, 0));
  player.setRegistered(true);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  if (profile === "league") {
    player.setAttribute("league:type", leagueType);
    player.setAttribute("league:relics", picks);
  }
  hooks.onPlayerLogin({ player, username: name, isNewAccount: false, profile });
  return player;
}

function cases(picks, league = 4) {
  return {
    relic: character("relic", "league", picks, league),
    without: character("without", "league", {}, league),
    other: character("other", "league", picks, league === 4 ? 5 : 4),
    main: character("main", "main"),
  };
}

function others(who) {
  return [who.without, who.other, who.main];
}

function banked(player, itemId) {
  return player.getBank(core.Bank.getTabForItem(player, itemId)).getAmount(itemId);
}

function xp(player, skill) {
  return player.getSkillManager().getExperience(skill);
}

const boost = (player, skill) => emit("skills:level-boost", { player, skill, boost: 0 }).boost;
const actions = (player, skill, kind, recipe = null) => emit("skills:actions-per-cycle", { player, skill, kind, recipe, actions: 1 }).actions;

const PRODIGY = { 0: 2 };
const MASTER = { 4: 2 };
const FORAGER = { 1: 2 };

test("Production Prodigy: +12 in its five skills, its activities all at once, a 25% extra product banked with XP", () => {
  const who = cases(PRODIGY);
  for (const skill of [Skill.CRAFTING, Skill.SMITHING, Skill.HERBLORE, Skill.FLETCHING, Skill.COOKING]) {
    assert.equal(boost(who.relic, skill), 12, skill.getName());
    for (const player of others(who)) assert.equal(boost(player, skill), 0, `${player.getUsername()} ${skill.getName()}`);
  }
  assert.equal(boost(who.relic, Skill.MINING), 0, "not another skill");

  assert.equal(actions(who.relic, Skill.SMITHING, "smelt"), 28);
  assert.equal(actions(who.relic, Skill.FLETCHING, "logs"), 28);
  assert.equal(actions(who.relic, Skill.CRAFTING, "gems"), 28);
  assert.equal(actions(who.relic, Skill.HERBLORE, "clean"), 28);
  assert.equal(actions(who.relic, Skill.COOKING, "cook"), 28);
  assert.equal(actions(who.relic, Skill.COOKING, "wine"), 28, "jugs of wine too");
  assert.equal(actions(who.relic, Skill.COOKING, "pie"), 1, "pies are Production Master's, not the Prodigy's");
  for (const kind of ["arrows", "bolts", "tipped", "darts", "javelins"]) {
    assert.equal(actions(who.relic, Skill.FLETCHING, kind), 1, `${kind} are Production Master's or Grid Master's, not the Prodigy's`);
  }
  assert.equal(actions(who.relic, Skill.CRAFTING, "weaving"), 1, "weaving is not on the Wiki's list");
  const plain = { ingredients: [{ id: obj("guamvial"), count: 1 }, { id: obj("eye_of_newt"), count: 1 }] };
  const stackable = { ingredients: [{ id: obj("antidote++4"), count: 1 }, { id: obj("snakeboss_scale"), count: 20 }] };
  assert.equal(actions(who.relic, Skill.HERBLORE, "mix", plain), 28);
  assert.equal(actions(who.relic, Skill.HERBLORE, "mix", stackable), 1, "a stackable secondary (Zulrah's scales) one at a time");
  for (const player of others(who)) assert.equal(actions(player, Skill.SMITHING, "smelt"), 1, `${player.getUsername()} one at a time`);

  const rolls = [];
  Math.random = () => rolls.shift() ?? 0.5;
  const before = xp(who.relic, Skill.SMITHING);
  rolls.push(0.1);
  emit("skills:produced", { player: who.relic, skill: Skill.SMITHING, itemId: I.IRON_BAR, amount: 1, xp: 12.5 });
  assert.equal(banked(who.relic, I.IRON_BAR), 1, "a 10 passes the 25%: another bar in the bank");
  assert.ok(xp(who.relic, Skill.SMITHING) > before, "with its XP");
  rolls.push(0.6);
  emit("skills:produced", { player: who.relic, skill: Skill.SMITHING, itemId: I.IRON_BAR, amount: 1, xp: 12.5 });
  assert.equal(banked(who.relic, I.IRON_BAR), 1, "a 60 misses");
  rolls.push(0.1);
  emit("skills:produced", { player: who.relic, skill: Skill.FLETCHING, itemId: I.ARROW_SHAFT, amount: 15, xp: 5 });
  assert.equal(banked(who.relic, I.ARROW_SHAFT), 15, "the same amount the action made");
  rolls.push(0.1);
  emit("skills:produced", { player: who.relic, skill: Skill.MINING, itemId: I.IRON_ORE, amount: 1, xp: 35 });
  assert.equal(banked(who.relic, I.IRON_ORE), 0, "not another skill's product");
  for (const player of others(who)) {
    rolls.push(0.1);
    emit("skills:produced", { player, skill: Skill.SMITHING, itemId: I.IRON_BAR, amount: 1, xp: 12.5 });
    assert.equal(banked(player, I.IRON_BAR), 0, `${player.getUsername()} gets none`);
  }
});

test("Production Prodigy: no extra product and no XP for one the bank's stack can't hold", () => {
  const { relic } = cases(PRODIGY);
  Math.random = () => 0.1;
  relic.getBank(0).add(new core.Item(I.ARROW_SHAFT, 2147483647 - 14), false);
  const before = xp(relic, Skill.FLETCHING);
  emit("skills:produced", { player: relic, skill: Skill.FLETCHING, itemId: I.ARROW_SHAFT, amount: 15, xp: 5 });
  assert.deepEqual([banked(relic, I.ARROW_SHAFT), xp(relic, Skill.FLETCHING)], [2147483647 - 14, before]);
});

test("Production Master: its activities all at once, ammunition ten at a time; no boost and no extra product", () => {
  const who = cases(MASTER, 5);
  assert.equal(actions(who.relic, Skill.SMITHING, "smith"), 28);
  assert.equal(actions(who.relic, Skill.FLETCHING, "arrows"), 10, "ammunition capped at 10x");
  assert.equal(actions(who.relic, Skill.FLETCHING, "darts"), 10);
  assert.equal(actions(who.relic, Skill.CRAFTING, "amethyst"), 28, "amethyst (10 December 2024)");
  assert.equal(actions(who.relic, Skill.CRAFTING, "weaving"), 1);
  assert.equal(boost(who.relic, Skill.SMITHING), 0, "no level boost");
  const rolls = [0.1];
  Math.random = () => rolls.shift() ?? 0.5;
  emit("skills:produced", { player: who.relic, skill: Skill.SMITHING, itemId: I.IRON_BAR, amount: 1, xp: 12.5 });
  assert.equal(banked(who.relic, I.IRON_BAR), 0, "no extra product");
  for (const player of others(who)) {
    assert.equal(actions(player, Skill.FLETCHING, "arrows"), 1, `${player.getUsername()} one at a time`);
    assert.equal(actions(player, Skill.SMITHING, "smith"), 1);
  }
});

test("Trailblazer 2020's Production Master batches its Wiki list only: logs and bolt tips, not arrows, pies or amethyst; a potion with a stackable secondary too", () => {
  const who = cases({ 0: 2 }, 2); // tier 0, its second relic
  assert.equal(actions(who.relic, Skill.SMITHING, "smith"), 28);
  assert.equal(actions(who.relic, Skill.FLETCHING, "logs"), 28);
  assert.equal(actions(who.relic, Skill.FLETCHING, "boltTips"), 28);
  assert.equal(actions(who.relic, Skill.FLETCHING, "arrows"), 1, "no ammunition (Raging Echoes' list)");
  assert.equal(actions(who.relic, Skill.FLETCHING, "darts"), 1);
  assert.equal(actions(who.relic, Skill.FLETCHING, "stringing"), 1);
  assert.equal(actions(who.relic, Skill.COOKING, "pie"), 1);
  assert.equal(actions(who.relic, Skill.CRAFTING, "amethyst"), 1);
  const stackable = { ingredients: [{ id: 995 }] }; // coins stand in for a stackable secondary
  assert.equal(actions(who.relic, Skill.HERBLORE, "mix", stackable), 28, "2020 batches those potions too");
  const echoes = character("echoes", "league", MASTER, 5);
  assert.equal(actions(echoes, Skill.FLETCHING, "arrows"), 10, "Raging Echoes keeps its own list");
  assert.equal(actions(echoes, Skill.HERBLORE, "mix", stackable), 1, "and its stackable-secondary rule");
});

test("Friendly Forager: the pouch finds a herb on gathering, every 9 ticks, within level + 25 and 30 of each; Check, Fill, Withdraw", () => {
  const who = cases(FORAGER, 5);
  const pouch = I.FORAGERS_POUCH;
  for (const player of Object.values(who)) player.getInventory().adds(pouch, 1);
  const skills = who.relic.getSkillManager();
  skills.setMaxLevels(Skill.HERBLORE, 1, false);
  skills.setCurrentLevels(Skill.HERBLORE, 1, false);
  const held = (player) => player.getAttribute(FORAGER_STORE) ?? {};
  const total = (player) => Object.values(held(player)).reduce((sum, amount) => sum + amount, 0);
  const herbs = emit("herblore:herbs", { herbs: [] }).herbs;
  assert.ok(herbs.length > 10, "Herblore lists its herbs");

  cycle = 100;
  emit("mining:success", { player: who.relic });
  assert.equal(total(who.relic), 1, "a herb on a gathering action");
  const found = Number(Object.keys(held(who.relic))[0]);
  assert.ok(herbs.find((herb) => herb.grimyId === found).level <= 26, "one a level 1 player could clean at level 26");
  emit("fishing:success", { player: who.relic });
  assert.equal(total(who.relic), 1, "not again within 9 ticks");
  cycle = 109;
  emit("woodcutting:success", { player: who.relic });
  assert.equal(total(who.relic), 2, "again after 9");
  cycle = 118;
  emit("hunter:success", { player: who.relic });
  assert.equal(total(who.relic), 3);
  for (const player of others(who)) {
    cycle += 10;
    emit("mining:success", { player });
    assert.equal(total(player), 0, `${player.getUsername()} finds nothing`);
  }

  const guam = obj("unidentified_guam");
  who.relic.getInventory().adds(guam, 5);
  itemActions.get("Forager's pouch").Fill({ player: who.relic });
  assert.equal(who.relic.getInventory().getAmount(guam), 0, "Fill takes the grimy herbs");
  assert.ok(held(who.relic)[guam] >= 5);
  const messages = [];
  who.relic.sendMessage = (text) => messages.push(text);
  itemActions.get("Forager's pouch").Check({ player: who.relic });
  assert.match(messages.at(-1), /^\d+ x Grimy /, "as recorded: the header, then a line per herb, as the item is named");
  assert.ok(messages.includes("You look in your forager's pouch and see:"));
  const inPouch = total(who.relic);
  itemActions.get("Forager's pouch").Withdraw({ player: who.relic });
  hooks.onInterfaceActionClick({ player: who.relic, buttonId: (187 << 16) | 3, action: 0, handled: false });
  assert.equal(total(who.relic), 0, "Withdraw's Empty Pouch empties it");
  const notedGuam = core.ItemDefinition.forId(guam).getNoteId();
  assert.ok(who.relic.getInventory().getAmount(notedGuam) >= 5, "as notes");
  assert.ok(inPouch >= 8);
  // Equipment-tab Withdraw-all (param 456) empties it too; Withdraw-last with none yet says it is empty.
  who.relic.getInventory().add(new core.Item(guam, 3));
  itemActions.get("Forager's pouch").Fill({ player: who.relic });
  assert.ok(total(who.relic) > 0);
  itemActions.get("Forager's pouch")["Withdraw-all"]({ player: who.relic });
  assert.equal(total(who.relic), 0, "worn Withdraw-all empties the pouch");
  // Withdraw-last with a full pouch and no herb picked yet opens the Withdraw menu, not the empty line; after a pick it repeats it.
  who.relic.getInventory().add(new core.Item(guam, 4));
  itemActions.get("Forager's pouch").Fill({ player: who.relic });
  const before = total(who.relic);
  assert.ok(before > 0);
  const lastMessages = [];
  who.relic.sendMessage = (text) => lastMessages.push(text);
  itemActions.get("Forager's pouch")["Withdraw-last"]({ player: who.relic });
  assert.ok(!lastMessages.includes("The herb sack is empty."), "no false empty line");
  assert.equal(total(who.relic), before, "the menu withdraws nothing by itself");
  assert.equal(who.relic.getInterfaceId(), 187, "the Withdraw menu opened");
  hooks.onInterfaceActionClick({ player: who.relic, buttonId: (187 << 16) | 3, action: 0, handled: false });
  assert.equal(total(who.relic), 0, "Empty Pouch empties it");

  const contents = { [guam]: 30 };
  const lowHerbs = herbs.filter((herb) => herb.level <= 26).map((herb) => herb.grimyId);
  for (const id of lowHerbs) contents[id] = 30;
  who.relic.setAttribute(FORAGER_STORE, contents);
  cycle = 500;
  emit("mining:success", { player: who.relic });
  assert.equal(total(who.relic), lowHerbs.length * 30, "every herb it could give is full: nothing more");
});

test("Friendly Forager: the pouch's Check order, Fill lines, Withdraw menu, bank Empty and full-pouch find, as recorded", (t) => {
  const player = character("pouch-options", "league", FORAGER, 5);
  player.getInventory().adds(I.FORAGERS_POUCH, 1);
  const pouch = player.getInventory().getItems().find((item) => item?.getId() === I.FORAGERS_POUCH);
  const messages = [];
  const scripts = [];
  player.sendMessage = (text) => messages.push(["game", text]);
  const sender = new Proxy({}, {
    get: (target, key) => {
      if (key === "sendTypedMessage") return (type, text) => (messages.push(["spam", text]), sender);
      if (key === "sendClientScript") return (...args) => (scripts.push(args), sender);
      if (key === "sendEnterAmountPrompt") return (title) => (scripts.push([108, title]), sender);
      return () => sender;
    },
  });
  player.getPacketSender = () => sender;
  const pouchAction = (option) => itemActions.get("Forager's pouch")[option]({ player });
  const choose = (action) => hooks.onInterfaceActionClick({ player, buttonId: (187 << 16) | 3, action, handled: false });
  const guam = obj("unidentified_guam"), huasca = obj("unidentified_huasca"), torstol = obj("unidentified_torstol");
  const note = (id) => core.ItemDefinition.forId(id).getNoteId();
  const lines = () => messages.splice(0).map(([type, text]) => `${type}: ${text}`);

  pouchAction("Check");
  assert.deepEqual(lines(), ["game: You look in your forager's pouch and see:", "game: The herb sack is empty."], "empty: the header, then the herb sack's line");
  player.setAttribute(FORAGER_STORE, { [huasca]: 9, [torstol]: 12, [guam]: 23 });
  pouchAction("Check");
  assert.deepEqual(lines(), ["game: You look in your forager's pouch and see:", "game: 23 x Grimy guam leaf", "game: 12 x Grimy torstol", "game: 9 x Grimy huasca"], "the herb sack's order, huasca last");

  pouchAction("Fill");
  assert.deepEqual(lines(), ["game: You have no grimy herbs in your inventory that can be stored in the sack."]);
  player.getInventory().adds(guam, 3);
  pouchAction("Fill");
  assert.deepEqual(lines(), ["spam: You search your inventory for herbs appropriate to put in the sack...", "spam: You add the herbs to your sack."]);
  assert.equal(player.getAttribute(FORAGER_STORE)[guam], 26);

  pouchAction("Withdraw");
  const menu = scripts.find(([id]) => id === 217);
  assert.equal(menu[1], "Withdraw Herb");
  assert.equal(menu[2], "Empty Pouch | Guam - 26 | Marentill - 0 | Tarromin - 0 | Harralander - 0 | Ranarr - 0 | Toadflax - 0 | Irit - 0 | Avantoe - 0 | Kwuarm - 0 | Snapdragon - 0 | Cadantine - 0 | Lantadyme - 0 | Dwarf Weed - 0 | Torstol - 12 | Huasca - 9 | Exit");
  assert.equal(lines().length, 0, "the menu sends no line");
  choose(14);
  assert.deepEqual(scripts.at(-1), [108, "How many would you like to withdraw?"], "a herb asks how many");
  player.getEnteredAmountAction().execute(30);
  assert.deepEqual(lines(), ["game: You withdraw 12 Grimy torstol from the pouch."], "at most what it holds");
  assert.equal(player.getInventory().getAmount(note(torstol)), 12, "as notes");
  assert.equal(player.getAttribute(FORAGER_STORE)[torstol], undefined);
  pouchAction("Withdraw");
  choose(1);
  player.getEnteredAmountAction().execute(5);
  assert.deepEqual(lines(), ["game: You withdraw 5 Grimy guam leaf from the pouch."]);
  assert.equal(player.getAttribute(FORAGER_STORE)[guam], 21);
  pouchAction("Withdraw");
  choose(2);
  player.getEnteredAmountAction().execute(30);
  assert.deepEqual(lines(), ["game: You don't have any Grimy marrentill in your pouch."], "a herb at 0");
  pouchAction("Withdraw");
  choose(16);
  assert.equal(lines().length, 0, "Exit only closes");
  assert.deepEqual(player.getAttribute(FORAGER_STORE), { [guam]: 21, [huasca]: 9 });
  pouchAction("Withdraw");
  choose(0);
  assert.deepEqual(lines(), ["spam: You rummage around to see if you can extract any herbs from your herb sack."], "Empty Pouch");
  assert.equal(player.getInventory().getAmount(note(guam)), 26);
  assert.equal(player.getInventory().getAmount(note(huasca)), 9);
  assert.deepEqual(player.getAttribute(FORAGER_STORE), {});

  t.mock.method(core.Bank, "isOpen", () => true);
  const bankOp = (op) => emit(core.Bank.INVENTORY_OP_EVENT, { player, item: pouch, slot: player.getInventory().getItems().indexOf(pouch), op, handled: false });
  assert.equal(bankOp(9).handled, true, "the bank's Empty is the pouch's, not Wear");
  assert.deepEqual(lines(), ["game: The herb sack is empty."]);
  player.setAttribute(FORAGER_STORE, { [guam]: 4, [torstol]: 7 });
  bankOp(9);
  assert.equal(lines().length, 0, "silently");
  assert.equal(banked(player, guam), 4, "unnoted, into the bank");
  assert.equal(banked(player, torstol), 7);
  assert.deepEqual(player.getAttribute(FORAGER_STORE), {});
  assert.equal(bankOp(2).handled, false, "other bank ops as usual");
  const searchTab = player.getBank(core.Bank.BANK_SEARCH_TAB_INDEX), currentTab = player.getBank(player.getCurrentBankTab());
  const searchRefresh = t.mock.method(searchTab, "refreshItems", () => searchTab);
  const tabRefresh = t.mock.method(currentTab, "refreshItems", () => currentTab);
  player.setSearchingBank(true);
  player.setAttribute(FORAGER_STORE, { [guam]: 2 });
  bankOp(9);
  player.setSearchingBank(false);
  assert.equal(banked(player, guam), 6);
  assert.equal(searchRefresh.mock.callCount(), 1, "with a bank search open, the search results are redrawn");
  assert.equal(tabRefresh.mock.callCount(), 0, "and the tab is not drawn over them");
  bankOp(9);
  assert.equal(tabRefresh.mock.callCount(), 0, "an empty pouch redraws nothing");
  assert.deepEqual(lines(), ["game: The herb sack is empty."]);
  player.setAttribute(FORAGER_STORE, { [guam]: 1 });
  bankOp(9);
  assert.equal(tabRefresh.mock.callCount(), 1, "without a search, the current tab");
  assert.equal(searchRefresh.mock.callCount(), 1);
  searchRefresh.mock.restore();
  tabRefresh.mock.restore();

  const skills = player.getSkillManager();
  skills.setMaxLevels(Skill.HERBLORE, 1, false);
  skills.setCurrentLevels(Skill.HERBLORE, 1, false);
  const full = {};
  for (const herb of emit("herblore:herbs", { herbs: [] }).herbs.filter((herb) => herb.level <= 26)) full[herb.grimyId] = 30;
  player.setAttribute(FORAGER_STORE, full);
  cycle = 2000;
  emit("mining:success", { player });
  assert.deepEqual(lines(), ["spam: You found a herb, but you have no room for it in your Forager's Pouch!"], "every herb it could find is full");
  emit("mining:success", { player });
  assert.equal(lines().length, 0, "on the find's cooldown");
  cycle = 2009;
  emit("mining:success", { player });
  assert.equal(lines().length, 1);
});

test("Friendly Forager: a secondary kept 90% of the time, a 3-dose potion made with 4 doses; herbs, crystal dust and unfinished potions as usual", () => {
  const who = cases(FORAGER, 5);
  const rolls = [];
  Math.random = () => rolls.shift() ?? 0.5;
  const mix = (player, product, ingredients, roll) => {
    rolls.length = 0;
    rolls.push(roll, roll, roll, roll);
    const recipe = { product, productId: obj(product), ingredients: ingredients.map(([name, count]) => ({ id: obj(name), count })) };
    return emit("herblore:mix", { player, recipe, consume: recipe.ingredients.map((item) => ({ ...item })), productId: recipe.productId });
  };
  const attack = mix(who.relic, "3dose1attack", [["guamvial", 1], ["eye_of_newt", 1]], 0.2);
  assert.deepEqual(attack.consume.map((item) => item.count), [1, 0], "a 20 keeps the eye of newt; the unfinished potion goes");
  assert.equal(attack.productId, obj("4dose1attack"), "4 doses");
  assert.deepEqual(mix(who.relic, "3dose1attack", [["guamvial", 1], ["eye_of_newt", 1]], 0.95).consume.map((item) => item.count), [1, 1], "a 95 uses it");
  assert.equal(mix(who.relic, "3dosestamina", [["3dose2energy",1],["amylase",3]], 0.95).productId, obj("3dosestamina"), "an upgrade of a dosed potion keeps its doses");
  assert.deepEqual(mix(who.relic, "guamvial", [["guam_leaf", 1], ["vial_water", 1]], 0.2).consume.map((item) => item.count), [1, 1], "an unfinished potion's herb is not a secondary");
  assert.deepEqual(mix(who.relic, "4dose2combat", [["4dose2attack", 1], ["4dose2defense", 1], ["4dose2strength", 1], ["torstolvial", 1]], 0.2).consume.map((item) => item.count),
    [1, 1, 1, 0], "a super combat's torstol potion (unf) is kept (Wiki)");
  assert.deepEqual(mix(who.relic, "4dosedivineattack", [["4dose2attack", 1], ["prif_crystal_shard_crushed", 1]], 0.2).consume.map((item) => item.count),
    [1, 1], "crystal dust never is (Wiki)");
  for (const player of others(who)) {
    const usual = mix(player, "3dose1attack", [["guamvial", 1], ["eye_of_newt", 1]], 0.2);
    assert.deepEqual([usual.consume.map((item) => item.count), usual.productId], [[1, 1], obj("3dose1attack")], `${player.getUsername()} as usual`);
  }
});

test("Friendly Forager with Prescription goggles: a torstol potion (unf) the goggles already kept keeps one vial, not two", () => {
  const Shared = require("../plugins/minigames/mixology/Shared.Mixology");
  const Goggles = require("../plugins/minigames/mixology/Goggles.Mixology");
  Shared.bind({ core, emitCustomEvent() {} });
  const player = cases(FORAGER, 5).relic;
  player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(obj("mm_alchemist_hat"), 1));
  Math.random = () => 0.05; // both rolls win: the goggles' 10% and the relic's 90%
  const ingredients = ["4dose2attack", "4dose2defense", "4dose2strength", "torstolvial"].map((name) => ({ id: obj(name), count: 1 }));
  const request = {
    player, recipe: { product: "4dose2combat", productId: obj("4dose2combat"), ingredients }, productId: obj("4dose2combat"),
    consume: ingredients.map((item) => ({ ...item })), returns: [{ id: obj("vial_empty"), count: 3 }],
  };
  Goggles.saveSecondaries(request); // the goggles answer first
  emit("herblore:mix", request);
  assert.deepEqual(request.consume.map((item) => item.count), [1, 1, 1, 0], "the torstol potion (unf) is kept");
  assert.equal(request.returns[0].count, 2, "its vial is kept once: two vials back, not one");
});

test("Friendly Forager with Prescription goggles: the chances add, so every secondary is kept", () => {
  const Shared = require("../plugins/minigames/mixology/Shared.Mixology");
  const Goggles = require("../plugins/minigames/mixology/Goggles.Mixology");
  Shared.bind({ core, emitCustomEvent() {} });
  Goggles({ onCustomEvent: (name, handler) => { if (name !== "herblore:mix") (custom[name] ??= []).push(handler); } });
  const player = cases(FORAGER, 5).relic;
  const ingredients = [{ id: obj("guamvial"), count: 1 }, { id: obj("eye_of_newt"), count: 1 }];
  const mix = () => emit("herblore:mix", {
    player, recipe: { product: "3dose1attack", productId: obj("3dose1attack"), ingredients }, productId: obj("3dose1attack"),
    consume: ingredients.map((item) => ({ ...item })),
  }).consume.map((item) => item.count);
  Math.random = () => 0.95; // loses the relic's 90% alone
  assert.deepEqual(mix(), [1, 1], "without the goggles");
  player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(obj("mm_alchemist_hat"), 1));
  assert.deepEqual(mix(), [1, 0], "90% + 10%");
});

test("through Herblore's own cleaning: one click cleans every grimy herb of the kind for Production Master, one for the others", () => {
  require("../plugins/skills/herblore/Cleaning.Herblore")(new Proxy({ core }, {
    get: (target, key) => (key in target ? target[key] : (handler) => { if (key === "onItemFirstAction") hooks.cleanHerb = handler; }),
  }));
  const who = cases(MASTER, 5);
  const grimy = obj("unidentified_guam");
  const clean = obj("guam_leaf");
  for (const player of Object.values(who)) {
    const skills = player.getSkillManager();
    skills.setMaxLevels(Skill.HERBLORE, 10, false);
    skills.setCurrentLevels(Skill.HERBLORE, 10, false);
    player.getInventory().adds(grimy, 1).adds(grimy, 1).adds(grimy, 1);
    const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === grimy);
    hooks.cleanHerb({ player, itemId: grimy, slot });
  }
  assert.deepEqual([who.relic.getInventory().getAmount(clean), who.relic.getInventory().getAmount(grimy)], [3, 0], "all three at once");
  for (const player of others(who)) {
    assert.deepEqual([player.getInventory().getAmount(clean), player.getInventory().getAmount(grimy)], [1, 2], `${player.getUsername()} cleans one`);
  }
});

test("through the skills' own loops: a smithing session, a crafting loop and a potion mix, all at once for the relic only", () => {
  const tasks = [];
  const loopApi = {
    core, emitCustomEvent: (name, payload) => emit(name, payload),
    getTaskManager: () => ({ submit: (task) => tasks.push(task) }), onServerStartup: (start) => start(),
  };
  require("../plugins/skills/smithing/Core.Smithing").init(loopApi);
  const Sessions = require("../plugins/skills/smithing/Sessions.Smithing");
  Sessions(loopApi);
  const who = cases(MASTER, 5);
  const everyone = Object.values(who);
  const smithed = new Map(everyone.map((player) => [player, 0]));
  for (const player of everyone) {
    Sessions.start(player, { type: "smith", remaining: 5, interval: 1, step: () => { smithed.set(player, smithed.get(player) + 1); return true; } });
  }
  tasks[0].execute();
  assert.equal(smithed.get(who.relic), 5, "the relic's five bars in the first cycle");
  for (const player of others(who)) assert.equal(smithed.get(player), 1, `${player.getUsername()} one a cycle`);
  for (const player of everyone) Sessions.stop(player, false);
  let glass = 0;
  Sessions.start(who.relic, { type: "smelt", skill: Skill.CRAFTING, remaining: 5, interval: 1, step: () => { glass++; return true; } });
  tasks[0].execute();
  Sessions.stop(who.relic, false);
  assert.equal(glass, 1, "molten glass is Crafting, not on the list");

  const Shared = require("../plugins/skills/crafting/Shared.Crafting");
  Shared.attach(loopApi);
  const cut = new Map(everyone.map((player) => [player, 0]));
  const before = tasks.length;
  for (const player of everyone) {
    Shared.startMaking(player, {
      amount: 6, startTick: 0, firstTick: 1, interval: 1, kind: "gems",
      has: () => cut.get(player) < 4, make: () => { cut.set(player, cut.get(player) + 1); return true; },
    });
  }
  for (const task of tasks.slice(before)) task.execute();
  assert.equal(cut.get(who.relic), 4, "all four uncut gems, stopping when they run out");
  for (const player of others(who)) assert.equal(cut.get(player), 1, `${player.getUsername()} one a cycle`);

  let mixHandler;
  require("../plugins/skills/herblore/Mixing.Herblore")(new Proxy({ core }, {
    get: (target, key) => (key in target ? target[key] : (handler) => { if (key === "onItemOnItem") mixHandler = handler; }),
  }));
  const rolls = [];
  Math.random = () => rolls.shift() ?? 0.5;
  const ingredients = ["4dose2attack", "4dose2defense", "4dose2strength", "torstolvial"].map(obj);
  const brew = (player) => {
    const skills = player.getSkillManager();
    skills.setMaxLevels(Skill.HERBLORE, 90, false);
    skills.setCurrentLevels(Skill.HERBLORE, 90, false);
    for (const id of ingredients) player.getInventory().adds(id, 1);
    rolls.length = 0;
    rolls.push(0.2, 0.2, 0.2, 0.2);
    mixHandler({ player, usedItemId: obj("torstolvial"), usedWithItemId: obj("4dose2attack"), handled: false });
    const inventory = player.getInventory();
    return [inventory.getAmount(obj("4dose2combat")), inventory.getAmount(obj("torstolvial")), inventory.getAmount(obj("vial_empty"))];
  };
  const forager = cases(FORAGER, 5);
  assert.deepEqual(brew(forager.relic), [1, 1, 2], "the torstol potion (unf) is kept with its vial: two vials back, not three");
  for (const player of others(forager)) assert.deepEqual(brew(player), [1, 0, 3], `${player.getUsername()} as usual`);

  // The haemostatic dressing's primary is the poultice: always used; only the cotton yarn may be kept.
  const dress = (player, roll) => {
    const skills = player.getSkillManager();
    skills.setMaxLevels(Skill.HERBLORE, 90, false);
    skills.setCurrentLevels(Skill.HERBLORE, 90, false);
    const inventory = player.getInventory();
    inventory.resetItems();
    inventory.adds(obj("haemostatic_poultice"), 1).adds(obj("cotton_yarn"), 1);
    rolls.length = 0;
    rolls.push(roll, roll, roll, roll);
    mixHandler({ player, usedItemId: obj("cotton_yarn"), usedWithItemId: obj("haemostatic_poultice"), handled: false });
    return [inventory.getAmount(obj("haemostatic_poultice")), inventory.getAmount(obj("cotton_yarn")),
      inventory.getAmount(obj("4dosehaemostaticdressing")), inventory.getAmount(obj("3dosehaemostaticdressing"))];
  };
  assert.deepEqual(dress(forager.relic, 0.2), [0, 1, 1, 0], "a 20 keeps the yarn; the poultice is used; four doses");
  assert.deepEqual(dress(forager.relic, 0.95), [0, 0, 1, 0], "a 95 uses both");
  for (const player of others(forager)) assert.deepEqual(dress(player, 0.2), [0, 0, 0, 1], `${player.getUsername()} as usual`);

  // Supercompost ("supercompost_potion_3" in the data) comes as Compost potion(4).
  const compost = (player) => {
    const skills = player.getSkillManager();
    skills.setMaxLevels(Skill.HERBLORE, 90, false);
    skills.setCurrentLevels(Skill.HERBLORE, 90, false);
    const inventory = player.getInventory();
    inventory.resetItems();
    inventory.adds(obj("harralandervial"), 1).adds(obj("fossil_volcanic_ash"), 1);
    rolls.length = 0;
    rolls.push(0.95, 0.95);
    mixHandler({ player, usedItemId: obj("fossil_volcanic_ash"), usedWithItemId: obj("harralandervial"), handled: false });
    return [inventory.getAmount(obj("supercompost_potion_4")), inventory.getAmount(obj("supercompost_potion_3"))];
  };
  assert.deepEqual(compost(forager.relic), [1, 0], "the fourth dose");
  for (const player of others(forager)) assert.deepEqual(compost(player), [0, 1], `${player.getUsername()} as usual`);
});

test("Friendly Forager: Demonic Pacts' pouch holds 100 of each herb (Wiki, 15 April 2026), Raging Echoes' 30", () => {
  const guam = obj("unidentified_guam");
  for (const [league, cap] of [[6, 100], [5, 30]]) {
    const player = character(`pouch-cap-${league}`, "league", FORAGER, league);
    player.getInventory().adds(I.FORAGERS_POUCH, 1);
    const pouch = player.getInventory().getItems().find((item) => item?.getId() === I.FORAGERS_POUCH);
    player.setAttribute(FORAGER_STORE, { [guam]: cap - 10 });
    player.getInventory().adds(guam, 20);
    itemActions.get("Forager's pouch").Fill({ player });
    assert.equal(player.getAttribute(FORAGER_STORE)[guam], cap, `league ${league}: full`);
    assert.equal(player.getInventory().getAmount(guam), 10, "the rest stay out");
  }
});

// Plugins load by path, so the amulet of chemistry (plugins/items) answers "herblore:mix" before the league
// relics (plugins/modes). Wiki (Amulet of chemistry): it "provides no benefit when making potions that always
// output 4 doses"; Friendly Forager makes every such potion with 4 doses, so its dose costs no charge.
test("Friendly Forager with an amulet of chemistry answering first: the relic's fourth dose spends no charge", (t) => {
  const Amulet = require("../plugins/items/AmuletOfChemistry.plugin");
  const attack = ["1dose1attack", "2dose1attack", "3dose1attack", "4dose1attack"].map(obj);
  Amulet._test.initialize({ core, emitCustomEvent(name, request) {
    const doses = attack.indexOf(request.itemId) + 1;
    if (name === "potions:dose-family" && doses > 0) request.family = { doses, byDose: [0, ...attack] };
  } });
  const mixListeners = custom["herblore:mix"];
  const madeListeners = custom["herblore:made"];
  custom["herblore:mix"] = [Amulet._test.onMix, ...(mixListeners ?? [])];
  custom["herblore:made"] = [Amulet._test.onMade, ...(madeListeners ?? [])];
  t.after(() => { custom["herblore:mix"] = mixListeners; custom["herblore:made"] = madeListeners; });
  let mixHandler;
  require("../plugins/skills/herblore/Mixing.Herblore")(new Proxy({ core }, {
    get: (target, key) => (key in target ? target[key] : (handler) => { if (key === "onItemOnItem") mixHandler = handler; }),
  }));
  const brew = (player) => {
    player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.AMULET_OF_CHEMISTRY, 1));
    const skills = player.getSkillManager();
    skills.setMaxLevels(Skill.HERBLORE, 10, false);
    skills.setCurrentLevels(Skill.HERBLORE, 10, false);
    const inventory = player.getInventory();
    inventory.resetItems();
    inventory.adds(obj("guamvial"), 1).adds(obj("eye_of_newt"), 1);
    mixHandler({ player, usedItemId: obj("eye_of_newt"), usedWithItemId: obj("guamvial"), handled: false });
    return [inventory.getAmount(attack[3]), player.getAttribute(Amulet._test.CHARGES_ATTRIBUTE) ?? Amulet._test.MAX_CHARGES];
  };
  const forager = cases(FORAGER, 5);
  Math.random = () => 0.01; // the amulet's 5% wins
  assert.deepEqual(brew(forager.relic), [1, 5], "the relic's 4 doses; the amulet keeps all five charges");
  assert.deepEqual(brew(forager.main), [1, 4], "without the relic the amulet's dose costs a charge");
});

test("Friendly Forager: destroying the pouch keeps its herbs, which a replacement pouch still holds (Wiki: Leagues Tutor)", () => {
  const player = character("pouch-destroy", "league", FORAGER, 5);
  const guam = obj("unidentified_guam");
  player.getInventory().adds(I.FORAGERS_POUCH, 1);
  player.setAttribute(FORAGER_STORE, { [guam]: 7 });
  player.getInventory().delete(I.FORAGERS_POUCH, 1);
  assert.equal(player.getInventory().getAmount(I.FORAGERS_POUCH), 0, "destroyed");
  player.getInventory().adds(I.FORAGERS_POUCH, 1);
  const messages = [];
  player.sendMessage = (text) => messages.push(text);
  itemActions.get("Forager's pouch").Check({ player });
  assert.ok(messages.includes("7 x Grimy guam leaf"), "the replacement shows the herbs");
});

test("Friendly Forager: herbs left in an old pouch's meta move to the player at login, once, and show in Check", () => {
  const player = character("pouch-migrate", "league", FORAGER, 5);
  const guam = obj("unidentified_guam");
  player.getInventory().adds(I.FORAGERS_POUCH, 1);
  const pouch = player.getInventory().getItems().find((item) => item?.getId() === I.FORAGERS_POUCH);
  pouch.setMetaValue(FORAGER_STORE, { [guam]: 7 });
  // Through the login hook, as the server calls it (the event carries the player).
  const login = () => hooks.onPlayerLogin({ player, username: "pouch-migrate", isNewAccount: false, profile: "league" });
  login();
  assert.equal(player.getAttribute(FORAGER_STORE)[guam], 7, "the herbs are the player's now");
  assert.ok(!pouch.getMetaValue(FORAGER_STORE), "the old meta is cleared");
  login();
  assert.equal(player.getAttribute(FORAGER_STORE)[guam], 7, "a second login adds nothing");
  const messages = [];
  player.sendMessage = (text) => messages.push(text);
  itemActions.get("Forager's pouch").Check({ player });
  assert.ok(messages.includes("7 x Grimy guam leaf"), "Check shows the migrated herbs");
});

test("Production Master carved bolts keep their ammunition batch limit through the recipe menu", () => {
  const Fletching = require("../plugins/skills/fletching/Shared.Fletching");
  Fletching.init({ core, emitCustomEvent: emit, getTaskManager: () => core.TaskManager });
  Math.random = () => 0.99;
  for (const [material, product] of [["KEBBIT_SPIKE", "KEBBIT_BOLTS"], ["LONG_KEBBIT_SPIKE", "LONG_KEBBIT_BOLTS"],
    ["SUNLIGHT_ANTELOPE_ANTLER", "SUNLIGHT_ANTLER_BOLTS"], ["MOONLIGHT_ANTELOPE_ANTLER", "MOONLIGHT_ANTLER_BOLTS"]]) {
    const p = character("carve", "league", MASTER, 5);
    p.getSkillManager().setMaxLevels(Skill.FLETCHING, 99, false).setCurrentLevels(Skill.FLETCHING, 99, false);
    p.getInventory().adds(I.CHISEL, 1).adds(I[material], 27);
    let menu;
    const sender = new Proxy({ sendCreationMenu(value) { menu = value; return sender; } }, { get: (target, key) => target[key] ?? (() => sender) });
    p.getPacketSender = () => sender;
    try {
      assert.equal(Fletching.handlePair(p, I.CHISEL, I[material]), true);
      assert.ok(menu?.getItems().includes(I[product]));
      menu.execute(I[product], 27);
      core.TaskManager.process(); core.TaskManager.process();
      assert.equal(p.getInventory().getAmount(I[product]), 120, material);
      assert.equal(p.getInventory().getAmount(I[material]), 17);
      assert.ok(p.getMovementQueue());
    } finally { Fletching.stopFletching(p); p.setRegistered(false); }
  }
});
