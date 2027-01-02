// Run after `yarn build`: node --test tests/league-relics-demonic-pacts.test.cjs
// Demonic Pacts' relics (docs/leagues.md, Wiki Demonic_Pacts_League/Relics): the catalog's items
// from the cache, the unlock's bank-or-Leagues-Tutor rule and lines (237/01098, 01102), the relic
// effect toggles (237/01104), and each relic's effect: it works for a Demonic Pacts character who
// chose it, and not for one without it, a Raging Echoes character with the same slots, or a main
// character. The skills' lookups are answered as their plugins answer them.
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
const { PlayerStatus } = require("../dist/game/model/PlayerStatus");

const DP = 6;
// Demonic Pacts' slots (tier index -> slot), as the cache's league struct 6436 orders them.
const ENDLESS_HARVEST = { 0: 1 };
const BARBARIAN_GATHERING = { 0: 2 };
const ABUNDANCE = { 0: 3 };
const HOTFOOT = { 1: 1 };
const FRIENDLY_FORAGER = { 1: 2 };
const WOODSMAN = { 1: 3 };
const BANK_HEIST = { 2: 1 };
const CONNIVING_CLUES = { 3: 2 };
const NATURES_ACCORD = { 4: 1 };
const LARCENIST = { 4: 2 };
const SOUL_HARVEST = { 4: 3 };
const GRIMOIRE = { 5: 1 };
const ETERNAL_SUSTENANCE = { 5: 2 };
const CULLING_SPREE = { 5: 3 };
const FLOW_STATE = { 6: 1 };
const RELOADED = { 6: 2 };
const EVIL_EYE = { 2: 2 };
const MAP_OF_ALACRITY = { 2: 3 };
const EXECUTIONER = { 7: 1 };
const FLASK_OF_FERVOUR = { 7: 3 };
const TRANSMUTE = { 3: 1 };
const BUTLERS_BELL = { 3: 3 };
const MINION = { 7: 2 };
const TRANSMUTE_AND_FLOW_STATE = { 3: 1, 6: 1 };

let core;
let I;
let Common;
let Unlock;
const hooks = {};
const custom = {};
const itemActions = new Map();
const npcActions = new Map();
/** Chatbox menus sent: { player, title, entries: [[label, action], ...] }. */
const prompts = [];
const realRandom = Math.random;

/** Use the production registration wrapper: named pairs and noted filters are part of the API. */
function productionHandlers(method, registered, args) {
  const start = registered.length;
  try {
    PluginManager.createApi("LeagueRelicFixture")[method](...args);
    return registered.slice(start).map(hook => hook.handler);
  } finally {
    registered.length = start;
  }
}
const itemUseHandlers = (...args) => productionHandlers("onItemOnItem", PluginManager.itemOnItemHooks, args);
const itemOnObjectHandlers = (...args) => productionHandlers("onItemOnObject", PluginManager.itemOnObjectHooks, args);
function materializeUsedItems(event) {
  event.usedItem ??= new core.Item(event.usedItemId, 1);
  event.usedWithItem ??= new core.Item(event.usedWithItemId, 1);
  return event;
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  GameConstants.setWorldProfile("league");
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
    getPluginConfig: (key, fallback) => (key === "league:type" ? DP : fallback),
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
    registerRestingLevelModifier: (modifier) => require("../dist/game/content/skill/SkillManager").SkillManager.registerRestingLevelModifier(modifier),
    registerRangedAmmoHandler() {},
    onItemOnItem: (...args) => {
      for (const handler of itemUseHandlers(...args)) {
        on("onItemOnItem")(event => handler(materializeUsedItems(event)));
      }
    },
    onItemAction: (name, actions) => itemActions.set(name, { ...itemActions.get(name), ...actions }),
    onNpcInteraction: (name, actions) => npcActions.set(name, { ...npcActions.get(name), ...actions }),
    sendMultiChatboxPrompt: (player, title, ...flat) => {
      const entries = [];
      for (let index = 0; index < flat.length; index += 2) entries.push([flat[index], flat[index + 1]]);
      prompts.push({ player, title, entries });
    },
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
  Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
  Unlock = require("../plugins/modes/leaguerelics/Unlock.LeagueRelics");
  // The storage containers (the Knapsack): the Tutor asks storage:owned whether a closed one is owned.
  require("../plugins/items/StorageItems.plugin").register(api);
  // The one-bag rule on pickups: "ground-items:take".
  require("../plugins/items/LootingBag.plugin").register(api);
  require("../plugins/items/StorageItemsMembers.plugin").register(api);
  // The fairy mushroom opens the real fairy ring dials and spirit tree menu.
  require("../plugins/world/FairyRings.plugin").register(api);
  require("../plugins/world/SpiritTrees.plugin").register(api);
  // Mor Ul Rek's inner city: its doors' gate answers the relic teleports' `teleport:destination-refusal`.
  require("../plugins/areas/MorUiRek.plugin").register(api);
  require("../plugins/skills/smithing/Data.Smithing").load(core);
  custom["smithing:bar-for-ore"] = [require("../plugins/skills/smithing/Smelting.Smithing").answerBarForOre];
  custom["cooking:cooked"] = [(request) => { if (request.rawId === I.RAW_SHRIMPS) Object.assign(request, { cookedId: I.SHRIMPS, xp: 30 }); }];
  custom["firemaking:log-xp"] = [(request) => { if (request.logId === I.LOGS) request.xp = 40; }];
});

afterEach(() => {
  Math.random = realRandom;
});

function emit(name, payload) {
  for (const handler of custom[name] ?? []) handler(payload);
  return payload;
}

/** A real player of `profile`, logged in, with the given picks; its messages and varps are kept. */
function character(name, profile, picks = {}, leagueType = DP) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  player.setLocation(new Location(3200, 3200, 0));
  player.setRegistered(true);
  const sent = { messages: [], typed: [], configs: new Map(), varbits: new Map(), scripts: [], interfaces: [], flags: [], sounds: [] };
  const record = {
    sendTypedMessage: (type, text) => sent.typed.push({ type, text }),
    sendSoundEffect: (id, loops, delay) => sent.sounds.push({ id, delay }),
    sendConfig: (id, value) => sent.configs.set(id, value),
    sendVarbit: (id, value) => sent.varbits.set(id, value),
    sendClientScript: (id, ...args) => sent.scripts.push({ id, args }),
    sendInterface: (id) => (sent.interfaces.push(id), player.setInterfaceId(id)),
    sendInterfaceRemoval: () => player.setInterfaceId(-1),
    sendInterfaceFlagsRange: (uid, from, to, flags) => sent.flags.push({ uid, from, to, flags }),
  };
  const sender = new Proxy({}, {
    get: (target, key) => (key === "getVarbit" ? (id) => sent.varbits.get(id) ?? 0
      : key in record ? (...args) => (record[key](...args), sender) : () => sender),
  });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => sent.messages.push(text);
  if (profile === "league") {
    player.setAttribute("league:type", leagueType);
    player.setAttribute("league:relics", picks);
  }
  hooks.onPlayerLogin({ player, username: name, isNewAccount: false, profile });
  return Object.assign(player, { sent });
}

test("Leagues Tutor hands out missing starter supplies and relics through either claim option", () => {
  const player = character("supplies", "league", FRIENDLY_FORAGER);
  const inventory = player.getInventory();
  const manager = player.getDialogueManager();
  const cache = core.CacheDefinitions;
  const npcId = cache.getNpcId("league_6_tutor");
  const beginner = cache.getObjId("beginner_device");
  const master = cache.getObjId("master_device");
  assert.equal(new Set([I.DRAMEN_STAFF, I.SPADE, I.IMPLING_JAR, beginner, master]).size, 5);
  assert.ok(Number.isInteger(beginner) && Number.isInteger(master));
  const [relic] = Unlock.grantedItems(Common.relic(DP, 1, 2));
  const collect = npcActions.get("Leagues Tutor")["Collect-items"];
  const clickAndContinue = () => {
    assert.equal(collect({ player, npcId }), true);
    manager.advance();
    return manager.getCurrent().getText();
  };

  player.getBank(0).adds(I.DRAMEN_STAFF, 1);
  inventory.adds(I.BUCKET, 28);
  assert.match(clickAndContinue(), /enough inventory space/);
  inventory.delete(I.BUCKET, 2);
  assert.match(clickAndContinue(), /receive some items/);
  // The staff comes although one is banked, first of all, then the devices (rsprox 237/01156 t22016, 237/01098 t300).
  assert.deepEqual([I.DRAMEN_STAFF, master, beginner, I.SPADE, I.IMPLING_JAR, relic].map((id) => inventory.getAmount(id)), [1, 1, 0, 0, 0, 0]);
  assert.deepEqual(manager.getCurrent().getItemIds(), [I.DRAMEN_STAFF, master], "one box with both");
  inventory.delete(I.BUCKET, 5);
  const claim = emit("npc-dialogue:action", { player, npcId, text: "Player receives missing items" });
  assert.equal(claim.handled, true);
  assert.deepEqual([I.DRAMEN_STAFF, I.SPADE, I.IMPLING_JAR, beginner, master, relic].map((id) => inventory.getAmount(id)), [2, 1, 1, 1, 1, 1]);
  inventory.delete(I.BUCKET, 1);
  assert.equal(clickAndContinue(), "You receive an item from the Tutor.");
  assert.deepEqual([I.DRAMEN_STAFF, I.SPADE, I.IMPLING_JAR, beginner, master, relic].map((id) => inventory.getAmount(id)), [3, 1, 1, 1, 1, 1], "only the staff again");
  assert.equal(collect({ player: character("normal", "main"), npcId }), false);
  assert.equal(collect({ player, npcId: core.NpcIdentifiers.LEAGUES_TUTOR_2 }), false);
});

test("Leagues Tutor: a closed Knapsack is the Knapsack, so none is owed; a lost one comes back", () => {
  const player = character("knapsack", "league", BARBARIAN_GATHERING);
  const npcId = core.CacheDefinitions.getNpcId("league_6_tutor");
  const open = core.CacheDefinitions.getObjId("barbarian_knapsack");
  const closed = core.CacheDefinitions.getObjId("barbarian_knapsack_closed");
  assert.deepEqual(Unlock.grantedItems(Common.relic(DP, 0, 2)), [open]);
  const { owed } = require("../plugins/modes/leaguerelics/Collect.LeagueRelics");
  const owedKnapsacks = () => owed(player, DP).filter((id) => id === open || id === closed);

  assert.deepEqual(owedKnapsacks(), [open], "lost: the Tutor gives it back");
  player.getBank(0).adds(closed, 1);
  assert.deepEqual(owedKnapsacks(), [], "banked closed: already owned");
  player.getBank(0).delete(closed, 1);
  player.getInventory().adds(closed, 1);
  assert.deepEqual(owedKnapsacks(), [], "carried closed: already owned");
});

/** The owner, a Demonic Pacts character without it, a Raging Echoes character with the same slots, a main character. */
function cases(picks) {
  return {
    relic: character("relic", "league", picks),
    without: character("without", "league", {}),
    other: character("other", "league", picks, 5),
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

function gather(player, itemId, amount, skill, experience = 0) {
  return emit("storage:gather", { player, itemId, amount, stored: 0, skill, xp: experience });
}

/** The toggles component's script trigger for a cache toggle row, its argument a zigzag varint. */
function toggle(player, rowName) {
  let value = core.CacheDefinitions.getDbRowId(rowName) << 1;
  const bytes = [];
  while (value >= 0x80) {
    bytes.push((value & 0x7f) | 0x80);
    value >>>= 7;
  }
  bytes.push(value);
  hooks[`button:${(655 << 16) | 38}`]({ player, scriptTrigger: true, argsData: Int8Array.from(bytes) });
}

test("the catalog's items are the relic structs' (param 2049), unlocked only in a bank or by the Leagues Tutor, with live's lines", () => {
  const tiers = Common.catalog(DP).tiers;
  const grants = (tier, slot) => tiers[tier].relics[slot - 1].grants;
  assert.deepEqual(grants(0, 1), [], "Endless Harvest hands out nothing");
  assert.deepEqual(grants(0, 2), [I.KNAPSACK]);
  assert.deepEqual(grants(1, 1), [I.SEARING_BOOTS]);
  assert.deepEqual(grants(1, 2), [I.FORAGERS_POUCH]);
  assert.deepEqual(grants(2, 1), [I.BANKERS_BRIEFCASE]);
  assert.deepEqual(grants(2, 2), [I.EVIL_EYE]);
  assert.deepEqual(grants(2, 3), [I.MAP_OF_ALACRITY]);
  assert.deepEqual(grants(3, 1), [I.TRANSMUTATION_LEDGER]);
  assert.deepEqual(grants(3, 3), [I.BUTLERS_BELL]);
  assert.deepEqual(grants(4, 1), [I.FAIRY_MUSHROOM]);
  assert.deepEqual(grants(5, 1), [I.ARCANE_GRIMOIRE]);
  assert.deepEqual(grants(7, 1), [I.SAGES_AXE]);
  assert.deepEqual(grants(7, 2), [I.MINION_WHISTLE]);
  assert.deepEqual(grants(7, 3), [I.FLASK_OF_FERVOUR]);
  assert.equal(tiers[1].relics[0].requiresBank, true);

  const player = character("unlock", "league");
  assert.equal(Unlock.unlock(player, 0, 2, { bankOpen: false }), false);
  assert.equal(player.sent.messages.at(-1), "You must be within a bank or near the Leagues Tutor to unlock this as it gives you items.", "237/01102");
  assert.equal(player.getInventory().contains(I.KNAPSACK), false);
  const tutor = { getDefinition: () => ({ getName: () => "Leagues Tutor" }), getLocation: () => new Location(3203, 3200, 0) };
  player.getLocalNpcs = () => [tutor];
  assert.equal(Unlock.unlock(player, 0, 2, { bankOpen: false }), true, "near the Leagues Tutor");
  assert.equal(player.getInventory().contains(I.KNAPSACK), true);
  assert.ok(player.sent.messages.includes("Congratulations, you've unlocked a new Relic: <col=FE206A>Barbarian Gathering</col>."), "237/01098");

  const banker = character("banker", "league");
  assert.equal(Unlock.unlock(banker, 0, 3, { bankOpen: false }), true, "a relic with no item needs no bank");
  assert.deepEqual(Common.chosen(banker), { 0: 3 });
});

test("an item relic unlocks within a bank, its booths or tables a few tiles off, the bank closed (#2449: Aldarin)", () => {
  core.RegionManager.init();
  const away = character("bank-away", "league");
  relocate(away, new Location(1393, 2927, 0));
  assert.equal(Unlock.unlock(away, 0, 2, { bankOpen: false }), false, "Aldarin's bank, 7 tiles from its tables");
  const inside = character("bank-inside", "league");
  relocate(inside, new Location(1398, 2927, 0));
  assert.equal(Unlock.unlock(inside, 0, 2, { bankOpen: false }), true, "Aldarin's bank, by its tables");
  assert.equal(inside.getInventory().contains(I.KNAPSACK), true);
  // 237/01098: an item relic (Friendly Forager) unlocked 3 tiles from the Colosseum's bank tables, the bank closed.
  const colosseum = character("bank-colosseum", "league");
  relocate(colosseum, new Location(1780, 3096, 0));
  assert.equal(Unlock.unlock(colosseum, 0, 2, { bankOpen: false }), true, "the Colosseum's bank (237/01098)");
});

test("the relic toggles flip their cache bit for a holder only, in the row's words, and gate the effect", () => {
  const who = cases(ENDLESS_HARVEST);
  const varp = core.CacheDefinitions.getVarpId("league_relic_effect_toggle_1");
  const row = "league_relic_endless_harvest_toggle_bank";
  toggle(who.relic, row);
  assert.equal(who.relic.sent.configs.get(varp), 1, "bit 0");
  assert.equal(who.relic.sent.messages.at(-1), "<col=ff3045>Endless Harvest - All resources gathered will now be put into your inventory.");
  toggle(who.relic, row);
  assert.equal(who.relic.sent.configs.get(varp), 0);
  assert.equal(who.relic.sent.messages.at(-1), "<col=229628>Endless Harvest - All resources gathered will now be put into your bank.");
  toggle(who.without, row);
  assert.equal(who.without.sent.configs.get(varp), 0, "without the relic the varp is sent back unchanged");
  assert.equal(who.without.sent.messages.length, 0);
  // An inverted row (Transmute's bank toggle) starts off.
  const Toggles = require("../plugins/modes/leaguerelics/Toggles.LeagueRelics");
  assert.equal(Toggles.on(who.relic, "league_relic_transmutation_bank_toggle"), false);
  assert.equal(Toggles.on(who.relic, row), true);
});

test("Endless Harvest (Demonic Pacts): doubled with XP, banked while the toggle is on, and endless rocks and trees", () => {
  const who = cases(ENDLESS_HARVEST);
  const request = gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.equal(request.stored, 1);
  assert.equal(banked(who.relic, I.IRON_ORE), 2);
  // 234/03285 (Grid Master) and a Demonic Pacts video: one spam line a banked gather, with the bank's total.
  assert.deepEqual(who.relic.sent.typed, [{ type: core.ChatType.SPAM, text: "You bank the Iron ore you would have gained, giving you a total of 2." }]);
  who.relic.getBank(core.Bank.getTabForItem(who.relic, I.IRON_ORE)).adds(I.IRON_ORE, 2086);
  gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.equal(who.relic.sent.typed.at(-1).text, "You bank the Iron ore you would have gained, giving you a total of 2,090.", "234/03285's thousands comma");
  toggle(who.relic, "league_relic_endless_harvest_toggle_bank");
  const typedBefore = who.relic.sent.typed.length;
  const unbanked = gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.equal(who.relic.sent.typed.length, typedBefore, "not banked: no line");
  assert.equal(unbanked.stored, 0, "the skill hands the ore over");
  assert.equal(who.relic.getInventory().getAmount(I.IRON_ORE), 1, "the extra to the inventory");
  assert.equal(emit("woodcutting:deplete-tree", { player: who.relic, handled: false }).handled, true);
  assert.equal(emit("mining:deplete-rock", { player: who.relic, handled: false }).handled, true);
  for (const player of others(who)) {
    assert.equal(gather(player, I.IRON_ORE, 1, Skill.MINING, 35).stored, 0);
    assert.equal(emit("mining:deplete-rock", { player, handled: false }).handled, false);
  }
  const trailblazer = character("trailblazer", "league", { 0: 2 }, 4);
  if (Common.hasRelic(trailblazer, "endless-harvest")) {
    assert.equal(emit("mining:deplete-rock", { player: trailblazer, handled: false }).handled, false, "Trailblazer Reloaded's rocks deplete");
  }
});

test("Barbarian Gathering: a second 50% chance, 10% Strength and Agility XP, and bare hands that fish", () => {
  const who = cases(BARBARIAN_GATHERING);
  Math.random = () => 0.4;
  assert.equal(emit("mining:attempt", { player: who.relic, success: false }).success, true);
  assert.equal(emit("woodcutting:attempt", { player: who.relic, success: false }).success, true);
  emit("skills:experience-gained", { player: who.relic, skill: Skill.FISHING, experience: 100, multiplied: true });
  assert.equal(xp(who.relic, Skill.STRENGTH), 10);
  assert.equal(xp(who.relic, Skill.AGILITY), 10);
  const variants = [{ ids: [I.CRYSTAL_HARPOON], level: 71, bonus: 10 }, { ids: [I.HARPOON], level: 35 }];
  assert.equal(emit("fishing:tool", { player: who.relic, variants, variant: null }).variant.level, 1);
  for (const player of others(who)) {
    assert.equal(emit("mining:attempt", { player, success: false }).success, false);
    emit("skills:experience-gained", { player, skill: Skill.FISHING, experience: 100, multiplied: true });
    assert.equal(xp(player, Skill.STRENGTH), 0);
    assert.equal(emit("fishing:tool", { player, variants, variant: null }).variant, null);
  }
});

test("Abundance: coins past the bank's full stack go to the inventory", () => {
  const { relic } = cases(ABUNDANCE);
  toggle(relic, "league_relic_abundance_toggle_coins_inv"); // the bank first
  relic.getBank(0).add(new core.Item(I.COINS, 2147483647 - 5), false);
  emit("skills:experience-gained", { player: relic, skill: Skill.COOKING, experience: 10.5, multiplied: true });
  assert.deepEqual([banked(relic, I.COINS), relic.getInventory().getAmount(I.COINS)], [2147483647 - 5, 21]);
});

// Nothing the relic pays may vanish: what neither the bank nor the inventory takes lands on the floor for the owner.
test("Abundance: coins neither the bank nor the inventory can take fall to the floor, exactly what is left", (t) => {
  const MAX = 2147483647;
  const ground = [];
  let owner = null;
  t.mock.method(core.ItemOnGroundManager, "registers", (player, item) => ground.push([player === owner, item.getId(), item.getAmount()]));
  const pay = (relic) => emit("skills:experience-gained", { player: relic, skill: Skill.COOKING, experience: 10.5, multiplied: true });
  const total = (relic) => banked(relic, I.COINS) + relic.getInventory().getAmount(I.COINS);

  // A full inventory with no coin stack, and a bank at the limit: all 21 fall.
  const full = cases(ABUNDANCE).relic;
  owner = full;
  toggle(full, "league_relic_abundance_toggle_coins_inv");
  full.getBank(0).add(new core.Item(I.COINS, MAX), false);
  while (full.getInventory().getFreeSlots() > 0) full.getInventory().add(new core.Item(1205, 1), false);
  pay(full);
  assert.deepEqual([total(full), ground], [MAX, [[true, I.COINS, 21]]]);

  // An inventory stack near the limit takes part of them: 5 stack, 16 fall, none twice.
  ground.length = 0;
  const near = cases(ABUNDANCE).relic;
  owner = near;
  toggle(near, "league_relic_abundance_toggle_coins_inv");
  near.getBank(0).add(new core.Item(I.COINS, MAX), false);
  near.getInventory().add(new core.Item(I.COINS, MAX - 5), false);
  pay(near);
  assert.deepEqual([near.getInventory().getAmount(I.COINS), ground], [MAX, [[true, I.COINS, 16]]]);
});
test("Abundance: a visible +10 to non-combat skills, 2 more XP a drop, and 2 coins an XP to the inventory (the bank when toggled)", () => {
  const who = cases(ABUNDANCE);
  const skills = (player) => player.getSkillManager();
  const current = (player, skill) => skills(player).getCurrentLevel(skill);
  // 233/246 Leagues VI recordings: every non-combat skill at base + 10, combat skills unboosted.
  for (const skill of [Skill.COOKING, Skill.SLAYER, Skill.SAILING]) {
    assert.equal(current(who.relic, skill), skills(who.relic).getMaxLevel(skill) + 10, `${skill.getName()} at base + 10 from login`);
    assert.equal(skills(who.relic).getRestingLevel(skill), skills(who.relic).getMaxLevel(skill) + 10, "decay and restoration settle there");
  }
  for (const skill of [Skill.ATTACK, Skill.HITPOINTS, Skill.PRAYER]) {
    assert.equal(current(who.relic, skill), skills(who.relic).getMaxLevel(skill), `${skill.getName()} is not boosted`);
    assert.equal(skills(who.relic).getRestingLevel(skill), skills(who.relic).getMaxLevel(skill));
  }
  assert.equal(emit("skills:level-boost", { player: who.relic, skill: Skill.COOKING, boost: 0 }).boost, 0, "nothing more on a skill's check: it reads the boosted level");
  emit("league:login", { player: who.relic, league: DP });
  assert.equal(current(who.relic, Skill.COOKING), skills(who.relic).getMaxLevel(Skill.COOKING) + 10, "a relog adds nothing twice");
  const late = character("abundance-late", "league");
  assert.equal(current(late, Skill.FISHING), 1);
  late.setAttribute("league:relics", { ...ABUNDANCE });
  emit("league:relic-unlocked", { player: late, league: DP, tier: 0, slot: 3, relic: "abundance" });
  assert.equal(current(late, Skill.FISHING), 11, "the unlock raises it at once");
  assert.equal(current(late, Skill.STRENGTH), 1);
  skills(late).addExperience(Skill.FISHING, 83 - xp(late, Skill.FISHING));
  assert.equal(skills(late).getMaxLevel(Skill.FISHING), 2);
  assert.equal(current(late, Skill.FISHING), 12, "a level-up keeps the boost");
  // A death (PlayerDeath -> resetAttributes) sets every level back to where it rests, the boost kept.
  skills(late).setCurrentLevel(Skill.FISHING, 5, false);
  late.resetAttributes();
  assert.equal(current(late, Skill.FISHING), 12, "a death keeps the boost (resting level, not base)");
  assert.equal(current(late, Skill.STRENGTH), 1, "an unboosted skill goes back to its base");
  emit("league:login", { player: late, league: DP });
  assert.equal(current(late, Skill.FISHING), 12, "and a relog after it adds nothing twice");
  const before = xp(who.relic, Skill.COOKING);
  emit("skills:experience-gained", { player: who.relic, skill: Skill.COOKING, experience: 10.5, multiplied: true });
  assert.ok(xp(who.relic, Skill.COOKING) >= before + 2, "2 more XP");
  assert.equal(who.relic.getInventory().getAmount(I.COINS), 21);
  toggle(who.relic, "league_relic_abundance_toggle_coins_inv");
  emit("skills:experience-gained", { player: who.relic, skill: Skill.COOKING, experience: 5, multiplied: true });
  assert.equal(banked(who.relic, I.COINS), 10, "toggled off: the bank");
  for (const player of others(who)) {
    assert.equal(current(player, Skill.COOKING), skills(player).getMaxLevel(Skill.COOKING));
    assert.equal(skills(player).getRestingLevel(Skill.COOKING), skills(player).getMaxLevel(Skill.COOKING));
    emit("skills:experience-gained", { player, skill: Skill.COOKING, experience: 10, multiplied: true });
    assert.equal(player.getInventory().getAmount(I.COINS), 0);
  }
});

test("Hotfoot: the worn boots cook fish and smelt ore (banked by Endless Harvest too); laps count twice, Agility and Cooking never fail", () => {
  const who = cases(HOTFOOT);
  who.relic.getEquipment().set(core.Equipment.FEET_SLOT, new core.Item(I.SEARING_BOOTS, 1));
  const fish = gather(who.relic, I.RAW_SHRIMPS, 1, Skill.FISHING, 10);
  assert.equal(fish.stored, 1);
  assert.equal(who.relic.getInventory().getAmount(I.SHRIMPS), 1);
  assert.ok(xp(who.relic, Skill.COOKING) > 0);
  const smithing = xp(who.relic, Skill.SMITHING);
  who.relic.getInventory().adds(I.COAL, 2);
  gather(who.relic, I.IRON_ORE, 2, Skill.MINING, 35);
  assert.equal(who.relic.getInventory().getAmount(I.STEEL_BAR), 2, "234/03285: iron ore comes as a steel bar");
  assert.equal(who.relic.getInventory().getAmount(I.IRON_BAR), 0);
  assert.equal(xp(who.relic, Skill.SMITHING) - smithing, 35, "a steel bar's 17.5 Smithing XP each (XP is kept whole)");
  assert.equal(who.relic.getInventory().getAmount(I.COAL), 2, "no coal is taken");
  gather(who.relic, I.MITHRIL_ORE, 1, Skill.MINING, 80);
  assert.equal(who.relic.getInventory().getAmount(I.MITHRIL_BAR), 1, "mithril ore, its own bar");
  const receipts = [];
  const handlers = custom["skills:produced"] ?? [];
  custom["skills:produced"] = [...handlers, (event) => receipts.push(event)];
  try {
    gather(who.relic, I.RUNITE_ORE, 1, Skill.MINING, 125);
    assert.equal(who.relic.getInventory().getAmount(I.RUNITE_BAR), 1);
    assert.equal(receipts.length, 1);
    assert.deepEqual([receipts[0].itemId, receipts[0].kind, receipts[0].amount], [I.RUNITE_BAR, "hotfoot", 1]);
  } finally {
    custom["skills:produced"] = handlers;
  }
  assert.equal(gather(who.relic, I.COAL, 1, Skill.MINING, 50).stored, 0, "coal stays coal");
  assert.equal(emit("agility:roll", { player: who.relic, success: false }).success, true);
  assert.equal(emit("cooking:burn", { player: who.relic, burn: true }).burn, false);
  const lap = emit("agility:lap-reward", { player: who.relic, count: 1, xp: 100 });
  assert.deepEqual([lap.count, lap.xp], [2, 125]);

  const both = character("both", "league", { ...HOTFOOT, ...ENDLESS_HARVEST });
  both.getEquipment().set(core.Equipment.FEET_SLOT, new core.Item(I.SEARING_BOOTS, 1));
  assert.equal(gather(both, I.IRON_ORE, 1, Skill.MINING, 35).stored, 1);
  assert.equal(banked(both, I.STEEL_BAR), 2, "Endless Harvest banks two steel bars");
  assert.deepEqual(both.sent.typed.map(({ text }) => text), ["You bank the Steel bar you would have gained, giving you a total of 2."], "the processed item's name");
  const bare = character("bare", "league", HOTFOOT);
  assert.equal(gather(bare, I.RAW_SHRIMPS, 1, Skill.FISHING, 10).stored, 0, "no boots, no cooking");
  for (const player of others(who)) {
    player.getEquipment().set(core.Equipment.FEET_SLOT, new core.Item(I.SEARING_BOOTS, 1));
    assert.equal(gather(player, I.RAW_SHRIMPS, 1, Skill.FISHING, 10).stored, 0);
  }
  // Raging Echoes' slot is Corner Cutter, whose Agility also never fails.
  for (const player of [who.without, who.main]) assert.equal(emit("agility:roll", { player, success: false }).success, false);
});

test("Hotfoot and Endless Harvest on a Cam Torum calcified rock (#2507): shards and deposits mined, no bar, banked twice", () => {
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
  // The real Mining plugin on this test's event bus, so the relics hear its storage:gather and storage:room.
  const tasks = [];
  const interactions = new Map();
  const miningApi = new Proxy({
    core,
    getTaskManager: () => ({ submit(task) { task.setRunning(true); tasks.push(task); } }),
    getObjectManager: () => ({ register() {}, deregister() {} }),
    onObjectInteraction: (name, actions) => interactions.set(name, actions),
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: emit,
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  const Mining = require("../plugins/skills/Mining.plugin");
  Mining.register(miningApi);
  const miningTask = tasks.find((task) => task.constructor.name === "MiningTask");
  // Clue geodes roll on every ore (their own plugin's chances); left out so the scripted rolls stay the ore's.
  const successHandlers = custom["mining:success"];
  custom["mining:success"] = [];

  const player = character("cam-torum", "league", { ...HOTFOOT, ...ENDLESS_HARVEST });
  player.setLocation(new Location(1498, 9540, 1));
  player.getSkillManager().setMaxLevel(Skill.MINING, 61);
  player.getSkillManager().setCurrentLevel(Skill.MINING, 61);
  player.getEquipment().set(core.Equipment.FEET_SLOT, new core.Item(I.SEARING_BOOTS, 1));
  player.getInventory().adds(I.RUNE_PICKAXE, 1);
  const rock = new GameObject(core.CacheDefinitions.getLocId("varlamore_mining_rock"), new Location(1497, 9540, 1), 10, 0, null);
  const originalGet = MapObjects.get;
  MapObjects.get = (id) => (id === rock.getId() ? rock : null);
  // Roll 1: no gem, a hit, shards, three of them; roll 2: a calcified deposit; then one shard a roll.
  const rolls = [0, 0, 0, 0.99, 0, 0, 0.995];
  Math.random = () => (rolls.length ? rolls.shift() : 0);
  const miningXp = xp(player, Skill.MINING);
  try {
    const event = { player, object: rock, definition: { getName: () => "Calcified rocks" } };
    interactions.get("Calcified rocks").Mine(event);
    assert.equal(event.handled, true, "the rock is mineable with both relics");
    assert.equal(Mining.isMiningActive(player), true);
    for (let tick = 0; tick < 2; tick++) miningTask.tick();
    assert.equal(banked(player, I.BLESSED_BONE_SHARDS), 6, "three shards, doubled and banked");
    assert.equal(player.getInventory().getAmount(I.BLESSED_BONE_SHARDS), 0, "nothing left to the inventory");
    assert.equal(xp(player, Skill.SMITHING), 0, "shards have no bar: Hotfoot leaves them");
    const firstXp = xp(player, Skill.MINING) - miningXp;
    assert.ok(firstXp > 0, "the ore and its extra pay Mining XP");
    for (let tick = 0; tick < 3; tick++) miningTask.tick();
    assert.equal(banked(player, I.CALCIFIED_DEPOSIT), 2, "a deposit, doubled and banked");
    assert.equal(player.getInventory().getAmount(I.CALCIFIED_DEPOSIT), 0);
    assert.equal(xp(player, Skill.SMITHING), 0, "a deposit has no bar either");
    assert.equal(Mining.isMiningActive(player), true, "still mining");
    // Past the rock's 117-tick countdown: Demonic Pacts' Endless Harvest keeps it standing, and mining goes on.
    for (let tick = 0; tick < 120; tick++) miningTask.tick();
    assert.equal(Mining.isMiningActive(player), true, "the rock stands under Endless Harvest");
    assert.ok(banked(player, I.BLESSED_BONE_SHARDS) > 6 + 2 * 35, "a shard a roll, doubled, throughout");
    assert.equal(player.getInventory().getAmount(I.BLESSED_BONE_SHARDS), 0);
  } finally {
    MapObjects.get = originalGet;
    custom["mining:success"] = successHandlers;
  }
});

test("Friendly Forager (Demonic Pacts): Herblore all at once; Raging Echoes' keeps its one at a time", () => {
  const who = cases(FRIENDLY_FORAGER);
  const actions = (player) => emit("skills:actions-per-cycle", { player, skill: Skill.HERBLORE, kind: "clean", actions: 1 }).actions;
  assert.equal(actions(who.relic), 28);
  const slot = Common.catalog(5).tiers[1].relics.findIndex((relic) => relic.key === "friendly-forager") + 1;
  const echoes = character("echoes", "league", { 1: slot }, 5);
  assert.equal(Common.hasRelic(echoes, "friendly-forager"), true, "Raging Echoes' tier 2");
  assert.equal(actions(echoes), 1);
  assert.equal(actions(who.without), 1);
  assert.equal(actions(who.main), 1);
});

test("Woodsman: Fletching at once (ammunition 10), logs burnt while toggled, Hunter catches sure, faster, doubled and banked", () => {
  const who = cases(WOODSMAN);
  const actions = (player, kind) => emit("skills:actions-per-cycle", { player, skill: Skill.FLETCHING, kind, actions: 1 }).actions;
  assert.deepEqual([actions(who.relic, "logs"), actions(who.relic, "arrows")], [28, 10]);
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1, "burnt");
  assert.ok(xp(who.relic, Skill.FIREMAKING) > 0);
  const oneLog = xp(who.relic, Skill.FIREMAKING);
  // With Endless Harvest: both sets burnt (Firemaking XP for two, the extra's Woodcutting XP), nothing banked.
  const both = character("woodsman-harvest", "league", { ...ENDLESS_HARVEST, ...WOODSMAN });
  const burnt = [];
  custom["league:log-burnt"] = (custom["league:log-burnt"] ?? []).concat((event) => event.player === both && burnt.push(event.amount));
  const chopped = gather(both, I.LOGS, 1, Skill.WOODCUTTING, 25);
  assert.deepEqual([chopped.stored, chopped.consumed, banked(both, I.LOGS), both.getInventory().getAmount(I.LOGS)], [1, true, 0, 0]);
  assert.equal(xp(both, Skill.FIREMAKING), 2 * oneLog, "two logs' Firemaking XP");
  assert.equal(xp(both, Skill.WOODCUTTING), 25, "the extra log's Woodcutting XP (the first is the skill's own)");
  assert.deepEqual(burnt, [2], "two lit logs for the tasks");
  assert.deepEqual(both.sent.typed, [], "burnt logs are not banked: no banked line (a Demonic Pacts video)");
  toggle(both, "league_relic_woodsman_toggle_burn");
  const kept = gather(both, I.LOGS, 1, Skill.WOODCUTTING, 25);
  assert.deepEqual([kept.consumed, banked(both, I.LOGS)], [undefined, 2], "burning off: Endless Harvest banks the logs");
  assert.deepEqual(both.sent.typed.map(({ text }) => text), ["You bank the Logs you would have gained, giving you a total of 2."], "and says so");
  assert.equal(emit("storage:room", { player: who.relic, itemId: I.LOGS, skill: Skill.WOODCUTTING, room: false }).room, true);
  toggle(who.relic, "league_relic_woodsman_toggle_burn");
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, "toggled off: kept");
  assert.equal(emit("hunter:catch-chance", { player: who.relic, chance: 0.2 }).chance, 1);
  assert.equal(emit("hunter:lure-interval", { player: who.relic, kind: "bird", ticks: 5 }).ticks, 2);
  const rewards = emit("hunter:rewards", { player: who.relic, kind: "bird", rewards: [[I.RAW_BIRD_MEAT, 1]], xp: 34 });
  assert.deepEqual([rewards.rewards, rewards.xp], [[], 68]);
  assert.equal(banked(who.relic, I.RAW_BIRD_MEAT), 2);
  assert.equal(emit("hunter:jar-kept", { player: who.relic, kept: false }).kept, true);
  for (const player of others(who)) {
    assert.equal(actions(player, "logs"), 1);
    assert.equal(gather(player, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0);
    assert.equal(emit("hunter:catch-chance", { player, chance: 0.2 }).chance, 0.2);
    assert.equal(emit("hunter:rewards", { player, kind: "bird", rewards: [[I.RAW_BIRD_MEAT, 1]], xp: 34 }).xp, 34);
  }
});

test("Woodsman: every harvest and moth catch finds one seed, by the counted weights, with live's lines; a catch counts twice", () => {
  const who = cases(WOODSMAN);
  const table = Common.data.effects.woodsman.trapSeeds;
  assert.ok(table.every(([key, weight]) => Number.isInteger(core.ItemIdentifiers[key]) && weight > 0), "[ItemIdentifiers key, weight] pairs");
  const keys = table.map(([key]) => key);
  assert.equal(new Set(keys).size, keys.length, "each seed once");
  for (const key of ["GUAM_SEED", "TORSTOL_SEED", "HUASCA_SEED", "ACORN", "MAHOGANY_SEED", "APPLE_TREE_SEED", "CALQUAT_TREE_SEED", "DRAGONFRUIT_TREE_SEED"]) {
    assert.ok(keys.includes(key), `${key}: seen in the counted streams`);
  }
  for (const key of ["GOUT_TUBER", "REDWOOD_TREE_SEED", "CELASTRUS_SEED", "SPIRIT_SEED", "HESPORI_SEED"]) assert.ok(!keys.includes(key), `${key}: left out`);
  const ours = ["MAGIC_SEED", "TEAK_SEED", "PINEAPPLE_SEED", "PALM_TREE_SEED"];
  for (const key of ours) assert.deepEqual(table.find(([seed]) => seed === key), [key, 1], `${key}: never seen, weight 1 (ours)`);
  assert.equal(table.filter(([key]) => !ours.includes(key)).reduce((sum, [, weight]) => sum + weight, 0), 911, "the counted seeds' weights are the 911 counted");
  const ids = keys.map((key) => core.ItemIdentifiers[key]);
  const seeds = (player) => ids.reduce((sum, id) => sum + banked(player, id), 0);
  const name = (key) => core.ItemDefinition.forId(core.ItemIdentifiers[key]).getName();
  const real = Math.random;
  try {
    Math.random = () => 0;
    const first = emit("hunter:rewards", { player: who.relic, kind: "box", rewards: [[I.RED_CHINCHOMPA_2, 1]], xp: 265, catches: 1 });
    assert.deepEqual([first.rewards, first.xp, first.catches], [[], 530, 2], "the loot banked, double XP, two catches for the tasks");
    assert.equal(banked(who.relic, core.ItemIdentifiers[keys[0]]), 1, "the table's first seed for the lowest roll");
    assert.deepEqual(first.lines, [
      `You find an extra ${name(keys[0])} while hunting!`,
      `You bank the ${core.ItemDefinition.forId(I.RED_CHINCHOMPA_2).getName()} you would have gained, giving you a total of 2.`,
    ], "the seed's line, then the banked catch's (Faux's chat), and no banked line for the seed");
    assert.equal(who.relic.sent.typed.length, 0, "the trap sends them when the catch is collected, not at the roll");
    Math.random = () => 0.999999;
    const second = emit("hunter:rewards", { player: who.relic, kind: "box", rewards: [[I.RED_CHINCHOMPA_2, 1]], xp: 265 });
    assert.equal(banked(who.relic, core.ItemIdentifiers[keys.at(-1)]), 1, "the last seed for the highest roll");
    assert.equal(second.lines.at(-1).endsWith("total of 4."), true, "the bank's running total");
    // A weight is its share: a key with twice the weight comes for twice the rolls.
    const total = table.reduce((sum, [, weight]) => sum + weight, 0);
    const counts = new Map();
    const steps = 2000;
    for (let i = 0; i < steps; i++) {
      Math.random = () => (i + 0.5) / steps;
      const before = ids.map((id) => banked(who.relic, id));
      emit("hunter:rewards", { player: who.relic, kind: "bird", rewards: [[I.RAW_BIRD_MEAT, 1]], xp: 34 });
      const gained = ids.findIndex((id, index) => banked(who.relic, id) > before[index]);
      counts.set(keys[gained], (counts.get(keys[gained]) ?? 0) + 1);
    }
    for (const [key, weight] of table) {
      assert.ok(Math.abs((counts.get(key) ?? 0) - steps * weight / total) <= 1, `${key}: its weight's share of the rolls`);
    }
  } finally {
    Math.random = real;
  }
  const harvested = seeds(who.relic);
  emit("hunter:success", { player: who.relic, method: "butterfly", npcId: 0, xp: 34 });
  assert.equal(seeds(who.relic), harvested + 1, "a moth caught finds a seed, banked");
  emit("hunter:success", { player: who.relic, method: "box", npcId: 0, xp: 34 });
  assert.equal(seeds(who.relic), harvested + 1, "a trap's catch finds its seed at the harvest, not twice");
  toggle(who.relic, "league_relic_woodsman_toggle_bank");
  const kept = emit("hunter:rewards", { player: who.relic, kind: "bird", rewards: [[I.RAW_BIRD_MEAT, 1]], xp: 34 });
  assert.equal(kept.rewards.length, 2, "banking off: the doubled meat and the seed go with the trap's own delivery");
  const carried = ids.reduce((sum, id) => sum + who.relic.getInventory().getAmount(id), 0);
  emit("hunter:success", { player: who.relic, method: "butterfly", npcId: 0, xp: 34 });
  assert.equal(ids.reduce((sum, id) => sum + who.relic.getInventory().getAmount(id), 0), carried + 1, "banking off: a moth's seed to the inventory");
  for (const player of others(who)) {
    const request = emit("hunter:rewards", { player, kind: "bird", rewards: [[I.RAW_BIRD_MEAT, 1]], xp: 34, catches: 1 });
    emit("hunter:success", { player, method: "butterfly", npcId: 0, xp: 34 });
    assert.equal(seeds(player), 0, `${player.getUsername()} gets no seed`);
    assert.equal(request.catches, 1, "and a catch counts once");
  }
});

test("Bank Heist, Grimoire, Reloaded and Nature's Fairy mushroom answer for Demonic Pacts' holders", () => {
  const effects = Common.data.effects;
  const heist = cases(BANK_HEIST);
  assert.equal(Common.effectActive(heist.relic, effects.bankHeist), true);
  assert.ok(itemActions.get("Banker's briefcase")?.Teleport);
  for (const player of [heist.without, heist.main]) assert.equal(Common.effectActive(player, effects.bankHeist), false);

  const grimoire = cases(GRIMOIRE);
  const bypass = (player) => emit("prayer:unlocks-bypass", { player, prayer: "PIETY", bypass: false }).bypass;
  assert.equal(bypass(grimoire.relic), true, "every prayer");
  assert.equal(emit("magic:spell-unlocked", { player: grimoire.relic, unlocked: false }).unlocked, true);
  const echoes = character("echoes-grimoire", "league", { 6: 2 }, 5);
  assert.equal(Common.hasRelic(echoes, "grimoire"), true);
  assert.equal(bypass(echoes), true, "Raging Echoes' Grimoire unlocks every prayer too (Wiki)");
  for (const player of others(grimoire)) assert.equal(bypass(player), false);
  // The cache proc arceuus_spellbook_unlocked counts Demonic Pacts' Grimoire (struct 1132) as speaking to Tyss.
  const arceuus = (player) => emit(core.SpellbookLocks.ARCEUUS_UNLOCK_QUERY_EVENT, { player, unlocked: false }).unlocked;
  assert.equal(arceuus(grimoire.relic), true, "the Arceuus book without Tyss");
  assert.equal(arceuus(echoes), true, "Raging Echoes' Grimoire opens it too (Wiki, rsprox 1764 tick 413)");
  const books = (player) => emit("magic:spellbook-unlocked", { player, book: "ANCIENT", unlocked: false }).unlocked;
  assert.equal(books(echoes), true, "Ancient and Lunar without their quests (Wiki)");
  assert.equal(books(grimoire.relic), false, "Demonic Pacts' Grimoire leaves the quest books to their quests");
  assert.equal(books(character("echoes-no-grimoire", "league", { 6: 1 }, 5)), false, "an Echoes character without the relic");
  for (const player of others(grimoire)) assert.equal(arceuus(player), false);

  const accord = cases(NATURES_ACCORD);
  assert.equal(Common.effectActive(accord.relic, effects.fairysFlight), true, "the Fairy mushroom");
  assert.equal(Common.effectActive(accord.without, effects.fairysFlight), false);

  const reloaded = character("reloaded", "league", { ...RELOADED, 4: 1 });
  assert.equal(Unlock.unlock(reloaded, 4, 2, { bankOpen: false }), true, "a second tier 5 relic");
  assert.equal(Common.hasRelic(reloaded, "larcenist"), true);
  const late = character("reloaded-late", "league", { ...RELOADED, 7: 1 });
  assert.equal(Unlock.unlock(late, 7, 3, { bankOpen: true }), false, "not tier 8");
});

test("Conniving Clues: the clue perks, no items at emote, Falo and Charlie steps, contracts and a scroll box from caskets", () => {
  const who = cases(CONNIVING_CLUES);
  assert.equal(emit("hunter:impling-clue-chance", { player: who.relic, oneIn: 100 }).oneIn, 15);
  assert.equal(emit("treasure-trails:vessel-chance", { player: who.relic, multiplier: 1 }).multiplier, 10);
  assert.equal(emit("treasure-trails:requirement-waived", { player: who.relic, kind: "charlie", waived: false }).waived, true);
  Math.random = () => 0;
  emit("treasure-trails:casket-opened", { player: who.relic, tier: "hard" });
  assert.equal(who.relic.getInventory().getAmount(I.CLUE_CONTRACT), 1);
  assert.equal(who.relic.getInventory().getAmount(I.SCROLL_BOX_HARD_), 1);
  Math.random = () => 0.99;
  emit("treasure-trails:casket-opened", { player: who.relic, tier: "master" });
  assert.equal(who.relic.getInventory().getAmount(I.CLUE_CONTRACT), 1, "two in three caskets give none");
  Math.random = () => 0;
  for (const player of others(who)) {
    emit("treasure-trails:casket-opened", { player, tier: "hard" });
    assert.equal(player.getInventory().getAmount(I.CLUE_CONTRACT), 0);
    assert.equal(emit("hunter:impling-clue-chance", { player, oneIn: 100 }).oneIn, 100);
  }
  assert.ok(itemActions.get("Clue contract")?.["Teleport-to-clue"]);
  const contract = character("contract", "league", CONNIVING_CLUES);
  const event = { player: contract, handled: false };
  itemActions.get("Clue contract")["Teleport-to-clue"](event);
  assert.equal(contract.sent.messages.at(-1), "Read a Clue Scroll to allow the contract to find its location.", "the cache's line");
});

for (const loss of ["boost before pick", "boost during cast", "patch before pick", "patch during cast", "none"]) {
  test("Guild mushroom with access loss: " + loss, () => {
    const player = cases(NATURES_ACCORD).relic;
    withLeague({ unlocked: ["kourend"], areaAt: () => "kourend" }, () => {
      const Teleports = require("../plugins/modes/leaguerelics/Teleports.LeagueRelics");
      const grown = custom["spirit-trees:grown"], arrived = custom["spirit-trees:arrived"];
      const arrivals = [], patches = [{ x: 1253, y: 3750, z: 0 }];
      custom["spirit-trees:grown"] = [query => query.patches.push(...patches)];
      custom["spirit-trees:arrived"] = [event => arrivals.push(event.tree)];
      try {
        const start = player.getLocation().clone();
        const skills = player.getSkillManager();
        skills.setMaxLevel(Skill.FARMING, 83).setCurrentLevel(Skill.FARMING, 85, false);
        click(player, I.FAIRY_MUSHROOM, "Teleport");
        prompts.at(-1).entries[1][1]();
        const revoke = () => {
          if (loss.startsWith("patch")) patches.length = 0;
          else skills.setCurrentLevel(Skill.FARMING, 84, false);
        };
        if (loss.endsWith("before pick")) revoke();
        pick(player, "Farming Guild");
        const started = player.getMovementQueue().isMovementBlocked();
        if (loss.endsWith("during cast")) revoke();
        for (let tick = 0; tick < 6; tick++) core.TaskManager.process();
        const success = loss === "none";
        assert.ok(player.getLocation().equals(success ? Teleports.landing(new Location(1252, 3750, 0)) : start));
        assert.equal(started, !loss.endsWith("before pick"));
        assert.equal(player.getMovementQueue().isMovementBlocked(), false);
        assert.equal(player.isTeleportingReturn(), false);
        assert.equal(player.getPacketSender().getVarbit(12393), 0);
        assert.deepEqual(arrivals, success ? ["Farming Guild"] : []);
        assert.equal(player.getAttribute("league:last-destination:fairy-mushroom")?.label, success ? "Farming Guild" : undefined);
        if (!success) assert.equal(player.sent.messages.at(-1), "You cannot travel to that land at this time.");
      } finally {
        custom["spirit-trees:grown"] = grown;
        custom["spirit-trees:arrived"] = arrived;
      }
    });
  });
}

for (const loss of ["boost before click", "boost during cast", "patch before click", "patch during cast", "none"]) {
  test("Guild mushroom repeat with access loss: " + loss, () => {
    const player = cases(NATURES_ACCORD).relic;
    withLeague({ unlocked: ["kourend"], areaAt: () => "kourend" }, () => {
      const Teleports = require("../plugins/modes/leaguerelics/Teleports.LeagueRelics");
      const grown = custom["spirit-trees:grown"], arrived = custom["spirit-trees:arrived"];
      const arrivals = [], patches = [{ x: 1253, y: 3750, z: 0 }];
      custom["spirit-trees:grown"] = [query => query.patches.push(...patches)];
      custom["spirit-trees:arrived"] = [event => arrivals.push(event.tree)];
      try {
        const skills = player.getSkillManager();
        skills.setMaxLevel(Skill.FARMING, 83).setCurrentLevel(Skill.FARMING, 85, false);
        click(player, I.FAIRY_MUSHROOM, "Teleport");
        prompts.at(-1).entries[1][1]();
        const revoke = () => {
          if (loss.startsWith("patch")) patches.length = 0;
          else skills.setCurrentLevel(Skill.FARMING, 84, false);
        };
        pick(player, "Farming Guild");
        for (let tick = 0; tick < 6; tick++) core.TaskManager.process();
        const key = "league:last-destination:fairy-mushroom";
        const saved = player.getAttribute(key);
        assert.equal(saved?.label, "Farming Guild");
        assert.deepEqual(arrivals, ["Farming Guild"]);
        arrivals.length = 0;
        const start = new Location(3200, 3200, 0);
        relocate(player, start);
        if (loss.endsWith("before click")) revoke();
        assert.equal(click(player, I.FAIRY_MUSHROOM, "Last-destination").handled, true);
        const started = player.getMovementQueue().isMovementBlocked();
        for (let tick = 0; tick < 2; tick++) core.TaskManager.process();
        assert.ok(player.getLocation().equals(start));
        assert.deepEqual(arrivals, []);
        if (loss.endsWith("during cast")) revoke();
        for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
        const success = loss === "none";
        assert.ok(player.getLocation().equals(success ? Teleports.landing(new Location(1252, 3750, 0)) : start));
        assert.equal(started, !loss.endsWith("before click"));
        assert.equal(player.getMovementQueue().isMovementBlocked(), false);
        assert.equal(player.isTeleportingReturn(), false);
        assert.equal(player.getPacketSender().getVarbit(12393), 0);
        assert.deepEqual(arrivals, success ? ["Farming Guild"] : []);
        if (!success) assert.strictEqual(player.getAttribute(key), saved);
        if (!success) assert.equal(player.sent.messages.at(-1), "You cannot travel to that land at this time.");
      } finally {
        custom["spirit-trees:grown"] = grown;
        custom["spirit-trees:arrived"] = arrived;
      }
    });
  });
}

test("Nature's Accord: ten times the yield, noted, with its XP; crops never catch disease or die and a seed is kept 20% of the time", () => {
  const who = cases(NATURES_ACCORD);
  const pick = emit("farming:pick", { player: who.relic, itemId: I.POTATO, amount: 1, experience: 9, stored: 0 });
  assert.deepEqual([pick.itemId, pick.amount, pick.experience], [Common.noted(I.POTATO), 10, 90]);
  Math.random = () => 0.1;
  const rules = emit("farming:plant-rules", { player: who.relic, seedId: I.POTATO_SEED, keepSeed: false, diseaseFree: false, undying: false, message: null });
  assert.deepEqual([rules.diseaseFree, rules.undying, rules.keepSeed], [true, true, true]);
  for (const player of others(who)) {
    assert.equal(emit("farming:pick", { player, itemId: I.POTATO, amount: 1, experience: 9, stored: 0 }).amount, 1);
    const theirs = emit("farming:plant-rules", { player, seedId: I.POTATO_SEED, keepSeed: false, diseaseFree: false, undying: false });
    assert.deepEqual([theirs.diseaseFree, theirs.undying], [false, false]);
  }
});

test("Nature's Accord at the Tithe Farm: a seed kept 20% of the time, plants that never die, tenfold fruit and XP; nobody else's", () => {
  const who = cases(NATURES_ACCORD);
  Math.random = () => 0.1;
  const rules = emit("tithe-farm:plant-rules", { player: who.relic, crop: "Golovanova", keepSeed: false, undying: false });
  assert.deepEqual([rules.undying, rules.keepSeed], [true, true]);
  Math.random = () => 0.9;
  assert.equal(emit("tithe-farm:plant-rules", { player: who.relic, crop: "Golovanova", keepSeed: false, undying: false }).keepSeed, false);
  const pick = emit("tithe-farm:pick", { player: who.relic, crop: "Golovanova", amount: 1, experience: 6 });
  assert.deepEqual([pick.amount, pick.experience], [10, 60]);
  for (const player of others(who)) {
    assert.equal(emit("tithe-farm:plant-rules", { player, crop: "Golovanova", keepSeed: false, undying: false }).undying, false);
    assert.deepEqual([emit("tithe-farm:pick", { player, crop: "Golovanova", amount: 1, experience: 6 }).amount], [1]);
  }
});

test("Nature's Accord: no Farming level to plant, make a seedling or a scarecrow (farming:level-rules)", (t) => {
  require("../plugins/skills/farming/Core.Farming").init({ core });
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  t.mock.method(core.PluginManager, "emitCustomEvent", emit);
  const who = cases(NATURES_ACCORD);
  for (const player of [who.relic, ...others(who)]) player.getSkillManager().setCurrentLevel(Skill.FARMING, 1, false);
  for (const kind of ["plant", "seedling", "scarecrow"]) {
    assert.equal(Patches.hasLevel(who.relic, 85, kind), true, `${kind} with the relic`);
    for (const player of others(who)) assert.equal(Patches.hasLevel(player, 85, kind), false, `${kind} without it`);
  }
  assert.equal(who.relic.sent.messages.some((line) => line.includes("Farming")), false);
  assert.ok(who.without.sent.messages.includes("You need level 85 Farming."), "the refusal");
  who.main.getSkillManager().setCurrentLevel(Skill.FARMING, 85, false);
  assert.equal(Patches.hasLevel(who.main, 85, "plant"), true, "the level itself still does");
});

test("Larcenist: sure pickpockets, ten times the pouches, loot noted and tenfold, repeats, stalls that stay stocked", () => {
  const who = cases(LARCENIST);
  const target = emit("thieving:pickpocket-target", { player: who.relic, target: {}, alwaysSucceeds: false, pouchLimit: 28 });
  assert.deepEqual([target.alwaysSucceeds, target.pouchLimit], [true, 280]);
  const loot = emit("thieving:loot", { player: who.relic, loot: [{ id: I.LOGS, amount: 1 }] });
  assert.deepEqual(loot.loot, [{ id: Common.noted(I.LOGS), amount: 10 }]);
  assert.equal(emit("thieving:done", { player: who.relic, kind: "stall", again: false }).again, true);
  assert.equal(emit("thieving:deplete-stall", { player: who.relic, handled: false }).handled, true);
  assert.equal(emit("thieving:stall-reward", { player: who.relic, stall: "Crafting stall", itemId: I.LOGS, amount: 1, handled: false }).handled, true);
  assert.deepEqual([who.relic.getInventory().getAmount(I.LOGS), who.relic.getInventory().getAmount(Common.noted(I.LOGS))], [0, 10]);
  for (const player of others(who)) {
    assert.equal(emit("thieving:pickpocket-target", { player, target: {}, alwaysSucceeds: false, pouchLimit: 28 }).pouchLimit, 28);
    assert.equal(emit("thieving:deplete-stall", { player, handled: false }).handled, false);
  }
});

test("Larcenist and Flow State on stealing valuables: ten a theft; a search roll every 2 ticks", () => {
  const larcenist = cases(LARCENIST);
  assert.equal(emit("house-robbery:loot", { player: larcenist.relic, amount: 14 }).amount, 140);
  for (const player of others(larcenist)) assert.equal(emit("house-robbery:loot", { player, amount: 1 }).amount, 1);
  const flow = cases(FLOW_STATE);
  const pace = (player) => emit("skills:action-interval", { player, skill: Skill.THIEVING, kind: "house-robbery", ticks: 3 }).ticks;
  assert.equal(pace(flow.relic), 2);
  for (const player of others(flow)) assert.equal(pace(player), 3);
});

test("Larcenist: newly delivered notes leave older plain and preset copies untouched", () => {
  const who = cases(LARCENIST);
  const inventory = who.relic.getInventory();
  const preset = new core.Item(I.STEEL_SCIMITAR, 1);
  for (const meta of [core.Item.UNTRADEABLE_META, core.Item.UNBANKABLE_META, core.Item.PRESET_META]) preset.setMetaValue(meta, true);
  inventory.setItem(0, preset);
  inventory.setItem(1, new core.Item(I.STEEL_SCIMITAR, 1));
  emit("thieving:stall-reward", { player: who.relic, stall: "Crafting stall", itemId: I.STEEL_SCIMITAR, amount: 1, handled: false });
  assert.equal(inventory.getItems()[0]?.isPresetItem(), true, "the preset scimitar stays");
  assert.equal(inventory.getAmount(I.STEEL_SCIMITAR), 2, "older plain and preset scimitars stay");
  assert.equal(inventory.getAmount(Common.noted(I.STEEL_SCIMITAR)), 10);
});

test("Larcenist: losing stall chart rolls succeed only for the active relic", () => {
  const who = cases(LARCENIST);
  assert.equal(emit("thieving:stall-roll", { player: who.relic, object: {}, success: false }).success, true);
  for (const player of others(who)) {
    assert.equal(emit("thieving:stall-roll", { player, object: {}, success: false }).success, false);
    assert.equal(emit("thieving:stall-roll", { player, object: {}, success: true }).success, true);
  }
});

// The real stall producer and real relic listener share this fixture's event bus.
for (const config of [
  {label:'three stackable bolts', item:'BRONZE_BOLTS', roll:0, expected:30},
  {label:'automatic repeat produces two complete bundles', item:'BRONZE_BOLTS', roll:0, expected:60, repeat:true},
  {label:'stackable exact headroom', item:'BRONZE_BOLTS', roll:0, expected:30, stackRoom:30},
  {label:'stackable partial headroom retains base', item:'BRONZE_BOLTS', roll:0, expected:3, stackRoom:29},
  {label:'stackable zero headroom leaves old stack alone', item:'BRONZE_BOLTS', roll:0, expected:0, stackRoom:0},
  {label:'three limbs become thirty notes', item:'BRONZE_LIMBS', roll:0.6, expected:30},
  {label:'single-item stall control', item:'SILK', roll:0, expected:10, silk:true},
  {label:'without relic keeps the ordinary bundle', item:'BRONZE_LIMBS', roll:0.6, expected:3, ordinary:true},
  {label:'one free slot receives all thirty noted limbs', item:'BRONZE_LIMBS', roll:0.6, expected:30, slots:1},
  {label:'older preset and metadata-bearing copies stay', item:'BRONZE_LIMBS', roll:0.6, expected:30, metadata:true},
  {label:'noted stack exact headroom', item:'BRONZE_LIMBS', roll:0.6, expected:30, room:30},
  {label:'noted stack partial headroom retains plain bundle', item:'BRONZE_LIMBS', roll:0.6, expected:0, room:29},
  {label:'noted stack zero headroom retains plain bundle', item:'BRONZE_LIMBS', roll:0.6, expected:0, room:0},
]) test(`Larcenist stall producer: ${config.label}`, t=>{
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3200,3200);
  const player=character('stall-bundle','league',config.ordinary?{}:LARCENIST);
  player.setIndex(1620); player.setAttribute('bot-skip-persistence',true);
  player.getSkillManager().setCurrentLevel(Skill.THIEVING,99);
  const inventory=player.getInventory(),id=I[config.item],noted=Common.noted(id),MAX=2147483647;
  const older=[];
  if(config.metadata) {
    const preset=new core.Item(id);for(const key of [core.Item.PRESET_META,core.Item.UNTRADEABLE_META,core.Item.UNBANKABLE_META])preset.setMetaValue(key,true);
    const tagged=new core.Item(id).setMetaValue('test:older',{count:7});
    inventory.add(preset,false);inventory.add(tagged,false);older.push(...inventory.getItems().filter(item=>item.getId()===id));
  }
  if(config.stackRoom!==undefined)inventory.add(new core.Item(id,MAX-config.stackRoom),false);
  if(config.room!==undefined)inventory.add(new core.Item(noted,MAX-config.room),false);
  if(config.slots!==undefined)while(inventory.getFreeSlots()>config.slots)inventory.add(new core.Item(I.RAKE),false);
  const before=inventory.getCopiedItems(),refreshes=[];
  const sender=player.getPacketSender();
  t.mock.method(player,'getPacketSender',()=>new Proxy(sender,{get(target,key){
    if(key==='sendItemContainer')return(container)=>{if(container===inventory)refreshes.push(container.getCopiedItems());return target;};
    return target[key];
  }}));
  const seen=[],api=skillApi({'thieving:success':event=>seen.push({...event})}),interactions=new Map();
  api.onObjectInteraction=(name,actions)=>interactions.set(name,actions);
  const Stalls=require('../plugins/skills/thieving/Stalls.Thieving');Stalls(api);
  const object=new core.GameObject(config.silk?core.ObjectIdentifiers.SILK_STALL:core.ObjectIdentifiers.CROSSBOW_STALL,new Location(3200,3201),10,0,null);
  const gains=[],skills=player.getSkillManager(),add=skills.addExperiences.bind(skills);
  t.mock.method(skills,'addExperiences',(skill,amount)=>{if(skill===Skill.THIEVING)gains.push(amount);return add(skill,amount);});
  t.mock.method(Math,'random',()=>config.roll);
  t.after(()=>{
    Stalls._test.logout({player});for(const task of api.tasks)task.stop();
    for(const oid of [object.getId(),Stalls._test.emptyStallId(object)]) {
      const current=core.MapObjects.get(oid,object.getLocation(),null);if(current)core.ObjectManager.deregister(current,false);
    }
  });
  const name=config.silk?'Silk stall':'Crossbow stall';
  const event={player,object,definition:{getName:()=>name}};
  interactions.get(name)['Steal-from'](event);
  assert.equal(event.handled,true);assert.equal(api.tasks.length,1,'actual attempt queues its completion');
  api.tasks[0].execute();
  if(config.repeat){api.tasks.at(-1).execute();api.tasks.at(-1).execute();}
  const delivered=config.stackRoom!==undefined?Math.min(3,config.stackRoom):config.silk?1:3;
  assert.equal(seen.length,config.repeat?2:1);
  assert.deepEqual(gains,config.repeat?[52,52]:[config.silk?24:52],'one base theft XP award, independent of loot multiplier');
  const retained=config.room!==undefined&&config.room<30;
  if(config.ordinary)assert.equal(inventory.getAmount(id),3);
  else if(noted===id)assert.equal(inventory.getAmount(id),(config.stackRoom===undefined?0:MAX-config.stackRoom)+config.expected);
  else {
    assert.equal(inventory.getAmount(noted),(config.room===undefined?0:MAX-config.room)+config.expected);
    assert.equal(inventory.getAmount(id),older.length+(retained?delivered:0));
  }
  for(let slot=0;slot<older.length;slot++) {
    assert.equal(inventory.get(slot),older[slot],'older copy identity retained');
    assert.deepEqual(inventory.get(slot).getMeta(),before[slot].getMeta(),'older metadata retained');
  }
  if(retained) {
    assert.ok(player.sent.messages.includes('Not enough space in your inventory.'));
    assert.equal(refreshes.length,1,'refused preview emits no phantom inventory refresh');
    assert.equal(refreshes[0].filter(item=>item.getId()===id).length,3,'client retains all plain inputs');
  }
  assert.ok(seen.every(event=>event.amount===delivered),'producer reports what the real inventory add delivers');
  assert.equal(Stalls._test.depleted.has(object),!!config.ordinary,'relic retains its existing depletion behavior');
});

test("Larcenist: guards never catch the relic's owner at a stall (thieving:stall-watch)", () => {
  const who = cases(LARCENIST);
  assert.equal(emit("thieving:stall-watch", { player: who.relic, object: {}, unseen: false }).unseen, true);
  for (const player of others(who)) assert.equal(emit("thieving:stall-watch", { player, object: {}, unseen: false }).unseen, false);
});

for (const name of ["Magic Stall", "Scimitar Stall"]) test(`Larcenist stall exception: ${name}`, t => {
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3200, 3200);
  const player = character("stall-exception", "league", LARCENIST);
  player.setIndex(1621); player.setAttribute("bot-skip-persistence", true);
  player.getSkillManager().setCurrentLevel(Skill.THIEVING, 99);
  const interactions = new Map(), rolls = [], api = skillApi({ "thieving:stall-roll": request => rolls.push(request) }), gains = [];
  api.onObjectInteraction = (label, actions) => interactions.set(label, actions);
  const Stalls = require("../plugins/skills/thieving/Stalls.Thieving"); Stalls(api);
  const object = new core.GameObject(name === "Magic Stall" ? core.ObjectIdentifiers.MAGIC_STALL : core.ObjectIdentifiers.SCIMITAR_STALL,
    new Location(3200, 3201), 10, 0, null);
  const skills = player.getSkillManager(), add = skills.addExperiences.bind(skills);
  t.mock.method(skills, "addExperiences", (skill, amount) => { if (skill === Skill.THIEVING) gains.push(amount); return add(skill, amount); });
  let randoms = 0;
  t.mock.method(Math, "random", () => randoms++ === 0 ? 0.99 : 0);
  t.after(() => {
    Stalls._test.logout({ player }); for (const task of api.tasks) task.stop();
    for (const id of [object.getId(), Stalls._test.emptyStallId(object)]) {
      const current = core.MapObjects.get(id, object.getLocation(), null); if (current) core.ObjectManager.deregister(current, false);
    }
  });
  const event = { player, object, definition: object.getDefinition() };
  interactions.get(name)["Steal from"](event);
  assert.equal(event.handled, true);
  api.tasks[0].execute();
  assert.equal(rolls.length, 1, "one chart request before the complete reward");
  const id = name === "Magic Stall" ? I.AIR_RUNE : I.IRON_SCIMITAR;
  assert.equal(player.getInventory().getAmount(id), 1, "excluded stall reward is neither multiplied nor noted");
  if (name === "Scimitar Stall") assert.equal(player.getInventory().getAmount(Common.noted(id)), 0);
  assert.deepEqual(gains, [name === "Magic Stall" ? 90 : 210]);
  assert.equal(api.tasks.length, name === "Magic Stall" ? 2 : 1, "only Magic Stall retains automatic repeat");
});

test("Soul Harvest: dropped bones and ashes become soul shards in the inventory (while toggled), crops give shards too", () => {
  const who = cases(SOUL_HARVEST);
  const drops = [{ itemId: I.BIG_BONES, amount: 1, noted: false }, { itemId: I.COINS, amount: 5, noted: false }, { itemId: I.VILE_ASHES, amount: 1, noted: false }];
  emit("npc-drops:generated", { player: who.relic, drops });
  assert.deepEqual(drops.map((drop) => drop.itemId), [I.COINS]);
  assert.equal(who.relic.getInventory().getAmount(I.SOUL_SHARD), 32, "12 for big bones, 20 for vile ashes");
  const pick = emit("farming:pick", { player: who.relic, itemId: I.POTATO, amount: 1, experience: 10, stored: 0 });
  assert.deepEqual([pick.itemId, pick.amount, pick.stored], [I.POTATO, 1, 0], "the crop is still handed over");
  const shards = () => who.relic.getInventory().getAmount(I.SOUL_SHARD);
  emit("farming:harvested", { player: who.relic, itemId: I.POTATO, amount: 1, experience: 10 });
  assert.equal(shards(), 34, "10 XP: two shards, 2 XP owed");
  emit("farming:harvested", { player: who.relic, itemId: I.POTATO, amount: 1, experience: 1 });
  assert.equal(shards(), 34, "3 XP owed: no shard yet");
  emit("farming:harvested", { player: who.relic, itemId: I.POTATO, amount: 1, experience: 1 });
  assert.equal(shards(), 35);
  toggle(who.relic, "league_relic_soul_harvest_toggle_bones");
  const kept = [{ itemId: I.BONES, amount: 1, noted: false }];
  emit("npc-drops:generated", { player: who.relic, drops: kept });
  assert.equal(kept.length, 1, "toggled off: bones as usual");
  for (const player of others(who)) {
    const list = [{ itemId: I.BIG_BONES, amount: 1, noted: false }];
    emit("npc-drops:generated", { player, drops: list });
    assert.equal(list[0].itemId, I.BIG_BONES);
    emit("farming:harvested", { player, itemId: I.POTATO, amount: 1, experience: 10 });
    assert.equal(player.getInventory().getAmount(I.SOUL_SHARD), 0);
  }
});

test("Soul Harvest: a health check's Farming XP comes as shards too, a shard per 4 XP", () => {
  const who = cases(SOUL_HARVEST);
  emit("farming:check-health", { player: who.relic, crop: "MAGIC_TREE", type: "TREE", experience: 13768.3 });
  assert.equal(who.relic.getInventory().getAmount(I.SOUL_SHARD), 3442);
  for (const player of others(who)) {
    emit("farming:check-health", { player, crop: "MAGIC_TREE", type: "TREE", experience: 13768.3 });
    assert.equal(player.getInventory().getAmount(I.SOUL_SHARD), 0);
  }
});

test("Soul Harvest: soul shards bind as pure essence at the altars that take it (runecrafting:essence)", () => {
  const altars = {};
  const api = new Proxy({
    core,
    onObjectInteraction: (name, actions) => (altars[name] = { ...altars[name], ...actions }),
    emitCustomEvent: emit,
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  require("../plugins/skills/Runecrafting.plugin").register(api);
  const who = cases(SOUL_HARVEST);
  const craft = (player, objectId) => {
    player.getSkillManager().setCurrentLevel(Skill.RUNECRAFTING, 99, false);
    player.getInventory().resetItems();
    player.getInventory().adds(I.SOUL_SHARD, 20).adds(I.PURE_ESSENCE, 2);
    const event = { player, objectId, handled: false };
    altars.Altar["Craft-rune"](event);
    assert.equal(event.handled, true);
    return player.getInventory();
  };
  const nature = craft(who.relic, core.ObjectIdentifiers.ALTAR_46);
  assert.deepEqual([nature.getAmount(I.SOUL_SHARD), nature.getAmount(I.PURE_ESSENCE), nature.getAmount(I.NATURE_RUNE)], [0, 0, 44], "22 essence, 2 runes each at 99");
  for (const player of others(who)) {
    const kept = craft(player, core.ObjectIdentifiers.ALTAR_46);
    assert.deepEqual([kept.getAmount(I.SOUL_SHARD), kept.getAmount(I.NATURE_RUNE)], [20, 4], "only the pure essence");
  }
});

/** The Runecrafting plugin on a stub api: its altars' object options and its item-on-object hooks. */
function runecrafting() {
  const altars = {}, itemOnObject = [];
  const api = new Proxy({
    core,
    onObjectInteraction: (name, actions) => (altars[name] = { ...altars[name], ...actions }),
    onItemOnObject: (...args) => itemOnObject.push(...itemOnObjectHandlers(...args)),
    emitCustomEvent: emit,
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  require("../plugins/skills/Runecrafting.plugin").register(api);
  const ready = (player, ...items) => {
    player.getSkillManager().setCurrentLevel(Skill.RUNECRAFTING, 99, false);
    player.getInventory().resetItems();
    for (const [id, amount] of items) player.getInventory().adds(id, amount);
    return player.getInventory();
  };
  return { altars, itemOnObject, ready };
}

test("Soul Harvest: soul shards bind as dark essence fragments at Kourend's Blood Altar", () => {
  const { altars, ready } = runecrafting();
  const who = cases(SOUL_HARVEST);
  const bind = (player) => {
    const inventory = ready(player, [I.SOUL_SHARD, 20]);
    const event = { player, objectId: core.ObjectIdentifiers.BLOOD_ALTAR, handled: false };
    altars["Blood Altar"].Bind(event);
    assert.equal(event.handled, true);
    return inventory;
  };
  const relic = bind(who.relic);
  assert.deepEqual([relic.getAmount(I.SOUL_SHARD), relic.getAmount(I.BLOOD_RUNE)], [0, 20], "a blood rune a shard");
  for (const player of others(who)) {
    const kept = bind(player);
    assert.deepEqual([kept.getAmount(I.SOUL_SHARD), kept.getAmount(I.BLOOD_RUNE)], [20, 0]);
  }
});

test("Soul Harvest: soul shards bind at the Ourania Altar as pure essence does", () => {
  const { altars, ready } = runecrafting();
  const who = cases(SOUL_HARVEST);
  const ourania = core.ObjectIdentifiers.ALTAR_31;
  const craft = (player) => {
    const inventory = ready(player, [I.SOUL_SHARD, 10], [I.PURE_ESSENCE, 2]);
    const event = { player, objectId: ourania, handled: false };
    altars.Altar["Craft-rune"](event);
    assert.equal(event.handled, true);
    return inventory;
  };
  const relic = craft(who.relic);
  assert.deepEqual([relic.getAmount(I.SOUL_SHARD), relic.getAmount(I.PURE_ESSENCE)], [0, 0], "all 12 bound");
  for (const player of others(who)) {
    const kept = craft(player);
    assert.deepEqual([kept.getAmount(I.SOUL_SHARD), kept.getAmount(I.PURE_ESSENCE)], [10, 0], "only the pure essence");
  }
});

test("Soul Harvest: soul shards make combination runes as pure essence does", () => {
  const { itemOnObject, ready } = runecrafting();
  const who = cases(SOUL_HARVEST);
  Math.random = () => 0; // every rune binds
  const combine = (player) => {
    const inventory = ready(player, [I.SOUL_SHARD, 5], [I.PURE_ESSENCE, 1], [I.WATER_RUNE, 10], [I.WATER_TALISMAN, 1]);
    // Water runes on the air altar make mist runes.
    const objectId = core.ObjectIdentifiers.ALTAR_33;
    const object = new core.GameObject(objectId, player.getLocation(), 10, 0, null);
    const event = { player, object, objectId, itemId: I.WATER_RUNE, handled: false };
    for (const hook of itemOnObject) hook(event);
    assert.equal(event.handled, true);
    return inventory;
  };
  const relic = combine(who.relic);
  assert.deepEqual([relic.getAmount(I.PURE_ESSENCE), relic.getAmount(I.SOUL_SHARD), relic.getAmount(I.WATER_RUNE), relic.getAmount(I.MIST_RUNE)],
    [0, 0, 4, 6], "the pure essence and the shards, a water rune each");
  for (const player of others(who)) {
    const kept = combine(player);
    assert.deepEqual([kept.getAmount(I.SOUL_SHARD), kept.getAmount(I.MIST_RUNE)], [5, 1], "only the pure essence");
  }
});

test("Eternal Sustenance: the food eaten is back in its slot", () => {
  const who = cases(ETERNAL_SUSTENANCE);
  for (const player of [who.relic, ...others(who)]) {
    player.getInventory().setItem(3, new core.Item(I.SHARK, 1));
    hooks.onCanEat({ player, itemId: I.SHARK, allow: null });
    player.getInventory().deleteAtSlot(3, 1, false);
    emit("food:eaten", { player, itemId: I.SHARK, heal: 20 });
  }
  assert.equal(who.relic.getInventory().getItems()[3]?.getId(), I.SHARK);
  for (const player of others(who)) assert.notEqual(player.getInventory().getItems()[3]?.getId(), I.SHARK);
});

test("Eternal Sustenance: a cocktail's glass left in an earlier free slot is undone with the drink", () => {
  const who = cases(ETERNAL_SUSTENANCE);
  for (const player of [who.relic, ...others(who)]) {
    const inventory = player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, 1));
    inventory.setItem(6, new core.Item(I.FRUIT_BLAST, 1));
    const snapshot = inventory.getItems().map((item) => item?.getId?.() ?? -1);
    hooks.onCanEat({ player, itemId: I.FRUIT_BLAST, allow: null });
    // Food: the drink leaves slot 6 and its glass takes slot 1, the first free one (leavesInFreeSlot).
    inventory.deleteAtSlot(6, 1, false);
    inventory.setItem(1, new core.Item(I.COCKTAIL_GLASS, 1));
    emit("food:eaten", { player, itemId: I.FRUIT_BLAST, heal: 9 });
    player.snapshot = snapshot;
  }
  const ids = (player) => player.getInventory().getItems().map((item) => item?.getId?.() ?? -1);
  assert.deepEqual(ids(who.relic), who.relic.snapshot, "the drink is back and no glass is left");
  for (const player of others(who)) {
    assert.equal(ids(player)[1], I.COCKTAIL_GLASS, "without the relic the glass stays");
    assert.equal(ids(player)[6], -1);
  }
});

test("Eternal Sustenance: a preset food eaten comes back as a preset copy, not a plain one", () => {
  const who = cases(ETERNAL_SUSTENANCE);
  const player = who.relic;
  const shark = new core.Item(I.SHARK, 1);
  for (const meta of [core.Item.UNTRADEABLE_META, core.Item.UNBANKABLE_META, core.Item.PRESET_META]) shark.setMetaValue(meta, true);
  player.getInventory().setItem(3, shark);
  hooks.onCanEat({ player, itemId: I.SHARK, allow: null });
  const meta = player.getInventory().getItems()[3].getMeta();
  player.getInventory().deleteAtSlot(3, 1, false);
  emit("food:eaten", { player, itemId: I.SHARK, heal: 20, meta });
  const back = player.getInventory().getItems()[3];
  assert.equal(back?.getId(), I.SHARK);
  assert.equal(back.isPresetItem(), true, "still a preset copy");
  assert.equal(back.isUntradeable(), true);
});

test("Culling Spree: free Slayer rewards, and 1-3 elite clues from every superior", () => {
  const who = cases(CULLING_SPREE);
  assert.equal(emit("slayer:reward-cost", { player: who.relic, kind: "unlock", cost: 100 }).cost, 0);
  assert.equal(emit("slayer:reward-cost", { player: who.relic, kind: "buy", itemId: I.HERB_SACK, cost: 750 }).cost, 0);
  assert.equal(emit("slayer:reward-cost", { player: who.relic, kind: "buy", itemId: I.ENCHANTED_GEM, cost: 1 }).cost, 1);
  Math.random = () => 0.99;
  const drops = [];
  emit("slayer:superior-rewards", { player: who.relic, drops });
  assert.deepEqual(drops, [{ itemId: I.SCROLL_BOX_ELITE_, amount: 3, noted: false }]);
  for (const player of others(who)) {
    assert.equal(emit("slayer:reward-cost", { player, kind: "unlock", cost: 100 }).cost, 100);
    const none = [];
    emit("slayer:superior-rewards", { player, drops: none });
    assert.equal(none.length, 0);
  }
});

test("Culling Spree: a slain superior brings another half the time (slayer:superior-again)", () => {
  const Superiors = require("../plugins/skills/slayer/Superiors.Slayer");
  const spawned = [];
  Superiors.init({ core, emitCustomEvent: emit, spawnNpc: (definition) => (spawned.push(definition), { getCombat: () => ({ attack() {} }) }) });
  const superiorId = Superiors.resolve().get("bloodveld");
  const superior = {
    getId: () => superiorId,
    getLocation: () => new Location(3420, 3560, 0),
    getCurrentDefinition: () => ({ getName: () => core.CacheDefinitions.getNpc(superiorId).name }),
  };
  const who = cases(CULLING_SPREE);
  assert.ok(Superiors.superiorAgain(who.relic, superior, () => 0.49));
  assert.equal(Superiors.superiorAgain(who.relic, superior, () => 0.5), null, "50%");
  assert.deepEqual(spawned.map(({ id, x, y, owner }) => [id, x, y, owner]), [[superiorId, 3420, 3560, who.relic]], "the same superior where it died");
  for (const player of others(who)) assert.equal(Superiors.superiorAgain(player, superior, () => 0), null);
  assert.equal(spawned.length, 1);
});

test("Culling Spree: the Slayer helmet (i)'s boosts and protection without one (slayer:helmet)", () => {
  const modifiers = {};
  const register = (key) => (fn) => (modifiers[key] = fn);
  const answers = (name, request) => {
    if (name === "slayer:on-task") request.onTask = true;
    emit(name, request);
  };
  require("../plugins/items/SlayerHelmet.plugin").register(new Proxy({
    core,
    emitCustomEvent: answers,
    registerMeleeHitModifier: register("melee"),
    registerRangedHitModifier: register("ranged"),
    registerMagicHitModifier: register("magic"),
  }, { get: (target, key) => (key in target ? target[key] : () => {}) }));
  const Equipment = require("../plugins/skills/slayer/Equipment.Slayer");
  Equipment.init({ core, emitCustomEvent: emit });
  const banshee = Equipment.GEAR.monsters.find((monster) => monster.names.includes("Banshee"));
  const basilisk = Equipment.GEAR.monsters.find((monster) => monster.names.includes("Basilisk"));
  const who = cases(CULLING_SPREE);
  const target = { isNpc: () => true, getAsNpc: () => ({}) };
  const fighting = (player) => Object.assign(player, { getCombat: () => ({ getTarget: () => target }) });
  const entity = (player) => ({ isPlayer: () => true, getAsPlayer: () => fighting(player) });
  assert.deepEqual([modifiers.melee(entity(who.relic), 60), modifiers.ranged(entity(who.relic), 40), modifiers.magic(entity(who.relic), 40)], [70, 46, 46]);
  assert.equal(Equipment.protectedFrom(who.relic, banshee), true, "the helmet covers earmuffs");
  assert.equal(Equipment.protectedFrom(who.relic, basilisk), false, "not a mirror shield");
  for (const player of others(who)) {
    assert.deepEqual([modifiers.melee(entity(player), 60), modifiers.magic(entity(player), 40)], [60, 40]);
    assert.equal(Equipment.protectedFrom(player, banshee), false);
  }
  // The gas checks that name their own headgear: Nex's Smoke virus, Duke Sucellus, the sulphur mine and its rocks, DT1's Smoke Dungeon.
  const Nex = require("../plugins/bosses/nex/Common.Nex");
  Nex.init({ core: { ...core, ItemDefinition: { forId: () => null } }, emitCustomEvent: emit });
  const Duke = require("../plugins/bosses/dukesucellus/Common.DukeSucellus");
  Duke.init({ core, emitCustomEvent: emit });
  const Sulphur = require("../plugins/areas/SulphurMine.plugin");
  Sulphur.register({ core: { ...core, Area: class {}, Boundary: class {} }, emitCustomEvent: emit, registerArea() {} });
  const Mining = require("../plugins/skills/Mining.plugin");
  Mining.register(new Proxy({ core, emitCustomEvent: emit, getTaskManager: () => ({ submit() {} }) }, { get: (target, key) => (key in target ? target[key] : () => {}) }));
  const Smoke = require("../plugins/quests/dt1/SmokeDungeon.DesertTreasureI")(new Proxy({ core, emitCustomEvent: emit }, { get: (target, key) => (key in target ? target[key] : () => {}) }),
    { quest: {}, stageHunt: 0, stageComplete: 0, torchIds: [], torchVarbitFirst: 0, torchAttribute: "" });
  const gas = [require("../plugins/bosses/nex/Specials.Nex").wearsGasProtection, Duke.faceCovered, Sulphur._test.wearsBreathingFilter,
    Mining.wearsBreathingFilter, Smoke.wearsBreathingFilter];
  const bare = (player) => Object.assign(player, { getEquipment: () => ({ get: () => null, getItems: () => [] }) });
  for (const covered of gas) {
    assert.equal(covered(bare(who.relic)), true);
    for (const player of others(who)) assert.equal(covered(bare(player)), false);
  }
});

test("Flow State: catches roll every 2 ticks", () => {
  const who = cases(FLOW_STATE);
  assert.equal(emit("fishing:interval", { player: who.relic, ticks: 5 }).ticks, 2);
  for (const player of others(who)) assert.equal(emit("fishing:interval", { player, ticks: 5 }).ticks, 5);
});

test("Flow State: every listed skill's loop paces at 2 ticks (skills:action-interval): smithing at a furnace or anvil, the minigames' loops, transmutation", () => {
  const who = cases(FLOW_STATE);
  const pace = (player, skill, kind, ticks) => emit("skills:action-interval", { player, skill, kind, ticks }).ticks;
  const loops = [
    [Skill.MINING, "mine"], [Skill.WOODCUTTING, "chop"], [Skill.COOKING, "cook"], [Skill.FIREMAKING, "light"],
    [Skill.FIREMAKING, "tend"], [Skill.PRAYER, "offer"], [Skill.FLETCHING, "logs"], [Skill.SMITHING, "smelt"],
    [Skill.CRAFTING, "leather"], [Skill.CRAFTING, "smelt"], [Skill.FARMING, "rake"], [Skill.FARMING, "harvest"],
    [Skill.MAGIC, "alchemy"], [Skill.MAGIC, "superheat"], [Skill.MAGIC, "enchant"],
    [Skill.SMITHING, "smith"], [Skill.SMITHING, "cannonballs"], [Skill.MAGIC, "transmute"],
    [Skill.WOODCUTTING, "roots"], [Skill.FLETCHING, "roots"], [Skill.FIREMAKING, "brazier"], [Skill.FISHING, "tempoross"],
  ];
  for (const [skill, kind] of loops) {
    assert.equal(pace(who.relic, skill, kind, 5), 2, `${kind} with the relic`);
    assert.equal(pace(who.relic, skill, kind, 1), 1, `${kind}: a faster pace stays (a recipe's own)`);
    for (const player of others(who)) assert.equal(pace(player, skill, kind, 5), 5, `${kind} without it`);
  }
  assert.equal(pace(who.relic, Skill.FISHING, "spot", 5), 5, "a Fishing spot asks fishing:interval instead");
  assert.equal(pace(who.relic, Skill.HERBLORE, "mix", 5), 5, "a skill the Wiki leaves out");
  assert.equal(pace(who.relic, Skill.AGILITY, "lap", 5), 5);
});

/** A skill plugin's api: its tasks kept for the test to run, its events answered by the league's units as well as its own. */
function skillApi(answers = {}) {
  const tasks = [];
  const own = {};
  const submit = (task) => {
    task.setRunning?.(true);
    tasks.push(task);
  };
  return new Proxy({
    core: { ...core, TaskManager: { submit } },
    tasks,
    getTaskManager: () => ({ submit }),
    onCustomEvent: (name, handler) => (own[name] ??= []).push(handler),
    emitCustomEvent: (name, payload) => {
      answers[name]?.(payload);
      for (const handler of [...(own[name] ?? []), ...(custom[name] ?? [])]) handler(payload);
    },
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
}

/** Runs a task for `ticks` ticks, noting each tick `changed()` is true. */
function ticksOf(task, ticks, changed) {
  const at = [];
  for (let tick = 1; tick <= ticks && task.isRunning(); tick++) {
    task.execute();
    if (changed()) at.push(tick);
  }
  return at;
}

test("Flow State: Crafting's make-many loop asks for its pace and makes an item every 2 ticks (3 without)", () => {
  const Crafting = require("../plugins/skills/crafting/Shared.Crafting");
  const api = skillApi();
  Crafting.attach(api);
  const who = cases(FLOW_STATE);
  const made = (player) => {
    let count = 0;
    let seen = 0;
    Crafting.startMaking(player, { amount: 4, startTick: 0, firstTick: 2, interval: 3, kind: "leather", has: () => true, make: () => (count++, true) });
    return ticksOf(api.tasks.at(-1), 12, () => seen !== count && (seen = count, true));
  };
  assert.deepEqual(made(who.relic), [2, 4, 6, 8]);
  for (const player of others(who)) assert.deepEqual(made(player), [2, 5, 8, 11], "the loop's own 3 ticks");
});

test("Flow State: Fletching's knife on logs asks for its pace: shafts every 2 ticks (3 without); a fletching knife's tick stacks, 1 tick", () => {
  const Fletching = require("../plugins/skills/fletching/Shared.Fletching");
  const api = skillApi();
  Fletching.init(api);
  const who = cases(FLOW_STATE);
  const cut = (player, knife) => {
    player.getInventory().resetItems?.();
    player.getInventory().add(new core.Item(knife, 1)).add(new core.Item(I.LOGS, 3));
    let menu = null;
    const sender = player.getPacketSender();
    player.getPacketSender = () => new Proxy(sender, { get: (target, key) => (key === "sendCreationMenu" ? (value) => (menu = value, sender) : target[key]) });
    Fletching.handlePair(player, knife, I.LOGS);
    menu.execute(I.ARROW_SHAFT, 3);
    let seen = player.getInventory().getAmount(I.ARROW_SHAFT);
    const at = ticksOf(api.tasks.at(-1), 12, () => {
      const shafts = player.getInventory().getAmount(I.ARROW_SHAFT);
      return shafts !== seen && (seen = shafts, true);
    });
    player.getPacketSender = () => sender;
    return at;
  };
  assert.deepEqual(cut(who.relic, I.KNIFE), [2, 4, 6]);
  for (const player of others(who)) assert.deepEqual(cut(player, I.KNIFE), [2, 5, 8], "the logs group's own 3 ticks");
  // Wiki (Fletching knife): the knife's tick comes off every item but the first, and on arrow shafts "both the first
  // and second logs are fletched at the normal speed" (82930572c, #3571). Wiki (Flow State): it stacks with the knife,
  // "lowered to 1 tick". So the second log keeps the relic's 2 and the third takes 1.
  assert.deepEqual(cut(who.relic, I.FLETCHING_KNIFE), [2, 4, 5], "the knife's tick off the relic's 2, from the third log");
  for (const player of others(who)) assert.deepEqual(cut(player, I.FLETCHING_KNIFE), [2, 5, 7], "the knife's own 2 ticks, from the third log");
});

test("Flow State: bones offered on an altar repeat every 2 ticks (4 without)", () => {
  const BoneAltars = require("../plugins/skills/BoneAltars.plugin");
  const api = skillApi({ "prayer:bone": (request) => { if (request.itemId === I.BONES) request.bone = { xp: 4.5 }; } });
  BoneAltars.register(api);
  const who = cases(FLOW_STATE);
  const altar = { blessing: () => ({ experience: 4.5, message: "The gods are pleased with your offering." }) };
  const object = { getLocation: () => new Location(3201, 3200, 0) };
  const offered = (player) => {
    player.getInventory().add(new core.Item(I.BONES, 8));
    const request = { player, object, itemId: I.BONES, altar, handled: false };
    api.emitCustomEvent("bone-altars:offer", request);
    assert.equal(request.handled, true);
    assert.equal(player.getInventory().getAmount(I.BONES), 7, "the first at once");
    let left = 7;
    return ticksOf(api.tasks.at(-1), 8, () => {
      const now = player.getInventory().getAmount(I.BONES);
      return now !== left && (left = now, true);
    });
  };
  Math.random = () => 0.99;
  assert.deepEqual(offered(who.relic), [2, 4, 6, 8]);
  for (const player of others(who)) assert.deepEqual(offered(player), [4, 8], "the altar's own 4 ticks");
});

test("skills:action-interval: unanswered, a loop keeps its own pace; never under 1", () => {
  const { actionInterval } = require("../plugins/skills/SkillActions");
  const seen = [];
  const emitter = { emitCustomEvent: (name, request) => seen.push([name, { ...request }]) };
  const player = character("pace", "main");
  assert.equal(actionInterval(emitter, player, Skill.MINING, "mine", 5), 5);
  assert.deepEqual(seen, [
    ["skills:action-interval", { player, skill: Skill.MINING, kind: "mine", ticks: 5 }],
    ["skills:action-scheduled", { player, skill: Skill.MINING, ticks: 5 }],
  ]);
  assert.equal(actionInterval({ emitCustomEvent: (name, request) => (request.ticks = 0) }, player, Skill.MINING, "mine", 5), 1);
  assert.equal(actionInterval(null, player, Skill.MINING, "mine", 4), 4);
});

test("Executioner (Demonic Pacts): the axe finishes an NPC under 20%, but never Yama or the Gemstone Crab", () => {
  const who = cases(EXECUTIONER);
  const npc = (name) => ({ isNpc: () => true, isPlayer: () => false, getHitpoints: () => 10, getMaxHitpoints: () => 100, getDefinition: () => ({ getName: () => name }) });
  const struck = (attacker, target) => {
    const damage = new core.HitDamage(0, core.HitMask.BLUE);
    hooks.onCombatHitDamage({ attacker, target, combatType: core.CombatType.RANGED, hit: null, damage, accurate: false });
    return damage.getDamage();
  };
  for (const player of [who.relic, ...others(who)]) player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(I.SAGES_AXE, 1));
  assert.equal(struck(who.relic, npc("Goblin")), 10);
  assert.equal(struck(who.relic, npc("Yama")), 0);
  assert.equal(struck(who.relic, npc("Gemstone Crab")), 0);
  for (const player of [who.without, who.main]) assert.equal(struck(player, npc("Goblin")), 0);
});

test("Executioner (Demonic Pacts): the axe reaches 6 tiles for its owner, the shared profile's 5 otherwise", () => {
  const who = cases(EXECUTIONER);
  const reach = (attacker, combatType = core.CombatType.RANGED, distance = 5) => {
    const event = { attacker, target: {}, combatType, manualCast: false, distance };
    hooks.onCombatAttackDistance(event);
    return event.distance;
  };
  for (const player of [who.relic, ...others(who)]) player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(I.SAGES_AXE, 1));
  assert.equal(reach(who.relic), 6);
  assert.equal(reach(who.relic, core.CombatType.RANGED, 7), 8, "a tile more on top of what else sets it");
  assert.equal(reach(who.relic, core.CombatType.RANGED, 10), 10, "never past 10");
  assert.equal(reach(who.relic, core.CombatType.MELEE, 1), 1);
  for (const player of others(who)) assert.equal(reach(player), 5);
  who.relic.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_THROWNAXE, 1));
  assert.equal(reach(who.relic, core.CombatType.RANGED, 4), 4, "another weapon");
});

test("Flask of Fervour: everything restored, hits on the player 0 for four ticks, three minutes of cooldown cut by big hits", () => {
  const who = cases(FLASK_OF_FERVOUR);
  const flask = itemActions.get("Flask of fervour");
  const skills = who.relic.getSkillManager();
  skills.setMaxLevels(Skill.HITPOINTS, 90, false);
  who.relic.setHitpoints(10);
  who.relic.setPoisonDamage(6);
  who.relic.setVenomed(true);
  assert.equal(who.relic.isVenomed(), true);
  const cures = [];
  const listeners = custom["combat:clear-bleed"];
  custom["combat:clear-bleed"] = [(request) => cures.push(request.target)];
  const event = { player: who.relic, handled: false };
  try {
    flask.Activate(event);
  } finally {
    custom["combat:clear-bleed"] = listeners;
  }
  assert.equal(event.handled, true);
  assert.equal(who.relic.getHitpoints(), skills.getMaxLevel(Skill.HITPOINTS));
  // Wiki (Demonic Pacts League, 6 May 2026): bleed, poison and venom cleared; rsprox 238/04190 stops a bleed.
  // The venom flag itself, not only the damage: a flag left set would turn the next poison into venom.
  assert.equal(who.relic.venomed, false, "venom cured");
  assert.deepEqual(cures, [who.relic], "bleed cured");
  assert.equal(who.relic.sent.messages.at(-1), "<col=FE206A>Your Flask of fervour unleashes its power. The Sigil has lost power for 3 minutes.");
  const hit = new core.HitDamage(25, core.HitMask.RED);
  emit("combat:damage-apply", { target: who.relic, hit });
  assert.equal(hit.getDamage(), 0, "shielded");
  flask.Activate({ player: who.relic, handled: false });
  assert.equal(who.relic.sent.messages.at(-1), "<col=FE206A>The Flask of fervour is on cooldown for another 180 seconds!");
  const ReadyAt = require("../plugins/modes/leaguerelics/FlaskOfFervour.LeagueRelics").READY_AT_ATTRIBUTE;
  const before = who.relic.getAttribute(ReadyAt);
  let applied;
  hooks.onPlayerDealtDamage({ player: who.relic, target: null, hit: {
    getHits: () => [{ onApplied: (fn) => (applied = fn) }],
    getCombatType: () => core.CombatType.MELEE, isAccurate: () => true, getTotalDamage: () => 35,
    getCombatMethod: () => core.CombatFactory.MELEE_COMBAT, getTarget: () => null,
  } });
  applied(35);
  assert.equal(before - who.relic.getAttribute(ReadyAt), 1800, "three ticks off for 35 damage");
  for (const player of [who.without, who.main]) {
    const other = { player, handled: false };
    assert.equal(flask.Activate(other), false);
    assert.equal(other.handled, false);
  }
});

test("Flask of Fervour: three explosions 1, 3 and 5 ticks on, with the recording's impacts; 60% of Prayer to NPCs, 30% to players in PvP", (t) => {
  const who = cases(FLASK_OF_FERVOUR);
  const flask = itemActions.get("Flask of fervour");
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => tasks.push(task));
  t.mock.method(core.CombatFactory, "validTarget", () => true);
  const wilderness = new Set();
  t.mock.method(core.CombatFactory, "canAttackByPolicy", (attacker, target) =>
    (target.isPlayer?.() && !wilderness.has(target) ? core.CanAttackResponse.CANT_ATTACK_IN_AREA : core.CanAttackResponse.CAN_ATTACK));
  const victim = (name, at, isPlayer = false) => {
    const pending = [];
    return {
      pending, isPlayer: () => isPlayer, getHitpoints: () => 50, getLocation: () => at,
      getDefinition: () => ({ getName: () => name }), getCurrentDefinition: () => ({ isAttackable: () => true }),
      getTimers: () => ({ has: () => false }),
      getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => pending.push(...hits.map((hit) => hit.getDamage())) }) }),
    };
  };
  const here = who.relic.getLocation();
  const goblin = victim("Goblin", new Location(here.getX() + 3, here.getY(), 0));
  const far = victim("Goblin", new Location(here.getX() + 4, here.getY(), 0));
  const yama = victim("Yama", new Location(here.getX() + 1, here.getY(), 0));
  const rival = victim("rival", new Location(here.getX(), here.getY() - 2, 0), true);
  const bystander = victim("bystander", new Location(here.getX(), here.getY() + 1, 0), true);
  wilderness.add(rival);
  const immune = ["Blood Moon", "Blue Moon", "Eclipse Moon", "Enraged Blood Moon", "Fragment of Seren"].map((name) => {
    const npc = victim("null", new Location(here.getX() + 1, here.getY() + 1, 0));
    npc.getCurrentDefinition = () => ({ isAttackable: () => true, getName: () => name });
    return npc;
  });
  who.relic.getLocalNpcs = () => [goblin, far, yama, ...immune];
  who.relic.getLocalPlayers = () => [who.relic, rival, bystander];
  const graphics = [];
  const sender = who.relic.getPacketSender();
  who.relic.getPacketSender = () => new Proxy(sender, { get: (target, key) => (key === "sendGlobalGraphic"
    ? (graphic, at) => (graphics.push([graphic.id, graphic.delay, at.getX() - here.getX(), at.getY() - here.getY()]), sender) : target[key]) });
  who.relic.getSkillManager().setMaxLevels(Skill.PRAYER, 99, false);
  flask.Activate({ player: who.relic, handled: false });
  const explosions = tasks.filter((task) => task.getDelay() < 10).sort((a, b) => a.getDelay() - b.getDelay());
  assert.deepEqual(explosions.map((task) => task.getDelay()), [1, 3, 5]);
  assert.equal(graphics.length, 0, "nothing on the Activate tick");
  for (const task of explosions) task.execute();
  assert.deepEqual([goblin.pending, rival.pending], [[59, 59, 59], [29, 29, 29]]);
  assert.deepEqual([far.pending, yama.pending, bystander.pending], [[], [], []], "out of reach, spared, not in PvP");
  assert.deepEqual(immune.map((npc) => npc.pending), [[], [], [], [], []], "the Moons of Peril and the Fragment of Seren are spared too");
  const impact = core.CacheDefinitions.getSpotanimId("leagues_6_sigil_of_life_impact");
  assert.equal(graphics.length, 72, "8 lines of 3, three times");
  const first = graphics.slice(0, 24);
  assert.ok(first.every(([id]) => id === impact));
  assert.deepEqual(first.filter(([, , dx, dy]) => dx === 1 && dy === 1).map(([, delay]) => delay), [20]);
  assert.deepEqual(first.filter(([, , dx, dy]) => dx === -2 && dy === 0).map(([, delay]) => delay), [30]);
  assert.deepEqual(first.filter(([, , dx, dy]) => dx === 0 && dy === -3).map(([, delay]) => delay), [40]);
  who.relic.getPacketSender = () => sender;
});

test("Flask of Fervour: a level boosted above its maximum is kept, not lowered", () => {
  const who = cases(FLASK_OF_FERVOUR);
  const skills = who.relic.getSkillManager();
  skills.setMaxLevels(Skill.HITPOINTS, 99, false);
  skills.setMaxLevels(Skill.PRAYER, 70, false);
  who.relic.setHitpoints(188);
  skills.setCurrentLevel(Skill.PRAYER, 80, false);
  itemActions.get("Flask of fervour").Activate({ player: who.relic, handled: false });
  assert.equal(who.relic.getHitpoints(), 188);
  assert.equal(skills.getCurrentLevel(Skill.PRAYER), 80);
  const low = cases(FLASK_OF_FERVOUR).relic;
  low.getSkillManager().setMaxLevels(Skill.HITPOINTS, 99, false);
  low.getSkillManager().setMaxLevels(Skill.PRAYER, 70, false);
  low.setHitpoints(5);
  low.getSkillManager().setCurrentLevel(Skill.PRAYER, 1, false);
  itemActions.get("Flask of fervour").Activate({ player: low, handled: false });
  assert.equal(low.getHitpoints(), 99);
  assert.equal(low.getSkillManager().getCurrentLevel(Skill.PRAYER), 70);
});

test("Flask of Fervour: the shield lasts exactly four game ticks, whatever the wall clock says", (t) => {
  const who = cases(FLASK_OF_FERVOUR);
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  t.mock.method(core.TaskManager, "submit", () => {});
  itemActions.get("Flask of fervour").Activate({ player: who.relic, handled: false });
  const zeroed = (at) => {
    cycle = at;
    const hit = new core.HitDamage(25, core.HitMask.RED);
    emit("combat:damage-apply", { target: who.relic, hit });
    return hit.getDamage() === 0;
  };
  assert.deepEqual([1000, 1001, 1002, 1003].map(zeroed), [true, true, true, true]);
  assert.equal(zeroed(1004), false, "over after four ticks");
});

test("Flask of Fervour: a large NPC is hit when any tile of it is within three tiles", (t) => {
  const who = cases(FLASK_OF_FERVOUR);
  const flask = itemActions.get("Flask of fervour");
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => tasks.push(task));
  t.mock.method(core.CombatFactory, "validTarget", () => true);
  t.mock.method(core.CombatFactory, "canAttackByPolicy", () => core.CanAttackResponse.CAN_ATTACK);
  const here = who.relic.getLocation();
  const giant = (size, dx) => {
    const pending = [];
    return {
      pending, isPlayer: () => false, getHitpoints: () => 50, getSize: () => size,
      getLocation: () => new Location(here.getX() - dx, here.getY(), 0),
      getDefinition: () => ({ getName: () => "Araxxor" }), getCurrentDefinition: () => ({ isAttackable: () => true }),
      getTimers: () => ({ has: () => false }),
      getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => pending.push(...hits.map((hit) => hit.getDamage())) }) }),
    };
  };
  // A 5x5 NPC whose south-west tile is 6 west spans 6..2 tiles west of the player: its far edge is 2 away.
  const big = giant(5, 6);
  const farBig = giant(5, 8);
  const small = giant(1, 6);
  who.relic.getLocalNpcs = () => [big, farBig, small];
  who.relic.getSkillManager().setMaxLevels(Skill.PRAYER, 99, false);
  flask.Activate({ player: who.relic, handled: false });
  for (const task of tasks.filter((task) => task.getDelay() < 10)) task.execute();
  assert.deepEqual(big.pending, [59, 59, 59]);
  assert.deepEqual([farBig.pending, small.pending], [[], []], "5x5 with its edge 4 away, and a 1x1 6 away");
});

test("Flask of Fervour: a real Moon of Peril (nameless parent id 13016, named only by its variant) and the Nightmare Husk, Parasite and Sleepwalker are spared; a Goblin is not", (t) => {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const who = cases(FLASK_OF_FERVOUR);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => tasks.push(task));
  t.mock.method(core.CombatFactory, "validTarget", () => true);
  t.mock.method(core.CombatFactory, "canAttackByPolicy", () => core.CanAttackResponse.CAN_ATTACK);
  const here = who.relic.getLocation();
  const at = new Location(here.getX() + 1, here.getY(), here.getZ());
  const moon = new NPC(13016, at);
  const goblin = new NPC(core.NpcIdentifiers.GOBLIN, at);
  const nightmare = [9454, 9452, 9446, 9468].map((id) => new NPC(id, at));
  assert.notEqual(moon.getDefinition().getName(), "Blood Moon", "the parent itself carries no Moon name");
  for (const npc of [moon, goblin, ...nightmare]) {
    npc.setHitpoints(50);
    npc.getCombat().getHitQueue().addPendingDamage = (hits) => (npc.taken = (npc.taken ?? []).concat(hits.map((hit) => hit.getDamage())));
  }
  who.relic.getLocalNpcs = () => [moon, goblin, ...nightmare];
  who.relic.getSkillManager().setMaxLevels(Skill.PRAYER, 99, false);
  itemActions.get("Flask of fervour").Activate({ player: who.relic, handled: false });
  const sender = who.relic.getPacketSender();
  // The transform reads the player's varbits through the packet sender: a fresh player has them all at 0.
  who.relic.getPacketSender = () => new Proxy(sender, { get: (target, key) => (key === "getVarbit" || key === "getVarp" ? () => 0 : target[key]) });
  for (const task of tasks.filter((task) => task.getDelay() < 10)) task.execute();
  who.relic.getPacketSender = () => sender;
  assert.equal(moon.taken, undefined);
  assert.deepEqual(nightmare.map((npc) => npc.taken), [undefined, undefined, undefined, undefined], "the Nightmare Husk, Parasite and Sleepwalker (and Phosani Parasite)");
  assert.ok(goblin.taken?.length > 0, "an ordinary NPC is struck");
});

/** Activates the flask beside real NPCs of these ids and a Goblin; `land` runs after each explosion. */
function explodeBeside(t, ids, land = () => {}) {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const who = cases(FLASK_OF_FERVOUR);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => tasks.push(task));
  t.mock.method(core.CombatFactory, "validTarget", () => true);
  t.mock.method(core.CombatFactory, "canAttackByPolicy", () => core.CanAttackResponse.CAN_ATTACK);
  const here = who.relic.getLocation();
  const at = new Location(here.getX() + 1, here.getY(), here.getZ());
  const npcs = [...ids, core.NpcIdentifiers.GOBLIN].map((id) => {
    const npc = new NPC(id, at);
    npc.setHitpoints(500);
    npc.taken = [];
    const queue = npc.getCombat().getHitQueue();
    const add = queue.addPendingDamage.bind(queue);
    queue.addPendingDamage = (hits) => {
      npc.taken.push(...hits.map((hit) => hit.getDamage()));
      add(hits);
    };
    return npc;
  });
  who.relic.getLocalNpcs = () => npcs;
  who.relic.getSkillManager().setMaxLevels(Skill.PRAYER, 99, false);
  itemActions.get("Flask of fervour").Activate({ player: who.relic, handled: false });
  tasks.filter((task) => task.getDelay() < 10).sort((a, b) => a.getDelay() - b.getDelay()).forEach((task, index) => {
    task.execute();
    land(index, npcs, who.relic);
  });
  const goblin = npcs.pop();
  assert.deepEqual(goblin.taken, [59, 59, 59], "an ordinary NPC takes 60% of the base Prayer level");
  return npcs;
}

for (const [name, ids, idle, source] of [
  ["Phosani's Nightmare", [9416, 9417, 9418, 11153, 9419, 9420, 9421, 11155, 9422, 11154], [9423, 9424, 377],
    "rsprox 237/01156 ticks 29567 and 29569"],
  ["The Nightmare", [9425, 9426, 9427, 9428, 9429, 9430, 9431], [9432, 9433, 378],
    "ours: as Phosani's"],
]) {
  test(`Flask of Fervour: every form of ${name} that fights takes 9, not 59 (${source})`, (t) => {
    const npcs = explodeBeside(t, [...ids, ...idle]);
    assert.deepEqual(npcs.map((npc) => npc.getDefinition().getName()), npcs.map(() => name));
    assert.deepEqual(npcs.map((npc) => [npc.getId(), npc.taken]),
      [...ids.map((id) => [id, [9, 9, 9]]), ...idle.map((id) => [id, []])]);
  });
}

test("Flask of Fervour: Skotizo, Vyrewatch Sentinels and the Chambers' Guardians take 9, other tier 3 vampyres nothing (Wiki)", (t) => {
  // Skotizo, two sentinels and both Guardians; then Vyrewatch, Ranis Drakan, a venator, an ancient feral vyre,
  // Vanstrom Klause, Lowerniel Drakan, Damien Leucurte and the Wyrd.
  const reduced = [7286, 9756, 9763, 7569, 7570], none = [3717, 8244, 15765, 16229, 9569, 16204, 9564, 16212];
  const npcs = explodeBeside(t, [...reduced, ...none]);
  assert.deepEqual(npcs.map((npc) => [npc.getId(), npc.taken]),
    [...reduced.map((id) => [id, [9, 9, 9]]), ...none.map((id) => [id, []])]);
});

test("Flask of Fervour: a quarter to the Alchemical Hydra behind its shield, all of it once that is gone", (t) => {
  const HydraCommon = require("../plugins/bosses/alchemicalhydra/Common.AlchemicalHydra");
  const { Fight } = require("../plugins/bosses/alchemicalhydra/Fight.AlchemicalHydra");
  const Lair = require("../plugins/bosses/alchemicalhydra/Lair.AlchemicalHydra");
  const event = "league:flask-of-fervour-damage", before = custom[event];
  t.after(() => { custom[event] = before; });
  HydraCommon.init(PluginManager.createApi("FlaskHydraFixture"));
  const register = { onCustomEvent: (name, handler) => { if (name === event) custom[event] = [handler]; } };
  Lair.attach(new Proxy(register, { get: (target, key) => target[key] ?? (() => {}) }));
  const fight = Object.assign(Object.create(Fight.prototype), { shielded: true, phase: 0 });
  const answer = custom[event][0];
  custom[event] = [(blast) => {
    if (HydraCommon.isHydra(blast.npc)) blast.npc.__hydraFight = fight;
    answer(blast);
  }];
  const [hydra] = explodeBeside(t, [8615], (index) => { if (index === 1) fight.shielded = false; });
  assert.deepEqual(hydra.taken, [14, 14, 59]);
});

test("Flask of Fervour: the Great Olm's head and both claws take nothing", (t) => {
  const ids = [7550, 7551, 7552, 7553, 7554, 7555];
  const npcs = explodeBeside(t, ids);
  assert.ok(npcs.every((npc) => npc.getDefinition().getName().startsWith("Great Olm")));
  assert.deepEqual(npcs.slice(3).map((npc) => npc.getCurrentDefinition().isAttackable()), [true, true, true]);
  assert.deepEqual(npcs.map((npc) => [npc.getId(), npc.taken]), ids.map((id) => [id, []]));
});

test("Flask of Fervour: what it deals comes off the Nightmare's shield and last hitpoints, and nothing while she can't be hurt", (t) => {
  const NightmareCommon = require("../plugins/bosses/nightmare/Common.Nightmare");
  const { Fight, attachFight } = require("../plugins/bosses/nightmare/Fight.Nightmare");
  const api = PluginManager.createApi("FlaskNightmareFixture");
  NightmareCommon.init(api);
  attachFight(api);
  const run = (stage) => {
    const fight = Object.assign(Object.create(Fight.prototype), {
      phosani: true, stage, state: "fighting", shield: 400, shieldMax: 400, hitpoints: 150, players: () => [], updateHud() {},
      dream: { arenaTile: (at) => [at.getX(), at.getY()] },
    });
    const messages = [];
    const splats = [];
    explodeBeside(t, [11154], (index, [boss], player) => {
      if (index === 0) {
        boss.__nightmareFight = fight;
        fight.boss = boss;
        boss.setHitpointsLocked(true);
        boss.isRegistered = () => true;
        player.sendMessage = (text) => messages.push(text);
      }
      boss.getCombat().getHitQueue().process(5000 + index);
      if (index === 2) splats.push(...boss.getTickHits().map((hit) => hit.getDamage()));
    });
    t.mock.restoreAll();
    return { shield: fight.shield, hitpoints: fight.hitpoints, splats, messages };
  };
  assert.deepEqual(run("desperate"), { shield: 400, hitpoints: 123, splats: [9, 9, 9], messages: [] });
  assert.deepEqual(run("shield"), { shield: 373, hitpoints: 150, splats: [9, 9, 9], messages: [] });
  assert.deepEqual(run("sleepwalkers"), { shield: 400, hitpoints: 150, splats: [0, 0, 0], messages: [] });
});

/** The Agility plugin, attached to a test api: its ground-item taken hook and the marks it lays kept for the test. */
function agility() {
  const taken = [];
  const found = [];
  const laid = [];
  const floor = {
    inventoryCapacity: (player, item) => player.getInventory().getAddableAmount(item),
    registerLocation: (player, item, position, privateArea, options) => laid.push({ item, position, options }),
    ownedBy: () => [],
  };
  const api = new Proxy({
    core,
    getTaskManager: () => ({ submit() {} }),
    getItemOnGroundManager: () => floor,
    onCustomEvent: (name, handler) => {
      if (name === "ground-items:taken") taken.push(handler);
      if (name === "agility:course-find-taken") found.push(handler);
    },
    emitCustomEvent: (name, payload) => {
      for (const handler of custom[name] ?? []) handler(payload);
    },
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  require("../plugins/skills/Agility.plugin").register(api);
  /** Picks up a course mark the player owns on `tile` (credited to the inventory: "ground-items:taken"). */
  const pickUp = (player, [x, y, z]) => {
    const groundItem = {
      getItem: () => new core.Item(I.MARK_OF_GRACE, 1), getgoesGlobal: () => false, getDespawnDelay: () => 1000,
      getPosition: () => new core.Location(x, y, z),
    };
    for (const handler of taken) handler({ player, groundItem, source: "pickup", itemId: I.MARK_OF_GRACE, amount: 1 });
  };
  return { pickUp, laid, found };
}

test("Hotfoot: a rooftop lap's mark is a 33% chance (agility:mark-chance), not on other courses", () => {
  const who = cases(HOTFOOT);
  const chance = (player, course) => emit("agility:mark-chance", { player, course, chance: 0.0667 }).chance;
  for (const course of ["draynor", "alkharid", "varrock", "canifis", "falador", "seers", "pollnivneach", "rellekka", "ardougne"]) {
    assert.equal(chance(who.relic, course), 0.33, course);
  }
  assert.equal(chance(who.relic, "ape-atoll"), 0.0667, "not a rooftop course");
  assert.equal(chance(who.relic, "shayzien-basic"), 0.0667, "not a rooftop course");
  for (const player of others(who)) assert.equal(chance(player, "draynor"), 0.0667);
});

test("Hotfoot: a picked-up course mark finishes a lap, counted twice and paid, with 10,000 coins and its own 33% mark roll", () => {
  const { pickUp, laid } = agility();
  const who = cases(HOTFOOT);
  const mark = [3275, 3186, 3];
  const laps = (player) => player.getAttribute("agility.laps")?.alkharid ?? 0;
  for (const player of Object.values(who)) {
    player.getSkillManager().setCurrentLevel(Skill.AGILITY, 99, false).setMaxLevels(Skill.AGILITY, 99, false);
    player.setAttribute("agility.progress", { course: "alkharid", index: 3 });
  }
  // 99 Agility on Al Kharid: the course's own chance is 2/6 cut to a fifth, under 0.32; Hotfoot's is 0.33.
  Math.random = () => 0.32;
  const before = xp(who.relic, Skill.AGILITY);
  pickUp(who.relic, mark);
  assert.equal(laps(who.relic), 2, "the lap counts twice");
  assert.equal(who.relic.getAttribute("agility.progress"), null, "the lap in progress is over");
  // Al Kharid's lap is all obstacle XP since the 8 May 2024 rebalance (Wiki), so no bonus is paid.
  assert.equal(xp(who.relic, Skill.AGILITY), before, "no completion bonus on Al Kharid");
  assert.equal(who.relic.getInventory().getAmount(I.COINS), 10000);
  assert.equal(laid.filter(({ item }) => item.getId() === I.MARK_OF_GRACE).length, 1, "the finished lap rolls its own mark at 33%");

  for (const player of others(who)) {
    laid.length = 0;
    pickUp(player, mark);
    // Raging Echoes' slot is Corner Cutter, whose laps also count twice, but a mark finishes none.
    assert.equal(laps(player), 0, player.getUsername());
    assert.deepEqual(player.getAttribute("agility.progress"), { course: "alkharid", index: 3 });
    assert.equal(player.getInventory().getAmount(I.COINS), 0);
    assert.equal(laid.length, 0);
  }
  const elsewhere = character("elsewhere", "league", HOTFOOT);
  pickUp(elsewhere, [3200, 3200, 0]);
  assert.equal(laps(elsewhere), 0, "a mark off every course's mark tiles finishes nothing");
});

test("Hotfoot: Colossal Wyrm termites come twofold and scooping them finishes the lap with 10,000 coins; bone shards stay as they are", () => {
  const { found } = agility();
  const Wyrm = require("../plugins/areas/ColossalWyrmAgility.plugin");
  const { Loc } = require("../plugins/skills/agility/courses/ColossalWyrmSteps.Agility");
  const wyrmEvents = {};
  Wyrm.register(new Proxy({
    core,
    getItemOnGroundManager: () => ({ registerLocation() {} }),
    onCustomEvent: (name, handler) => { (wyrmEvents[name] ??= []).push(handler); },
    emitCustomEvent: (name, payload) => {
      if (name === "agility:course-find-taken") for (const handler of found) handler(payload);
      else emit(name, payload);
    },
  }, { get: (target, key) => (key in target ? target[key] : () => {}) }));
  const who = cases(HOTFOOT);
  const laps = (player) => player.getAttribute("agility.laps")?.["wyrm-advanced"] ?? 0;
  // The first advanced-only marker (16-21 termites); every roll at its lowest, so 16 termites and 22 bone shards.
  Math.random = () => 0;
  for (const player of Object.values(who)) {
    player.getSkillManager().setCurrentLevel(Skill.AGILITY, 99, false).setMaxLevels(Skill.AGILITY, 99, false);
    player.setAttribute("agility.progress", { course: "wyrm-advanced", index: 3 });
    player.setAttribute(Wyrm.TERMITE_MARKER_ATTRIBUTE, 8);
    for (const handler of wyrmEvents["agility:obstacle"]) handler({ player, objectId: Loc.ADVANCED_EDGE });
  }
  assert.equal(who.relic.getInventory().getAmount(I.TERMITES), 32, "twofold");
  assert.ok(who.relic.sent.messages.includes("You managed to scoop up <col=ff3045>32 termites</col>!"));
  assert.equal(who.relic.getInventory().getAmount(I.BLESSED_BONE_SHARDS), 22, "the shards aren't doubled");
  assert.equal(laps(who.relic), 2, "the lap is finished, counted twice");
  assert.equal(who.relic.getAttribute("agility.progress"), null, "the lap in progress is over");
  assert.equal(who.relic.getInventory().getAmount(I.COINS), 10000);
  for (const player of others(who)) {
    assert.equal(player.getInventory().getAmount(I.TERMITES), 16, player.getUsername());
    assert.equal(laps(player), 0, player.getUsername());
    assert.deepEqual(player.getAttribute("agility.progress"), { course: "wyrm-advanced", index: 3 });
    assert.equal(player.getInventory().getAmount(I.COINS), 0);
  }
});

test("Barbarian Gathering: bare hands chop and mine as the crystal axe and pickaxe, at any level; without it, no tool", () => {
  const Woodcutting = require("../plugins/skills/Woodcutting.plugin");
  const Mining = require("../plugins/skills/Mining.plugin");
  Woodcutting.register(skillApi());
  Mining.register(skillApi());
  const who = cases(BARBARIAN_GATHERING);
  const axe = Woodcutting.findBestUsableAxe(who.relic);
  const crystalAxe = Woodcutting.AXES.find((entry) => entry.id === I.CRYSTAL_AXE);
  assert.deepEqual([axe.id, axe.tier, axe.animationId, axe.requiredLevel, axe.requiredAgility], [null, crystalAxe.tier, 13870, 1, 1],
    "the crystal axe's cut chance with the relic's barehand sequence");
  const pickaxe = Mining.findBestPickaxe(who.relic);
  const crystalPickaxe = Mining.PICKAXES.find((entry) => entry.id === I.CRYSTAL_PICKAXE);
  assert.deepEqual([pickaxe.id, pickaxe.key, pickaxe.attemptIntervalTicks, pickaxe.requiredLevel], [null, "crystal", crystalPickaxe.attemptIntervalTicks, 1]);

  assert.equal(pickaxe.animation.getId(), 13869);

  // The Great Guardians' weight, asked of empty hands: a dragon pickaxe's (50 + Mining + 61) / 150.
  const Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const Guardians = require("../plugins/minigames/cox/Guardians.ChambersOfXeric");
  Shared.bind(skillApi());
  assert.equal(Guardians.pickaxeFactor(who.relic), (50 + Shared.level(who.relic, "MINING") + 61) / 150);
  for (const player of others(who)) assert.equal(Guardians.pickaxeFactor(player), 0);
  const hit = (type) => ({ getCombatType: () => type });
  assert.ok(Guardians.pickaxeFactor(who.relic, hit(core.CombatType.MELEE)) > 0, "a punch");
  assert.equal(Guardians.pickaxeFactor(who.relic, hit(core.CombatType.MAGIC)), 0, "not a spell");

  who.relic.getInventory().add(new core.Item(I.BRONZE_AXE, 1));
  who.relic.getInventory().add(new core.Item(I.BRONZE_PICKAXE, 1));
  assert.equal(Woodcutting.findBestUsableAxe(who.relic).id, I.BRONZE_AXE, "a held axe is used before bare hands");
  assert.equal(Mining.findBestPickaxe(who.relic).id, I.BRONZE_PICKAXE, "a held pickaxe is used before bare hands");
  for (const player of others(who)) {
    assert.equal(Woodcutting.findBestUsableAxe(player), null);
    assert.equal(Mining.findBestPickaxe(player), null);
  }
});

test("Barbarian Gathering: bare hands fish a bait spot with no bait, and use none; a held rod still takes bait", () => {
  const Fishing = require("../plugins/skills/Fishing.plugin");
  Fishing.register(skillApi());
  const who = cases(BARBARIAN_GATHERING);
  const tool = Fishing.TOOLS.FISHING_ROD;
  for (const player of Object.values(who)) player.getSkillManager().setCurrentLevel(Skill.FISHING, 99, false).setMaxLevels(Skill.FISHING, 99, false);
  const hands = Fishing.hasToolRequirements(who.relic, tool);
  assert.equal(hands?.baitless, true, "no rod and no bait: bare hands");
  for (const method of [tool, Fishing.TOOLS.NET, Fishing.TOOLS.HARPOON]) {
    const variant = Fishing.hasToolRequirements(who.relic, method);
    assert.deepEqual([variant.animationId, variant.loopAnimationId], [6703, 6704]);
  }
  who.relic.getInventory().add(new core.Item(I.FISHING_BAIT, 5));
  Fishing.landCatch(who.relic, tool, hands, [tool.fish.at(-1)]);
  assert.equal(who.relic.getInventory().getAmount(I.FISHING_BAIT), 5, "the hands use no bait");

  who.relic.getInventory().add(new core.Item(I.FISHING_ROD, 1));
  const rod = Fishing.hasToolRequirements(who.relic, tool);
  assert.equal(rod.baitless, undefined);
  assert.equal(rod.animationId, undefined);
  assert.equal(rod.loopAnimationId, undefined);
  Fishing.landCatch(who.relic, tool, rod, [tool.fish.at(-1)]);
  assert.equal(who.relic.getInventory().getAmount(I.FISHING_BAIT), 4, "a rod's cast takes its bait");
  for (const player of others(who)) assert.equal(Fishing.hasToolRequirements(player, tool), null);
});

/** Runs `body` with Hunter's shared context pointed at the league's units (its events answered as the relics answer them). */
function withHunter(body) {
  const C = require("../plugins/skills/hunter/Context.Hunter");
  const previous = { api: C.H.api, core: C.H.core };
  C.H.api = { core, emitCustomEvent: (name, payload) => emit(name, payload) };
  C.H.core = core;
  try {
    return body();
  } finally {
    Object.assign(C.H, previous);
  }
}

test("Woodsman: an impling jar's loot doubled and noted (hunter:impling-loot), its clues still one each", () => withHunter(() => {
  const Catching = require("../plugins/skills/hunter/Catching.Hunter");
  const who = cases(WOODSMAN);
  Math.random = () => 0;
  const clues = (loot) => loot.filter(([id]) => /clue|scroll box/i.test(core.ItemDefinition.forId(id).getName()));
  const relic = Catching.rewards(who.relic, { key: "BABY" });
  assert.deepEqual(relic[0], [core.ItemDefinition.forId(I.CHISEL).getNoteId(), 2], "the first row (a chisel), noted and doubled");
  for (const player of others(who)) {
    const loot = Catching.rewards(player, { key: "BABY" });
    assert.deepEqual(loot[0], [I.CHISEL, 1]);
    assert.deepEqual(clues(relic), clues(loot), "the clue rolls are the jar's own");
  }
  assert.ok(clues(relic).length > 0, "a clue was rolled");
}));

test("Woodsman: a Hunters' rumour pays double XP (hunter:rumour-reward), a loot sack rolls its loot twice as often (hunter:sack-rolls)", () => withHunter(() => {
  const Rumours = require("../plugins/skills/hunter/Rumours.Hunter");
  const who = cases(WOODSMAN);
  const rumourXp = (player) => {
    const skills = player.getSkillManager();
    skills.setCurrentLevel(Skill.HUNTER, 99, false).setMaxLevels(Skill.HUNTER, 99, false);
    const [taskKey, task] = Object.entries(Rumours.tasks).find(([, each]) => each.part && I[each.part]);
    const s = Rumours.state(player);
    s.unlocked = true;
    s.assignments[0] = { task: taskKey, found: true };
    player.getInventory().add(new core.Item(I[task.part], 1));
    const paid = [];
    const add = skills.addExperiences;
    skills.addExperiences = (skill, amount) => (skill === Skill.HUNTER && paid.push(amount), skills);
    try {
      Rumours.assign(player, 0);
    } finally {
      skills.addExperiences = add;
    }
    return paid;
  };
  const novice = Rumours.masters()[0][3];
  assert.deepEqual(rumourXp(who.relic), [(99 + 5) * novice * 2]);
  for (const player of others(who)) assert.deepEqual(rumourXp(player), [(99 + 5) * novice]);

  Math.random = () => 0.5;
  assert.equal(Rumours.sackRewards(who.relic, "basic").length, 10, "a basic sack's 5 loot rolls, doubled");
  for (const player of others(who)) assert.equal(Rumours.sackRewards(player, "basic").length, 5);
}));

test("Woodsman: a quetzal whistle keeps its charge (quetzals:whistle-charge)", () => {
  const who = cases(WOODSMAN);
  const kept = (player) => emit("quetzals:whistle-charge", { player, itemId: I.BASIC_QUETZAL_WHISTLE, kept: false }).kept;
  assert.equal(kept(who.relic), true);
  for (const player of others(who)) assert.equal(kept(player), false);
});

// ---- Evil Eye and Map of Alacrity: destinations by area (data/league-evil-eye.json, league-map-of-alacrity.json) ----

const EVIL_EYE_DATA = require("../plugins/modes/data/league-evil-eye.json");
const ALACRITY_DATA = require("../plugins/modes/data/league-map-of-alacrity.json");
const SHORTCUTS = require("../plugins/skills/data/agility-shortcuts.json").shortcuts;
const DP_CAST = require("../plugins/modes/data/league-areas.json").leagues[DP].teleportCast;

/** The league's answers the relics ask (`league:areas`, `league:area-at`, `league:teleport-cast`), set for one test. */
function withLeague({ unlocked = null, areaAt = () => null } = {}, fn) {
  const saved = ["league:areas", "league:area-at", "league:teleport-cast", "quest:is-complete"].map((name) => [name, custom[name]]);
  custom["league:areas"] = [(query) => { query.unlocked = unlocked; }];
  custom["league:area-at"] = [(query) => { query.area = areaAt(query.x, query.y); }];
  custom["league:teleport-cast"] = [(query) => { query.cast = DP_CAST; }];
  try {
    return fn();
  } finally {
    for (const [name, handlers] of saved) {
      if (handlers === undefined) delete custom[name];
      else custom[name] = handlers;
    }
  }
}

/** An item option clicked: carried (inventory slot 0), or worn when `worn` (its equipment slot). */
function click(player, itemId, option, { subOp = null, worn = false } = {}) {
  const name = core.ItemDefinition.forId(itemId).getName();
  const item = new core.Item(itemId, 1);
  const event = worn
    ? { player, interfaceId: core.Equipment.INVENTORY_INTERFACE_ID, item, itemId, slot: core.Equipment.AMULET_SLOT, clickType: 2, handled: false }
    : { player, interfaceId: (149 << 16), item, itemId, slot: 0, clickType: 1, handled: false };
  if (subOp !== null) event.subOpId = subOp + 1;
  const result = itemActions.get(name)?.[option]?.(event);
  return { event, handled: result !== false && event.handled === true };
}

const MENU_SCRIPT = 217;

/** The player's open menu interface (187, script `menu`): { title, labels (struck kept), numbered }, or null. */
function menuOf(player) {
  if (player.getInterfaceId() !== core.CacheDefinitions.getInterfaceId("menu")) return null;
  const script = player.sent.scripts.filter((sent) => sent.id === MENU_SCRIPT).at(-1);
  if (!script) return null;
  const [title, labels, numbered] = script.args;
  return { title, labels: labels.split("|"), numbered };
}

/** Picks `label` (plain or struck through) on the open menu: menu:lj_layer1's pause button, its index the sub. */
function pick(player, label) {
  const menu = menuOf(player);
  assert.ok(menu, `a menu with ${label}`);
  const index = menu.labels.findIndex((text) => text === label || text === `<str>${label}</str>`);
  assert.ok(index >= 0, `${label} on the menu "${menu.title}": ${menu.labels.join(", ")}`);
  const buttonId = core.CacheDefinitions.getComponentId("menu:lj_layer1");
  const event = { player, buttonId, groupId: buttonId >>> 16, childId: buttonId & 0xffff, action: index, handled: false };
  hooks.onInterfaceActionClick(event);
  assert.equal(event.handled, true, "the menu's pick");
}

/** Runs the game's ticks until the player stands on (x, y, z), at most `limit`; the ticks taken. */
function ticksTo(player, { x, y, z = 0 }, limit = 40) {
  for (let tick = 1; tick <= limit; tick++) {
    core.TaskManager.process();
    const at = player.getLocation();
    if (at.getX() === x && at.getY() === y && at.getZ() === z) {
      player.setNeedsPlacement(false);
      return tick;
    }
  }
  return -1;
}

/** Puts the player on a tile as the next tick's sync would leave it (placed). */
function relocate(player, location) {
  player.setLocation(location);
  player.setNeedsPlacement(false);
}

function area(data, name) {
  return data.areas.find((entry) => entry.name === name);
}

test("Evil Eye and Map of Alacrity: the data's areas are the items' submenus, every destination a real tile, named once", () => {
  const areaIds = require("../plugins/modes/data/league-areas.json").leagues[DP].areas;
  for (const [itemId, data] of [[I.EVIL_EYE, EVIL_EYE_DATA], [I.MAP_OF_ALACRITY, ALACRITY_DATA]]) {
    const definition = core.CacheDefinitions.getItem(itemId);
    assert.deepEqual(data.areas.map((entry) => entry.name), definition.subops[0].filter(Boolean), "the cache's subops, in order");
    const names = new Set();
    for (const entry of data.areas) {
      assert.ok(areaIds.includes(entry.area), `${entry.name}: a Demonic Pacts area id`);
      assert.ok(entry.destinations.length > 0, `${entry.name} has destinations`);
      for (const destination of entry.destinations) {
        assert.ok(!names.has(destination.name), `${destination.name} named once`);
        names.add(destination.name);
        assert.ok(Number.isInteger(destination.x) && destination.x > 1000 && destination.x < 4200, `${destination.name} x`);
        assert.ok(Number.isInteger(destination.y) && destination.y > 1000 && destination.y < 13000, `${destination.name} y`);
        assert.ok([0, 1, 2, 3].includes(destination.z ?? 0), `${destination.name} plane`);
      }
    }
  }
  for (const destination of ALACRITY_DATA.areas.flatMap((entry) => entry.destinations)) {
    // A name can cover several entries (the Slayer Tower's chains, medium and advanced): one has the level.
    // A row with no `shortcut` has no agility-shortcuts.json entry (the crossing may live elsewhere, e.g. the GodWars plugin): the note says.
    if (destination.shortcut === undefined) { assert.ok(destination.note, `${destination.name}: a row with no agility-shortcuts.json entry says why`); continue; }
    const named = SHORTCUTS.filter((entry) => entry.name === destination.shortcut);
    assert.ok(named.length > 0, `${destination.name}: the server's ${destination.shortcut}`);
    assert.ok(named.some((entry) => entry.level === destination.level), `${destination.name}: the shortcut's own level`);
  }
  const relics = Common.catalog(DP).tiers[2].relics;
  assert.equal(relics[1].key, Common.data.effects.evilEye.key);
  assert.equal(relics[2].key, Common.data.effects.mapOfAlacrity.key);
});

test("Map of Alacrity: every destination is open floor to walk from, landed on as given (the data's own check)", () => {
  core.RegionManager.init();
  const Teleports = require("../plugins/modes/leaguerelics/Teleports.LeagueRelics");
  for (const destination of ALACRITY_DATA.areas.flatMap((entry) => entry.destinations)) {
    const tile = new Location(destination.x, destination.y, destination.z ?? 0);
    core.RegionManager.loadMapFiles(tile.getX(), tile.getY());
    assert.equal(core.RegionManager.blocked(tile, null), false, `${destination.name}: destination is open floor, including floor decorations`);
    const landed = Teleports.landing(tile);
    assert.ok(landed.equals(tile), `${destination.name}: lands on its own tile, not ${landed.getX()},${landed.getY()}`);
    assert.ok(Teleports.reach(tile, 30) >= 30, `${destination.name}: 30 tiles walkable from it`);
  }
  const picked = ALACRITY_DATA.areas.flatMap((entry) => entry.destinations).filter((destination) => destination.note);
  assert.ok(picked.length >= 15, "the explicit picks keep their note");
  const rows = ALACRITY_DATA.areas.flatMap((entry) => entry.destinations);
  assert.deepEqual(ALACRITY_DATA.areas.map((entry) => entry.destinations.length), [25, 7, 7, 20, 15, 15, 15, 6, 18, 13], "every row of the Wiki map (#7849)");
  assert.deepEqual(rows.filter((destination) => !destination.shortcut).map((destination) => destination.name), [
    "God wars dungeon: Crack (agility entrance)", "God wars dungeon: Saradomin rope", "Observatory: Grapple",
    "Musa point: Grapple", "Viyeldi caves: Rope", "Tlati rainforest: Rock climb",
  ]);
  for (const [name, quest] of [["Kharazi jungle: Vine", "Legends' Quest"], ["Shaman caves: Crevice", "Legends' Quest"], ["Tonali cavern: Log balance", "The Final Dawn"], ["Tonali cavern: Stepping stone", "The Final Dawn"], ["Darkmeyer: Wall rocks", "Sins of the Father"]]) {
    assert.equal(rows.find((destination) => destination.name === name).quest, quest, name);
  }
  const rope = rows.find((destination) => destination.name === "God wars dungeon: Saradomin rope");
  assert.deepEqual([rope.x, rope.y, rope.z], [2912, 5299, 2], "the rope's top on plane 2: plane 0 there is a closed-off map square");
  // The end of each row's own crossing: the slayer crevices by their monsters, the Darkmeyer wall's end outside the city.
  for (const [name, x, y] of [["Wilderness slayer cave: Jellies", 3434, 10095], ["Wilderness slayer cave: Lesser demons", 3334, 10123], ["Darkmeyer: Wall climb", 3673, 3375]]) {
    const row = rows.find((destination) => destination.name === name);
    assert.deepEqual([row.x, row.y], [x, y], name);
  }
  const stones = rows.find((destination) => destination.name === "Waterfall: Stepping stones");
  assert.deepEqual([stones.x, stones.y, stones.shortcut], [2925, 2947, "Stepping stones (Karamja)"], "the stones' south end");
  assert.equal(rows.find((destination) => destination.name === "Viyeldi caves: Rope").quest, "Legends' Quest");
});

test("Map of Alacrity: each destination's tile is in its menu's area, so that unlocking the area opens it (#7849)", () => {
  require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks").init({ core });
  const { areaAt } = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");
  const elsewhere = ALACRITY_DATA.areas.flatMap((entry) => entry.destinations
    .map((destination) => ({ name: destination.name, at: areaAt(DP, destination.x, destination.y), menu: entry.area }))
    .filter((row) => row.at !== null && row.at !== row.menu)
    .map((row) => `${row.name}: ${row.at}`));
  // These tiles belong to a neighbouring area by the server's borders; none is Misthalin (1), which this league never opens.
  assert.deepEqual(elsewhere, [
    "Ice dungeon: Giants tunnel: 2", "Trollheim: Wilderness climb: 11",
    "Barbarian outpost: Basalt causeway: 8", "Sinclair mansion: Log balance: 8",
  ]);
});

test("Evil Eye: Teleport's area submenu, carried or worn, lists its destinations; a pick casts the eye's recorded teleport to the tile, and Last-destination goes back", () => {
  const who = cases(EVIL_EYE);
  const player = who.relic;
  const varlamore = area(EVIL_EYE_DATA, "Varlamore");
  const target = varlamore.destinations.at(-1);
  withLeague({}, () => {
    assert.equal(click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(varlamore) }).handled, true);
    // Live's menu interface (237/01104): its title, live's labels in live's order, Back, numbered.
    const menuId = core.CacheDefinitions.getInterfaceId("menu");
    assert.equal(player.sent.interfaces.at(-1), menuId);
    assert.deepEqual(player.sent.flags.at(-1), { uid: core.CacheDefinitions.getComponentId("menu:lj_layer1"), from: 0, to: 512, flags: 1 }, "pause buttons on menu:lj_layer1 0-512");
    assert.deepEqual(menuOf(player), {
      title: "Evil Eye teleports - Varlamore",
      labels: ["Abyssal Sire", "Amoxliatl", "Doom of Mokhaiotl", "Fortis Colosseum", "Hueycoatl", "Moons of peril (Blood)", "Moons of peril (Blue)", "Moons of peril (Eclipse)", "Vardorvis", "Back"],
      numbered: 1,
    });
    pick(player, target.name);
    assert.equal(menuOf(player), null, "the menu closes on a pick");
    const lastVarp = core.CacheDefinitions.getVarpId("league_default_teleport_last_destination");
    assert.equal(player.sent.configs.get(lastVarp), (target.x << 14) | target.y, "the tile, packed as live sends it");
    assert.equal(player.getAnimation()?.getId(), core.CacheDefinitions.getSeqId("evil_eye_cast01"), "the eye's own cast, on the pick's own tick");
    const landed = ticksTo(player, target);
    assert.equal(landed, 4, `landed on ${target.name} four ticks after the pick`);

    relocate(player, new Location(3200, 3200, 0));
    assert.equal(click(player, I.EVIL_EYE, "Last-destination").handled, true);
    assert.ok(ticksTo(player, target) > 0, "Last-destination goes back");

    // Worn: the same submenu from the equipment tab (the item's params), and a plain click lists the areas.
    relocate(player, new Location(3200, 3200, 0));
    assert.equal(click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(varlamore), worn: true }).handled, true);
    assert.equal(menuOf(player).title, "Evil Eye teleports - Varlamore");
    click(player, I.EVIL_EYE, "Teleport");
    assert.deepEqual(menuOf(player), {
      title: "Select a region",
      labels: ["Asgarnia", "Kharidian Desert", "Fremennik Province", "Kandarin", "Karamja", "Great Kourend", "Morytania", "Tirannwn", "Varlamore", "Wilderness"],
      numbered: 1,
    }, "live's regions (237/01133)");
    pick(player, "Varlamore");
    assert.equal(menuOf(player).title, "Evil Eye teleports - Varlamore");
    pick(player, "Back");
    assert.equal(menuOf(player).title, "Select a region", "Back to the regions");
    pick(player, "Morytania");
    assert.deepEqual(menuOf(player).labels, ["Araxxor", "Barrows Chest", "Barrows Surface", "Grotesque Guardians", "The Nightmare", "Theatre of blood", "Back"], "237/01107");
  });
  const fresh = character("fresh-eye", "league", EVIL_EYE);
  assert.equal(click(fresh, I.EVIL_EYE, "Last-destination").handled, true);
  assert.equal(fresh.sent.messages.at(-1), Common.message("noLastDestination"));
});

test("Evil Eye: Mimic stays in Watson's small upstairs room, including Last-destination (#2876)", () => {
  core.RegionManager.init();
  const Teleports = require("../plugins/modes/leaguerelics/Teleports.LeagueRelics");
  const destination = area(EVIL_EYE_DATA, "Kourend").destinations.find(entry => entry.name === "Mimic");
  const tile = new Location(destination.x, destination.y, destination.z);
  const watson = require("../plugins/bosses/mimic/Shared.Mimic").WATSON_TILE;
  assert.deepEqual([tile.getX(), tile.getY(), tile.getZ()], watson);
  core.RegionManager.loadMapFiles(tile.getX(), tile.getY());
  assert.ok(!core.RegionManager.blocked(tile, null), "canonical room tile is open");
  assert.equal(Teleports.reach(tile, 30), 21, "actual upstairs room is smaller than the fallback's target");
  assert.ok(Teleports.landing(tile).equals(tile), "do not cross a wall looking for a larger component");
  const player = character("mimic-eye", "league", EVIL_EYE);
  withLeague({}, () => {
    click(player, I.EVIL_EYE, "Teleport");
    pick(player, "Great Kourend");
    pick(player, "Mimic");
    assert.ok(ticksTo(player, destination) > 0, "menu lands beside the Strange casket");
    const last = player.getAttribute("league:last-destination:evil-eye");
    assert.deepEqual([last.x, last.y, last.z], watson, "remember the safe upstairs tile and plane");
    relocate(player, new Location(3200, 3200, 0));
    click(player, I.EVIL_EYE, "Last-destination");
    assert.ok(ticksTo(player, destination) > 0, "repeat keeps the room and plane");
    relocate(player, new Location(3200, 3200, 0));
    click(player, I.EVIL_EYE, "Teleport");
    pick(player, "Great Kourend");
    pick(player, "Mimic");
    player.getMovementQueue().requestWalk(new Location(3201, 3200, 0));
    player.getMovementQueue().process();
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3200, 3200], "a walk cannot interrupt the committed item cast");
    assert.ok(ticksTo(player, destination, 10) > 0, "the item still lands in the room");
    assert.deepEqual(player.getAttribute("league:last-destination:evil-eye"), last, "arrival keeps the same remembered room");
  });
});

test("league teleport landing preserves open destinations and still repairs blocked targets", () => {
  core.RegionManager.init();
  const Teleports = require("../plugins/modes/leaguerelics/Teleports.LeagueRelics");
  for (const data of [EVIL_EYE_DATA, ALACRITY_DATA]) {
    for (const destination of data.areas.flatMap(entry => entry.destinations)) {
      const tile = new Location(destination.x, destination.y, destination.z ?? 0);
      core.RegionManager.loadMapFiles(tile.getX(), tile.getY());
      if (!core.RegionManager.blocked(tile, null)) {
        assert.ok(Teleports.landing(tile).equals(tile), destination.name + " retains its canonical destination");
      }
    }
  }
  const casket = new Location(1645, 3569, 1);
  assert.ok(core.RegionManager.blocked(casket, null), "the actual Strange casket is solid");
  const repaired = Teleports.landing(casket);
  assert.ok(!core.RegionManager.blocked(repaired, null), "blocked targets still find open floor");
  assert.equal(repaired.getZ(), casket.getZ(), "fallback preserves the destination plane");
});

test("Evil Eye: a destination in an area not unlocked is refused, from the menu and Last-destination", () => {
  const player = character("locked-eye", "league", EVIL_EYE);
  const varlamore = area(EVIL_EYE_DATA, "Varlamore");
  const asgarnia = area(EVIL_EYE_DATA, "Asgarnia");
  withLeague({ unlocked: [varlamore.area] }, () => {
    click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(asgarnia) });
    assert.equal(player.sent.messages.at(-1), Common.message("areaLocked"));
    // The regions: those not unlocked struck through (237/01133); picking one is refused.
    click(player, I.EVIL_EYE, "Teleport");
    assert.deepEqual(menuOf(player).labels, EVIL_EYE_DATA.areas.map((entry) => {
      const name = entry.region ?? entry.name;
      return entry === varlamore ? name : `<str>${name}</str>`;
    }));
    const messages = player.sent.messages.length;
    pick(player, "Asgarnia");
    assert.equal(player.sent.messages.length, messages + 1);
    assert.equal(player.sent.messages.at(-1), Common.message("areaLocked"));
    assert.equal(menuOf(player), null, "the menu closes");
    player.setAttribute("league:last-destination:evil-eye", { label: asgarnia.destinations[0].name, x: 0, y: 0, z: 0 });
    const before = player.getLocation().clone();
    click(player, I.EVIL_EYE, "Last-destination");
    assert.equal(player.sent.messages.at(-1), Common.message("areaLocked"));
    for (let tick = 0; tick < 30; tick++) core.TaskManager.process();
    assert.ok(player.getLocation().equals(before), "stayed");
  });
  // A tile in a locked area of its own (the area unlocks' squares) is refused too.
  withLeague({ unlocked: [varlamore.area], areaAt: () => 999 }, () => {
    click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(varlamore) });
    pick(player, varlamore.destinations[0].name);
    assert.equal(player.sent.messages.at(-1), Common.message("areaLocked"));
  });
});

test("Evil Eye: the cast plays live's two synths on its own tick (rsprox.net 1098-1162, 4190: every cast)", () => {
  const player = character("synth-eye", "league", EVIL_EYE);
  const varlamore = area(EVIL_EYE_DATA, "Varlamore");
  const target = varlamore.destinations.at(-1);
  const cast = core.CacheDefinitions.getSeqId("evil_eye_cast01");
  withLeague({}, () => {
    click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(varlamore) });
    pick(player, target.name);
    assert.equal(player.getAnimation()?.getId(), cast, "the eye's cast plays on the pick's own tick");
    assert.deepEqual(player.sent.sounds, [{ id: 11467, delay: 36 }, { id: 11466, delay: 76 }], "with the cast, as live sends them");
    assert.ok(ticksTo(player, target) > 0, `landed on ${target.name}`);
    assert.equal(player.sent.sounds.length, 2, "once a cast");
  });
});

test("recorded relic item teleports stop a queued walk and commit at the pick", () => {
  for (const [picks, itemId, data] of [[EVIL_EYE, I.EVIL_EYE, EVIL_EYE_DATA], [MAP_OF_ALACRITY, I.MAP_OF_ALACRITY, ALACRITY_DATA]]) {
    const player = character(`moving-${itemId}`, "league", picks);
    const region = data.areas.find((entry) => entry.name === "Varlamore") ?? data.areas[0];
    const target = region.destinations[0];
    withLeague({}, () => {
      click(player, itemId, itemId === I.MAP_OF_ALACRITY ? "Read" : "Teleport", { subOp: data.areas.indexOf(region) });
      player.getMovementQueue().addStep(3201, 3200, 0);
      assert.ok(player.getMovementQueue().size() > 0, "a route is queued at the actual destination pick");
      pick(player, target.name);
      assert.equal(player.getMovementQueue().size(), 0, "the item cancels the queued walk");
      assert.equal(player.getMovementQueue().isMovementBlocked(), true, "locked before the first task pass");
      assert.equal(player.isTeleportingReturn(), true);
      assert.ok(ticksTo(player, target) > 0, "the registered item handler lands");
      assert.equal(player.getMovementQueue().isMovementBlocked(), false);
      assert.equal(player.isTeleportingReturn(), false);
    });
  }
});

test("committed relic item casts release movement on logout or death before they land", () => {
  for (const cancel of [(player) => player.setRegistered(false), (player) => player.setHitpoints(0)]) {
    const player = character("cancel-eye", "league", EVIL_EYE);
    const region = area(EVIL_EYE_DATA, "Varlamore");
    const target = region.destinations[0];
    withLeague({}, () => {
      click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(region) });
      pick(player, target.name);
      assert.equal(player.getMovementQueue().isMovementBlocked(), true);
      cancel(player);
      assert.equal(ticksTo(player, target, 8), -1);
      assert.equal(player.getMovementQueue().isMovementBlocked(), false);
      assert.equal(player.isTeleportingReturn(), false);
      assert.equal(player.sent.varbits.get(12393), 0);
      assert.equal(player.getAttribute("league:last-destination:evil-eye"), undefined, "no arrival remembered");
    });
  }
});

test("Evil Eye: being attacked doesn't stop the cast (rsprox.net 1137 ticks 6238-6254: hit, the cast, a block, the landing)", (t) => {
  const player = character("fighting-eye", "league", EVIL_EYE);
  const varlamore = area(EVIL_EYE_DATA, "Varlamore");
  const target = varlamore.destinations.at(-1);
  // Under attack the whole cast (the home teleport's rule would end it before its lock).
  t.mock.method(core.CombatFactory, "inCombat", () => true);
  withLeague({}, () => {
    click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(varlamore) });
    pick(player, target.name);
    assert.ok(ticksTo(player, target) > 0, `landed on ${target.name} while in combat`);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false, "free to move after landing");
  });
});

test("Evil Eye: destinations live lands elsewhere take live's tile (the Abyssal Sire by the Nexus fairy ring, rsprox.net 1149, 4190)", () => {
  // The centre of each destination's recorded landings (rsprox.net 1098-1162, rev 237; 4190, rev 238).
  const recorded = {
    "Abyssal Sire": [3038, 4772, 0],
    "Thermonuclear smoke devil": [2412, 3060, 0],
    "The Gauntlet": [3033, 6126, 1],
    "Fortis Colosseum": [1806, 9505, 0],
    "The Hueycoatl": [1529, 3290, 0],
    "Theatre of Blood": [3666, 3219, 0],
  };
  const all = EVIL_EYE_DATA.areas.flatMap((entry) => entry.destinations);
  for (const [name, tile] of Object.entries(recorded)) {
    const destination = all.find((entry) => entry.name === name);
    assert.deepEqual([destination.x, destination.y, destination.z ?? 0], tile, `${name}: live's landing`);
  }
  // The Nexus's fairy ring (29495 at 3037,4763, used straight after the teleport in 1149) is nine tiles away.
  const sire = all.find((entry) => entry.name === "Abyssal Sire");
  assert.ok(Math.max(Math.abs(sire.x - 3037), Math.abs(sire.y - 4763)) <= 10, "the Sire's landing is by the fairy ring");
  const player = character("sire-eye", "league", EVIL_EYE);
  withLeague({}, () => {
    click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(area(EVIL_EYE_DATA, "Varlamore")) });
    pick(player, "Abyssal Sire");
    assert.ok(ticksTo(player, sire) > 0, "lands on live's tile");
  });
});

test("Evil Eye and Bank Heist: Mor Ul Rek's inner city is struck through and refused until the Fight Caves are completed (rsprox.net 1098, 3270, 3276)", () => {
  core.RegionManager.init();
  const MorUlRek = require("../plugins/areas/MorUiRek.plugin");
  const karamja = area(EVIL_EYE_DATA, "Karamja");
  const inferno = karamja.destinations.find((entry) => entry.name === "Inferno");
  const ketRak = karamja.destinations.find((entry) => entry.name === "TzHaar-Ket-Rak's Challenges");
  const fightCave = karamja.destinations.find((entry) => entry.name === "Fight Cave");
  const bank = HEIST_DATA.destinations.find((entry) => entry.name === "Mor Ul Rek");
  const tzhaarBank = HEIST_DATA.destinations.find((entry) => entry.name === "Tzhaar City");
  // The inner city is what the vent doors close off: the Inferno, TzHaar-Ket-Rak and the inner bank,
  // not the outer city (the Fight Cave, its bank, the cave exit).
  for (const tile of [inferno, ketRak, bank]) assert.equal(MorUlRek.inInnerCity(tile.x, tile.y, 0), true, `${tile.name}: inner city`);
  for (const tile of [fightCave, tzhaarBank, { name: "cave exit", x: 2479, y: 5175 }]) assert.equal(MorUlRek.inInnerCity(tile.x, tile.y, 0), false, `${tile.name}: outer city`);
  assert.equal(MorUlRek.inInnerCity(2436, 5121, 0), false, "north of a vent door");
  assert.equal(MorUlRek.inInnerCity(2436, 5119, 0), true, "south of it");
  assert.equal(MorUlRek.inInnerCity(inferno.x, inferno.y, 1), false, "plane 0 only");

  // The Fight Caves' completions, as Combat Achievements counts them (a TzTok-Jad kill), by player name.
  const jadKills = new Map();
  const savedCount = custom["combat-achievements:count"];
  custom["combat-achievements:count"] = [(request) => {
    if (request.monster === "TzTok-Jad") request.total = jadKills.get(request.player.getUsername()) ?? 0;
  }];
  const gate = "You need to show a fire cape to a TzHaar-Ket guard before entering the inner city.";
  const struck = ["Fight Caves", "<str>Inferno</str>", "<str>TzHaar-Ket-Rak</str>", "Back"];
  const open = ["Fight Caves", "Inferno", "TzHaar-Ket-Rak", "Back"];
  const karamjaMenu = (player) => {
    click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(karamja) });
    return menuOf(player).labels;
  };
  try {
    withLeague({}, () => {
      // Not completed, no cape: struck through, refused with the doors' own message, from the menu and Last-destination.
      const fresh = character("gate-fresh", "league", EVIL_EYE);
      assert.deepEqual(karamjaMenu(fresh), struck, "live's menu without a Jad kill (1098)");
      const before = fresh.getLocation().clone();
      pick(fresh, "Inferno");
      assert.equal(fresh.sent.messages.at(-1), gate, "the doors' own message");
      for (let tick = 0; tick < 10; tick++) core.TaskManager.process();
      assert.ok(fresh.getLocation().equals(before), "stayed");
      fresh.setAttribute("league:last-destination:evil-eye", { label: ketRak.name, x: ketRak.x, y: ketRak.y, z: 0 });
      click(fresh, I.EVIL_EYE, "Last-destination");
      assert.equal(fresh.sent.messages.at(-1), gate);
      for (let tick = 0; tick < 10; tick++) core.TaskManager.process();
      assert.ok(fresh.getLocation().equals(before), "Last-destination stayed too");
      // The Fight Caves, outside the doors, stay open.
      karamjaMenu(fresh);
      pick(fresh, "Fight Caves");
      assert.ok(ticksTo(fresh, fightCave) > 0, "the Fight Caves");

      // Completed, with no cape and access never given: the cape lost, or sacrificed to the Inferno. Open.
      const veteran = character("gate-veteran", "league", EVIL_EYE);
      jadKills.set("gate-veteran", 1);
      assert.equal(veteran.getInventory().contains(I.FIRE_CAPE), false);
      assert.notEqual(veteran.getAttribute("mor-ul-rek:access"), true);
      assert.deepEqual(karamjaMenu(veteran), open, "live's menu after a Jad kill (3276, 1158, 1161)");
      pick(veteran, "Inferno");
      assert.ok(ticksTo(veteran, inferno) > 0, "the Inferno, the cape gone");
      relocate(veteran, new Location(3200, 3200, 0));
      karamjaMenu(veteran);
      pick(veteran, "TzHaar-Ket-Rak");
      assert.ok(ticksTo(veteran, ketRak) > 0, "TzHaar-Ket-Rak");

      // The other ways the doors open: access already given, or a fire cape carried.
      const shown = character("gate-shown", "league", EVIL_EYE);
      shown.setAttribute("mor-ul-rek:access", true);
      assert.deepEqual(karamjaMenu(shown), open, "access given");
      const caped = character("gate-caped", "league", EVIL_EYE);
      caped.getInventory().adds(I.FIRE_CAPE, 1);
      assert.deepEqual(karamjaMenu(caped), open, "a fire cape carried");
    });

    withLeague({}, () => {
      custom["quest:is-complete"] = [(query) => { query.complete = true; }];
      const heist = character("gate-heist", "league", BANK_HEIST);
      const heistKaramja = HEIST_DATA.demonicPacts.areas.findIndex((entry) => entry.name === "Karamja");
      click(heist, I.BANKERS_BRIEFCASE, "Teleport", { subOp: heistKaramja });
      const labels = menuOf(heist).labels;
      assert.ok(labels.includes("<str>Mor Ul Rek</str>"), "struck without a Jad kill (3270, 3275, 3276)");
      assert.ok(labels.includes("Tzhaar City"), "the outer city's bank stays open");
      pick(heist, "Mor Ul Rek");
      assert.equal(heist.sent.messages.at(-1), gate);
      jadKills.set("gate-heist", 1);
      click(heist, I.BANKERS_BRIEFCASE, "Teleport", { subOp: heistKaramja });
      assert.ok(menuOf(heist).labels.includes("Mor Ul Rek"), "open once completed, with no cape (3276)");
      pick(heist, "Mor Ul Rek");
      assert.ok(ticksTo(heist, bank) > 0, "the inner city's bank");
    });
  } finally {
    if (savedCount === undefined) delete custom["combat-achievements:count"];
    else custom["combat-achievements:count"] = savedCount;
  }
});

test("Evil Eye: Amoxliatl is struck through and refused until The Heart of Darkness is complete (rsprox.net 1098-1140)", () => {
  const varlamore = area(EVIL_EYE_DATA, "Varlamore");
  const amoxliatl = varlamore.destinations.find((entry) => entry.name === "Amoxliatl");
  assert.equal(amoxliatl.quest, "The Heart of Darkness");
  const player = character("amox-eye", "league", EVIL_EYE);
  let complete = false;
  withLeague({}, () => {
    custom["quest:is-complete"] = [(query) => { if (query.name === "The Heart of Darkness") query.complete = complete; }];
    click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(varlamore) });
    assert.equal(menuOf(player).labels[1], "<str>Amoxliatl</str>", "live's menu before the quest (1098-1140)");
    const before = player.getLocation().clone();
    pick(player, "Amoxliatl");
    assert.equal(player.sent.messages.at(-1), "You need to complete The Heart of Darkness to teleport there.");
    for (let tick = 0; tick < 10; tick++) core.TaskManager.process();
    assert.ok(player.getLocation().equals(before), "stayed");
    player.setAttribute("league:last-destination:evil-eye", { label: amoxliatl.name, x: amoxliatl.x, y: amoxliatl.y, z: 0 });
    click(player, I.EVIL_EYE, "Last-destination");
    assert.equal(player.sent.messages.at(-1), "You need to complete The Heart of Darkness to teleport there.", "Last-destination too");

    complete = true;
    click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(varlamore) });
    assert.equal(menuOf(player).labels[1], "Amoxliatl", "open once the quest is done (1140)");
    pick(player, "Amoxliatl");
    assert.ok(ticksTo(player, amoxliatl) > 0, "lands by her door");
  });
});

test("Evil Eye: Doom of Mokhaiotl is struck through and refused until The Final Dawn is complete (Wiki)", () => {
  const varlamore = area(EVIL_EYE_DATA, "Varlamore");
  const player = character("doom-eye", "league", EVIL_EYE);
  withLeague({}, () => {
    custom["quest:is-complete"] = [(query) => { if (query.name === "The Final Dawn") query.complete = false; else query.complete = true; }];
    click(player, I.EVIL_EYE, "Teleport", { subOp: EVIL_EYE_DATA.areas.indexOf(varlamore) });
    assert.equal(menuOf(player).labels[2], "<str>Doom of Mokhaiotl</str>");
    pick(player, "Doom of Mokhaiotl");
    assert.equal(player.sent.messages.at(-1), "You need to complete The Final Dawn to teleport there.");
  });
});

test("Evil Eye and Map of Alacrity: from above level 20 of the Wilderness, where a standard teleport is refused", () => {
  for (const [picks, itemId, option, data] of [[EVIL_EYE, I.EVIL_EYE, "Teleport", EVIL_EYE_DATA], [MAP_OF_ALACRITY, I.MAP_OF_ALACRITY, "Read", ALACRITY_DATA]]) {
    const player = character(`deep-${itemId}`, "league", picks);
    player.getSkillManager().setCurrentLevel(Skill.AGILITY, 99).setMaxLevel(Skill.AGILITY, 99);
    const wilderness = area(data, "Wilderness");
    const target = wilderness.destinations[0];
    relocate(player, new Location(3100, 3900, 0));
    player.setWildernessLevel(47);
    assert.equal(core.TeleportHandler.checkReqs(player, new Location(3200, 3200, 0)), false, "the usual level-20 limit");
    withLeague({}, () => {
      click(player, itemId, option, { subOp: data.areas.indexOf(wilderness) });
      pick(player, target.name);
      assert.ok(ticksTo(player, target) > 0, `landed on ${target.name}`);
    });
  }
});

test("Map of Alacrity: Read lists an area's shortcuts in the menu interface; no Agility level needed, a shortcut behind the Wiki's quest is refused", () => {
  const player = character("alacrity", "league", MAP_OF_ALACRITY);
  const kandarin = area(ALACRITY_DATA, "Kandarin");
  const target = kandarin.destinations.find((destination) => destination.level > 1);
  const skills = player.getSkillManager();
  // Wiki: "teleporting to a shortcut does not require you to have the Agility level to use it".
  skills.setCurrentLevel(Skill.AGILITY, 1).setMaxLevel(Skill.AGILITY, 1);
  withLeague({}, () => {
    assert.equal(click(player, I.MAP_OF_ALACRITY, "Read", { subOp: ALACRITY_DATA.areas.indexOf(kandarin) }).handled, true);
    assert.deepEqual(menuOf(player), { title: "Kandarin", labels: [...kandarin.destinations.map((destination) => destination.name), "Back"], numbered: 1 });
    const messages = player.sent.messages.length;
    pick(player, target.name);
    assert.equal(player.sent.messages.length, messages, `no refusal: ${player.sent.messages.slice(messages)}`);
    const hotfoot = core.CacheDefinitions.getSeqId("hotfoot_grace_teleport");
    assert.equal(player.getAnimation()?.getId(), hotfoot, "the map's own cast");
    assert.equal(player.getGraphic()?.getId(), core.CacheDefinitions.getSpotanimId("leagues_6_hotfoot"));
    const landed = ticksTo(player, target);
    assert.equal(landed, 2, `landed on ${target.name} at Agility 1, as the seq ends`);
    relocate(player, new Location(3200, 3200, 0));
    click(player, I.MAP_OF_ALACRITY, "Last-destination");
    assert.equal(player.getAnimation()?.getId(), hotfoot, "Last-destination: the same cast");
    assert.ok(ticksTo(player, target) > 0, "Last-destination");

    click(player, I.MAP_OF_ALACRITY, "Read");
    assert.deepEqual(menuOf(player), { title: Common.message("alacrityTitle"), labels: ALACRITY_DATA.areas.map((entry) => entry.name), numbered: 1 });

    const varlamore = area(ALACRITY_DATA, "Varlamore");
    const behindQuest = varlamore.destinations.find((destination) => destination.quest);
    skills.setCurrentLevel(Skill.AGILITY, 99).setMaxLevel(Skill.AGILITY, 99);
    custom["quest:is-complete"] = [(query) => { if (query.name === behindQuest.quest) query.complete = false; }];
    click(player, I.MAP_OF_ALACRITY, "Read", { subOp: ALACRITY_DATA.areas.indexOf(varlamore) });
    assert.ok(menuOf(player).labels.includes(`<str>${behindQuest.name}</str>`), "struck through");
    const before = player.getLocation().clone();
    pick(player, behindQuest.name);
    assert.equal(player.sent.messages.at(-1), Common.message("questNeeded", { quest: behindQuest.quest }));
    for (let tick = 0; tick < 30; tick++) core.TaskManager.process();
    assert.ok(player.getLocation().equals(before), "stayed");
  });
});

test("Evil Eye and Map of Alacrity: nothing for a character without the relic, another league's or a main character", () => {
  for (const [picks, itemId, option] of [[EVIL_EYE, I.EVIL_EYE, "Teleport"], [MAP_OF_ALACRITY, I.MAP_OF_ALACRITY, "Read"]]) {
    const who = cases(picks);
    for (const player of others(who)) {
      assert.equal(click(player, itemId, option, { subOp: 0 }).handled, false, "on to the game's own");
      assert.equal(click(player, itemId, "Last-destination").handled, false);
      assert.equal(menuOf(player), null, "no menu");
    }
  }
});

/** A process cycle the tests move on: each tick runs the task manager once. */
function withClock(t) {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  return (ticks = 1) => {
    for (let tick = 0; tick < ticks; tick++) {
      cycle++;
      core.TaskManager.process();
    }
  };
}

function castOn(player, spellName, slot) {
  const item = player.getInventory().getItems()[slot];
  const event = { player, spellName, spellWidget: 0, spellItemId: -1, itemId: item.getId(), slot, handled: false };
  hooks.onSpellOnItem(event);
  return event;
}

/** The Magic XP `base` XP brings this character (the league's rates). */
function magicRate(player, base) {
  const control = character(`${player.getUsername()}-control`, "league", {});
  const before = xp(control, Skill.MAGIC);
  control.getSkillManager().addExperiences(Skill.MAGIC, base);
  return xp(control, Skill.MAGIC) - before;
}

test("Transmute: Divergence turns 10 of a noted stack into the next tier, noted, with 10 Magic XP each, and casts again every 5 ticks", (t) => {
  const tick = withClock(t);
  const who = cases(TRANSMUTE);
  const player = who.relic;
  const inventory = player.getInventory();
  inventory.resetItems();
  inventory.adds(I.UNCUT_SAPPHIRE_2, 24);
  const before = xp(player, Skill.MAGIC);
  assert.equal(castOn(player, "Alchemic Divergence", 0).handled, true);
  assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 14);
  assert.equal(inventory.getAmount(Common.noted(I.UNCUT_EMERALD)), 10, "noted stays noted");
  assert.equal(xp(player, Skill.MAGIC) - before, magicRate(player, 100));
  tick(4);
  assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 14, "not before 5 ticks");
  tick(1);
  assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 4);
  assert.equal(inventory.getAmount(Common.noted(I.UNCUT_EMERALD)), 20);
  tick(5);
  assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 0, "the last 4");
  assert.equal(inventory.getAmount(Common.noted(I.UNCUT_EMERALD)), 24);
  tick(10);
  assert.equal(inventory.getAmount(Common.noted(I.UNCUT_EMERALD)), 24, "the slot is empty: no more casts");
});

test("Transmute: Convergence goes a tier down; loose items convert in place, the first 10 by slot, never needing a free slot", (t) => {
  const tick = withClock(t);
  const player = cases(TRANSMUTE).relic;
  const inventory = player.getInventory();
  inventory.resetItems();
  for (let count = 0; count < 4; count++) inventory.adds(I.UNCUT_DIAMOND, 1);
  castOn(player, "Alchemic Convergence", 0);
  assert.equal(inventory.getAmount(I.UNCUT_DIAMOND), 0);
  assert.equal(inventory.getAmount(I.UNCUT_RUBY), 4);
  // 237/01102: 10 uncut rubies held with no free slot, each turned in its own slot.
  inventory.resetItems();
  for (let count = 0; count < 10; count++) inventory.adds(I.UNCUT_RUBY, 1);
  inventory.adds(I.COINS, 1);
  for (let count = 0; count < 17; count++) inventory.adds(I.BRONZE_BAR, 1);
  assert.equal(inventory.getFreeSlots(), 0);
  tick(5);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.UNCUT_RUBY), 0, "10 held, none free");
  assert.equal(inventory.getAmount(I.UNCUT_DIAMOND), 10);
  assert.equal(inventory.getItems()[0].getId(), I.UNCUT_DIAMOND, "in place");
  inventory.resetItems();
  inventory.setItem(3, new core.Item(I.UNCUT_RUBY, 1));
  inventory.setItem(6, new core.Item(I.UNCUT_RUBY, 1));
  tick(5);
  castOn(player, "Alchemic Divergence", 3);
  assert.equal(inventory.getItems()[0].getId(), -1, "earlier empty slots stay empty");
  assert.equal(inventory.getItems()[3].getId(), I.UNCUT_DIAMOND);
  assert.equal(inventory.getItems()[6].getId(), I.UNCUT_DIAMOND);
  // More than 10 held, none free: the first 10 by slot convert (237/01106 tick 1690: 13 mithril ore
  // with 6 free, a click on slot 5 turned slots 4-9 and 11-14). Launch day refused this (237/01102:
  // 16 held with 0 free, tick 13031); Jagex fixed it on 16 April.
  inventory.resetItems();
  for (let count = 0; count < 16; count++) inventory.adds(I.UNCUT_RUBY, 1);
  for (let count = 0; count < 12; count++) inventory.adds(I.BRONZE_BAR, 1);
  assert.equal(inventory.getFreeSlots(), 0);
  tick(5);
  const messages = player.sent.messages.length;
  castOn(player, "Alchemic Divergence", 5);
  assert.equal(inventory.getAmount(I.UNCUT_RUBY), 6, "16 held, none free: 10 convert");
  assert.equal(inventory.getAmount(I.UNCUT_DIAMOND), 10);
  for (let slot = 0; slot < 10; slot++) assert.equal(inventory.getItems()[slot].getId(), I.UNCUT_DIAMOND, `slot ${slot}`);
  for (let slot = 10; slot < 16; slot++) assert.equal(inventory.getItems()[slot].getId(), I.UNCUT_RUBY, `slot ${slot}`);
  assert.equal(player.sent.messages.length, messages, "no no-room line");
  inventory.resetItems();
  for (let count = 0; count < 22; count++) inventory.adds(I.BONES, 1);
  tick(5);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.BONES), 12, "22 bones with 6 free: 10 convert");
});

test("Transmute: a click waiting for the cast is dropped under a dialogue opened meanwhile; without one it converts", (t) => {
  const tick = withClock(t);
  const player = cases(TRANSMUTE).relic;
  const inventory = player.getInventory();
  for (const dialogue of [true, false]) {
    inventory.resetItems();
    tick(5);
    inventory.adds(I.UNCUT_DIAMOND, 1);
    inventory.adds(I.UNCUT_RUBY, 1);
    castOn(player, "Alchemic Convergence", 0);
    assert.equal(inventory.getAmount(I.UNCUT_RUBY), 2, "the first cast");
    castOn(player, "Alchemic Convergence", 1); // during the cast: it waits
    if (dialogue) player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, "Craft a scarab emblem?")));
    tick(5);
    assert.equal(inventory.getAmount(I.UNCUT_RUBY), dialogue ? 2 : 0, dialogue ? "not converted under the dialogue" : "the waiting click converts both rubies held");
    player.getDialogueManager().reset();
  }
});

test("Transmute: an item no row has, and the lowest tier, as recorded; a stackable stack (runes) moves 10", (t) => {
  withClock(t);
  const player = cases(TRANSMUTE).relic;
  const inventory = player.getInventory();
  inventory.resetItems();
  inventory.adds(I.BRONZE_BAR, 1);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(player.sent.messages.at(-1), "Nothing interesting happens.");
  assert.equal(inventory.getAmount(I.BRONZE_BAR), 1);
  inventory.resetItems();
  inventory.adds(I.UNCUT_SAPPHIRE_2, 5);
  const boxes = [];
  t.mock.method(player, "getDialogueManager", () => ({ startDialogues: (chain) => boxes.push(chain) }));
  castOn(player, "Alchemic Convergence", 0);
  assert.equal(boxes.length, 1, "the lowest tier's item box");
  assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 5);
  inventory.resetItems();
  inventory.adds(I.FIRE_RUNE, 25);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.FIRE_RUNE), 15);
  assert.equal(inventory.getAmount(I.CHAOS_RUNE), 10);
});

test("Transmute: a preset stack (PvP presets on a league world) is refused, so it never comes back as plain runes", (t) => {
  withClock(t);
  const player = cases(TRANSMUTE).relic;
  const inventory = player.getInventory();
  inventory.resetItems();
  const preset = new core.Item(I.FIRE_RUNE, 25);
  for (const meta of [core.Item.UNTRADEABLE_META, core.Item.UNBANKABLE_META, core.Item.PRESET_META]) preset.setMetaValue(meta, true);
  inventory.setItem(0, preset);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.FIRE_RUNE), 25, "the preset runes stay");
  assert.equal(inventory.getAmount(I.CHAOS_RUNE), 0, "no plain chaos runes made from them");
  assert.equal(player.sent.messages.at(-1), "Preset items cannot be used for this.");
});

function presetStack(id, amount) {
  const preset = new core.Item(id, amount);
  for (const meta of [core.Item.UNTRADEABLE_META, core.Item.UNBANKABLE_META, core.Item.PRESET_META]) preset.setMetaValue(meta, true);
  return preset;
}

test("Transmute: a preset stack of the product is no room for a plain one: a full inventory refuses with nothing deleted, a free slot takes it", (t) => {
  withClock(t);
  const player = cases(TRANSMUTE).relic;
  const inventory = player.getInventory();
  inventory.resetItems();
  inventory.adds(I.FIRE_RUNE, 25);
  inventory.setItem(1, presetStack(I.CHAOS_RUNE, 7));
  for (let slot = 2; slot < 28; slot++) inventory.setItem(slot, new core.Item(I.BRONZE_BAR, 1));
  assert.equal(inventory.getFreeSlots(), 0);
  const messages = player.sent.messages.length;
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.FIRE_RUNE), 25, "nothing deleted");
  assert.equal(inventory.getItems()[1].getAmount(), 7, "the preset stack is untouched");
  assert.equal(inventory.getAmount(I.CHAOS_RUNE), 7, "no chaos runes arrived");
  assert.equal(player.sent.messages.at(-1), "<col=ff3045>You do not have inventory space for anymore transmuted items of that type.");
  assert.equal(player.sent.messages.length, messages + 1);
  // One free slot: the plain product lands there, apart from the preset stack.
  inventory.deleteAtSlot(27, 1);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.FIRE_RUNE), 15);
  assert.equal(inventory.getItems()[1].getAmount(), 7, "the preset stack is still 7");
  assert.equal(inventory.getItems()[27].getId(), I.CHAOS_RUNE);
  assert.equal(inventory.getItems()[27].getAmount(), 10, "a plain stack of 10 in the free slot");
  assert.equal(inventory.getItems()[27].isPresetItem?.() === true, false);
});

test("Transmute: a loose item converts only its plain copies, never a preset copy in another slot", (t) => {
  withClock(t);
  const player = cases(TRANSMUTE).relic;
  const inventory = player.getInventory();
  inventory.resetItems();
  for (let count = 0; count < 3; count++) inventory.adds(I.UNCUT_RUBY, 1);
  inventory.setItem(3, presetStack(I.UNCUT_RUBY, 1));
  for (let slot = 4; slot < 28; slot++) inventory.setItem(slot, new core.Item(I.BRONZE_BAR, 1));
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.UNCUT_DIAMOND), 3, "the 3 plain rubies");
  assert.equal(inventory.getItems()[3].getId(), I.UNCUT_RUBY, "the preset ruby stays");
  assert.equal(inventory.getItems()[3].isPresetItem?.(), true);
  assert.equal(inventory.getAmount(I.UNCUT_RUBY), 1);
});

test("Transmute: with the bank toggle a stack's products go to the bank; with the alchemy toggle off the spells are alchemy", (t) => {
  withClock(t);
  const player = cases(TRANSMUTE).relic;
  const inventory = player.getInventory();
  inventory.resetItems();
  inventory.adds(I.UNCUT_SAPPHIRE_2, 10);
  toggle(player, "league_relic_transmutation_bank_toggle");
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(banked(player, I.UNCUT_EMERALD), 10);
  assert.equal(inventory.getAmount(Common.noted(I.UNCUT_EMERALD)), 0);
  toggle(player, "league_relic_transmutation_alchemy_toggle");
  const { MagicOnItemPacketListener } = require("../dist/net/packet/impl/MagicOnItemPacketListener");
  const alchemy = t.mock.method(MagicOnItemPacketListener.prototype, "castOnItem", () => true);
  inventory.resetItems();
  inventory.adds(I.UNCUT_SAPPHIRE_2, 10);
  assert.equal(castOn(player, "Alchemic Convergence", 0).handled, true);
  assert.deepEqual(alchemy.mock.calls[0].arguments.slice(0, 4), [player, MagicOnItemPacketListener.prototype.resolveSpellId("Low Level Alchemy"), I.UNCUT_SAPPHIRE_2, 0]);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(alchemy.mock.calls[1].arguments[1], MagicOnItemPacketListener.prototype.resolveSpellId("High Level Alchemy"));
  assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 10, "no transmute");
});

test("Transmute: the spells' Swap-Effect op flips the alchemy toggle; their other ops do not", () => {
  const player = cases(TRANSMUTE).relic;
  const click = (child, action) => hooks[`button:${(218 << 16) | child}`]({ player, action });
  const sent = player.sent.messages.length;
  click(199, 1);
  assert.equal(player.sent.messages.length, sent);
  click(199, 10);
  const first = player.sent.messages.at(-1);
  assert.match(first, /Transmute - /);
  click(200, 10);
  assert.notEqual(player.sent.messages.at(-1), first, "flipped back");
});

test("Transmute: the ledger, carried or worn, is endless nature runes; an item used on it shows its row with its own tier in red", () => {
  const who = cases(TRANSMUTE);
  const bypass = (player) => {
    const event = { player, spellbook: null, spellId: -1, runeId: I.NATURE_RUNE, bypass: null };
    hooks.onSpellRuneBypass(event);
    return event.bypass;
  };
  const player = who.relic;
  player.getInventory().resetItems();
  assert.equal(bypass(player), null);
  player.getInventory().adds(I.TRANSMUTATION_LEDGER, 1);
  assert.equal(bypass(player), true);
  player.getInventory().resetItems();
  player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(I.TRANSMUTATION_LEDGER, 1));
  assert.equal(bypass(player), true, "worn");
  const strings = new Map();
  const sender = new Proxy({}, { get: (target, key) => (key === "sendString" ? (text, id) => (strings.set(id & 0xffff, text), sender) : () => sender) });
  player.getPacketSender = () => sender;
  const event = { player, usedItemId: Common.noted(I.MAPLE_LOGS), usedWithItemId: I.TRANSMUTATION_LEDGER, handled: false };
  hooks.onItemOnItem(event);
  assert.equal(event.handled, true);
  assert.equal(strings.get(2), "Logs (Normal)");
  assert.equal(strings.get(4), "1. Logs");
  assert.equal(strings.get(8), "<col=ff3045>5. Maple logs (Current)</col>");
  assert.equal(strings.get(12), "9. Redwood logs");
  const boxes = [];
  player.getDialogueManager = () => ({ startDialogues: (chain) => boxes.push(...chain.getDialogues().values()) });
  const none = { player, usedItemId: I.BRONZE_BAR, usedWithItemId: I.TRANSMUTATION_LEDGER, handled: false };
  hooks.onItemOnItem(none);
  assert.equal(none.handled, true);
  assert.equal(boxes.at(-1).getText(), "The book doesn't react to that item.", "Wiki transcript: an untransmutable item");
  strings.clear();
  assert.equal(itemActions.get("Transmutation ledger").Read({ player }), true);
  assert.equal(boxes.at(-1).getText(), "The book eminates energy, using items on it will show you more about your new found power.", "Wiki transcript: Reading the ledger");
  assert.equal(boxes.at(-1).getItemId(), I.TRANSMUTATION_LEDGER);
  assert.equal(strings.size, 0, "no journal scroll");
});

test("Transmute: the spells are left alone for a character without the relic, another league's or a main character", (t) => {
  withClock(t);
  for (const player of others(cases(TRANSMUTE))) {
    player.getInventory().resetItems();
    player.getInventory().adds(I.UNCUT_SAPPHIRE_2, 10);
    assert.equal(castOn(player, "Alchemic Divergence", 0).handled, false);
    assert.equal(player.getInventory().getAmount(I.UNCUT_SAPPHIRE_2), 10);
  }
});

const Butler = () => require("../plugins/modes/leaguerelics/ButlersBell.LeagueRelics");

/** Dialogue chains a player was shown: each a list of [kind, text or options]. */
function dialogues(t, player) {
  const shown = [];
  t.mock.method(player, "getDialogueManager", () => ({
    startDialogues: (builder) => shown.push([...builder.getDialogues().values()].map((entry) => {
      if (entry instanceof core.OptionDialogue) return ["options", entry.getOptions(), entry];
      if (entry instanceof core.ActionDialogue) return ["action", null, entry];
      return [entry.constructor.name, entry.text ?? entry.getText?.() ?? null, entry];
    })),
    startDialogue: () => {},
  }));
  return shown;
}

test("Butler's Bell: work accrues by the minute, offline too: 8 ore a minute, half that as bars with 10 XP each, the fraction carried", (t) => {
  const player = cases(BUTLERS_BELL).relic;
  const now = Date.now();
  player.setAttribute(Butler().STORE_ATTRIBUTE, null);
  player.setAttribute(Butler().JOB_ATTRIBUTE, { action: 2, processing: false, since: now - 60 * 60_000, xp: 0 });
  Butler().catchUp(player, now);
  const total = (store) => store.reduce((sum, [, amount]) => sum + amount, 0);
  assert.equal(total(player.getAttribute(Butler().STORE_ATTRIBUTE)), 480, "an hour of ore");
  assert.ok(player.getAttribute(Butler().STORE_ATTRIBUTE).every(([name]) => ["CLAY", "IRON_ORE", "MITHRIL_ORE", "ADAMANTITE_ORE", "RUNITE_ORE"].includes(name)));
  player.setAttribute(Butler().STORE_ATTRIBUTE, null);
  player.setAttribute(Butler().JOB_ATTRIBUTE, { action: 2, processing: true, since: now - 90_000, xp: 0 });
  Math.random = () => 0.99;
  Butler().catchUp(player, now);
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), [["RUNITE_BAR", 6]], "4 a minute; the last weight on a high roll");
  const job = player.getAttribute(Butler().JOB_ATTRIBUTE);
  assert.equal(job.xp, 60);
  assert.equal(job.since, now, "90 seconds is 6 bars exactly");
  Butler().catchUp(player, now + 10_000);
  assert.equal(player.getAttribute(Butler().STORE_ATTRIBUTE)[0][1], 6, "not a whole bar yet");
  const before = xp(player, Skill.SMITHING);
  Butler().collect(player);
  assert.equal(banked(player, I.RUNITE_BAR), 6);
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), []);
  assert.equal(xp(player, Skill.SMITHING) - before, (() => {
    const control = character("smith-control", "league", {});
    const start = xp(control, Skill.SMITHING);
    control.getSkillManager().addExperiences(Skill.SMITHING, 60);
    return xp(control, Skill.SMITHING) - start;
  })(), "10 XP a bar, at the league's rate");
});

test("Butler's Bell: flax is 50 a minute, bow strings 25; logs and herbs rolled on the Wiki's tables", (t) => {
  const player = cases(BUTLERS_BELL).relic;
  const now = Date.now();
  for (const [action, processing, item, count] of [[5, false, "FLAX", 50], [5, true, "BOW_STRING", 25], [1, false, "TEAK_LOGS", 10], [4, true, "IRIT_POTION_UNF_", 5]]) {
    player.setAttribute(Butler().STORE_ATTRIBUTE, null);
    player.setAttribute(Butler().JOB_ATTRIBUTE, { action, processing, since: now - 60_000, xp: 0 });
    Math.random = () => (action === 5 ? 0 : 0.6);
    Butler().catchUp(player, now);
    assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), [[item, count]]);
  }
});

test("Butler's Bell: the bell is refused in an instance with the Wiki's line; nothing for a character without the relic", (t) => {
  const who = cases(BUTLERS_BELL);
  const bell = itemActions.get("Butler's bell");
  t.mock.method(who.relic, "getPrivateArea", () => ({}));
  const event = { player: who.relic, handled: false };
  bell.Ring(event);
  assert.equal(event.handled, true);
  assert.equal(who.relic.sent.messages.at(-1), "You can't use that inside instances");
  for (const player of others(who)) {
    const other = { player, handled: false };
    assert.equal(bell.Ring(other), false);
    assert.equal(other.handled, false);
  }
});

test("Butler's Bell: Talk-to, as the transcript: a new job from the cache's five, process or not with both rates, and collect first", (t) => {
  const player = cases(BUTLERS_BELL).relic;
  const npc = { getId: () => 15636 };
  Butler().butlers.set(player, npc);
  player.setAttribute(Butler().STORE_ATTRIBUTE, null);
  player.setAttribute(Butler().JOB_ATTRIBUTE, null);
  const shown = dialogues(t, player);
  assert.equal(Butler().talk({ player, npc }), true);
  const [greeting, options] = shown[0];
  assert.equal(greeting[0], "NpcDialogue");
  assert.deepEqual(options[1], ["I have a new job for you.", "Nothing."], "nothing to show yet");
  options[2].execute(1);
  const jobs = shown[1][1];
  assert.deepEqual(jobs[1], ["Logs", "Ore", "Fish", "Herbs", "Flax"]);
  jobs[2].execute(3);
  const choice = shown[2][0];
  assert.deepEqual(choice[1], ["Yes, process them. <col=3366ff>(7/Minute)</col>", "No, just give me the raw materials. <col=3366ff>(14/Minute)</col>"]);
  choice[2].execute(2);
  assert.deepEqual({ ...player.getAttribute(Butler().JOB_ATTRIBUTE), since: 0 }, { action: 3, processing: false, since: 0, xp: 0 });
  player.setAttribute(Butler().STORE_ATTRIBUTE, [["RAW_SHARK", 3]]);
  Butler().talk({ player, npc });
  assert.deepEqual(shown[4][1][1], ["I have a new job for you.", "Show me what you've collected so far.", "Nothing."]);
  shown[4][1][2].execute(1);
  assert.equal(shown[5].length, 3, "said, the butler's apology, the collection — as the transcript, the conversation ends there");
  assert.equal(player.getAttribute(Butler().JOB_ATTRIBUTE).paused, undefined, "still working until the collection");
  shown[5][2][2].send(player);
  assert.equal(banked(player, I.RAW_SHARK), 3);
  assert.equal(player.getAttribute(Butler().JOB_ATTRIBUTE).paused, true, "his work stops at the collection");
  Butler().talk({ player, npc });
  assert.deepEqual(shown[6][1][1], ["I have a new job for you.", "Nothing."], "nothing owed while stopped");
  shown[6][1][2].execute(1);
  assert.deepEqual(shown[7][1][1], ["Logs", "Ore", "Fish", "Herbs", "Flax"], "the new job, on the re-talk");
  assert.equal(Butler().talk({ player: cases(BUTLERS_BELL).without, npc }), false, "not their butler");
  Butler().butlers.delete(player);
});

test("Butler's Bell: the change's collection stops his work until a new job is assigned: nothing accrues while stopped, offline too, then the new job starts fresh", (t) => {
  const player = cases(BUTLERS_BELL).relic;
  const npc = { getId: () => 15636 };
  Butler().butlers.set(player, npc);
  const now = Date.now();
  player.setAttribute(Butler().STORE_ATTRIBUTE, null);
  player.setAttribute(Butler().JOB_ATTRIBUTE, { action: 5, processing: false, since: now - 20 * 60_000, xp: 0 });
  Math.random = () => 0;
  const shown = dialogues(t, player);
  assert.equal(Butler().talk({ player, npc }), true);
  shown[0][1][2].execute(1);
  const change = shown[1];
  assert.equal(change.length, 3, "said, apology, collection — the transcript ends there");
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), [["FLAX", 1000]], "20 minutes at 50 a minute");
  assert.equal(player.getAttribute(Butler().JOB_ATTRIBUTE).paused, undefined, "still working until the collection");
  // The player walks the chain; the collection banks exactly what the request owed and stops him.
  change[2][2].send(player);
  assert.equal(banked(player, I.FLAX), 1000, "nothing else accrued while the change was walked");
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), []);
  assert.equal(player.getAttribute(Butler().JOB_ATTRIBUTE).paused, true, "stopped at the collection");
  Butler().catchUp(player, now + 20 * 60_000);
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), [], "stopped work accrues nothing, offline too");
  // The transcript ends the conversation: the new job is taken on the re-talk.
  Butler().talk({ player, npc });
  assert.deepEqual(shown[2][1][1], ["I have a new job for you.", "Nothing."], "nothing owed while stopped");
  shown[2][1][2].execute(1);
  const jobs = shown[3][1];
  assert.deepEqual(jobs[1], ["Logs", "Ore", "Fish", "Herbs", "Flax"]);
  jobs[2].execute(2);
  const choice = shown[4][0];
  assert.deepEqual(choice[1], ["Yes, process them. <col=3366ff>(4/Minute)</col>", "No, just give me the raw materials. <col=3366ff>(8/Minute)</col>"]);
  choice[2].execute(2);
  const fresh = player.getAttribute(Butler().JOB_ATTRIBUTE);
  assert.deepEqual({ ...fresh, since: 0 }, { action: 2, processing: false, since: 0, xp: 0 }, "the new job, a fresh clock");
  Math.random = () => 0.99;
  Butler().catchUp(player, fresh.since + 70_000);
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), [["RUNITE_ORE", 9]], "the clock runs again");
  Butler().butlers.delete(player);
});

test("Butler's Bell: what he earns while the apology is read is collected on its continue, not lost to the stop", (t) => {
  const player = cases(BUTLERS_BELL).relic;
  const npc = { getId: () => 15636 };
  Butler().butlers.set(player, npc);
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  player.setAttribute(Butler().STORE_ATTRIBUTE, null);
  player.setAttribute(Butler().JOB_ATTRIBUTE, { action: 5, processing: false, since: clock - 20 * 60_000, xp: 0 });
  Math.random = () => 0;
  const shown = dialogues(t, player);
  assert.equal(Butler().talk({ player, npc }), true);
  shown[0][1][2].execute(1);
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), [["FLAX", 1000]], "20 minutes at 50 a minute");
  // A minute on the apology line before Continue: 50 more flax, still owed.
  clock += 60_000;
  shown[1][2][2].send(player);
  assert.equal(banked(player, I.FLAX), 1050, "the minute spent on the apology is collected too");
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), []);
  const job = player.getAttribute(Butler().JOB_ATTRIBUTE);
  assert.equal(job.paused, true, "stopped at the collection");
  assert.equal(job.since, clock, "the stop starts now");
  Butler().butlers.delete(player);
});

test("Butler's Bell: a change left half-done keeps the old job running, and re-asking walks the same flow", (t) => {
  const player = cases(BUTLERS_BELL).relic;
  const npc = { getId: () => 15636 };
  Butler().butlers.set(player, npc);
  const now = Date.now();
  player.setAttribute(Butler().STORE_ATTRIBUTE, null);
  player.setAttribute(Butler().JOB_ATTRIBUTE, { action: 5, processing: false, since: now - 10 * 60_000, xp: 0 });
  Math.random = () => 0;
  const shown = dialogues(t, player);
  assert.equal(Butler().talk({ player, npc }), true);
  shown[0][1][2].execute(1);
  assert.equal(shown[1].length, 3, "said, apology, collection");
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), [["FLAX", 500]], "10 minutes at 50 a minute");
  // The player closes the dialogue without collecting: the old job carries on, as live.
  const job = player.getAttribute(Butler().JOB_ATTRIBUTE);
  assert.equal(job.paused, undefined, "no pause without a collection");
  Butler().catchUp(player, job.since + 20 * 60_000);
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), [["FLAX", 1500]], "still working");
  // Re-asking walks the same flow: apology, collection, done.
  Butler().talk({ player, npc });
  assert.deepEqual(shown[2][1][1], ["I have a new job for you.", "Show me what you've collected so far.", "Nothing."]);
  shown[2][1][2].execute(1);
  assert.equal(shown[3].length, 3, "collect first, again");
  shown[3][2][2].send(player);
  assert.equal(banked(player, I.FLAX), 1500, "everything owed, then stopped at the collection");
  assert.equal(player.getAttribute(Butler().JOB_ATTRIBUTE).paused, true);
  // Then the new job, on the re-talk.
  Butler().talk({ player, npc });
  assert.deepEqual(shown[4][1][1], ["I have a new job for you.", "Nothing."]);
  shown[4][1][2].execute(1);
  const jobs = shown[5][1];
  jobs[2].execute(1);
  const choice = shown[6][0];
  choice[2].execute(2);
  const fresh = player.getAttribute(Butler().JOB_ATTRIBUTE);
  assert.deepEqual({ ...fresh, since: 0 }, { action: 1, processing: false, since: 0, xp: 0 }, "the new job, a fresh clock");
  Butler().butlers.delete(player);
});

test("Butler's Bell: a request closed with nothing held leaves the job running, and re-asking walks the apology-collection flow", (t) => {
  const player = cases(BUTLERS_BELL).relic;
  const npc = { getId: () => 15636 };
  Butler().butlers.set(player, npc);
  const now = Date.now();
  player.setAttribute(Butler().STORE_ATTRIBUTE, null);
  player.setAttribute(Butler().JOB_ATTRIBUTE, { action: 5, processing: false, since: now, xp: 0 });
  Math.random = () => 0;
  const shown = dialogues(t, player);
  assert.equal(Butler().talk({ player, npc }), true);
  shown[0][1][2].execute(1);
  assert.equal(shown[1].length, 2, "said, then the job menu — nothing to collect");
  const job = player.getAttribute(Butler().JOB_ATTRIBUTE);
  assert.equal(job.paused, undefined, "no pause without a collection");
  // The player closes the menu without choosing: the old job carries on, as live.
  Butler().catchUp(player, job.since + 60_000);
  assert.deepEqual(player.getAttribute(Butler().STORE_ATTRIBUTE), [["FLAX", 50]], "still working");
  // Re-asking now walks the apology-collection flow.
  Butler().talk({ player, npc });
  assert.deepEqual(shown[2][1][1], ["I have a new job for you.", "Show me what you've collected so far.", "Nothing."]);
  shown[2][1][2].execute(1);
  assert.equal(shown[3].length, 3, "apology, collection");
  shown[3][2][2].send(player);
  assert.equal(banked(player, I.FLAX), 50, "then stopped at the collection");
  assert.equal(player.getAttribute(Butler().JOB_ATTRIBUTE).paused, true);
  Butler().butlers.delete(player);
});

const Minion = () => require("../plugins/modes/leaguerelics/Minion.LeagueRelics");

test("Minion: each unique Zamorak item used on the whistle raises the max hit by 2, up to five; not twice, not noted, not without the relic", () => {
  const who = cases(MINION);
  const player = who.relic;
  player.setAttribute(Minion().ITEMS_ATTRIBUTE, null);
  assert.equal(Minion().maxHit(player), 10);
  const inventory = player.getInventory();
  const feed = (itemId) => {
    inventory.resetItems();
    inventory.adds(I.MINION_WHISTLE, 1);
    inventory.adds(itemId, 1);
    const event = { player, usedItemId: itemId, usedItemSlot: 1, usedWithItemId: I.MINION_WHISTLE, usedWithItemSlot: 0, handled: false };
    hooks.onItemOnItem(event);
    return { event, kept: inventory.getAmount(itemId) };
  };
  assert.deepEqual([feed(I.ZAMORAK_CAPE).event.handled, feed(I.ZAMORAK_CAPE).kept], [true, 1], "taken once, then kept");
  assert.equal(Minion().maxHit(player), 12);
  assert.equal(feed(Common.noted(I.ZAMORAK_PLATEBODY)).event.handled, false, "noted is not the item");
  for (const id of [I.ZAMORAK_PLATEBODY, I.ZAMORAK_FULL_HELM, I.ZAMORAK_PLATELEGS, I.ZAMORAK_KITESHIELD]) assert.equal(feed(id).kept, 0);
  assert.equal(Minion().maxHit(player), 20);
  assert.equal(feed(I.ZAMORAK_STAFF).kept, 1, "five at most");
  assert.equal(Minion().maxHit(player), 20);
  assert.equal(feed(I.RUNE_SCIMITAR).event.handled, false, "the plain scimitar is not the Zamorak one");
  for (const other of others(who)) {
    const event = { player: other, usedItemId: I.ZAMORAK_CAPE, usedItemSlot: 1, usedWithItemId: I.MINION_WHISTLE, usedWithItemSlot: 0, handled: false };
    hooks.onItemOnItem(event);
    assert.equal(event.handled, false);
  }
});

test("Minion: an echo item offered to the whistle is refused and kept", () => {
  const who = cases(MINION);
  const player = who.relic;
  const fang = core.CacheDefinitions.getObjId("fang_of_the_hound") ?? Array.from({ length: core.CacheDefinitions.getCounts().items }, (_, id) => id)
    .find((id) => core.CacheDefinitions.getItem(id)?.name === "Fang of the hound");
  player.setAttribute(Minion().ITEMS_ATTRIBUTE, null);
  const inventory = player.getInventory();
  inventory.resetItems();
  inventory.adds(I.MINION_WHISTLE, 1);
  inventory.adds(fang, 1);
  const said = [];
  Minion().minions.set(player, { npc: { forceChat: (text) => said.push(text) }, ticksLeft: 100 });
  const event = { player, usedItemId: fang, usedItemSlot: 1, usedWithItemId: I.MINION_WHISTLE, usedWithItemSlot: 0, handled: false };
  hooks.onItemOnItem(event);
  Minion().minions.delete(player);
  assert.equal(event.handled, true);
  assert.deepEqual(said, ["Master won't take kindly to me having that..."]);
  assert.equal(inventory.getAmount(fang), 1);
  // The form the blowpipe drops in, without charges.
  inventory.adds(30373, 1);
  const empty = { player, usedItemId: 30373, usedItemSlot: 2, usedWithItemId: I.MINION_WHISTLE, usedWithItemSlot: 0, handled: false };
  hooks.onItemOnItem(empty);
  assert.equal(empty.handled, true);
});

test("Minion: its owner's placed kill drops worth the threshold are taken through the ground pickup (noted by the setting) while the minion is out; nobody else's, and none without it", (t) => {
  t.mock.method(PluginManager, "emitCustomEvent", (name, payload) => emit(name, payload));
  const who = cases(MINION);
  const player = who.relic;
  const rules = Minion();
  const stacks = () => [[I.RUNE_SCIMITAR, 1], [I.BONES, 1]];
  const lying = (owner) => core.World.getItems().filter((g) => g.getOwner() === owner.getUsername() && !g.isPendingRemoval());
  /** The kill's drops placed on the floor as dropFor does, then its `npc-drops:placed` event. */
  const kill = (owner, list) => {
    // As NpcDrops.placeDrops reports them: a drop that merged into an earlier stack is not the kill's pile.
    const items = list.flatMap(([id, amount]) => {
      const item = new core.Item(id, amount);
      const pile = core.ItemOnGroundManager.registerLocation(owner, item, owner.getLocation().clone());
      return pile.getItem() === item ? [pile] : [];
    });
    emit("npc-drops:placed", { player: owner, npc: {}, npcId: 1, drops: [], items });
    return lying(owner).map((g) => g.getItem().getId());
  };
  const clear = (owner) => { for (const g of lying(owner)) core.ItemOnGroundManager.deregister(g); };
  try {
    assert.equal(kill(player, stacks()).length, 2, "no minion out: nothing is looted");
    clear(player);
    rules.minions.set(player, { npc: {}, ticksLeft: 100 });
    player.getInventory().resetItems();
    assert.deepEqual(kill(player, stacks()), [], "threshold 0: everything");
    assert.equal(player.getInventory().getAmount(Common.noted(I.RUNE_SCIMITAR)), 1);
    player.getInventory().resetItems();
    player.setAttribute(rules.PICKUP_VALUE_ATTRIBUTE, 1000);
    assert.deepEqual(kill(player, stacks()), [I.BONES], "bones are under 1,000 and stay on the floor");
    clear(player);
    assert.equal(player.getInventory().getAmount(Common.noted(I.RUNE_SCIMITAR)), 1);
    player.getInventory().resetItems();
    player.setAttribute(rules.PICKUP_VALUE_ATTRIBUTE, 0);
    kill(player, [[I.RAW_BIRD_MEAT, 3]]);
    assert.equal(player.getInventory().getAmount(Common.noted(I.RAW_BIRD_MEAT)), 3, "noted by the setting");
    player.getInventory().resetItems();
    player.setAttribute(rules.NOTED_DISABLED_ATTRIBUTE, 1);
    kill(player, [[I.RAW_BIRD_MEAT, 3]]);
    assert.equal(player.getInventory().getAmount(I.RAW_BIRD_MEAT), 3, "noted setting off");
    player.getInventory().resetItems();
    player.setAttribute(rules.ITEMS_DISABLED_ATTRIBUTE, 1);
    assert.equal(kill(player, stacks()).length, 2, "the items setting off");
    clear(player);
    player.setAttribute(rules.ITEMS_DISABLED_ATTRIBUTE, 0);
    for (let slot = 0; slot < 28; slot++) player.getInventory().setItem(slot, new core.Item(I.COINS, 1));
    assert.equal(kill(player, stacks()).length, 2, "no room: the drops stay");
    clear(player);
    // A stack the player dropped earlier merges with a kill's drop on the tile: the minion leaves it all.
    player.getInventory().resetItems();
    player.setAttribute(rules.NOTED_DISABLED_ATTRIBUTE, 1);
    core.ItemOnGroundManager.registers(player, new core.Item(I.COINS, 1000));
    kill(player, [[I.COINS, 5]]);
    assert.equal(player.getInventory().getAmount(I.COINS), 0, "an earlier dropped stack is not looted");
    assert.equal(lying(player).length, 1);
    clear(player);
    // Noting off: the pickup hooks are offered the pile first and may take it (a gem bag).
    const offered = [];
    t.mock.method(core.PluginManager, "emitGroundItemPickup", (event) => { offered.push(event.groundItemId); event.handled = true; return true; });
    kill(player, [[I.RUNE_SCIMITAR, 1]]);
    assert.deepEqual(offered, [I.RUNE_SCIMITAR], "offered to the pickup hooks");
    assert.equal(player.getInventory().getAmount(I.RUNE_SCIMITAR), 0, "a hook that took it leaves the inventory alone");
    clear(player);
    player.setAttribute(rules.NOTED_DISABLED_ATTRIBUTE, 0);
    offered.length = 0;
    kill(player, [[I.RUNE_SCIMITAR, 1]]);
    assert.deepEqual(offered, [], "noting on: the hooks are skipped for a pile that notes");
    clear(player);
    // Noting on, but a fire feather has no note: its quest guard (a pickup hook) still sees it and may refuse.
    offered.length = 0;
    assert.equal(core.ItemDefinition.forId(core.ItemIdentifiers.FIRE_FEATHER).getNoteId(), -1);
    kill(player, [[core.ItemIdentifiers.FIRE_FEATHER, 1]]);
    assert.deepEqual(offered, [core.ItemIdentifiers.FIRE_FEATHER], "an item with no note goes through the hooks even when noting");
    assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.FIRE_FEATHER), 0);
    assert.equal(lying(player).length, 1, "the refused feather stays on the floor");
    clear(player);
    for (const other of others(who)) {
      rules.minions.set(other, { npc: {}, ticksLeft: 100 });
      assert.equal(kill(other, stacks()).length, 2, `${other.getUsername()} has no relic`);
      clear(other);
    }
  } finally {
    for (const owner of Object.values(who)) { rules.minions.delete(owner); clear(owner); }
    player.getInventory().resetItems();
  }
});

test("Minion: loot is taken after every generated listener (a claimed drop is never placed) and a second looting bag stays on the floor", (t) => {
  t.mock.method(PluginManager, "emitCustomEvent", (name, payload) => emit(name, payload));
  const who = cases(MINION);
  const player = who.relic;
  const rules = Minion();
  const bag = core.ItemIdentifiers.LOOTING_BAG;
  const lying = () => core.World.getItems().filter((g) => g.getOwner() === player.getUsername() && !g.isPendingRemoval());
  rules.minions.set(player, { npc: {}, ticksLeft: 100 });
  try {
    player.getInventory().resetItems();
    // `npc-drops:generated` no longer reaches the minion: a drop a listener keeps is not looted from it.
    const drops = [{ itemId: I.RUNE_SCIMITAR, amount: 1, noted: false }];
    emit("npc-drops:generated", { player, npc: {}, npcId: 1, drops, handled: false });
    assert.equal(drops.length, 1, "the drops are left to the other listeners");
    assert.equal(player.getInventory().getAmount(Common.noted(I.RUNE_SCIMITAR)), 0);
    player.getInventory().setItem(0, new core.Item(bag, 1));
    const pile = core.ItemOnGroundManager.registerLocation(player, new core.Item(bag, 1), player.getLocation().clone());
    emit("npc-drops:placed", { player, npc: {}, npcId: 1, drops: [], items: [pile] });
    assert.equal(player.getInventory().getAmount(bag), 1, "the one-bag rule refuses a second bag");
    assert.equal(lying().length, 1, "the bag stays on the floor");
  } finally {
    rules.minions.delete(player);
    for (const g of lying()) core.ItemOnGroundManager.deregister(g);
    player.getInventory().resetItems();
  }
});

test("Minion: the style the target is weakest to, and OSRS's hit chance for its 45,000 attack roll", (t) => {
  const formulas = core.AccuracyFormulasDpsCalc;
  const rolls = { melee: 9000, ranged: 4000, magic: 6000 };
  t.mock.method(formulas, "defenseMeleeRoll", () => rolls.melee);
  t.mock.method(formulas, "defenseRangedRoll", () => rolls.ranged);
  t.mock.method(formulas, "defenseMagicRoll", () => rolls.magic);
  assert.equal(Minion().weakestStyle({}), "ranged");
  rolls.ranged = 12000;
  assert.equal(Minion().weakestStyle({}), "magic");
  assert.equal(Minion().hitChance(45000, 45000), 45000 / 90002);
  assert.equal(Minion().hitChance(45000, 10000), 1 - 10002 / 90002);
});

test("Minion: fights its owner's NPC every 3 ticks for 3 to its max, in the target's weakest style's look; never Yama; gone after 30 minutes", (t) => {
  const player = cases(MINION).relic;
  player.setAttribute(Minion().ITEMS_ATTRIBUTE, null);
  const formulas = core.AccuracyFormulasDpsCalc;
  t.mock.method(formulas, "defenseMeleeRoll", () => 9000);
  t.mock.method(formulas, "defenseRangedRoll", () => 9000);
  t.mock.method(formulas, "defenseMagicRoll", () => 1000);
  t.mock.method(core.CombatRange, "overlapsEntities", () => false);
  const shots = [];
  t.mock.method(core.Projectile, "createProjectile", (...args) => ({ withAngle() { return this; }, sendProjectile: () => shots.push(args) }));
  const hits = [];
  let name = "Goblin";
  const target = {
    isNpc: () => true, isRegistered: () => true, isUntargetable: () => false, getHitpoints: () => 50,
    getDefinition: () => ({ getName: () => name }),
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: ([hit]) => hits.push(hit) }), addDamage() {}, getLastAttack: () => ({ reset: () => resets++ }), sameFight: () => () => true }),
  };
  let resets = 0;
  t.mock.method(player, "getCombat", () => ({ getTarget: () => target }));
  let permission = core.CanAttackResponse.CAN_ATTACK;
  t.mock.method(core.CombatFactory, "canAttackPermission", () => permission);
  const shown = { npc: null, animations: [], graphics: [] };
  const npc = {
    isRegistered: () => true, getFollowing: () => null, setFollowing() {}, getInteractingMobile: () => target, setMobileInteraction() {},
    calculateDistance: () => 3, getAttribute: () => null, setAttribute() {}, getMovementQueue: () => ({ reset() {} }),
    setNpcTransformationId: (id) => (shown.npc = id),
    performAnimation: (animation) => shown.animations.push(animation.getId()), performGraphic: (graphic) => shown.graphics.push(graphic.getId()),
  };
  const minion = { npc, ticksLeft: 3000, style: "melee", attackIn: 0 };
  Minion().minions.set(player, minion);
  Math.random = () => 0;
  assert.equal(Minion().tick(player, minion), true);
  assert.equal(minion.style, "magic");
  assert.equal(shown.npc, core.CacheDefinitions.getNpcId("debug_thrall_imp_magic"), "the magic imp (models 60352-60353, live's magic look)");
  assert.deepEqual(shown.graphics, [core.CacheDefinitions.getSpotanimId("leagues_6_thrall_imp_magic_transition_vfx_spotanim")]);
  assert.deepEqual(shown.animations, [core.CacheDefinitions.getSeqId("leagues_6_thrall_imp_magic_attack_02")]);
  assert.equal(shots.length, 1, "the magic projectile");
  assert.equal(shots[0][2], core.CacheDefinitions.getSpotanimId("leagues_6_thrall_imp_magic_attack_vfx_projanim"));
  Minion().tick(player, minion);
  Minion().tick(player, minion);
  assert.equal(shown.animations.length, 1, "not before 3 ticks");
  Minion().tick(player, minion);
  assert.equal(shown.animations.length, 2);
  for (let tick = 0; tick < 4; tick++) core.TaskManager.process();
  assert.ok(hits.length >= 1);
  assert.ok(hits.every((hit) => hit.getDamage() === 3), "a sure hit's lowest roll is the min hit");
  assert.equal(resets, hits.length, "each hit holds off the target's regeneration, its owner fighting or not");
  permission = core.CanAttackResponse.ALREADY_UNDER_ATTACK;
  for (let tick = 0; tick < 6; tick++) Minion().tick(player, minion);
  assert.equal(shown.animations.length, 2, "never a target its owner may not attack");
  permission = core.CanAttackResponse.CAN_ATTACK;
  name = "Yama";
  for (let tick = 0; tick < 6; tick++) Minion().tick(player, minion);
  assert.equal(shown.animations.length, 2, "never Yama");
  minion.ticksLeft = 1;
  assert.equal(Minion().tick(player, minion), false, "time is up");
  assert.equal(Minion().minions.has(player), false);
});

test("Minion: the style imps are live's looks: each debug_thrall_imp_* carries its style's models, idle and walk", () => {
  const ids = Object.fromEntries(["melee", "ranged", "magic"].map((style) => [style, core.CacheDefinitions.getNpcId(`debug_thrall_imp_${style}`)]));
  assert.deepEqual(ids, { melee: 15644, ranged: 15643, magic: 15642 });
  for (const [style, models] of [["melee", [60354, 60355]], ["ranged", [60356, 60357]], ["magic", [60352, 60353]]]) {
    const definition = core.CacheDefinitions.getNpc(ids[style]);
    assert.deepEqual([...definition.modelIds].sort(), models, `${style}: the recordings' body models`);
    assert.equal(definition.idleSeqId, core.CacheDefinitions.getSeqId(`leagues_6_thrall_imp_${style}_idle`));
    assert.equal(definition.walkSeqId, core.CacheDefinitions.getSeqId(`leagues_6_thrall_imp_${style}_walk`));
  }
});

test("Minion: with no target of its owner's it fights the NPC attacking its owner", (t) => {
  const player = cases(MINION).relic;
  const attacker = { isNpc: () => true, isRegistered: () => true, isUntargetable: () => false, getHitpoints: () => 10, getDefinition: () => ({ getName: () => "Goblin" }) };
  t.mock.method(player, "getCombat", () => ({ getTarget: () => null, getAttacker: () => attacker }));
  t.mock.method(core.CombatFactory, "canAttackPermission", () => core.CanAttackResponse.CAN_ATTACK);
  const spawned = [];
  t.after(() => { delete Common.api.spawnNpc; });
  const npcs = [];
  Common.api.spawnNpc = (options) => {
    spawned.push(options.id);
    const npc = {
      isRegistered: () => true, setPet() {}, setUntargetable() {}, setFollowing() {}, getFollowing: () => null, performAnimation() {}, performGraphic() {},
      setNpcTransformationId: (id) => (npc.transformed = id), getInteractingMobile: () => null, setMobileInteraction: (mob) => (npc.fighting = mob),
      calculateDistance: () => 9, getAttribute: () => null, setAttribute() {}, getMovementQueue: () => ({ reset() {}, setPursuitCheckpoint() {} }),
    };
    npcs.push(npc);
    return npc;
  };
  Minion().summon(player);
  assert.deepEqual(spawned, [core.CacheDefinitions.getNpcId("debug_thrall_imp_melee")], "spawned as the melee imp");
  const minion = Minion().minions.get(player);
  t.mock.method(core.CombatRange, "overlapsEntities", () => false);
  t.mock.method(core.CombatRange, "rangedDestination", () => new Location(3200, 3200, 0));
  for (const roll of ["defenseMeleeRoll", "defenseRangedRoll", "defenseMagicRoll"]) t.mock.method(core.AccuracyFormulasDpsCalc, roll, () => 1000);
  t.mock.method(core.PathFinder, "calculateGroundItemRoute", () => {});
  Minion().tick(player, minion);
  assert.equal(npcs[0].fighting, attacker, "after the owner's attacker");
  Minion().minions.delete(player);
});

test("Minion: the whistle's Rules set the cache's varbits (saved, sent at login) and Follow off keeps it in place; Check tells the time left", (t) => {
  const player = cases(MINION).relic;
  const whistle = itemActions.get("Minion whistle");
  const rules = (subOp) => whistle.Rules({ player, interfaceId: (149 << 16), itemId: I.MINION_WHISTLE, slot: 0, clickType: 3, subOpId: subOp + 1, handled: false });
  const varbit = (name) => player.sent.varbits.get(core.CacheDefinitions.getVarbitId(name));
  rules(0);
  assert.equal(varbit("league_guardian_aoe_disabled"), 1, "Area of effect off");
  assert.equal(player.getAttribute(Minion().AOE_DISABLED_ATTRIBUTE), 1);
  rules(0);
  assert.equal(varbit("league_guardian_aoe_disabled"), 0, "and back on");
  rules(1);
  assert.equal(varbit("league_guardian_follow_disabled"), 1, "Follow off");
  assert.equal(Minion().ruleOn(player, "follow"), false);

  const before = prompts.length;
  rules(2);
  const menu = prompts.at(-1);
  assert.equal(prompts.length, before + 1, "Looting's menu");
  menu.entries[0][1]();
  assert.equal(varbit("league_guardian_pickup_items_disabled"), 1);
  menu.entries[1][1]();
  assert.equal(varbit("league_guardian_pickup_noted_disabled"), 1);
  let entered = null;
  t.mock.method(player, "setEnteredAmountAction", (action) => (entered = action));
  menu.entries[2][1]();
  entered.execute(5000);
  assert.equal(player.sent.configs.get(core.CacheDefinitions.getVarpId("league_guardian_pickup_value")), 5000);
  assert.equal(player.getAttribute(Minion().PICKUP_VALUE_ATTRIBUTE), 5000);

  player.sent.varbits.clear();
  emit("league:login", { player });
  assert.equal(varbit("league_guardian_follow_disabled"), 1, "sent again at login");
  assert.equal(varbit("league_guardian_pickup_items_disabled"), 1);

  // Follow off: between fights the minion waits where it is.
  let following = player;
  const npc = { isRegistered: () => true, getLocation: () => player.getLocation(), calculateDistance: () => 4, getFollowing: () => following,
    setFollowing: (mob) => (following = mob), getMovementQueue: () => ({ reset() {} }), setAttribute() {} };
  t.mock.method(player, "getCombat", () => ({ getTarget: () => null, getAttacker: () => null }));
  const minion = { npc, ticksLeft: 1550, style: "melee", attackIn: 0 };
  Minion().minions.set(player, minion);
  Minion().tick(player, minion);
  assert.equal(following, null, "stays put");

  // A fight that ends mid-pursuit (#2509 review): following is already null, but a route to the old target's
  // tile is queued and the pursuit attribute set. With Follow off it must stop there, not walk on.
  const attributes = new Map([["league:minion-pursuit", new core.Location(3205, 3205, 0)]]);
  let resets = 0;
  Object.assign(npc, {
    getAttribute: (key) => attributes.get(key) ?? null,
    setAttribute: (key, value) => attributes.set(key, value),
    getMovementQueue: () => ({ reset() { resets++; } }),
  });
  Minion().tick(player, minion);
  assert.equal(resets, 1, "the stale route is dropped");
  assert.equal(attributes.get("league:minion-pursuit"), null, "and the pursuit with it");
  Minion().tick(player, minion);
  assert.equal(resets, 1, "an idle minion isn't reset every tick");
  rules(1);
  Minion().tick(player, minion);
  assert.equal(following, player, "Follow on: after its owner again");

  whistle.Check({ player, handled: false });
  assert.equal(player.sent.messages.at(-1), "Your minion has 15 minutes left.");
  Minion().minions.delete(player);
  whistle.Check({ player, handled: false });
  assert.equal(player.sent.messages.at(-1), "You do not have a minion summoned.");
  for (const attribute of [Minion().AOE_DISABLED_ATTRIBUTE, Minion().FOLLOW_DISABLED_ATTRIBUTE, Minion().ITEMS_DISABLED_ATTRIBUTE, Minion().NOTED_DISABLED_ATTRIBUTE, Minion().PICKUP_VALUE_ATTRIBUTE]) {
    player.setAttribute(attribute, 0);
  }
});

test("Minion: the whistle does nothing for a character without the relic, another league's or a main character", () => {
  const whistle = itemActions.get("Minion whistle");
  for (const player of others(cases(MINION))) {
    for (const option of ["Blow", "Banish", "Rules", "Check"]) {
      const event = { player, handled: false };
      assert.equal(whistle[option](event), false);
      assert.equal(event.handled, false);
    }
  }
});

test("Flask of Fervour: the cooldown varp is the map_clock tick it ends on (the clock + 301 on Activate), cut with the cooldown, and sent at login", (t) => {
  t.mock.method(core.World, "getProcessCycle", () => 43048);
  const who = cases(FLASK_OF_FERVOUR);
  const varp = core.CacheDefinitions.getVarpId("league_relic_flask_of_fervour_cooldown");
  itemActions.get("Flask of fervour").Activate({ player: who.relic, handled: false });
  assert.equal(who.relic.sent.configs.get(varp), 43349, "as 237/01158");
  let applied;
  hooks.onPlayerDealtDamage({ player: who.relic, target: null, hit: {
    getHits: () => [{ onApplied: (fn) => (applied = fn) }],
    getCombatType: () => core.CombatType.MELEE, isAccurate: () => true, getTotalDamage: () => 35,
    getCombatMethod: () => core.CombatFactory.MELEE_COMBAT, getTarget: () => null,
  } });
  applied(35);
  assert.equal(who.relic.sent.configs.get(varp), 43346, "three ticks off");
  who.relic.sent.configs.clear();
  emit("league:login", { player: who.relic });
  assert.equal(who.relic.sent.configs.get(varp), 43346);
  who.relic.setAttribute(require("../plugins/modes/leaguerelics/FlaskOfFervour.LeagueRelics").READY_AT_ATTRIBUTE, 0);
  emit("league:login", { player: who.relic });
  assert.equal(who.relic.sent.configs.get(varp), 0, "ready");
  for (const player of [who.without, who.main]) {
    player.sent.configs.clear();
    emit("league:login", { player });
    assert.equal(player.sent.configs.has(varp), false);
  }
});

test("Flow State paces Transmute's casts at 2 ticks (skills:action-interval, transmute)", (t) => {
  const tick = withClock(t);
  const player = character("transmute-flow", "league", TRANSMUTE_AND_FLOW_STATE);
  const inventory = player.getInventory();
  inventory.resetItems();
  inventory.adds(I.UNCUT_SAPPHIRE_2, 30);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 20);
  tick(2);
  assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 10, "again 2 ticks on");
});

test("Hotfoot: Prifddinas's portal shard comes tenfold (agility:course-item), with the recorded line; the floor takes what the inventory can't", () => {
  const { laid } = agility();
  const { giveCourseItem } = require("../plugins/skills/Agility.plugin");
  const portal = { item: "CRYSTAL_SHARD", amount: 1, message: "You find a crystal shard on your way through the portal." };
  const who = cases(HOTFOOT);
  for (const player of Object.values(who)) player.getInventory().resetItems();
  giveCourseItem(who.relic, { key: "prifddinas" }, portal);
  assert.equal(who.relic.getInventory().getAmount(I.CRYSTAL_SHARD), 10);
  assert.equal(who.relic.sent.messages.at(-1), portal.message);
  for (const player of others(who)) {
    giveCourseItem(player, { key: "prifddinas" }, portal);
    // "other" holds Raging Echoes' Corner Cutter in the same slot, which doubles the shards (Wiki).
    assert.equal(player.getInventory().getAmount(I.CRYSTAL_SHARD), player === who.other ? 2 : 1, player.getUsername());
  }
  giveCourseItem(who.relic, { key: "seers" }, portal);
  assert.equal(who.relic.getInventory().getAmount(I.CRYSTAL_SHARD), 11, "another course's find is its own");
  const full = character("full-hotfoot", "league", HOTFOOT);
  full.getInventory().resetItems();
  for (let slot = 0; slot < 28; slot++) full.getInventory().adds(I.BONES, 1);
  giveCourseItem(full, { key: "prifddinas" }, portal);
  assert.equal(laid.at(-1).item.getId(), I.CRYSTAL_SHARD);
  assert.equal(laid.at(-1).item.getAmount(), 10, "on the floor");
});

test("Hotfoot: the Brimhaven Agility Arena's tickets and vouchers come twofold (minigame:points), after the tier passive", () => {
  const relic = character("arena-hotfoot", "league", HOTFOOT);
  const forager = character("arena-forager", "league", FRIENDLY_FORAGER);
  const points = (player, minigame) => emit("minigame:points", { player, minigame, points: 1 }).points;
  assert.equal(points(relic, "brimhaven-agility-arena"), 2 * points(forager, "brimhaven-agility-arena"));
  assert.equal(points(relic, "pest-control"), points(forager, "pest-control"), "another minigame's are its own");
});

test("Hotfoot: running in the searing boots pays 10 + floor(Agility x 2/3) XP every 10 run ticks; walking or no boots pays nothing", () => {
  const Hotfoot = require("../plugins/modes/leaguerelics/Hotfoot.LeagueRelics");
  const who = cases(HOTFOOT);
  const player = who.relic;
  player.getSkillManager().setMaxLevels(Skill.AGILITY, 99, false);
  player.getEquipment().set(core.Equipment.FEET_SLOT, new core.Item(I.SEARING_BOOTS, 1));
  Hotfoot.runners.set(player, { last: null, ticks: 0 });
  let x = 3200;
  const step = (tiles, dy = 0) => {
    x += tiles;
    player.setLocation(new Location(x, 3200 + dy, 0));
    Hotfoot.runTick(player);
  };
  step(0);
  const before = xp(player, Skill.AGILITY);
  for (let tick = 0; tick < 9; tick++) step(2);
  for (let tick = 0; tick < 5; tick++) step(1);
  assert.equal(xp(player, Skill.AGILITY), before, "nine run ticks and some walking: not yet");
  step(2);
  assert.equal(xp(player, Skill.AGILITY) - before, magicRateFor(player, Skill.AGILITY, 10 + 66), "the tenth: 76 at 99 Agility, at the league's rate");
  player.getEquipment().set(core.Equipment.FEET_SLOT, new core.Item(-1, 0));
  const unshod = xp(player, Skill.AGILITY);
  for (let tick = 0; tick < 12; tick++) step(2);
  assert.equal(xp(player, Skill.AGILITY), unshod, "no boots, no XP");
  for (const other of [who.without, who.main]) {
    other.getEquipment().set(core.Equipment.FEET_SLOT, new core.Item(I.SEARING_BOOTS, 1));
    Hotfoot.watchRuns(other);
    assert.equal(Hotfoot.runners.has(other), false, "nothing watches a character without the relic");
  }
});

/** The XP `base` XP of `skill` brings a fresh league character (the league's rates). */
function magicRateFor(player, skill, base) {
  const control = character(`${player.getUsername()}-rate`, "league", {});
  const before = xp(control, skill);
  control.getSkillManager().addExperiences(skill, base);
  return xp(control, skill) - before;
}

for (const room of [0, 5, 9, 10]) {
  test(`Transmute complete input requires full product stack room ${room}`, (t) => {
    const tick = withClock(t), player = cases(TRANSMUTE).relic, inventory = player.getInventory();
    inventory.resetItems().adds(I.FIRE_RUNE, 10).adds(I.CHAOS_RUNE, 2147483647 - room);
    const input = inventory.get(0), beforeXp = xp(player, Skill.MAGIC);
    const expectedXp = magicRate(player, 100);
    castOn(player, "Alchemic Divergence", 0);
    assert.equal(inventory.getAmount(I.FIRE_RUNE), room === 10 ? 0 : 10);
    assert.equal(inventory.getAmount(I.CHAOS_RUNE), room === 10 ? 2147483647 : 2147483647 - room);
    assert.equal(xp(player, Skill.MAGIC) - beforeXp, room === 10 ? expectedXp : 0);
    if (room < 10) {
      assert.equal(inventory.get(0), input, "refusal retains the real source Item");
      assert.equal(player.sent.messages.at(-1), "<col=ff3045>You do not have inventory space for anymore transmuted items of that type.");
    }
    tick(10);
    assert.equal(inventory.getAmount(I.FIRE_RUNE), room === 10 ? 0 : 10);
  });
}

test("Transmute complete input frees a slot for plain output beside a preset stack", (t) => {
  withClock(t);
  const player = cases(TRANSMUTE).relic, inventory = player.getInventory();
  inventory.resetItems().adds(I.FIRE_RUNE, 10);
  inventory.setItem(1, new core.Item(I.CHAOS_RUNE, 100).setMetaValue(core.Item.PRESET_META, true));
  const preset = inventory.get(1);
  while (inventory.getFreeSlots() > 0) inventory.adds(I.LOGS, 1);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.FIRE_RUNE), 0);
  assert.equal(inventory.get(1), preset);
  assert.equal(preset.getAmount(), 100);
  assert.equal(preset.isPresetItem(), true);
  assert.equal(inventory.get(0).getId(), I.CHAOS_RUNE);
  assert.equal(inventory.get(0).getAmount(), 10);
  assert.equal(inventory.get(0).getMeta(), null);
});

test("Transmute queued recast stops at product cap without consuming the remaining input", (t) => {
  const tick = withClock(t), player = cases(TRANSMUTE).relic, inventory = player.getInventory();
  inventory.resetItems().adds(I.FIRE_RUNE, 20).adds(I.CHAOS_RUNE, 2147483637);
  const before = xp(player, Skill.MAGIC), grant = magicRate(player, 100);
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(inventory.getAmount(I.FIRE_RUNE), 10);
  tick(15);
  assert.equal(inventory.getAmount(I.FIRE_RUNE), 10);
  assert.equal(inventory.getAmount(I.CHAOS_RUNE), 2147483647);
  assert.equal(xp(player, Skill.MAGIC) - before, grant);
});

for (const room of [0, 5, 10]) {
  test(`Transmute bank full-reward capacity ${room} preserves noted fallback`, (t) => {
    withClock(t);
    const player = cases(TRANSMUTE).relic, inventory = player.getInventory();
    const note = Common.noted(I.UNCUT_EMERALD);
    inventory.resetItems().adds(I.UNCUT_SAPPHIRE_2, 10);
    toggle(player, "league_relic_transmutation_bank_toggle");
    const bank = player.getBank(core.Bank.getTabForItem(player, I.UNCUT_EMERALD));
    bank.adds(I.UNCUT_EMERALD, 2147483647 - room);
    const beforeXp = xp(player, Skill.MAGIC), grant = magicRate(player, 100);
    castOn(player, "Alchemic Divergence", 0);
    assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 0);
    assert.equal(bank.getAmount(I.UNCUT_EMERALD), room === 10 ? 2147483647 : 2147483647 - room);
    assert.equal(inventory.getAmount(note), room === 10 ? 0 : 10, "fallback output retains the source's noted form");
    assert.equal(inventory.getAmount(I.UNCUT_EMERALD), 0);
    assert.equal(xp(player, Skill.MAGIC) - beforeXp, grant);
  });
}

test("Transmute refuses without input or XP loss when neither bank nor inventory fits the whole batch", (t) => {
  const tick = withClock(t), player = cases(TRANSMUTE).relic, inventory = player.getInventory();
  inventory.resetItems().adds(I.UNCUT_SAPPHIRE_2, 10).adds(Common.noted(I.UNCUT_EMERALD), 2147483642);
  toggle(player, "league_relic_transmutation_bank_toggle");
  const bank = player.getBank(core.Bank.getTabForItem(player, I.UNCUT_EMERALD));
  bank.adds(I.UNCUT_EMERALD, 2147483642);
  const before = xp(player, Skill.MAGIC);
  castOn(player, "Alchemic Divergence", 0);
  tick(10);
  assert.equal(inventory.getAmount(I.UNCUT_SAPPHIRE_2), 10);
  assert.equal(inventory.getAmount(Common.noted(I.UNCUT_EMERALD)), 2147483642);
  assert.equal(bank.getAmount(I.UNCUT_EMERALD), 2147483642);
  assert.equal(xp(player, Skill.MAGIC), before);
});

test("Transmute capped bank falls back to a separate plain stack without merging preset output", (t) => {
  withClock(t);
  const player = cases(TRANSMUTE).relic, inventory = player.getInventory();
  inventory.resetItems().adds(I.FIRE_RUNE, 10);
  const preset = new core.Item(I.CHAOS_RUNE, 100).setMetaValue(core.Item.PRESET_META, true);
  inventory.setItem(1, preset);
  while (inventory.getFreeSlots() > 0) inventory.adds(I.LOGS, 1);
  const bank = player.getBank(core.Bank.getTabForItem(player, I.CHAOS_RUNE));
  bank.adds(I.CHAOS_RUNE, 2147483647);
  toggle(player, "league_relic_transmutation_bank_toggle");
  castOn(player, "Alchemic Divergence", 0);
  assert.equal(bank.getAmount(I.CHAOS_RUNE), 2147483647);
  assert.equal(inventory.getAmount(I.FIRE_RUNE), 0);
  assert.equal(inventory.get(1), preset);
  assert.equal(preset.getAmount(), 100);
  assert.equal(preset.isPresetItem(), true);
  assert.equal(inventory.get(0).getId(), I.CHAOS_RUNE);
  assert.equal(inventory.get(0).getAmount(), 10);
  assert.equal(inventory.get(0).getMeta(), null);
});

test("Gauntlet carried Flask of Fervour: selected relic retains one flask, resets cooldown and cancels its old ready task", t => {
  const who = cases(FLASK_OF_FERVOUR), tasks = [];
  t.mock.method(core.TaskManager, "submit", task => tasks.push(task));
  const flask = itemActions.get("Flask of fervour"), key = require("../plugins/modes/leaguerelics/FlaskOfFervour.LeagueRelics").READY_AT_ATTRIBUTE;
  flask.Activate({ player: who.relic, handled: false });
  const ready = tasks.at(-1);
  assert.ok(who.relic.getAttribute(key) > Date.now());
  const id = I.FLASK_OF_FERVOUR, count = who.relic.getInventory().getAmount(id);
  emit("gauntlet:starting-kit", { player: who.relic, carried: [{ id, amount: 1 }] });
  assert.equal(who.relic.getInventory().getAmount(id), count + 1);
  assert.equal(who.relic.getAttribute(key), 0);
  assert.equal(ready.isRunning(), false, "the previous ready notification cannot fire in the run");
  const cooldownVarp = core.CacheDefinitions.getVarpId("league_relic_flask_of_fervour_cooldown");
  assert.equal(who.relic.sent.configs.get(cooldownVarp), 0);
  for (const p of others(who)) {
    const before = p.getInventory().getAmount(id);
    emit("gauntlet:starting-kit", { player: p, carried: [{ id, amount: 1 }] });
    assert.equal(p.getInventory().getAmount(id), before, "carrying a flask does not grant its unselected relic");
  }
  emit("gauntlet:starting-kit", { player: who.relic, carried: [{ id: 995, amount: 1 }] });
  assert.equal(who.relic.getInventory().getAmount(id), count + 1, "no flask is manufactured when none was carried");
});

// ---- The relics' real menus: Bank Heist (rsprox 234/3278) and the fairy mushroom (234/3275) ----

const HEIST_DATA = require("../plugins/modes/data/league-bank-heist.json");
const pack = ({ x, y, z = 0 }) => ((z << 28) | (x << 14) | y) >>> 0;

/** Raging Echoes' Bank Heist (tier 3, its second relic), whose menu is live's single list. */
const BANK_HEIST_RAGING_ECHOES = { 2: 2 };

test("Bank Heist (Raging Echoes): live's menu, its 113 banks in live's order, an area not unlocked or a quest not done struck through; a pick teleports and sends the varp", () => {
  const player = character("heist-echoes", "league", BANK_HEIST_RAGING_ECHOES, 5);
  const catherby = (x, y) => x >= 2780 && x <= 2840 && y >= 3400 && y <= 3470;
  withLeague({ unlocked: ["misthalin"], areaAt: (x, y) => (catherby(x, y) ? "kandarin" : "misthalin") }, () => {
    custom["quest:is-complete"] = [(query) => { query.complete = query.name !== "Contact!"; }];
    assert.equal(click(player, I.BANKERS_BRIEFCASE, "Teleport").handled, true);
    const menu = menuOf(player);
    assert.equal(menu.title, "Bank Heist teleports", "234/3278");
    assert.equal(menu.labels.length, 113);
    assert.deepEqual(menu.labels.map((label) => label.replace(/<\/?str>/g, "")), HEIST_DATA.destinations.map((bank) => bank.name), "live's order");
    assert.ok(menu.labels.includes("Edgeville"));
    assert.ok(menu.labels.includes("<str>Catherby</str>"), "an area not unlocked");
    assert.ok(menu.labels.includes("<str>Sophanem</str>"), "a quest not done (Contact!)");
    pick(player, "Sophanem");
    assert.equal(player.sent.messages.at(-1), "You need to complete Contact! to teleport there.");
    click(player, I.BANKERS_BRIEFCASE, "Teleport");
    pick(player, "Catherby");
    assert.match(player.sent.messages.at(-1), /haven't unlocked/);
    click(player, I.BANKERS_BRIEFCASE, "Teleport");
    pick(player, "Edgeville");
    const edgeville = HEIST_DATA.destinations.find((bank) => bank.name === "Edgeville");
    assert.equal(player.sent.configs.get(core.CacheDefinitions.getVarpId("league_bank_heist_last_destination")), pack(edgeville), "the tile, as live packs it");
    assert.ok(ticksTo(player, edgeville) > 0, "at Edgeville's recorded landing");
    relocate(player, new Location(3200, 3200, 0));
    assert.equal(click(player, I.BANKERS_BRIEFCASE, "Last-destination").handled, true);
    assert.ok(ticksTo(player, edgeville) > 0, "Last-destination goes back");
  });
});

test("Bank Heist (Demonic Pacts): the briefcase's area submenu is the data's regions; Misthalin's banks are not listed, every other bank once, each in the area of its tile", () => {
  require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks").init({ core });
  const { areaAt } = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");
  const { areas } = HEIST_DATA.demonicPacts;
  const subops = core.CacheDefinitions.getItem(I.BANKERS_BRIEFCASE).subops[0].filter((entry) => entry !== null);
  assert.deepEqual(areas.map((entry) => entry.name), subops, "the cache's submenu, in its order");
  const listed = areas.flatMap((entry) => entry.banks);
  assert.equal(new Set(listed).size, listed.length, "no bank twice");
  const MISTHALIN = 1;
  const left = HEIST_DATA.destinations.filter((bank) => !listed.includes(bank.name));
  assert.deepEqual(left.filter((bank) => areaAt(DP, bank.x, bank.y) !== MISTHALIN).map((bank) => bank.name), [], "only Misthalin's are left out");
  assert.equal(left.length, 13);
  const elsewhere = areas.flatMap((entry) => entry.banks.map((name) => HEIST_DATA.destinations.find((bank) => bank.name === name))
    .filter((bank) => areaAt(DP, bank.x, bank.y) !== entry.area).map((bank) => bank.name));
  assert.deepEqual(elsewhere, ["Zanaris"], "Zanaris is open from everywhere (ours: under Varlamore)");
  // Within a region, live's order (234/3278).
  for (const entry of areas) {
    const order = entry.banks.map((name) => HEIST_DATA.destinations.findIndex((bank) => bank.name === name));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), entry.name);
  }
});

test("Bank Heist (Demonic Pacts): Teleport lists the regions, a region its banks; a pick plays the relic's own cast (rsprox.net 1104) and sends the varp; Last-destination goes back", (t) => {
  const who = cases(BANK_HEIST);
  const player = who.relic;
  const mapAnims = [];
  t.mock.method(core.World, "sendLocalGraphics", (id, at) => mapAnims.push([id, at.getX(), at.getY()]));
  withLeague({ unlocked: [21, 2] }, () => {
    custom["quest:is-complete"] = [(query) => { query.complete = true; }];
    assert.equal(click(player, I.BANKERS_BRIEFCASE, "Teleport").handled, true);
    assert.deepEqual(menuOf(player), {
      title: "Select a region",
      labels: ["<str>Asgarnia</str>", "<str>Kharidian Desert</str>", "<str>Fremennik Province</str>", "<str>Kandarin</str>", "Karamja",
        "<str>Great Kourend</str>", "<str>Morytania</str>", "<str>Tirannwn</str>", "Varlamore", "<str>Wilderness</str>"],
      numbered: 1,
    }, "an area not unlocked struck through");
    pick(player, "Varlamore");
    const varlamore = HEIST_DATA.demonicPacts.areas.find((entry) => entry.name === "Varlamore");
    assert.deepEqual(menuOf(player), { title: "Bank Heist teleports - Varlamore", labels: [...varlamore.banks.map((name) => (name === "Alchemy Guild" ? "<str>Alchemy Guild</str>" : name)), "Back"], numbered: 1 }, "Alchemy Guild struck: 70 Herblore");
    assert.ok(!menuOf(player).labels.includes("Edgeville"));
    pick(player, "Back");
    assert.equal(menuOf(player).title, "Select a region");
    pick(player, "Asgarnia");
    assert.equal(player.sent.messages.at(-1), Common.message("areaLocked"));

    // Worn or carried, the submenu goes straight to a region.
    const karamja = HEIST_DATA.demonicPacts.areas.findIndex((entry) => entry.name === "Karamja");
    click(player, I.BANKERS_BRIEFCASE, "Teleport", { subOp: karamja });
    assert.equal(menuOf(player).title, "Bank Heist teleports - Karamja");
    click(player, I.BANKERS_BRIEFCASE, "Teleport", { subOp: karamja, worn: true });
    assert.equal(menuOf(player).title, "Bank Heist teleports - Karamja");

    click(player, I.BANKERS_BRIEFCASE, "Teleport", { subOp: HEIST_DATA.demonicPacts.areas.indexOf(varlamore) });
    const from = player.getLocation().clone();
    pick(player, "Aldarin");
    const aldarin = HEIST_DATA.destinations.find((bank) => bank.name === "Aldarin");
    assert.equal(player.sent.configs.get(core.CacheDefinitions.getVarpId("league_bank_heist_last_destination")), pack(aldarin), "the tile, as live packs it");
    assert.equal(player.getAnimation()?.getId(), core.CacheDefinitions.getSeqId("bank_heist01"), "the relic's own animation, on the pick's own tick");
    assert.deepEqual(mapAnims, [[core.CacheDefinitions.getSpotanimId("leagues_6_bank_heist"), from.getX(), from.getY()]], "the map_anim on the caster's tile");
    const landed = ticksTo(player, aldarin);
    assert.equal(landed, 4, "the move four ticks after the pick");
    relocate(player, new Location(3200, 3200, 0));
    assert.equal(click(player, I.BANKERS_BRIEFCASE, "Last-destination").handled, true);
    assert.ok(ticksTo(player, aldarin) > 0, "Last-destination goes back");
  });
  for (const other of [who.without, who.main]) assert.equal(click(other, I.BANKERS_BRIEFCASE, "Teleport").handled, false);
});

test("Bank Heist: no bank lands closed in or in the water; Tal Teklan and Chest-wreck take live's recorded tiles (rsprox.net 3340, 3282)", () => {
  core.RegionManager.init();
  const Teleports = require("../plugins/modes/leaguerelics/Teleports.LeagueRelics");
  // The smallest real places are Chest-wreck's islet (10 tiles, with its rowboat) and Darkmeyer's bank (11,
  // behind its door); Tal Teklan's bankers stand in 3.
  const ROOM = 10;
  for (const bank of HEIST_DATA.destinations) {
    core.RegionManager.loadMapFiles(bank.x, bank.y);
    const landed = Teleports.landing(new Location(bank.x, bank.y, bank.z ?? 0));
    assert.ok(!core.RegionManager.blocked(landed, null), `${bank.name}: lands on open floor`);
    assert.ok(bank.name === "Port Sarim" /* a jetty over water */ || !core.RegionManager.isWater(landed), `${bank.name}: ${landed.getX()},${landed.getY()} is in the water`);
    assert.ok(Teleports.reach(landed, ROOM) >= ROOM, `${bank.name}: ${landed.getX()},${landed.getY()} is closed in`);
  }
  for (const [name, x, y] of [["Tal Teklan", 1242, 3121], ["Chest-wreck", 3766, 3899]]) {
    const bank = HEIST_DATA.destinations.find((entry) => entry.name === name);
    assert.deepEqual([bank.x, bank.y, bank.z], [x, y, 0], `${name}: live's tile`);
    const tile = new Location(x, y, 0);
    assert.ok(Teleports.landing(tile).equals(tile), `${name}: lands on its own tile`);
  }
});

test("Bank Heist: Cam Torum's bank is on the city's plane (#7169)", () => {
  assert.equal(HEIST_DATA.destinations.find((bank) => bank.name === "Cam Torum").z, 1);
});

test("Fairy mushroom: live's chat, then the real fairy ring dials (no staff asked) and spirit tree menu; the mushroom's own cast; Tree Gnome Village on unlock", () => {
  const who = cases(NATURES_ACCORD);
  const player = who.relic;
  withLeague({ unlocked: ["misthalin"], areaAt: (x) => (x < 2500 ? "kandarin" : "misthalin") }, () => {
    custom["quest:is-complete"] = [(query) => { query.complete = true; }];
    assert.equal(click(player, I.FAIRY_MUSHROOM, "Teleport").handled, true);
    const chat = prompts.at(-1);
    assert.equal(chat.title, "Fairy mushroom teleports", "234/3275");
    assert.deepEqual(chat.entries.map(([label]) => label), ["Fairy rings.", "Spirit trees.", "Tool Leprechauns."]);

    // Spirit trees: the trees' own menu, as live opens it from the mushroom, then the mushroom's teleport.
    chat.entries[1][1]();
    const trees = menuOf(player);
    assert.equal(trees.title, "Spirit Tree Locations");
    assert.equal(trees.labels.at(-1), "Cancel", "the trees' own menu");
    const ge = emit("spirit-trees:destinations", { player, list: [] }).list.find((tree) => tree.name === "Grand Exchange");
    assert.ok(ge, "the Grand Exchange tree");
    player.getMovementQueue().addStep(3201, 3200, 0);
    assert.ok(player.getMovementQueue().size() > 0);
    // Live credits the Western Provinces spirit tree task for the mushroom's trip (234/3275 ticks 10113-10114).
    const arrived = [];
    const savedArrived = custom["spirit-trees:arrived"];
    custom["spirit-trees:arrived"] = [...(savedArrived ?? []), (event) => arrived.push([event.player === player, event.tree])];
    pick(player, "Grand Exchange");
    assert.equal(player.getMovementQueue().size(), 0, "the mushroom stops the queued walk too");
    assert.equal(player.getMovementQueue().isMovementBlocked(), true);
    assert.equal(player.getAnimation()?.getId(), core.CacheDefinitions.getSeqId("human_fairy_vanish"), "the mushroom's own cast (234/3275)");
    const landed = ticksTo(player, { x: ge.location.getX(), y: ge.location.getY(), z: ge.location.getZ() });
    assert.equal(landed, 3, "at the tree, three ticks after the pick");
    assert.deepEqual(arrived, [[true, "Grand Exchange"]], "reported once, on landing");
    relocate(player, new Location(3200, 3200, 0));
    arrived.length = 0;
    click(player, I.FAIRY_MUSHROOM, "Last-destination");
    assert.deepEqual(arrived, [], "cast, not there yet");
    assert.equal(ticksTo(player, { x: ge.location.getX(), y: ge.location.getY(), z: ge.location.getZ() }), 3);
    assert.deepEqual(arrived, [[true, "Grand Exchange"]], "Last-destination to a tree too");
    arrived.length = 0;

    // Fairy rings: the real dials, with no staff or quest; Confirm keeps the relic's areas.
    relocate(player, new Location(3200, 3200, 0));
    click(player, I.FAIRY_MUSHROOM, "Teleport");
    prompts.at(-1).entries[0][1]();
    assert.equal(player.sent.interfaces.at(-1), 398, "the fairy ring dials (398)");
    const dial = (code) => code.split("").forEach((letter, index) => player.sent.varbits.set([3985, 3986, 3987][index], [["A", "D", "C", "B"], ["I", "L", "K", "J"], ["P", "S", "R", "Q"]][index].indexOf(letter)));
    const rings = emit("fairy-rings:destinations", { list: [] }).list;
    // Canifis (CKS), in the open area; BKP (Castle Wars, west of x 2500), in the locked one: neither has a lock of its own.
    const open = rings.find((ring) => ring.code === "CKS");
    const shut = rings.find((ring) => ring.code === "BKP");
    assert.ok(open.location.getX() >= 2500 && shut.location.getX() < 2500);
    dial(shut.code);
    hooks.onInterfaceActionClick({ player, groupId: 398, childId: 26, handled: false });
    assert.match(player.sent.messages.at(-1), /haven't unlocked/, `${shut.code}: an area not unlocked`);
    click(player, I.FAIRY_MUSHROOM, "Fairy-Ring");
    dial(open.code);
    hooks.onInterfaceActionClick({ player, groupId: 398, childId: 26, handled: false });
    assert.ok(ticksTo(player, { x: open.location.getX(), y: open.location.getY(), z: open.location.getZ() }) > 0, `${open.code} by the dials`);
    assert.equal(player.getAttribute("league:last-destination:fairy-mushroom")?.label, open.code, "its Last-destination");
    for (let tick = 0; tick < 5; tick++) core.TaskManager.process(); // the ring's trip ends a few ticks after its landing
    relocate(player, new Location(3200, 3200, 0));
    click(player, I.FAIRY_MUSHROOM, "Last-destination");
    for (let tick = 0; tick < 5; tick++) core.TaskManager.process();
    assert.ok(player.getLocation().getDistance(open.location) <= 4, "back at the ring, beside it when its tile is solid");
    assert.deepEqual(arrived, [], "a fairy ring is no spirit tree");
    if (savedArrived) custom["spirit-trees:arrived"] = savedArrived; else delete custom["spirit-trees:arrived"];

    // The grant ends with the dials: closed, a late Confirm is a ring's own (a staff asked); so too once the relic is gone.
    const wield = /only works for those who wield fairy magic/;
    const confirmed = (code) => {
      relocate(player, new Location(3200, 3200, 0));
      dial(code);
      hooks.onInterfaceActionClick({ player, groupId: 398, childId: 26, handled: false });
      return ticksTo(player, { x: open.location.getX(), y: open.location.getY(), z: open.location.getZ() }, 8) > 0;
    };
    click(player, I.FAIRY_MUSHROOM, "Fairy-Ring");
    emit("interface:closed", { player, interfaceId: 398 });
    assert.equal(confirmed(open.code), false, "a Confirm after the dials closed does nothing");
    assert.match(player.sent.messages.at(-1), wield);
    click(player, I.FAIRY_MUSHROOM, "Fairy-Ring");
    const picks = player.getAttribute("league:relics");
    player.setAttribute("league:relics", {});
    assert.equal(confirmed(open.code), false, "nor once the relic is no longer held");
    assert.match(player.sent.messages.at(-1), wield);
    player.setAttribute("league:relics", picks);

    // Tool leprechauns: the menu interface (no recording).
    click(player, I.FAIRY_MUSHROOM, "Tool-leprechauns");
    assert.equal(menuOf(player).title, "Tool Leprechaun Locations");
  });

  const quests = [];
  const saved = custom["league:complete-quests"];
  custom["league:complete-quests"] = [(request) => quests.push(request.quests)];
  try {
    emit("league:relic-unlocked", { player, league: DP, relic: "nature-s-accord" });
    emit("league:relic-unlocked", { player, league: DP, relic: "larcenist" });
  } finally {
    custom["league:complete-quests"] = saved;
  }
  assert.deepEqual(quests, [["Tree Gnome Village"]], "Wiki: unlocking it autocompletes Tree Gnome Village");
});

test("Fairy's Flight completes Tree Gnome Village for Reloaded, Raging Echoes and Demonic Pacts, not Trailblazer 2020 (its Kandarin unlock does)", () => {
  const quests = [];
  const saved = custom["league:complete-quests"];
  custom["league:complete-quests"] = [(request) => quests.push(request.quests)];
  try {
    const players = [2, 4, 5].map(type => [type, character(`gnome${type}`, "league", {}, type)]);
    // Initial league login has its own quest grants; this assertion concerns only the relic unlock.
    quests.length = 0;
    for (const [type, player] of players) {
      emit("league:relic-unlocked", { player, league: type, relic: "fairys-flight" });
    }
  } finally {
    custom["league:complete-quests"] = saved;
  }
  assert.deepEqual(quests, [["Tree Gnome Village"], ["Tree Gnome Village"]], "types 4 and 5 only");
});

test("Bank Heist: a guild's levels (current, as its door counts them), the Cooks' Guild bank's diary and Alchemy Guild's Herblore strike it, as live does", () => {
  const player = character("heist-guilds", "league", BANK_HEIST_RAGING_ECHOES, 5);
  const skills = player.getSkillManager();
  const set = (levels) => { for (const [skill, value] of Object.entries(levels)) skills.setCurrentLevel(Skill[skill.toUpperCase()], value, false); };
  const struck = () => {
    click(player, I.BANKERS_BRIEFCASE, "Teleport");
    return new Set(menuOf(player).labels.filter((label) => label.startsWith("<str>")).map((label) => label.replace(/<\/?str>/g, "")));
  };
  const GUILDS = ["Farming Guild", "Fishing Guild", "Mining Guild", "Woodcutting Guild", "Crafting Guild", "Warriors' Guild", "Cook's Guild", "Alchemy Guild"];
  withLeague({}, () => {
    custom["quest:is-complete"] = [(query) => { query.complete = true; }];
    const saved = custom["diary:is-complete"];
    let hardVarrock = false;
    custom["diary:is-complete"] = [(query) => { if (query.diary === "varrock" && query.tier === "hard") query.complete = hardVarrock; }];
    try {
      // One below each line (rsprox 3278: 44 Farming struck, 46 open; 3275: 68 Herblore struck, 70 open).
      set({ farming: 44, fishing: 67, mining: 59, woodcutting: 59, crafting: 39, attack: 65, strength: 64, cooking: 98, herblore: 69 });
      const below = struck();
      for (const guild of GUILDS) assert.ok(below.has(guild), `${guild} struck below its line`);
      pick(player, "Farming Guild");
      assert.equal(player.sent.messages.at(-1), "You don't meet the requirements to teleport there.");
      set({ farming: 45, fishing: 68, mining: 60, woodcutting: 60, crafting: 40, attack: 65, strength: 65, cooking: 99, herblore: 70 });
      const at = struck();
      for (const guild of GUILDS) assert.ok(!at.has(guild), `${guild} open at its line`);
      // Warriors': 99 in either will do; the Cooks' Guild bank: the hard Varrock Diary, not the guild's 32.
      set({ attack: 99, strength: 1, cooking: 85 });
      assert.ok(!struck().has("Warriors' Guild"), "99 Attack");
      assert.ok(struck().has("Cook's Guild"), "85 Cooking without the diary (3278)");
      hardVarrock = true;
      assert.ok(!struck().has("Cook's Guild"), "the hard Varrock Diary");

      // Demonic Pacts' regions strike and refuse them the same way.
      const dp = character("heist-guilds-dp", "league", BANK_HEIST);
      const kourend = HEIST_DATA.demonicPacts.areas.findIndex((entry) => entry.name === "Kourend");
      dp.getSkillManager().setCurrentLevel(Skill.FARMING, 44, false);
      click(dp, I.BANKERS_BRIEFCASE, "Teleport", { subOp: kourend });
      assert.ok(menuOf(dp).labels.includes("<str>Farming Guild</str>"), "struck below its line");
      pick(dp, "Farming Guild");
      assert.equal(dp.sent.messages.at(-1), "You don't meet the requirements to teleport there.");
      dp.getSkillManager().setCurrentLevel(Skill.FARMING, 45, false);
      click(dp, I.BANKERS_BRIEFCASE, "Teleport", { subOp: kourend });
      assert.ok(menuOf(dp).labels.includes("Farming Guild"), "open at it");
    } finally {
      custom["diary:is-complete"] = saved;
    }
  });
});

test("A league's relic items are kept on death in every form; other items, other leagues' relics and mains are not", () => {
  const keeps = (player, id) => {
    const event = { player, item: new core.Item(id, 1) };
    hooks.onShouldKeepItemOnDeath(event);
    return event.keep === true;
  };
  const dp = character("deathkeeper", "league");
  for (const id of [I.FORAGERS_POUCH, core.CacheDefinitions.getObjId("barbarian_knapsack_closed")]) assert.equal(keeps(dp, id), true, `item ${id}`);
  assert.equal(keeps(dp, Unlock.grantedItems(Common.relic(DP, 1, 2))[0]), true, "a relic item read from the cache (Evil eye)");
  assert.equal(keeps(dp, I.SHARK), false);
  assert.equal(keeps(character("deathraging", "league", {}, 5), I.CRYSTAL_OF_ECHOES), true);
  assert.equal(keeps(character("deathreloaded", "league", {}, 4), I.RUNE_POUCH), false, "an ordinary item a relic hands out keeps its own rule");
  assert.equal(keeps(character("deathmain", "main"), I.FORAGERS_POUCH), false);
});


test("item-use fixture preserves native named-pair, noted and handled filters without leaking registrations", () => {
  const start = PluginManager.itemOnItemHooks.length;
  const player = character("itemfixture", "main");
  let calls = 0;
  const [handle] = itemUseHandlers("Knife", "Logs", () => { calls++; }, { noted: false });
  assert.equal(PluginManager.itemOnItemHooks.length, start);
  const event = (a, b) => materializeUsedItems({ player, usedItemId: a, usedWithItemId: b, handled: false });
  const named = event(I.KNIFE, I.LOGS);
  handle(named);
  assert.equal(calls, 1);
  assert.equal(named.handled, true);
  handle(named);
  assert.equal(calls, 1, "a consumed event cannot dispatch twice");
  handle(event(I.LOGS, I.KNIFE));
  assert.equal(calls, 2, "named item pairs work in either order");
  handle(event(I.KNIFE, I.OAK_LOGS));
  assert.equal(calls, 2, "an unrelated pair is rejected");
  const notedLogs = core.ItemDefinition.forId(I.LOGS).getNoteId();
  assert.ok(notedLogs >= 0);
  handle(event(I.KNIFE, notedLogs));
  assert.equal(calls, 2, "the production noted filter is retained");
});

test("Transmute: Low and High Level Alchemy cost nature runes only while the relic is active, as its owner's spellbook shows", () => {
  const who = cases(TRANSMUTE);
  const bypass = (player, spellId, runeId) => {
    const event = { player, spellbook: null, spellId, runeId, bypass: null };
    hooks.onSpellRuneBypass(event);
    return event.bypass;
  };
  for (const spellId of [1162, 1178]) {
    who.relic.getInventory().resetItems();
    assert.equal(bypass(who.relic, spellId, I.FIRE_RUNE), true, `alchemy ${spellId}: no fire runes with the relic`);
    assert.equal(bypass(who.relic, spellId, I.NATURE_RUNE), null, "the nature rune is still paid (without the ledger)");
    for (const player of others(who)) assert.equal(bypass(player, spellId, I.FIRE_RUNE), null, "without the relic it costs fire runes");
  }
  assert.equal(bypass(who.relic, 1158, I.FIRE_RUNE), null, "other spells keep their fire runes");
});

test("Hotfoot: a processed catch with nowhere to go is not lost: a full inventory's open fish barrel takes it raw; what an open Knapsack can't take goes on the floor (review of #6799)", () => {
  const Fishing = require("../plugins/skills/Fishing.plugin");
  Fishing.register(skillApi());
  const Storage = require("../plugins/items/storage/Common.StorageItems");
  const fill = (player) => {
    while (player.getInventory().getFreeSlots() > 0) player.getInventory().adds(I.BRONZE_DAGGER, 1);
  };
  const angler = character("hotfoot-barrel", "league", HOTFOOT);
  angler.getSkillManager().setCurrentLevel(Skill.FISHING, 99, false).setMaxLevels(Skill.FISHING, 99, false);
  angler.getEquipment().set(core.Equipment.FEET_SLOT, new core.Item(I.SEARING_BOOTS, 1));
  const barrel = core.CacheDefinitions.getObjId("fish_barrel_open");
  angler.getInventory().adds(barrel, 1);
  angler.getInventory().adds(I.SMALL_FISHING_NET, 1);
  fill(angler);
  const barrelFamily = Storage.familyOf(new core.Item(barrel, 1));
  const cooking = xp(angler, Skill.COOKING);
  const net = Fishing.TOOLS.NET;
  // The native catch: Fishing's room check passes on the barrel's room for raw shrimps.
  Fishing.landCatch(angler, net, Fishing.hasToolRequirements(angler, net), [Fishing.FISH.SHRIMP]);
  assert.deepEqual(Storage.contents(angler, barrelFamily), [{ id: I.RAW_SHRIMPS, amount: 1 }], "the barrel takes the shrimp raw");
  assert.equal(angler.getInventory().getAmount(I.SHRIMPS), 0);
  assert.equal(xp(angler, Skill.COOKING) - cooking, 0, "nothing cooked, no Cooking XP");
  assert.ok(!angler.sent.messages.includes("You couldn't hold all those items."));

  // The Knapsack answers room for 1 more, then a 2-fish gather: 1 goes in, the other on the floor.
  const both = character("hotfoot-knapsack", "league", { ...HOTFOOT, ...BARBARIAN_GATHERING });
  both.getEquipment().set(core.Equipment.FEET_SLOT, new core.Item(I.SEARING_BOOTS, 1));
  const knapsack = core.CacheDefinitions.getObjId("barbarian_knapsack");
  both.getInventory().adds(knapsack, 1);
  fill(both);
  const knapsackFamily = Storage.familyOf(new core.Item(knapsack, 1));
  Storage.setContents(both, knapsackFamily, [{ id: I.SHRIMPS, amount: 139 }]);
  const registered = [];
  const registers = core.ItemOnGroundManager.registers;
  core.ItemOnGroundManager.registers = (player, item) => registered.push([player, item.getId(), item.getAmount()]);
  try {
    assert.equal(gather(both, I.RAW_SHRIMPS, 2, Skill.FISHING, 10).stored, 2);
  } finally {
    core.ItemOnGroundManager.registers = registers;
  }
  assert.equal(Storage.total(both, knapsackFamily), 140);
  assert.deepEqual(registered, [[both, I.SHRIMPS, 1]], "the shrimp nothing holds goes on the floor");
});

test("Infernal Gathering: a cooked catch with nowhere to go is not lost: a full inventory's open fish barrel takes it raw", () => {
  const Fishing = require("../plugins/skills/Fishing.plugin");
  Fishing.register(skillApi());
  const Storage = require("../plugins/items/storage/Common.StorageItems");
  const RELOADED_LEAGUE = 4;
  const INFERNAL_GATHERING = { 4: 3 };
  const HARPOON = 50005;
  const fill = (player) => {
    while (player.getInventory().getFreeSlots() > 0) player.getInventory().adds(I.BRONZE_DAGGER, 1);
  };
  const angler = character("infernal-barrel", "league", INFERNAL_GATHERING, RELOADED_LEAGUE);
  angler.getSkillManager().setCurrentLevel(Skill.FISHING, 99, false).setMaxLevels(Skill.FISHING, 99, false);
  // Wielded, the Trailblazer harpoon cooks at any spot.
  angler.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(HARPOON, 1));
  const barrel = core.CacheDefinitions.getObjId("fish_barrel_open");
  angler.getInventory().adds(barrel, 1);
  angler.getInventory().adds(I.SMALL_FISHING_NET, 1);
  fill(angler);
  const barrelFamily = Storage.familyOf(new core.Item(barrel, 1));
  const cooking = xp(angler, Skill.COOKING);
  const net = Fishing.TOOLS.NET;
  // The native catch: Fishing's room check passes on the barrel's room for raw shrimps.
  Fishing.landCatch(angler, net, Fishing.hasToolRequirements(angler, net), [Fishing.FISH.SHRIMP]);
  assert.deepEqual(Storage.contents(angler, barrelFamily), [{ id: I.RAW_SHRIMPS, amount: 1 }], "the barrel takes the shrimp raw");
  assert.equal(angler.getInventory().getAmount(I.SHRIMPS), 0);
  assert.equal(xp(angler, Skill.COOKING) - cooking, 0, "nothing cooked, no Cooking XP");
});
