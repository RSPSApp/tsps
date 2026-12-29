// Run after `yarn build`: node --test tests/league-relic-effects-gathering.test.cjs
// The gathering relics (docs/leagues.md): Endless Harvest and Trickster (Trailblazer Reloaded),
// Power Miner, Lumberjack, Animal Wrangler, Corner Cutter and Dodgy Deals (Raging Echoes). Each
// works for a character of its league who chose it, and for nobody else: not a character of that
// league without it, not the other league's character with the same slots, not a main character.
// Two Trailblazer Reloaded relics share an effect with the Raging Echoes relic in the same slot
// (Endless Harvest and Power Miner both bank ore; Trickster and Animal Wrangler share the Hunter
// effects), so those cases leave the other league's character out. The skills' lookups are
// answered as their plugins answer them; the smelting and arrow-shaft ones are the real plugins'.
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
const SkillActions = require("../plugins/skills/SkillActions");
const Tempoross = require("../plugins/minigames/data/tempoross.json");

let core;
const hooks = {};
const custom = {};
const itemActions = new Map();
const realRandom = Math.random;
let I;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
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
    onItemAction: (name, actions) => itemActions.set(name, actions),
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
  // The real Smelting and Fletching answers, over the plugins' own data.
  require("../plugins/skills/smithing/Data.Smithing").load(core);
  require("../plugins/skills/fletching/Shared.Fletching").init({ core, emitCustomEvent() {} });
  custom["smithing:bar-for-ore"] = [require("../plugins/skills/smithing/Smelting.Smithing").answerBarForOre];
  custom["fletching:shafts"] = [require("../plugins/skills/Fletching.plugin").answerShafts];
  // Gems, Cooking and Firemaking answer as their plugins do.
  custom["crafting:cut-gem"] = [(request) => { if (request.uncutId === I.UNCUT_SAPPHIRE) Object.assign(request, { cutId: I.SAPPHIRE, xp: 50 }); }];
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

/** A real player of `profile`, logged in, with the given relic picks (tier index -> slot). */
function character(name, profile, picks = {}, leagueType = 4) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  player.setLocation(new Location(3200, 3200, 0));
  player.setRegistered(true);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.messages = []; player.sendMessage = (text) => { player.messages.push(text); };
  if (profile === "league") {
    player.setAttribute("league:type", leagueType);
    player.setAttribute("league:relics", picks);
  }
  hooks.onPlayerLogin({ player, username: name, isNewAccount: false, profile });
  return player;
}

/** The owner, a same-league character without the relic, the other league's character with the same slots, and a main character; `tool` in every hand. */
function cases(picks, league = 4, tool = null) {
  const who = {
    relic: character("relic", "league", picks, league),
    without: character("without", "league", {}, league),
    other: character("other", "league", picks, league === 4 ? 5 : 4),
    main: character("main", "main"),
  };
  if (tool) for (const player of Object.values(who)) player.getInventory().adds(I[tool], 1);
  return who;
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

function gather(player, itemId, amount, skill, experience = 0, stored = 0, tool = HARPOON_SPOT) {
  return emit("storage:gather", { player, itemId, amount, stored, skill, xp: experience, tool });
}

function npc(id, name, x, y, hitpoints = 10) {
  return { getId: () => id, getDefinition: () => ({ getName: () => name }), getHitpoints: () => hitpoints, getLocation: () => new Location(x, y, 0) };
}

/** The spot tools the harpoon is matched at, and a net spot it is not (Fishing's own TOOLS in the table test below). */
const HARPOON_SPOT = { variants: [{ ids: [50005], level: 1, bonus: 135 }] };
const NET_SPOT = { variants: [{ ids: [303], level: 1 }] };

const ENDLESS_HARVEST = { 0: 1 };
const TRICKSTER = { 0: 3 };
const POWER_MINER = { 0: 1 };
const LUMBERJACK = { 0: 2 };
const ANIMAL_WRANGLER = { 0: 3 };
const CORNER_CUTTER = { 1: 1 };
const DODGY_DEALS = { 1: 3 };

test("the skills' lookups: a bar only for a recipe's main ore, shafts only for an arrow-shaft log", () => {
  const bar = (oreId) => emit("smithing:bar-for-ore", { oreId, barId: null, xp: null }).barId;
  assert.equal(bar(I.IRON_ORE), I.IRON_BAR);
  assert.equal(bar(I.COPPER_ORE), I.BRONZE_BAR);
  assert.equal(bar(I.COAL), null, "coal is a steel bar's second ingredient, not its ore");
  assert.equal(bar(I.TIN_ORE), null);
  const steel = emit("smithing:bar-for-ore", { oreId: I.IRON_ORE, outputId: I.STEEL_BAR, barId: null, xp: null });
  assert.deepEqual([steel.barId, steel.xp], [I.STEEL_BAR, 17.5], "a caller can choose a matching recipe's output and XP");
  assert.equal(emit("smithing:bar-for-ore", { oreId: I.COAL, outputId: I.STEEL_BAR, barId: null }).barId, null, "an output selector cannot turn a secondary ingredient into a bar");
  const conversions = require("../plugins/modes/data/league-relics.json").effects.powerMiner.smeltBars;
  for (const [ore, output] of Object.entries(conversions)) {
    assert.ok(Number.isInteger(I[ore]) && Number.isInteger(I[output]), `${ore} and ${output} resolve in the cache`);
    const result = emit("smithing:bar-for-ore", { oreId: I[ore], outputId: I[output], barId: null, xp: null });
    assert.equal(result.barId, I[output], `${ore}'s configured output has a matching recipe`);
    assert.ok(result.xp > 0);
  }
  const shafts = (logId) => emit("fletching:shafts", { logId, itemId: null, amount: 0, xp: null });
  assert.deepEqual([shafts(I.LOGS).itemId, shafts(I.LOGS).amount], [I.ARROW_SHAFT, 15]);
  assert.equal(shafts(I.TEAK_LOGS).itemId, null, "a teak log makes a stock, not shafts");
});

test("Trailblazer 2020's Endless Harvest doubles and banks fishing, woodcutting and mining too", () => {
  const who = cases(ENDLESS_HARVEST, 2);
  assert.equal(gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35).stored, 1, "the inventory gets nothing");
  assert.equal(banked(who.relic, I.IRON_ORE), 2);
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1);
  assert.equal(gather(who.relic, I.RAW_SHRIMPS, 1, Skill.FISHING, 10).stored, 1);
  assert.deepEqual([banked(who.relic, I.LOGS), banked(who.relic, I.RAW_SHRIMPS)], [2, 2]);
  assert.equal(gather(who.without, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, "no relic, no doubling");
});

test("Endless Harvest: twice the ore, log or fish, banked, with the second resource's XP", () => {
  const who = cases(ENDLESS_HARVEST);
  const before = xp(who.relic, Skill.MINING);
  const request = gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.equal(request.stored, 1, "the inventory gets nothing");
  assert.equal(banked(who.relic, I.IRON_ORE), 2, "two ores in the bank");
  assert.ok(xp(who.relic, Skill.MINING) > before, "the extra ore pays its XP");
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1);
  assert.equal(gather(who.relic, I.RAW_SHRIMPS, 1, Skill.FISHING, 10).stored, 1);
  assert.deepEqual([banked(who.relic, I.LOGS), banked(who.relic, I.RAW_SHRIMPS)], [2, 2]);
  const bagged = gather(who.relic, I.COAL, 2, Skill.MINING, 50, 1);
  assert.deepEqual([bagged.stored, banked(who.relic, I.COAL)], [2, 3], "a coal bag kept one; the other and the two extra are banked");
  assert.equal(gather(who.relic, I.IRON_ORE, 1, undefined, 0).stored, 0, "a stall's take is not a harvest");
  assert.equal(emit("storage:room", { player: who.relic, itemId: I.IRON_ORE, skill: Skill.MINING, room: false }).room, true, "the bank's room counts");
  // Not for another skill's catch: Hunter's catchExchange then still asks the inventory.
  assert.equal(emit("storage:room", { player: who.relic, itemId: I.RAW_PYRE_FOX, skill: Skill.HUNTER, room: false }).room, false);
  for (const player of others(who)) {
    assert.equal(gather(player, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, `${player.getUsername()} keeps the log`);
    assert.equal(banked(player, I.LOGS), 0);
  }
  for (const player of [who.without, who.main]) {
    assert.equal(gather(player, I.IRON_ORE, 1, Skill.MINING, 35).stored, 0, `${player.getUsername()} keeps the ore`);
    assert.equal(emit("storage:room", { player, itemId: I.IRON_ORE, skill: Skill.MINING, room: false }).room, false);
  }
});

/** Every slot of every bank tab taken by something else. */
function fillBank(player) {
  for (let tab = 0; tab < core.Bank.TOTAL_BANK_TABS; tab++) {
    if (tab === core.Bank.BANK_SEARCH_TAB_INDEX) continue;
    const slots = player.getBank(tab).getItems();
    for (let slot = 0; slot < slots.length; slot++) slots[slot] = new core.Item(I.TINDERBOX, 1);
  }
}

test("a bank stack near the item limit, or a full bank, takes nothing it can't hold all of: the resource stays with the gatherer", () => {
  const MAX = 2147483647;
  const room = (player, itemId, skill) => emit("storage:room", { player, itemId, skill, room: false }).room;
  // Two ores a rock: room for one is not enough.
  const near = cases(ENDLESS_HARVEST).relic;
  const bank = near.getBank(0);
  bank.add(new core.Item(I.IRON_ORE, MAX - 1), false);
  assert.equal(room(near, I.IRON_ORE, Skill.MINING), false, "a full inventory stops the mining");
  const request = gather(near, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.deepEqual([request.stored, bank.getAmount(I.IRON_ORE), near.getInventory().getAmount(I.IRON_ORE)], [0, MAX - 1, 1],
    "Mining hands over its own ore, and the second one is in the inventory");
  bank.deleteNumber(I.IRON_ORE, 1);
  assert.equal(room(near, I.IRON_ORE, Skill.MINING), true);
  assert.equal(gather(near, I.IRON_ORE, 1, Skill.MINING, 35).stored, 1);
  assert.equal(bank.getAmount(I.IRON_ORE), MAX, "both fit to the limit exactly");

  const full = cases(ENDLESS_HARVEST).relic;
  fillBank(full);
  assert.equal(room(full, I.IRON_ORE, Skill.MINING), false);
  assert.equal(gather(full, I.IRON_ORE, 1, Skill.MINING, 35).stored, 0);
  assert.equal(full.getInventory().getAmount(I.IRON_ORE), 1);

  // The Echo axe's fifteen shafts have no room: the log is banked as it is, without the Fletching XP.
  const axe = cases(LUMBERJACK, 5, "ECHO_AXE").relic;
  itemActions.get("Echo axe").Toggle({ player: axe });
  axe.getBank(0).add(new core.Item(I.ARROW_SHAFT, MAX - 14), false);
  const fletching = xp(axe, Skill.FLETCHING);
  assert.equal(gather(axe, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1);
  assert.deepEqual([banked(axe, I.ARROW_SHAFT), banked(axe, I.LOGS), xp(axe, Skill.FLETCHING)], [MAX - 14, 1, fletching]);
  axe.getBank(0).add(new core.Item(I.LOGS, MAX - 1), false);
  assert.equal(room(axe, I.LOGS, Skill.WOODCUTTING), false, "neither the shafts nor the log fit");
  assert.equal(gather(axe, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, "the log is the chopper's to carry");
});

test("Trickster: sure thieving, agility, hunter and firemaking, tripled pouches, doubled noted loot, a repeat, nine logs", () => {
  const who = cases(TRICKSTER);
  const target = { name: "Man", low: 50, high: 240, xp: 8 };
  const picked = emit("thieving:pickpocket-target", { player: who.relic, target, unconscious: false, alwaysSucceeds: false, pouchLimit: 28 });
  assert.deepEqual([picked.alwaysSucceeds, picked.pouchLimit, picked.target], [true, 84, target]);
  const notedLogs = core.ItemDefinition.forId(I.LOGS).getNoteId();
  const unnotable = I.ECHO_HARPOON;
  assert.equal(core.ItemDefinition.forId(unnotable).getNoteId(), -1, "the stand-in neither notes nor stacks");
  const loot = emit("thieving:loot", { player: who.relic, npc: null, target: "Man", loot: [
    { id: I.LOGS, amount: 3 }, { id: I.COINS, amount: 40 }, { id: I.CLUE_SCROLL_EASY_, amount: 1, clue: true }, { id: unnotable, amount: 1 },
  ] });
  assert.deepEqual(loot.loot, [
    { id: notedLogs, amount: 6 }, { id: I.COINS, amount: 40 }, { id: I.COINS, amount: 40 }, { id: I.CLUE_SCROLL_EASY_, amount: 1, clue: true }, { id: unnotable, amount: 1 },
  ], "doubled and noted; coins a second pouch; a clue and an unnotable item once");
  assert.equal(emit("thieving:done", { player: who.relic, kind: "pickpocket", npc: null, succeeded: true, again: false }).again, true);
  assert.equal(emit("thieving:done", { player: who.relic, kind: "stall", object: null, succeeded: true, again: false }).again, false, "stalls are not repeated");
  assert.equal(emit("thieving:roll", { player: who.relic, success: false }).success, true);
  for (const player of others(who)) assert.equal(emit("thieving:roll", { player, success: false }).success, false);
  assert.equal(emit("agility:roll", { player: who.relic, objectId: 1, success: false }).success, true);
  assert.equal(emit("hunter:catch-chance", { player: who.relic, npcId: 1, chance: 0.3 }).chance, 1);
  const box = emit("hunter:rewards", { player: who.relic, kind: "box", npcId: 1, rewards: [[I.CHINCHOMPA, 1]], xp: 198.5 });
  assert.deepEqual([box.rewards, box.xp], [[[I.CHINCHOMPA, 2]], 397]);
  const bird = emit("hunter:rewards", { player: who.relic, kind: "bird", npcId: 2, rewards: [[I.RAW_BIRD_MEAT, 1]], xp: 34 });
  assert.deepEqual([bird.rewards, bird.xp], [[[I.RAW_BIRD_MEAT, 1]], 34], "only box traps");
  assert.equal(emit("hunter:lure-interval", { player: who.relic, kind: "box", ticks: 5 }).ticks, 2);
  assert.equal(emit("hunter:jar-kept", { player: who.relic, kept: false }).kept, true);
  assert.equal(emit("firemaking:light-roll", { player: who.relic, success: false }).success, true);
  assert.equal(emit("firemaking:logs-per-action", { player: who.relic, logId: I.LOGS, amount: 1 }).amount, 9);
  for (const player of others(who)) {
    const usual = emit("thieving:pickpocket-target", { player, target, unconscious: false, alwaysSucceeds: false, pouchLimit: 28 });
    assert.deepEqual([usual.alwaysSucceeds, usual.pouchLimit], [false, 28], `${player.getUsername()} as usual`);
    assert.deepEqual(emit("thieving:loot", { player, npc: null, target: "Man", loot: [{ id: I.LOGS, amount: 3 }] }).loot, [{ id: I.LOGS, amount: 3 }]);
    assert.equal(emit("thieving:done", { player, kind: "pickpocket", npc: null, succeeded: true, again: false }).again, false);
    assert.equal(emit("agility:roll", { player, objectId: 1, success: false }).success, false);
    assert.equal(emit("firemaking:light-roll", { player, success: false }).success, false);
    assert.equal(emit("firemaking:logs-per-action", { player, logId: I.LOGS, amount: 1 }).amount, 1);
  }
  for (const player of [who.without, who.main]) {
    assert.equal(emit("hunter:catch-chance", { player, npcId: 1, chance: 0.3 }).chance, 0.3);
    assert.equal(emit("hunter:jar-kept", { player, kept: false }).kept, false);
    assert.equal(emit("hunter:lure-interval", { player, kind: "box", ticks: 5 }).ticks, 5);
  }
});

test("Power Miner: with the pickaxe, a second chance, four ores a rock, ore banked as bars and gems as cut gems, a toggle", () => {
  const who = cases(POWER_MINER, 5, "ECHO_PICKAXE");
  const rolls = [];
  Math.random = () => rolls.shift() ?? 0.5;
  const attempt = (player, roll) => {
    rolls.length = 0;
    rolls.push(roll);
    return emit("mining:attempt", { player, object: {}, oreId: I.IRON_ORE, success: false }).success;
  };
  assert.equal(attempt(who.relic, 0.2), true, "a 20 passes the 50%");
  assert.equal(attempt(who.relic, 0.7), false);
  for (const player of others(who)) assert.equal(attempt(player, 0.2), false, `${player.getUsername()} misses`);

  const rock = {};
  const deplete = (player, object = rock) => emit("mining:deplete-rock", { player, object, rock: "Iron rocks", handled: false }).handled;
  assert.deepEqual([deplete(who.relic), deplete(who.relic), deplete(who.relic), deplete(who.relic)], [true, true, true, false], "the fourth ore takes the rock");
  assert.equal(deplete(who.relic), true, "and the count starts again");
  for (const player of others(who)) assert.equal(deplete(player, {}), false);
  // Another miner depletes a rock the relic has taken three from: the respawned rock starts afresh.
  const shared = {};
  deplete(who.relic, shared);
  deplete(who.relic, shared);
  deplete(who.relic, shared);
  assert.equal(deplete(who.without, shared), false, "the other miner's ore takes it");
  assert.deepEqual([deplete(who.relic, shared), deplete(who.relic, shared), deplete(who.relic, shared), deplete(who.relic, shared)], [true, true, true, false],
    "four ores again from the respawned rock, not one");

  // Room (storage:room), for Mining only: a full bank with a steel bar stack mines on (smelt mode).
  const room = (player, itemId, skill) => emit("storage:room", { player, itemId, skill, room: false }).room;
  assert.equal(room(who.relic, I.LOGS, Skill.WOODCUTTING), false, "not another skill's resource");
  const full = cases(POWER_MINER, 5, "ECHO_PICKAXE").relic;
  const tab = full.getBank(core.Bank.getTabForItem(full, I.STEEL_BAR));
  tab.add(new core.Item(I.STEEL_BAR, 1), false);
  for (let id = 2000; tab.getFreeSlots() > 0 && id < 30000; id++) {
    const definition = core.ItemDefinition.forId(id);
    if (definition?.getName?.() && !definition.isNoted?.() && id !== I.IRON_ORE && id !== I.STEEL_BAR) tab.add(new core.Item(id, 1), false);
  }
  assert.equal(tab.getFreeSlots(), 0, "the bank tab is full");
  assert.equal(tab.contains(I.IRON_ORE), false);
  assert.equal(room(full, I.IRON_ORE, Skill.MINING), true, "the ore becomes a bar in the stack the bank already has");
  assert.equal(gather(full, I.IRON_ORE, 1, Skill.MINING, 35).stored, 1, "and is delivered there");
  assert.equal(banked(full, I.STEEL_BAR), 2);

  const smithing = xp(who.relic, Skill.SMITHING);
  assert.equal(gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35).stored, 1);
  assert.deepEqual([banked(who.relic, I.STEEL_BAR), banked(who.relic, I.IRON_BAR), banked(who.relic, I.IRON_ORE)], [1, 0, 0], "iron smelts to steel on the way");
  assert.ok(xp(who.relic, Skill.SMITHING) > smithing);
  const crafting = xp(who.relic, Skill.CRAFTING);
  assert.equal(gather(who.relic, I.UNCUT_SAPPHIRE, 1, Skill.MINING, 0).stored, 1);
  assert.equal(banked(who.relic, I.SAPPHIRE), 1, "cut on the way");
  assert.ok(xp(who.relic, Skill.CRAFTING) > crafting);
  assert.equal(gather(who.relic, I.COAL, 1, Skill.MINING, 50).stored, 1);
  assert.deepEqual([banked(who.relic, I.COAL), banked(who.relic, I.STEEL_BAR)], [1, 1], "coal is banked as coal");
  // Two ores, one already taken by another store: only the banked one is smelted, and only it pays Smithing XP.
  const before = xp(who.relic, Skill.SMITHING);
  gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35);
  const one = xp(who.relic, Skill.SMITHING) - before;
  const split = xp(who.relic, Skill.SMITHING);
  assert.equal(gather(who.relic, I.IRON_ORE, 2, Skill.MINING, 35, 1).stored, 2);
  // Steel's 17.5 rounds to 18 or 17 in the stored total; two bars' would be about 35.
  assert.ok(Math.abs(xp(who.relic, Skill.SMITHING) - split - one) <= 1, "one bar's XP for one bar");
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, "not another skill's take");

  const toggle = itemActions.get("Echo pickaxe").Toggle;
  // A two-state switch, as live's (varbit 18103): the first press from the default is the recorded off line.
  toggle({ player: who.relic });
  assert.equal(who.relic.getAttribute("league:power-miner-mode"), "off");
  assert.equal(who.relic.messages.at(-1), "Your Echo pickaxe will no longer smelt ores into bars and cut gems automatically when mined.", "rsprox 3275 tick 2452");
  gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.equal(banked(who.relic, I.IRON_ORE), 1, "off: the ore stays ore");
  toggle({ player: who.relic });
  assert.equal(who.relic.getAttribute("league:power-miner-mode"), "smelt and cut");
  assert.equal(who.relic.messages.at(-1), "Your Echo pickaxe will smelt ores into bars and cut gems automatically when mined.", "rsprox 3275 tick 2456");

  who.relic.getInventory().deleteNumber(I.ECHO_PICKAXE, 1);
  assert.equal(attempt(who.relic, 0.2), false, "the pickaxe's effects need the pickaxe");
  assert.equal(gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35).stored, 0);
  for (const player of [who.without, who.main]) {
    assert.equal(gather(player, I.IRON_ORE, 1, Skill.MINING, 35).stored, 0);
    assert.equal(banked(player, I.IRON_BAR), 0);
    assert.equal(banked(player, I.STEEL_BAR), 0);
  }
  gather(who.other, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.equal(banked(who.other, I.IRON_BAR), 0, "the other league's slot banks ore, not bars");
  assert.equal(banked(who.other, I.STEEL_BAR), 0);
});

// Listener-level guard: the producer is exercised separately by the native test.
test("Power Miner: only a smelted bar is made, not the ore a cut or an off pickaxe banks", () => {
  const who = cases(POWER_MINER, 5, "ECHO_PICKAXE");
  const made = [];
  custom["items:made"] = [({ itemId, amount }) => made.push([itemId, amount])];
  gather(who.relic, I.TIN_ORE, 2, Skill.MINING, 17);
  assert.deepEqual(made, [], "tin has no bar here, so the ore stays ore");
  itemActions.get("Echo pickaxe").Toggle({ player: who.relic });
  gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.deepEqual(made, [], "the toggle off banks the ore");
});

test("Power Miner does not spend its count on synthetic glove-held events", () => {
  const who = cases(POWER_MINER, 5, "ECHO_PICKAXE");
  for (let saves = 0; saves <= 3; saves++) {
    const object = {};
    const deplete = (player, gloveSaveAdditive = false) => emit("mining:deplete-rock", {
      player, object, rock: "Iron rocks", handled: gloveSaveAdditive, gloveSaveAdditive,
    }).handled;
    for (let i = 0; i < saves; i++) assert.equal(deplete(who.relic, true), true);
    assert.deepEqual([deplete(who.relic), deplete(who.relic), deplete(who.relic), deplete(who.relic)],
      [true, true, true, false], "four separate relic attempts after glove-held events");
    assert.equal(deplete(who.relic), true, "count resets after depletion");
  }
  // A separately handled event without the ordinary-rock additive marker retains
  // the existing count policy (including finite-yield rocks); no retail claim.
  const legacy = {};
  for (let i = 0; i < 3; i++) {
    assert.equal(emit("mining:deplete-rock", {player: who.relic, object: legacy,
      rock: "Amethyst crystals", handled: true, gloveSaveAdditive: false}).handled, true);
  }
  assert.equal(emit("mining:deplete-rock", {player: who.relic, object: legacy,
    rock: "Amethyst crystals", handled: false, gloveSaveAdditive: false}).handled, false);
  const shared = {};
  const deplete = (player, gloveSaveAdditive = false) => emit("mining:deplete-rock", {
    player, object: shared, rock: "Iron rocks", handled: gloveSaveAdditive, gloveSaveAdditive,
  }).handled;
  assert.equal(deplete(who.relic), true);
  assert.equal(deplete(who.relic), true);
  assert.equal(deplete(who.without, true), true, "another miner keeps the same rock with a glove");
  assert.equal(deplete(who.relic), true, "the relic count survived the other miner's save");
  assert.equal(deplete(who.relic), false);
});

test("Power Miner: carried or wielded Echo pickaxes smelt steel at Smithing 1 without coal and award steel XP", () => {
  for (const wielded of [false, true]) {
    const player = cases(POWER_MINER, 5, "ECHO_PICKAXE").relic;
    if (wielded) {
      player.getInventory().deleteNumber(I.ECHO_PICKAXE, 1);
      player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(I.ECHO_PICKAXE, 1));
    }
    const skills = player.getSkillManager();
    assert.equal(skills.getMaxLevel(Skill.SMITHING), 1);
    const awards = [];
    const addExperiences = skills.addExperiences.bind(skills);
    skills.addExperiences = (skill, experience) => {
      awards.push([skill, experience]);
      return addExperiences(skill, experience);
    };
    assert.equal(player.getInventory().getAmount(I.COAL), 0);
    assert.equal(banked(player, I.COAL), 0);
    const made = [];
    custom["items:made"] = [({ player: maker, itemId, amount }) => made.push([maker, itemId, amount])];
    assert.equal(gather(player, I.IRON_ORE, 3, Skill.MINING, 35).stored, 3);
    assert.deepEqual(made, [[player, I.STEEL_BAR, 3]], "the bars are made for the Smelt tasks (ours: no recording of the pickaxe)");
    assert.deepEqual([banked(player, I.STEEL_BAR), banked(player, I.IRON_BAR), banked(player, I.IRON_ORE)], [3, 0, 0]);
    assert.deepEqual(awards, [[Skill.SMITHING, 3 * 17.5]], "XP comes from the steel recipe before league multipliers");
    assert.equal(player.getInventory().getAmount(I.COAL), 0);
    assert.equal(banked(player, I.COAL), 0);
  }
});

test("Lumberjack: at the Wintertodt, a fletching Echo axe makes kindling of each root it chops", () => {
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const Shared = require("../plugins/minigames/wintertodt/Shared.Wintertodt");
  const Round = require("../plugins/minigames/wintertodt/Round.Wintertodt");
  const Supplies = require("../plugins/minigames/wintertodt/Supplies.Wintertodt");
  Shared.bind({ core, emitCustomEvent: emit });
  Round._round.active = true;
  Math.random = () => 0; // every try succeeds
  const { BRUMA_ROOT, BRUMA_KINDLING } = Shared.ITEM;
  const toggle = itemActions.get("Echo axe").Toggle;
  /** Chops for `ticks`; what it gave, as [roots, kindling, Woodcutting XP, Fletching XP]. */
  const chop = (player, ticks = 3) => {
    const now = () => [player.getInventory().getAmount(BRUMA_ROOT), player.getInventory().getAmount(BRUMA_KINDLING), xp(player, Skill.WOODCUTTING), xp(player, Skill.FLETCHING)];
    const manager = player.getSkillManager();
    for (const skill of [Skill.WOODCUTTING, Skill.FLETCHING]) { manager.setMaxLevel(skill, 50, false); manager.setCurrentLevel(skill, 50, false); }
    const before = now();
    Supplies.chop({ player });
    for (let i = 0; i < ticks; i++) TaskManager.process();
    Shared.stopAction(player);
    return now().map((value, i) => value - before[i]);
  };
  try {
    const who = cases(LUMBERJACK, 5, "ECHO_AXE");
    for (const player of Object.values(who)) {
      // A bronze axe too, for the check without the Echo axe below.
      player.getInventory().adds(I.BRONZE_AXE, 1);
      const [roots, kindling, woodcutting, fletching] = chop(player);
      assert.deepEqual([roots, kindling, fletching], [1, 0, 0], `${player.getUsername()}: the default (burn) leaves the root`);
      assert.ok(woodcutting > 0);
      player.setAttribute("league:lumberjack-mode", "fletch");
    }
    const lines = [];
    const sender = new Proxy({}, { get: (_, key) => (...args) => { if (key === "sendTypedMessage") lines.push(args[1]); return sender; } });
    who.relic.getPacketSender = () => sender;
    const [roots, kindling, woodcutting, fletching] = chop(who.relic);
    assert.deepEqual([roots, kindling], [0, 1], "kindling in the root's place, with no knife held");
    assert.ok(woodcutting > 0);
    assert.equal(fletching, 2 * woodcutting, "0.3x the Woodcutting level and 0.6x the Fletching one, both level 50");
    assert.deepEqual(lines.slice(-2), ["You get a bruma root.", "You carefully fletch the root into a bundle of kindling."]);
    for (const player of others(who)) assert.deepEqual(chop(player).slice(0, 2), [1, 0], `${player.getUsername()} gets the root`);

    // The last free slot is filled by the kindling, and the chopping stops there.
    who.relic.getInventory().adds(I.PLANK, who.relic.getInventory().getFreeSlots() - 1);
    assert.deepEqual(chop(who.relic, 9).slice(0, 2), [0, 1]);
    assert.equal(who.relic.messages.at(-1), "Your inventory is too full to hold any more roots.");
    who.relic.getInventory().deleteNumber(I.PLANK, 20);

    toggle({ player: who.relic });
    assert.deepEqual(chop(who.relic).slice(0, 2), [1, 0], "off: the root");
    who.relic.setAttribute("league:lumberjack-mode", "fletch");
    who.relic.getInventory().deleteNumber(I.ECHO_AXE, 1);
    assert.deepEqual(chop(who.relic).slice(0, 2), [1, 0], "another axe chops the root");
  } finally {
    Round._round.active = false;
  }
});

test("Lumberjack: with the axe, a second chance, logs burnt, fletched or banked by its toggle; fires that always light", () => {
  const who = cases(LUMBERJACK, 5, "ECHO_AXE");
  // Room (storage:room) for Woodcutting only: a Lumberjack carrying a pickaxe too can't mine into a full inventory.
  const room = (player, itemId, skill) => emit("storage:room", { player, itemId, skill, room: false }).room;
  assert.equal(room(who.relic, I.IRON_ORE, Skill.MINING), false, "Mining's ore is not the axe's to store");
  assert.equal(room(who.relic, I.LOGS, Skill.WOODCUTTING), true);
  const rolls = [];
  Math.random = () => rolls.shift() ?? 0.5;
  const attempt = (player) => {
    rolls.length = 0;
    rolls.push(0.2);
    return emit("woodcutting:attempt", { player, object: {}, logId: I.LOGS, success: false }).success;
  };
  assert.equal(attempt(who.relic), true);
  for (const player of others(who)) assert.equal(attempt(player), false, `${player.getUsername()} misses`);

  const lit = [];
  custom["league:log-burnt"] = (custom["league:log-burnt"] ?? []).concat((event) => lit.push([event.player, event.itemId, event.amount, event.tasks]));
  const firemaking = xp(who.relic, Skill.FIREMAKING);
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1, "burnt: no log anywhere");
  assert.equal(banked(who.relic, I.LOGS), 0);
  assert.ok(xp(who.relic, Skill.FIREMAKING) > firemaking, "the Firemaking XP");
  assert.deepEqual(lit.splice(0), [[who.relic, I.LOGS, 1, true]], "a lit log for the Burn tasks (rsprox 234/3275 tick 5802)");
  const toggle = itemActions.get("Echo axe").Toggle;
  toggle({ player: who.relic });
  assert.equal(who.relic.messages.at(-1), "Your Echo axe will now fletch logs into arrowshafts when woodcutting.", "Wiki Transcript:Echo axe");
  const fletching = xp(who.relic, Skill.FLETCHING);
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1);
  assert.equal(banked(who.relic, I.ARROW_SHAFT), 15, "fletched into shafts for the bank");
  assert.ok(xp(who.relic, Skill.FLETCHING) > fletching);
  assert.equal(gather(who.relic, I.TEAK_LOGS, 1, Skill.WOODCUTTING, 85).stored, 1);
  assert.equal(banked(who.relic, I.TEAK_LOGS), 1, "no shafts from teak: the log is banked");
  assert.equal(lit.length, 0, "fletched or banked logs are not lit");
  toggle({ player: who.relic });
  assert.equal(who.relic.messages.at(-1), "Your Echo axe will no longer burn or fletch logs when woodcutting.", "rsprox 3275 tick 29719");
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1);
  assert.equal(banked(who.relic, I.LOGS), 1, "off: the log itself is banked");
  assert.equal(gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35).stored, 0, "not another skill's take");
  assert.equal(emit("firemaking:light-roll", { player: who.relic, success: false }).success, true);
  who.relic.getInventory().deleteNumber(I.ECHO_AXE, 1);
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, "the axe's effects need the axe");
  assert.equal(emit("firemaking:light-roll", { player: who.relic, success: false }).success, true, "the sure fires do not");
  for (const player of others(who)) {
    assert.equal(gather(player, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, `${player.getUsername()} keeps the log`);
    assert.equal(emit("firemaking:light-roll", { player, success: false }).success, false);
  }
});

test("Animal Wrangler: with the harpoon, any tool, a tick faster, a second chance, fish banked and half cooked; never burning", () => {
  const who = cases(ANIMAL_WRANGLER, 5);
  const rolls = [];
  Math.random = () => rolls.shift() ?? 0.5;
  assert.equal(emit("fishing:tool", { player: who.relic, variants: [], variant: null }).variant, null, "no harpoon in hand, no tool");
  for (const player of Object.values(who)) player.getInventory().adds(I.ECHO_HARPOON, 1);
  const attempt = (player) => {
    rolls.length = 0;
    rolls.push(0.2);
    return emit("fishing:attempt", { player, success: false }).success;
  };
  assert.equal(attempt(who.relic), true);
  assert.equal(emit("fishing:interval", { player: who.relic, ticks: 5 }).ticks, 4);
  const temporossTicks = (player) => SkillActions.actionInterval(
    { emitCustomEvent: emit }, player, Skill.FISHING, "tempoross", Tempoross.ticks.pool,
  );
  assert.equal(Tempoross.ticks.pool, 4, "the normal-world spirit pool interval");
  assert.equal(temporossTicks(who.relic), 3, "Animal Wrangler takes one tick off the pool interval");
  assert.equal(temporossTicks(who.without), 4, "a same-league player without Animal Wrangler keeps the base interval");
  assert.equal(temporossTicks(who.other), 4, "the other league's character keeps the base interval");
  assert.equal(temporossTicks(who.main), 4, "a main-world character keeps the base interval");
  assert.deepEqual(emit("fishing:tool", { player: who.relic, variants: [], variant: null }).variant, { ids: [I.ECHO_HARPOON], level: 1, bonus: 135 });
  for (const player of others(who)) {
    assert.equal(attempt(player), false, `${player.getUsername()} misses`);
    assert.equal(emit("fishing:interval", { player, ticks: 5 }).ticks, 5);
    assert.equal(emit("fishing:tool", { player, variants: [], variant: null }).variant, null);
  }

  const cooking = xp(who.relic, Skill.COOKING);
  const made = [];
  custom["items:made"] = [({ player, itemId, amount }) => made.push([player, itemId, amount])];
  rolls.length = 0;
  rolls.push(0.2);
  assert.equal(gather(who.relic, I.RAW_SHRIMPS, 1, Skill.FISHING, 10).stored, 1);
  assert.deepEqual([banked(who.relic, I.SHRIMPS), banked(who.relic, I.RAW_SHRIMPS)], [1, 0], "a 20 cooks it");
  assert.deepEqual(made.splice(0), [[who.relic, I.SHRIMPS, 1]], "the cooked catch counts as made, for tasks and tiles");
  assert.ok(xp(who.relic, Skill.COOKING) > cooking);
  rolls.push(0.7);
  gather(who.relic, I.RAW_SHRIMPS, 1, Skill.FISHING, 10);
  assert.deepEqual([banked(who.relic, I.SHRIMPS), banked(who.relic, I.RAW_SHRIMPS)], [1, 1], "a 70 leaves it raw");
  assert.deepEqual(made, [], "a raw one does not");
  assert.equal(gather(who.relic, I.RAW_KARAMBWANJI, 5, Skill.FISHING, 5).stored, 0, "karambwanji stay with the player");
  rolls.push(0.2);
  gather(who.relic, I.BIG_SHARK, 1, Skill.FISHING, 110);
  assert.equal(banked(who.relic, I.BIG_SHARK), 1, "a trophy fish is never cooked");
  itemActions.get("Echo harpoon").Toggle({ player: who.relic });
  assert.equal(who.relic.messages.at(-1), "Your Echo harpoon will no longer cook fish automatically.", "rsprox 543 tick 394");
  rolls.push(0.2);
  gather(who.relic, I.RAW_SHRIMPS, 1, Skill.FISHING, 10);
  assert.equal(banked(who.relic, I.RAW_SHRIMPS), 2, "off: raw");
  assert.equal(emit("cooking:burn", { player: who.relic, rawId: I.RAW_SHRIMPS, itemId: I.SHRIMPS, burn: true }).burn, false);
  assert.equal(emit("hunter:catch-chance", { player: who.relic, npcId: 1, chance: 0.3 }).chance, 1);
  assert.equal(emit("hunter:jar-kept", { player: who.relic, kept: false }).kept, true);
  assert.deepEqual(emit("hunter:rewards", { player: who.relic, kind: "box", npcId: 1, rewards: [[I.CHINCHOMPA, 1]], xp: 198.5 }).rewards, [[I.CHINCHOMPA, 2]]);
  assert.equal(emit("hunter:rewards", { player: who.relic, kind: "box", npcId: 1, rewards: [[I.CHINCHOMPA, 1]], xp: 198.5, catches: 1 }).catches, 2, "the catch counts twice toward tasks (rsprox 120)");
  who.relic.getInventory().deleteNumber(I.ECHO_HARPOON, 1);
  assert.equal(temporossTicks(who.relic), 4, "the interval reduction requires the Echo harpoon");
  assert.equal(attempt(who.relic), false, "the harpoon's fishing effects need the harpoon");
  assert.equal(emit("cooking:burn", { player: who.relic, rawId: I.RAW_SHRIMPS, itemId: I.SHRIMPS, burn: true }).burn, false, "the others do not");
  for (const player of others(who)) {
    assert.equal(gather(player, I.RAW_SHRIMPS, 1, Skill.FISHING, 10).stored, 0, `${player.getUsername()} keeps the fish`);
    assert.equal(emit("cooking:burn", { player, rawId: I.RAW_SHRIMPS, itemId: I.SHRIMPS, burn: true }).burn, true);
  }
  for (const player of [who.without, who.main]) assert.equal(emit("hunter:catch-chance", { player, npcId: 1, chance: 0.3 }).chance, 0.3);
});

test("Corner Cutter: sure agility, two laps and 25% more a lap, 10,000 coins with a mark", () => {
  const who = cases(CORNER_CUTTER, 5);
  assert.equal(emit("agility:roll", { player: who.relic, objectId: 1, success: false }).success, true);
  const lap = emit("agility:lap-reward", { player: who.relic, course: "gnome", count: 1, xp: 39.5 });
  assert.deepEqual([lap.count, lap.xp], [2, 49.375]);
  const mark = emit("agility:mark", { player: who.relic, location: new Location(3200, 3200, 0), items: [[I.MARK_OF_GRACE, 1]] });
  assert.deepEqual(mark.items, [[I.MARK_OF_GRACE, 1], [I.COINS, 10000]]);
  for (const player of others(who)) {
    assert.equal(emit("agility:roll", { player, objectId: 1, success: false }).success, false, `${player.getUsername()} rolls as usual`);
    assert.deepEqual(emit("agility:lap-reward", { player, course: "gnome", count: 1, xp: 39.5 }).count, 1);
    assert.deepEqual(emit("agility:mark", { player, location: new Location(3200, 3200, 0), items: [[I.MARK_OF_GRACE, 1]] }).items, [[I.MARK_OF_GRACE, 1]]);
  }
});

test("Dodgy Deals: sure thieving, loot noted and multiplied by the crowd of the same name, tripled pouches, repeats, stalls that never run out", () => {
  const who = cases(DODGY_DEALS, 5);
  // The repeat hook distinguishes Scimitar Stall from ordinary stalls.
  const stall = { getDefinition: () => ({ getName: () => "Baker's stall" }) };
  const target = { name: "Man", low: 50, high: 240, xp: 8 };
  const picked = emit("thieving:pickpocket-target", { player: who.relic, target, unconscious: false, alwaysSucceeds: false, pouchLimit: 28 });
  assert.deepEqual([picked.alwaysSucceeds, picked.pouchLimit], [true, 84]);
  const man = npc(3106, "Man", 3201, 3200);
  who.relic.getLocalNpcs().push(man, npc(3107, "Man", 3204, 3203), npc(3108, "Man", 3203, 3197), npc(3106, "Man", 3190, 3200),
    npc(3110, "Woman", 3201, 3201), npc(3106, "Man", 3202, 3202, 0));
  const notedLogs = core.ItemDefinition.forId(I.LOGS).getNoteId();
  const loot = emit("thieving:loot", { player: who.relic, npc: man, target: "Man", loot: [
    { id: I.LOGS, amount: 2 }, { id: I.COINS, amount: 40 }, { id: I.CLUE_SCROLL_EASY_, amount: 1, clue: true }, { id: I.ECHO_HARPOON, amount: 1 },
  ] });
  assert.deepEqual(loot.loot, [
    { id: notedLogs, amount: 6 }, { id: I.COINS, amount: 40 }, { id: I.COINS, amount: 40 }, { id: I.COINS, amount: 40 },
    { id: I.CLUE_SCROLL_EASY_, amount: 1, clue: true }, { id: I.ECHO_HARPOON, amount: 1 },
  ], "three men within 5 tiles whatever their ids (not the far one, the woman or the dead one): three times, noted; a clue and an unnotable item once");
  assert.deepEqual(emit("thieving:loot", { player: who.relic, npc: null, target: "Man", loot: [{ id: I.LOGS, amount: 2 }] }).loot, [{ id: notedLogs, amount: 2 }], "no NPC: a crowd of one");
  assert.equal(emit("thieving:done", { player: who.relic, kind: "pickpocket", npc: man, succeeded: true, again: false }).again, true);
  assert.equal(emit("thieving:done", { player: who.relic, kind: "stall", object: stall, succeeded: true, again: false }).again, true);
  assert.equal(emit("thieving:deplete-stall", { player: who.relic, object: stall, handled: false }).handled, true);
  for (const player of others(who)) {
    const usual = emit("thieving:pickpocket-target", { player, target, unconscious: false, alwaysSucceeds: false, pouchLimit: 28 });
    assert.deepEqual([usual.alwaysSucceeds, usual.pouchLimit], [false, 28], `${player.getUsername()} as usual`);
    assert.deepEqual(emit("thieving:loot", { player, npc: man, target: "Man", loot: [{ id: I.LOGS, amount: 2 }] }).loot, [{ id: I.LOGS, amount: 2 }]);
    assert.equal(emit("thieving:done", { player, kind: "stall", object: stall, succeeded: true, again: false }).again, false);
    assert.equal(emit("thieving:deplete-stall", { player, object: stall, handled: false }).handled, false);
  }
  for (const player of [who.without, who.main]) {
    assert.equal(emit("thieving:done", { player, kind: "pickpocket", npc: man, succeeded: true, again: false }).again, false, "the other league's slot repeats pickpockets too");
  }
});

// Actual chart-stall completion and real relic listeners; later success events cannot rescue an early miss.
for (const config of [
  {label:'owner overrides a losing random roll'},
  {label:'same-league without relic still misses', control:'without'},
  {label:'other league same slots still miss', control:'other'},
  {label:'main profile still misses', control:'main'},
  {label:'ordinary winning roll still succeeds', control:'main', roll:0, wins:true},
  {label:'automatic repeat keeps XP and two-tick cadence', repeat:true},
  {label:'level requirement remains', level:64, refused:true},
  {label:'full inventory remains refused', full:true, refused:true},
  {label:'inventory filled during attempt remains refused', lateFull:true, refused:true},
  {label:'monkey form remains refused', monkey:true, refused:true},
  {label:'quest access refusal remains', access:true, refused:true},
  {label:'click delay remains', delay:true, refused:true},
  {label:'ordinary stall does not acquire a random gate', silk:true},
]) test(`Dodgy Deals stall roll: ${config.label}`, t=>{
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3200,3200);
  const who=cases(DODGY_DEALS,5),player=who[config.control??'relic'],inventory=player.getInventory();
  player.setIndex(1640);player.getSkillManager().setCurrentLevel(Skill.THIEVING,config.level??65);
  if(config.delay)player.getClickDelay().reset();
  const fill=()=>{while(inventory.getFreeSlots()>0)inventory.add(new core.Item(I.RAKE),false);};
  if(config.full)fill();
  const tasks=[],interactions=new Map(),events=[],messages=[],xpAwards=[];
  const sender=player.getPacketSender();
  t.mock.method(player,'sendMessage',text=>messages.push(text));
  t.mock.method(player,'getPacketSender',()=>new Proxy(sender,{get(target,key){
    if(key==='sendTypedMessage')return(_type,text)=>{messages.push(text);return target;};return target[key];
  }}));
  const skills=player.getSkillManager(),add=skills.addExperiences.bind(skills);
  t.mock.method(skills,'addExperiences',(skill,xp)=>{if(skill===Skill.THIEVING)xpAwards.push(xp);return add(skill,xp);});
  const api=new Proxy({
    core:{...core,TaskManager:{submit(task){task.setRunning(true);tasks.push(task);}}},
    onObjectInteraction:(name,actions)=>interactions.set(name,actions),
    emitCustomEvent:(name,payload)=>{
      if(name==='greegree:form'&&config.monkey)payload.form='SMALL_NINJA';
      if(name==='thieving:stall-access'&&config.access)payload.refused=true;
      emit(name,payload);events.push({name,payload:{...payload}});
    },
  },{get:(target,key)=>key in target?target[key]:()=>{}});
  const Stalls=require('../plugins/skills/thieving/Stalls.Thieving');Stalls(api);
  const id=config.silk?core.ObjectIdentifiers.SILK_STALL:core.ObjectIdentifiers.MAGIC_STALL;
  const object=new core.GameObject(id,new Location(3200,3201),10,0,null),name=config.silk?'Silk stall':'Magic Stall';
  t.mock.method(Math,'random',()=>config.roll??0.99);
  t.after(()=>{Stalls._test.logout({player});for(const task of tasks)task.stop();
    for(const oid of [id,Stalls._test.emptyStallId(object)]){const current=core.MapObjects.get(oid,object.getLocation(),null);if(current)core.ObjectManager.deregister(current,false);}
  });
  interactions.get(name)[config.silk?'Steal-from':'Steal from']({player,object,definition:{getName:()=>name}});
  if(config.lateFull)fill();
  if(tasks.length)tasks[0].tick();
  const succeeds=!config.refused&&(!config.control||config.wins);
  if(config.repeat){assert.equal(tasks.length,2);tasks[1].tick();tasks[2].tick();}
  const count=succeeds?(config.repeat?2:1):0;
  assert.deepEqual(xpAwards,Array(count).fill(config.silk?24:90),'only actual completed thefts pay one unchanged XP award');
  const reward=config.silk?I.SILK:config.roll===0?I.AIR_RUNE:I.NATURE_RUNE;
  assert.equal(inventory.getAmount(reward),count,'one unchanged base reward per successful attempt');
  assert.equal(events.filter(event=>event.name==='thieving:success').length,count);
  assert.equal(events.filter(event=>event.name==='thieving:done').length,count);
  assert.equal(Stalls._test.depleted.has(object),!!(config.wins&&config.control),'ordinary success depletes, relic success retains stock');
  const rolls=events.filter(event=>event.name==='thieving:stall-roll');
  assert.equal(rolls.length,config.refused||config.silk?0:config.repeat?2:1,'only reached chart attempts consult the relic');
  if(succeeds)assert.equal(messages.some(text=>text.includes('miss your chance')),false);
  else if(!config.refused)assert.ok(messages.some(text=>text.includes('miss your chance')));
  if(config.level===64)assert.ok(messages.some(text=>text.includes('Thieving level of at least65')||text.includes('Thieving level of at least 65')));
});

// Trickster (Trailblazer Reloaded League; Wiki "Trickster": players always succeed at Thieving): the
// Ape Atoll Magic Stall's random roll never misses for its owner, through the real stall plugin.
for (const config of [
  { label: "a roll of 0.5 still succeeds", roll: 0.5 },
  { label: "a roll of 0.99 still succeeds", roll: 0.99 },
  { label: "the highest roll still succeeds", roll: 0.999999 },
  { label: "same-league without the relic still misses", roll: 0.99, control: "without" },
  { label: "main profile still misses", roll: 0.99, control: "main" },
]) test(`Trickster stall roll: ${config.label}`, (t) => {
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3200, 3200);
  const who = cases(TRICKSTER), player = who[config.control ?? "relic"], inventory = player.getInventory();
  player.setIndex(1641); player.getSkillManager().setCurrentLevel(Skill.THIEVING, 65);
  const tasks = [], interactions = new Map(), messages = [];
  const sender = player.getPacketSender();
  t.mock.method(player, "sendMessage", (text) => messages.push(text));
  t.mock.method(player, "getPacketSender", () => new Proxy(sender, { get(target, key) {
    if (key === "sendTypedMessage") return (_type, text) => { messages.push(text); return target; };
    return target[key];
  } }));
  const api = new Proxy({
    core: { ...core, TaskManager: { submit(task) { task.setRunning(true); tasks.push(task); } } },
    onObjectInteraction: (name, actions) => interactions.set(name, actions),
    emitCustomEvent: (name, payload) => emit(name, payload),
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  const Stalls = require("../plugins/skills/thieving/Stalls.Thieving"); Stalls(api);
  const id = core.ObjectIdentifiers.MAGIC_STALL;
  const object = new core.GameObject(id, new Location(3200, 3201), 10, 0, null);
  t.mock.method(Math, "random", () => config.roll);
  t.after(() => {
    Stalls._test.logout({ player }); for (const task of tasks) task.stop();
    for (const oid of [id, Stalls._test.emptyStallId(object)]) { const current = core.MapObjects.get(oid, object.getLocation(), null); if (current) core.ObjectManager.deregister(current, false); }
  });
  const free = inventory.getFreeSlots();
  interactions.get("Magic Stall")["Steal from"]({ player, object, definition: { getName: () => "Magic Stall" } });
  assert.equal(tasks.length, 1, "the theft starts");
  tasks[0].tick();
  const missed = messages.some((text) => text.includes("miss your chance"));
  const runes = free - inventory.getFreeSlots();
  if (config.control) {
    assert.ok(missed, `${config.control} misses the losing roll`);
    assert.equal(runes, 0);
  } else {
    assert.equal(missed, false, "Trickster never misses");
    assert.equal(runes, 1, "the stall's reward lands");
  }
});

const INFERNAL_GATHERING = { 4: 3 };
const TRAILBLAZER = { axe: 50003, pickaxe: 50004, harpoon: 50005 };

test("Infernal Gathering: the tools burn, smelt and cook what they gather, a tick faster, one Toggle for all three", () => {
  const who = cases(INFERNAL_GATHERING);
  for (const id of Object.values(TRAILBLAZER)) who.relic.getInventory().adds(id, 1);
  // What the tasks hear: logs lit, and the bar or cooked fish made (the 5 November 2020 update and the 2020 relic page; Reloaded carries it over, ours).
  const lit = [];
  const made = [];
  custom["league:log-burnt"] = (custom["league:log-burnt"] ?? []).concat((event) => lit.push([event.player, event.itemId, event.amount, event.tasks]));
  custom["items:made"] = [({ player, itemId, amount }) => made.push([player, itemId, amount])];
  const firemaking = xp(who.relic, Skill.FIREMAKING);
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1, "burnt: no log anywhere");
  assert.deepEqual(lit.splice(0), [[who.relic, I.LOGS, 1, true]], "a lit log for the Burn tasks");
  assert.equal(banked(who.relic, I.LOGS), 0);
  assert.ok(xp(who.relic, Skill.FIREMAKING) > firemaking, "the Firemaking XP");
  // Iron comes as a steel bar with no coal, inventory-bound here (no banking relic): the bar replaces the ore.
  const smithing = xp(who.relic, Skill.SMITHING);
  const ore = gather(who.relic, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.equal(ore.itemId, I.STEEL_BAR);
  assert.equal(ore.stored, 1);
  assert.equal(who.relic.getInventory().getAmount(I.STEEL_BAR), 1, "late delivery as the bar");
  assert.deepEqual(made.splice(0), [[who.relic, I.STEEL_BAR, 1]], "the bar is made for the Smelt tasks");
  assert.ok(xp(who.relic, Skill.SMITHING) > smithing);
  const cooking = xp(who.relic, Skill.COOKING);
  assert.equal(gather(who.relic, I.RAW_SHRIMPS, 1, Skill.FISHING, 10).itemId, I.SHRIMPS);
  assert.ok(xp(who.relic, Skill.COOKING) > cooking);
  assert.deepEqual(made.splice(0), [[who.relic, I.SHRIMPS, 1]], "the cooked fish is made for the Cook tasks");
  gather(who.relic, I.RAW_SHRIMPS, 3, Skill.FISHING, 10, 1);
  assert.deepEqual(made.splice(0), [[who.relic, I.SHRIMPS, 2]], "what was stored raw before the swap does not count");
  assert.equal(emit("fishing:interval", { player: who.relic, ticks: 5, tool: HARPOON_SPOT }).ticks, 3, "the harpoon is two ticks quicker");
  assert.equal(emit("fishing:interval", { player: who.relic, ticks: 5, tool: NET_SPOT }).ticks, 5, "a carried harpoon is no net's tool");
  assert.equal(gather(who.relic, I.RAW_SHRIMPS, 1, Skill.FISHING, 10, 0, NET_SPOT).itemId, I.RAW_SHRIMPS, "nor does it cook a net's catch");
  assert.deepEqual(made, [], "a raw catch is not made");
  assert.equal(emit("skills:action-interval", { player: who.relic, skill: Skill.WOODCUTTING, kind: "chop", ticks: 4 }).ticks, 3);
  assert.equal(emit("skills:action-interval", { player: who.relic, skill: Skill.MINING, kind: "mine", ticks: 4 }).ticks, 4, "the pickaxe's is Mining's own table");
  // Any one of the tools toggles all three.
  itemActions.get("Trailblazer pickaxe").Toggle({ player: who.relic });
  assert.equal(emit("fishing:interval", { player: who.relic, ticks: 5, tool: HARPOON_SPOT }).ticks, 3, "the tools stay quick with the effect off");
  assert.equal(emit("skills:action-interval", { player: who.relic, skill: Skill.WOODCUTTING, kind: "chop", ticks: 4 }).ticks, 3);
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, "off: the log stays a log");
  assert.equal(gather(who.relic, I.RAW_SHRIMPS, 1, Skill.FISHING, 10).itemId, I.RAW_SHRIMPS);
  assert.deepEqual([lit.length, made.length], [0, 0], "off: nothing lit or made");
  itemActions.get("Trailblazer harpoon").Toggle({ player: who.relic });
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1, "on again");
  who.relic.getInventory().deleteNumber(TRAILBLAZER.axe, 1);
  assert.equal(gather(who.relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, "the axe's effect needs the axe");
  for (const player of others(who)) {
    player.getInventory().adds(TRAILBLAZER.axe, 1);
    assert.equal(gather(player, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, `${player.getUsername()} keeps the log`);
  }
  assert.deepEqual([lit.length, made.length], [1, 0], "only the log burnt once the toggle was back on was lit");
});

test("Infernal Gathering with Endless Harvest: two sets burnt, the bars and cooked fish the doubling banks", () => {
  const player = character("both", "league", { 0: 1, 4: 3 });
  for (const id of Object.values(TRAILBLAZER)) player.getInventory().adds(id, 1);
  const lit = [];
  const made = [];
  custom["league:log-burnt"] = (custom["league:log-burnt"] ?? []).concat((event) => event.player === player && lit.push(event.amount));
  custom["items:made"] = [({ player: who, itemId, amount }) => who === player && made.push([itemId, amount])];
  const firemaking = xp(player, Skill.FIREMAKING);
  const logs = gather(player, I.LOGS, 1, Skill.WOODCUTTING, 25);
  assert.deepEqual(lit, [2], "two lit logs for the tasks");
  assert.equal(banked(player, I.LOGS), 0, "no logs banked");
  assert.equal(logs.stored, 1);
  const single = character("single", "league", INFERNAL_GATHERING);
  single.getInventory().adds(TRAILBLAZER.axe, 1);
  gather(single, I.LOGS, 1, Skill.WOODCUTTING, 25);
  assert.equal(xp(player, Skill.FIREMAKING) - firemaking, 2 * xp(single, Skill.FIREMAKING), "both sets pay Firemaking XP");
  gather(player, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.equal(banked(player, I.STEEL_BAR), 2, "two bars banked");
  assert.deepEqual(made.splice(0), [[I.STEEL_BAR, 2]], "both made, once");
  assert.equal(banked(player, I.IRON_ORE), 0);
  const cooking = xp(player, Skill.COOKING);
  const smelting = xp(player, Skill.SMITHING);
  gather(player, I.RAW_SHRIMPS, 1, Skill.FISHING, 10);
  assert.equal(banked(player, I.SHRIMPS), 2, "two cooked fish banked");
  assert.deepEqual(made.splice(0), [[I.SHRIMPS, 2]], "both made, once");
  assert.equal(xp(player, Skill.COOKING) - cooking, 60, "Cooking XP for both fish");
  assert.equal(xp(player, Skill.SMITHING), smelting, "no Smithing XP for fish");
  const harvest = character("harvest", "league", { 0: 1 });
  const woodcutting = xp(player, Skill.WOODCUTTING);
  gather(player, I.LOGS, 1, Skill.WOODCUTTING, 25);
  gather(harvest, I.LOGS, 1, Skill.WOODCUTTING, 25);
  assert.equal(xp(player, Skill.WOODCUTTING) - woodcutting, xp(harvest, Skill.WOODCUTTING), "the extra log's Woodcutting XP is kept");
  const both = xp(player, Skill.SMITHING);
  gather(player, I.IRON_ORE, 1, Skill.MINING, 35);
  const once = xp(single, Skill.SMITHING);
  single.getInventory().adds(TRAILBLAZER.pickaxe, 1);
  gather(single, I.IRON_ORE, 1, Skill.MINING, 35);
  assert.ok(Math.abs(xp(player, Skill.SMITHING) - both - 2 * (xp(single, Skill.SMITHING) - once)) <= 1, "Smithing XP for both bars (a bar's 17.5 rounds)");
});

/** Mining's real plugin, registered once on the test's event bus, so `mining:pickaxe-row` and `mining:roll-interval` are the real ones. */
let miningRegistered = false;
function registeredMining() {
  const Mining = require("../plugins/skills/Mining.plugin");
  if (!miningRegistered) {
    miningRegistered = true;
    Mining.register(new Proxy({ core, emitCustomEvent: emit, onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)) },
      { get: (target, key) => (key in target ? target[key] : () => ({ submit() {} })) }));
  }
  return Mining;
}

test("the Trailblazer tools resolve through the real skill tables and custom items", (t) => {
  const player = character("tools", "league", INFERNAL_GATHERING);
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const rows = require("../data/definitions/custom-items.json").filter((row) => row.id >= 50003 && row.id <= 50005);
  CacheDefinitions.registerCustomItems(rows);
  t.after(() => CacheDefinitions.registerCustomItems([]));
  for (const [id, name] of [[50003, "Trailblazer axe"], [50004, "Trailblazer pickaxe"], [50005, "Trailblazer harpoon"]]) {
    const item = CacheDefinitions.getItem(id);
    assert.equal(item.name, name);
    assert.ok(item.inventoryActions.includes("Toggle"), `${name} has the Toggle op`);
  }
  // Their special attacks are the Echo tools' they copy (Wiki: the crystal tools'), animation included.
  const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
  for (const [tool, file, boosted, animation] of [["axe", "DragonAxe", "WOODCUTTING", 2876], ["pickaxe", "DragonPickaxe", "MINING", 8781], ["harpoon", "DragonHarpoon", "FISHING", 11823]]) {
    require(`../plugins/combat/specials/${file}.SpecialAttack`)({ core, registerCombatSpecial: CombatSpecial.register });
    for (const id of [TRAILBLAZER[tool], I[`ECHO_${tool.toUpperCase()}`]]) {
      const special = CombatSpecial.getForWeaponId(id);
      assert.ok(special, `${id} has a special attack`);
      const levels = {}, played = [];
      const wielder = {
        isPlayer: () => true, isPlayerBot: () => false, getAsPlayer() { return this; },
        getEquipment: () => ({ get: () => ({ getId: () => id }) }), getCombatSpecial: () => special,
        getSpecialPercentage: () => 100, decrementSpecialPercentage() {}, isRecoveringSpecialAttack: () => true,
        getWeapon: () => ({ getSpecialBar: () => -1, getSpecialMeter: () => -1 }), isSpecialActivated: () => false,
        getPacketSender: () => new Proxy({}, { get: () => () => {} }), getLocation: () => new core.Location(3200, 3200, 0),
        getSkillManager: () => ({ getMaxLevel: () => 70, getCurrentLevel: () => 70, setCurrentLevels: (skill, level) => { levels[skill.getName().toUpperCase()] = level; } }),
        forceChat() {}, performGraphic() {}, performGraphicInSlot() {}, performAnimation: (played_) => played.push(played_?.getId()),
      };
      special.getCombatMethod().start(wielder);
      assert.deepEqual(levels, { [boosted]: 73 });
      assert.deepEqual(played, [animation]);
    }
  }
  const axes = {};
  require("../plugins/skills/Woodcutting.plugin").register(new Proxy({ core, onCustomEvent: (name, handler) => (axes[name] = handler) }, { get: (target, key) => (key in target ? target[key] : () => ({ submit() {} })) }));
  player.getInventory().adds(TRAILBLAZER.axe, 1);
  const axe = { player, itemId: TRAILBLAZER.axe, axe: null };
  axes["woodcutting:axe"](axe);
  assert.equal(axe.axe?.id, TRAILBLAZER.axe, "Woodcutting's table chops with the axe");
  const Mining = registeredMining();
  player.getInventory().adds(TRAILBLAZER.pickaxe, 1);
  assert.equal(Mining.findBestPickaxe(player).id, TRAILBLAZER.pickaxe);
  assert.equal(Mining.findBestPickaxe(player).attemptIntervalTicks, 2, "Mining's 2-tick roll");
  const Fishing = require("../plugins/skills/Fishing.plugin");
  // Fishing's own catchInterval and giveCatch, so the `tool` field they pass is what the relic reads.
  Fishing.register(new Proxy({ core, emitCustomEvent: emit, onCustomEvent() {} }, { get: (target, key) => (key in target ? target[key] : () => ({ submit() {} })) }));
  player.getInventory().adds(TRAILBLAZER.harpoon, 1);
  const harpoon = Fishing.findTool(player, Fishing.TOOLS.HARPOON);
  assert.ok(harpoon?.ids.includes(TRAILBLAZER.harpoon), "a harpoon spot matches it, carried");
  const interval = (tool) => Fishing.catchInterval(player, tool);
  assert.equal(interval(Fishing.TOOLS.HARPOON), Fishing.rollInterval(Fishing.TOOLS.HARPOON) - 2, "the harpoon's spot rolls two ticks quicker");
  assert.equal(interval(Fishing.TOOLS.NET), Fishing.rollInterval(Fishing.TOOLS.NET), "not at a net spot, carried");
  const catches = (tool) => {
    const before = player.getInventory().getAmount(I.SHRIMPS);
    Fishing.giveCatch(player, I.RAW_SHRIMPS, 1, 10, tool);
    return player.getInventory().getAmount(I.SHRIMPS) - before;
  };
  assert.deepEqual([catches(Fishing.TOOLS.HARPOON), catches(Fishing.TOOLS.NET)], [1, 0], "cooked at the harpoon spot only");
  player.getInventory().deleteNumber(TRAILBLAZER.harpoon, 1);
  player.getEquipment().set(3, new core.Item(TRAILBLAZER.harpoon, 1));
  assert.equal(interval(Fishing.TOOLS.NET), Fishing.rollInterval(Fishing.TOOLS.NET) - 2, "at a net spot, wielded");
  assert.equal(catches(Fishing.TOOLS.NET), 1, "and it cooks there");
});

test("Infernal Gathering: tin ore becomes the bronze bar in Trailblazer (2020) only (Wiki, Infernal Gathering (Trailblazer League 2020))", () => {
  const tin = (league) => {
    const player = character(`ig-tin-${league}`, "league", { 4: league === 2 ? 2 : 3 }, league);
    player.getInventory().adds(TRAILBLAZER.pickaxe, 1);
    return player;
  };
  const old = tin(2);
  const smithing = xp(old, Skill.SMITHING);
  const request = gather(old, I.TIN_ORE, 1, Skill.MINING, 17);
  assert.equal(request.itemId, I.BRONZE_BAR, "league 2: the tin ore comes as a bronze bar");
  assert.ok(xp(old, Skill.SMITHING) > smithing, "and pays the bronze bar's Smithing XP");
  assert.equal(gather(old, I.COPPER_ORE, 1, Skill.MINING, 17).itemId, I.BRONZE_BAR, "copper still does");
  const reloaded = tin(4);
  assert.equal(gather(reloaded, I.TIN_ORE, 1, Skill.MINING, 17).itemId, I.TIN_ORE, "league 4: the page says only that ores are smelted if applicable: tin stays");
});

test("Infernal Gathering (Trailblazer League 2020): the same tools burn, smelt and cook; the relic grants them at a bank", () => {
  const relic = character("ig-2020", "league", { 4: 2 }, 2);
  for (const id of Object.values(TRAILBLAZER)) relic.getInventory().adds(id, 1);
  assert.equal(gather(relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1, "burnt: no log anywhere");
  // No Reloaded speed in 2020 (its relic text gives none), and a crystal pickaxe's pace, not the always-2-tick row.
  assert.equal(emit("skills:action-interval", { player: relic, skill: Skill.WOODCUTTING, kind: "chop", ticks: 4 }).ticks, 4);
  assert.equal(emit("fishing:interval", { player: relic, ticks: 5, tool: HARPOON_SPOT }).ticks, 5);
  // The crystal pace is Mining's own row, given where the pickaxe is chosen, so every loop that paces from it (stars, GotR, rocks) agrees.
  const Mining = registeredMining();
  relic.getSkillManager().setCurrentLevel(Skill.AGILITY, 99, false);
  const row = Mining.findBestPickaxe(relic);
  assert.equal(row.id, TRAILBLAZER.pickaxe, "still the Trailblazer pickaxe");
  const paces = (player) => new Set(Array.from({ length: 300 }, () => emit("mining:roll-interval", { pickaxe: Mining.findBestPickaxe(player), ticks: null }).ticks));
  assert.deepEqual([...paces(relic)].sort(), [2, 3], "league 2: a crystal pickaxe's 3 ticks, 1 in 4 a tick less");
  const reloaded = character("ig-2023", "league", { 4: 2 }, 4);
  reloaded.getInventory().adds(TRAILBLAZER.pickaxe, 1);
  reloaded.getSkillManager().setCurrentLevel(Skill.AGILITY, 99, false);
  assert.deepEqual([...paces(reloaded)], [2], "league 4: Reloaded's always 2");
  // No Toggle in 2020: the op refuses, changes nothing, and a stale off-attribute does not switch the effect off.
  itemActions.get("Trailblazer axe").Toggle({ player: relic });
  assert.ok(!relic.getAttribute("league:infernal-gathering-off"), "the Toggle did nothing");
  assert.equal(gather(relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1, "still burning");
  relic.setAttribute("league:infernal-gathering-off", true);
  assert.equal(gather(relic, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 1, "a stale off flag is ignored in league 2");
  const without = character("ig-2020-none", "league", { 4: 1 }, 2);
  without.getInventory().adds(TRAILBLAZER.axe, 1);
  assert.equal(gather(without, I.LOGS, 1, Skill.WOODCUTTING, 25).stored, 0, "another tier 5 relic keeps the log");
  const data = require("../plugins/modes/data/league-relics.json");
  const pick = data.leagues["2"].tiers[4].relics[1];
  assert.equal(pick.key, "infernal-gathering");
  assert.deepEqual(pick.grants, Object.values(TRAILBLAZER));
});

// Exercise the actual Wintertodt action, native inventory and movement queue.
test("Lumberjack bruma chopping uses the failed-roll chance and keeps inventory refusals", () => {
  const Shared = require("../plugins/minigames/wintertodt/Shared.Wintertodt");
  const Round = require("../plugins/minigames/wintertodt/Round.Wintertodt");
  const Supplies = require("../plugins/minigames/wintertodt/Supplies.Wintertodt");
  Shared.bind({ core, emitCustomEvent: emit });
  const run = (profile, picks, tool, rolls, expected, occupied = 0, mode = "off", fillsDuringChop = false) => {
    const p = character("bruma", profile, picks, 5);
    p.getSkillManager().setMaxLevels(Skill.WOODCUTTING, 1, false).setCurrentLevels(Skill.WOODCUTTING, 1, false);
    p.getInventory().adds(tool, 1);
    p.setAttribute("league:lumberjack-mode", mode);
    while (occupied && p.getInventory().getFreeSlots() > 28 - occupied) p.getInventory().adds(I.RAKE, 1);
    let calls = 0;
    Math.random = () => { assert.ok(calls < rolls.length, "no unexpected roll"); return rolls[calls++]; };
    Round._round.active = true;
    try {
      Supplies.chop({ player: p });
      const task = p.__wintertodtAction?.task;
      const xp = p.getSkillManager().getExperience(Skill.WOODCUTTING);
      for (let tick = 0; tick < 3 && task?.isRunning(); tick++) {
        task.tick();
        if (fillsDuringChop && tick === 0) p.getInventory().adds(I.RAKE, 1);
      }
      if (fillsDuringChop) {
        assert.equal(p.getInventory().getFreeSlots(), 0);
        assert.equal(p.getSkillManager().getExperience(Skill.WOODCUTTING), xp);
        assert.equal(task.isRunning(), false);
        assert.deepEqual(p.messages, ["Your inventory is too full to hold any more roots."]);
      }
      assert.equal(p.getInventory().getAmount(mode === "fletch" ? Shared.ITEM.BRUMA_KINDLING : Shared.ITEM.BRUMA_ROOT), expected);
      assert.equal(calls, fillsDuringChop ? 0 : rolls.length);
      assert.ok(p.getMovementQueue());
    } finally { Shared.stopAction(p); p.setRegistered(false); Round._round.active = false; }
  };
  run("league", LUMBERJACK, I.ECHO_AXE, [0.99, 0.49], 1);
  run("league", LUMBERJACK, I.ECHO_AXE, [0.99, 0.5], 0);
  run("league", LUMBERJACK, I.ECHO_AXE, [0], 1);
  run("league", {}, I.ECHO_AXE, [0.99], 0);
  run("main", {}, I.BRONZE_AXE, [0.99], 0);
  run("league", LUMBERJACK, I.BRONZE_AXE, [0.99], 0);
  run("league", LUMBERJACK, I.ECHO_AXE, [], 0, 28);
  run("league", LUMBERJACK, I.ECHO_AXE, [0.99, 0.49], 1, 27);
  run("league", LUMBERJACK, I.ECHO_AXE, [0.99, 0.49], 1, 27, "fletch");
  run("league", LUMBERJACK, I.ECHO_AXE, [0], 0, 27, "off", true);
  run("league", LUMBERJACK, I.ECHO_AXE, [0.99, 0.49], 0, 27, "off", true);
});
