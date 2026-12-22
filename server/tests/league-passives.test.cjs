// Run after `yarn build`: node --test tests/league-passives.test.cjs
// The relic tiers' passives (docs/leagues.md, "Tier passives"): each is on for a league character
// from its tier, off one tier below, off for a main character and off (or different) in the other
// league. Boosted drops are checked both as the rule the league answers and as NpcDrops applies it.
const assert = require("node:assert/strict");
const path = require("path");
const { test, before, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameConstants } = require("../dist/game/GameConstants");
const { Skill } = require("../dist/game/model/Skill");
const { Location } = require("../dist/game/model/Location");
const NpcDrops = require("../plugins/npcs/NpcDrops.plugin");

let core;
const hooks = {};
const custom = {};
const modifiers = {};
const realRandom = Math.random;
const laterTasks = [];
const runLater = () => laterTasks.splice(0).forEach((task) => task.execute());

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  GameConstants.setWorldProfile("league"); // a league world
  const lists = {};
  const on = (name) => (handler) => {
    (lists[name] ??= []).push(handler);
    hooks[name] = (event) => {
      let result;
      for (const attached of lists[name]) {
        const answer = attached(event);
        if (answer !== undefined) result = answer;
      }
      return result;
    };
  };
  const drains = [];
  const api = new Proxy({
    core,
    persistAttribute() {},
    getTaskManager: () => ({ submit: (task) => laterTasks.push(task) }),
    getPluginConfig: (key, fallback) => (key === "league:type" ? 4 : fallback), // a Trailblazer Reloaded world
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    registerCommand: (name, handler) => (hooks[`command:${name}`] = handler),
    registerRunEnergyDrainModifier: (modifier) => {
      // As EquipmentEffects.applyRunEnergyDrainModifiers: every modifier, in registration order.
      drains.push(modifier);
      modifiers.runEnergyDrain = (entity, units) => drains.reduce((value, each) => { const next = each(entity, value); return Number.isFinite(next) && next >= 0 ? next : value; }, units);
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
  // NpcDrops with the roller alone: no tables loaded, its chance question forwarded to the league.
  NpcDrops.register({
    core,
    getPluginConfig: (key, fallback) => fallback,
    getItemOnGroundManager() {},
    onCustomEvent() {},
    emitCustomEvent: (name, payload) => {
      for (const handler of custom[name] ?? []) handler(payload);
    },
    onNpcDeath() {},
    registerCommand() {},
    log() {},
  });
});

afterEach(() => {
  Math.random = realRandom;
});

/** A real player of `profile`, logged in, with relics chosen up to `tier` (1-based; 0 none). */
function character(name, profile, tier = 0, leagueType = 4) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  player.setLocation(new Location(3200, 3200, 0));
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  if (profile === "league") {
    player.setAttribute("league:type", leagueType);
    const picks = {};
    for (let index = 0; index < tier; index++) picks[index] = 1;
    player.setAttribute("league:relics", picks);
  }
  hooks.onPlayerLogin({ player, username: name, isNewAccount: false, profile });
  return player;
}

const TRAILBLAZER = 4;
const ECHOES = 5;

function ask(name, payload) {
  for (const handler of custom[name] ?? []) handler(payload);
  return payload;
}

test("run energy: never drained from tier 1 of either league, drained for a main character", () => {
  const drain = (player) => modifiers.runEnergyDrain(player, 1);
  assert.equal(drain(character("tr1", "league", 1)), 0, "Trailblazer Reloaded tier 1");
  assert.equal(drain(character("re1", "league", 1, ECHOES)), 0, "Raging Echoes tier 1");
  assert.equal(drain(character("tr0", "league", 0)), 1, "a league character before its first relic");
  assert.equal(drain(character("main", "main")), 1, "a main character");
  assert.equal(drain({ isPlayer: () => false }), 1, "not a player");
});

test("Trailblazer 2020: no run-energy drain from tier 1, boosted drops 2x at tier 3 and 3x at tier 5 on its own Notable drops sources", () => {
  const drain = (player) => modifiers.runEnergyDrain(player, 1);
  assert.equal(drain(character("tl0", "league", 0, 2)), 1, "before the first relic");
  assert.equal(drain(character("tl1", "league", 1, 2)), 0, "tier 1");
  const rule = (player, source) => {
    const request = { player, npc: null, npcId: null, source, rules: [] };
    ask("npc-drops:chance", request);
    return request.rules[0] ?? null;
  };
  assert.equal(rule(character("tl2", "league", 2, 2), "Obor"), null, "not before tier 3");
  const obor = rule(character("tl3", "league", 3, 2), "Obor");
  assert.equal(obor.multiplier, 2);
  assert.ok(obor.pattern.test("Hill giant club"));
  assert.equal(rule(character("tl5", "league", 5, 2), "Obor").multiplier, 3);
  assert.equal(rule(character("tl5b", "league", 5, 2), "Vorkath").multiplier, 3, "the Fremennik page lists Vorkath");
  assert.equal(rule(character("tl5c", "league", 5, 2), "Alchemical Hydra"), null, "no 2020 page lists it");
});

test("combat XP: Raging Echoes tier 3 doubles the combat skills on top of the league rate; nobody else", () => {
  const gain = (player, skill) => {
    const event = { player, skill, experience: 10, allow: null, multiplier: 1 };
    hooks.onCanGainExperience(event);
    return event.multiplier;
  };
  const echoes = character("re3", "league", 3, ECHOES);
  assert.equal(gain(echoes, Skill.ATTACK), 8 * 2, "8x league rate (tier 2) x2 combat");
  assert.equal(gain(echoes, Skill.HITPOINTS), 16, "Hitpoints included");
  assert.equal(gain(echoes, Skill.PRAYER), 16, "Prayer included");
  assert.equal(gain(echoes, Skill.SLAYER), 8, "Slayer is not a combat skill here");
  assert.equal(gain(echoes, Skill.WOODCUTTING), 8);
  assert.equal(gain(character("re2", "league", 2, ECHOES), Skill.ATTACK), 8, "tier 2 is below the passive");
  assert.equal(gain(character("tr3", "league", 3, TRAILBLAZER), Skill.ATTACK), 8, "Trailblazer Reloaded has no combat XP passive");
  assert.equal(gain(character("main", "main"), Skill.ATTACK), 1);
});

test("minigame points: Trailblazer Reloaded 3x/5x/8x at tiers 2/5/7, Raging Echoes 4x/8x at tiers 1/4", () => {
  const points = (player, amount = 10) => ask("minigame:points", { player, minigame: "pest-control", points: amount }).points;
  assert.equal(points(character("tr1", "league", 1)), 10, "tier 1 is below Trailblazer's first boost");
  assert.equal(points(character("tr2", "league", 2)), 30);
  assert.equal(points(character("tr4", "league", 4)), 30, "tier 4 keeps 3x");
  assert.equal(points(character("tr5", "league", 5)), 50);
  assert.equal(points(character("tr7", "league", 7)), 80);
  assert.equal(points(character("tr8", "league", 8), 7), 56);
  assert.equal(points(character("re1", "league", 1, ECHOES)), 40);
  assert.equal(points(character("re3", "league", 3, ECHOES)), 40);
  assert.equal(points(character("re4", "league", 4, ECHOES)), 80);
  assert.equal(points(character("re0", "league", 0, ECHOES)), 10, "no relic yet");
  assert.equal(points(character("main", "main")), 10);
  assert.equal(points(character("tr2b", "league", 2), 0), 0, "nothing to multiply");
});

test("slayer: 5x task points from the first task, Bigger and Badder free and superiors 1/50, from TR tier 4 / RE tier 3", () => {
  const reward = (player) => ask("slayer:task-reward", { player, master: 7, freeTasks: 4, multiplier: 1 });
  const spawn = (player) => ask("slayer:superior-spawn", { player, npc: null, unlocked: false, chance: 200 });
  const tr4 = character("tr4", "league", 4);
  assert.deepEqual([reward(tr4).freeTasks, reward(tr4).multiplier], [0, 5]);
  assert.deepEqual([spawn(tr4).unlocked, spawn(tr4).chance], [true, 50]);
  const tr3 = character("tr3", "league", 3);
  assert.deepEqual([reward(tr3).freeTasks, reward(tr3).multiplier], [4, 1], "Trailblazer tier 3 is below");
  assert.deepEqual([spawn(tr3).unlocked, spawn(tr3).chance], [false, 200]);
  const re3 = character("re3", "league", 3, ECHOES);
  assert.deepEqual([reward(re3).freeTasks, reward(re3).multiplier], [0, 5], "Raging Echoes gets it a tier earlier");
  assert.deepEqual([spawn(re3).unlocked, spawn(re3).chance], [true, 50]);
  const re2 = character("re2", "league", 2, ECHOES);
  assert.deepEqual([reward(re2).freeTasks, reward(re2).multiplier], [4, 1]);
  const main = character("main", "main");
  assert.deepEqual([reward(main).freeTasks, reward(main).multiplier], [4, 1]);
  assert.deepEqual([spawn(main).unlocked, spawn(main).chance], [false, 200]);
  const already = ask("slayer:superior-spawn", { player: tr4, npc: null, unlocked: true, chance: 10 });
  assert.deepEqual([already.unlocked, already.chance], [true, 10], "a better chance from elsewhere stands");
});

test("farming ticks every minute for Raging Echoes from tier 1, not for Reloaded or a main character", () => {
  const rate = (player) => ask("farming:player-growth-rate", { player, rate: 1 }).rate;
  assert.equal(rate(character("fe1", "league", 1, ECHOES)), 5);
  assert.equal(rate(character("fe0", "league", 0, ECHOES)), 1, "no relic yet");
  assert.equal(rate(character("ftr1", "league", 1)), 1, "Trailblazer Reloaded has no such passive");
  assert.equal(rate(character("fmain", "main")), 1);
});

test("scroll boxes: unlocked without a limit from tier 1; a main character keeps the quest's rule", () => {
  const boxes = (player) => ask("treasure-trails:scroll-boxes", { player, unlocked: false, capacity: null });
  const tr1 = boxes(character("tr1", "league", 1));
  assert.equal(tr1.unlocked, true);
  assert.equal(tr1.capacity, Number.POSITIVE_INFINITY);
  const re1 = boxes(character("re1", "league", 1, ECHOES));
  assert.equal(re1.unlocked, true);
  const none = boxes(character("tr0", "league", 0));
  assert.deepEqual([none.unlocked, none.capacity], [false, null], "no relic yet");
  const main = boxes(character("main", "main"));
  assert.deepEqual([main.unlocked, main.capacity], [false, null]);
});

test("boosted drops: the rule names the source's items at the tier's rate, for the character's league", () => {
  const rule = (player, source) => {
    const request = { player, npc: null, npcId: null, source, rules: [] };
    ask("npc-drops:chance", request);
    return request.rules[0] ?? null;
  };
  const whip = rule(character("tr1", "league", 1), "Abyssal demon");
  assert.equal(whip.multiplier, 2, "Trailblazer Reloaded tier 1: 2x");
  assert.equal(whip.pattern.test("Abyssal whip"), true);
  assert.equal(whip.pattern.test("Abyssal dagger"), true);
  assert.equal(whip.pattern.test("Coins"), false, "the commons are not boosted");
  assert.equal(whip.pattern.test("Clue scroll (hard)"), false);
  assert.equal(rule(character("tr1b", "league", 1), "Greater abyssal demon").pattern.test("Abyssal whip"), true, "the superior drops the same table");
  assert.equal(rule(character("tr4", "league", 4), "Abyssal demon").multiplier, 3);
  assert.equal(rule(character("tr6", "league", 6), "Abyssal demon").multiplier, 4);
  assert.equal(rule(character("tr8", "league", 8), "Abyssal demon").multiplier, 5);
  assert.equal(rule(character("re1", "league", 1, ECHOES), "Abyssal demon").multiplier, 2);
  assert.equal(rule(character("re4", "league", 4, ECHOES), "Abyssal demon").multiplier, 5, "Raging Echoes: 5x from tier 4");
  assert.equal(rule(character("re3", "league", 3, ECHOES), "Abyssal demon").multiplier, 2);
  assert.equal(rule(character("tr0", "league", 0), "Abyssal demon"), null, "no relic yet");
  assert.equal(rule(character("main", "main"), "Abyssal demon"), null, "a main character");
  assert.equal(rule(character("tr1c", "league", 1), "Goblin"), null, "an unlisted source");
  const kree = rule(character("tr1d", "league", 1), "Kree'arra");
  assert.equal(kree.pattern.test("Armadyl chestplate"), true, "a Wiki group row, expanded");
  assert.equal(kree.pattern.test("Godsword shard 2"), true);
  assert.equal(kree.pattern.test("Armadyl hilt"), true);
  assert.equal(kree.pattern.test("Rune longsword"), false);
  assert.equal(rule(character("re1b", "league", 1, ECHOES), "Araxxor").pattern.test("Amulet of rancour"), true, "a Raging Echoes source");
  assert.equal(rule(character("tr1e", "league", 1), "Araxxor"), null, "not on Trailblazer Reloaded's page");
  assert.equal(rule(character("re1c", "league", 1, ECHOES), "Skotizo"), null, "the page marks Skotizo's onyx N/A");
  const zulrah = rule(character("re1d", "league", 1, ECHOES), "Zulrah");
  assert.equal(zulrah.pattern.test("Uncut onyx"), true, "Zulrah's onyx drops uncut");
  assert.equal(zulrah.pattern.test("Uncharged toxic trident"), true, "a Raging Echoes row");
  assert.equal(rule(character("tr1f", "league", 1), "Zulrah").pattern.test("Uncharged toxic trident"), false, "not on Trailblazer Reloaded");
  const dkRex = rule(character("tr1g", "league", 1), "Dagannoth Rex");
  assert.equal(dkRex.pattern.test("Berserker ring"), true);
  assert.equal(dkRex.pattern.test("Dragon axe"), true);
});

test("boosted drops: Demonic Pacts' page, its own rows and the earlier leagues' rows it leaves out", () => {
  const PACTS = 6;
  const rule = (player, source) => {
    const request = { player, npc: null, npcId: null, source, rules: [] };
    ask("npc-drops:chance", request);
    return request.rules[0] ?? null;
  };
  const whip = rule(character("dp1", "league", 1, PACTS), "Abyssal demon");
  assert.equal(whip.multiplier, 2, "Demonic Pacts tier 1: 2x");
  assert.equal(whip.pattern.test("Abyssal whip"), true, "a row every league lists");
  assert.equal(rule(character("dp4", "league", 4, PACTS), "Abyssal demon").multiplier, 5, "5x from tier 4");
  assert.equal(rule(character("dp1b", "league", 1, PACTS), "Araxxor").pattern.test("Amulet of rancour"), true, "a Raging Echoes row the page keeps");
  assert.equal(rule(character("dp1c", "league", 1, PACTS), "Vardorvis").pattern.test("Leviathan's lure"), true, "every DT2 boss drops every axe piece");
  assert.equal(rule(character("dp1d", "league", 1, PACTS), "Yama").pattern.test("Oathplate chest"), true, "a Demonic Pacts row");
  assert.equal(rule(character("dp1e", "league", 1, PACTS), "Branda the Fire Queen").pattern.test("Giantsoul amulet"), true);
  assert.equal(rule(character("re1", "league", 1, ECHOES), "Yama"), null, "not on Raging Echoes' page");
  assert.equal(rule(character("dp1f", "league", 1, PACTS), "Obor"), null, "Misthalin is not in Demonic Pacts");
  assert.equal(rule(character("tr1", "league", 1), "Obor").pattern.test("Hill giant club"), true, "still Trailblazer Reloaded's");
  assert.equal(rule(character("dp1g", "league", 1, PACTS), "Scurrius"), null, "a Raging Echoes row the page leaves out");
});

test("boosted drops: the other rollers' uniques (superior Slayer monsters, Treasure Trails caskets)", () => {
  const rule = (player, source) => {
    const request = { player, source, rules: [] };
    ask("drops:chance", request);
    return request.rules[0] ?? null;
  };
  const superior = rule(character("tr1", "league", 1), "superior-slayer-monster");
  assert.equal(superior.multiplier, 2);
  assert.equal(superior.pattern.test("Imbued heart"), true, "every unique");
  assert.equal(rule(character("re4", "league", 4, ECHOES), "treasure-trails-casket").multiplier, 5);
  assert.equal(rule(character("main", "main"), "superior-slayer-monster"), null);
  assert.equal(rule(character("tr1b", "league", 1), "some-other-roller"), null);
});

/** Item ids one kill of `table` drops for `player`, every roll landing at `roll` (0..1). */
function dropsAt(table, player, roll, npcName = "Abyssal demon") {
  Math.random = () => roll;
  const npc = { getId: () => 415, getDefinition: () => ({ getName: () => npcName }) };
  try {
    return NpcDrops.__internals.rollTable(table, player, npc).map((drop) => drop.itemId);
  } finally {
    Math.random = realRandom;
  }
}

test("NpcDrops applies the rule to every form of roll, and only to the matching entries", () => {
  const table = {
    entries: [
      { item_id: 1, name: "Coins", weight: 120, out_of: 128 },
      { item_id: 2, name: "Abyssal dagger", weight: 1, out_of: 128 },
      { item_id: 3, name: "Abyssal whip", separate_roll: true, weight: 1, out_of: 512 },
      { item_id: 4, name: "Rune longsword", separate_roll: true, weight: 1, out_of: 512 },
      { item_id: 5, name: "Abyssal dagger", pre_roll: true, weight: 1, out_of: 100 },
    ],
    main_max_roll: 128,
    tertiary: [{ item_id: 6, name: "Abyssal whip", weight: 1, out_of: 400 }, { item_id: 7, name: "Clue scroll (hard)", weight: 1, out_of: 400 }],
  };
  const boosted = character("tr8", "league", 8); // 5x
  // Its tier 5 pick is Bloodthirsty, not Treasure Seeker, whose clue scrolls come at least 1 in 15.
  boosted.setAttribute("league:relics", { ...boosted.getAttribute("league:relics"), 4: 2 });
  const main = character("main", "main");
  // Independent rolls: a roll of 0.003 is 1.5/512, inside 5/512 but not 1/512; 1.2/400 for the tertiary
  // (and 0.3/100 for the pre-roll, which hits either way).
  const plain = dropsAt(table, main, 0.003);
  assert.deepEqual(plain.filter((id) => [3, 4, 6, 7].includes(id)), [], "unboosted: whip, longsword, tertiary whip and clue all miss");
  assert.ok(plain.includes(5), "the pre-roll's 1/100 hits at 0.3");
  const drops = dropsAt(table, boosted, 0.003);
  assert.ok(drops.includes(3), "the separate-roll whip hits at 5x");
  assert.ok(!drops.includes(4), "the unlisted longsword keeps its 1/512");
  assert.ok(drops.includes(6), "the tertiary whip hits at 5x");
  assert.ok(!drops.includes(7), "the clue scroll keeps its 1/400");
  // The pre-roll: 0.015 is 1.5/100, inside 5/100 only.
  assert.ok(!dropsAt(table, main, 0.015).includes(5));
  assert.ok(dropsAt(table, boosted, 0.015).includes(5), "the pre-roll dagger hits at 5x");
  // The main roll: the dagger's weight becomes 5 of 132; a roll landing at 0.925 is past the coins
  // (120/132 = 0.909) and inside the dagger, where unboosted it would be in the coins (120/128 = 0.9375).
  const atDagger = (player) => {
    Math.random = () => 0.925;
    try {
      return NpcDrops.__internals.rollOnce(table, table.entries, player, true, null, chanceRulesFor(player)).map((drop) => drop.itemId);
    } finally {
      Math.random = realRandom;
    }
  };
  function chanceRulesFor(player) {
    const request = { player, npc: null, npcId: null, source: "Abyssal demon", rules: [] };
    ask("npc-drops:chance", request);
    return request.rules;
  }
  assert.deepEqual(atDagger(main).filter((id) => id === 2 || id === 1), [1], "unboosted: the coins");
  assert.deepEqual(atDagger(boosted).filter((id) => id === 2 || id === 1), [2], "boosted: the dagger, five times as wide");
  // The commons keep their weights: a roll in the coins' part is coins for both.
  Math.random = () => 0.5;
  assert.ok(NpcDrops.__internals.rollOnce(table, table.entries, boosted, true, null, chanceRulesFor(boosted)).some((drop) => drop.itemId === 1));
  assert.ok(NpcDrops.__internals.rollOnce(table, table.entries, main, true, null, chanceRulesFor(main)).some((drop) => drop.itemId === 1));
});

test("weighted rolls without rules: the pool is the weights' sum when the table names none, and a group rolls its own", () => {
  const main = character("main", "main");
  const table = {
    entries: [
      { item_id: 1, name: "Coins", weight: 3 },
      { item_id: 2, name: "Abyssal whip", weight: 1 },
      { item_id: 3, name: "Left", separate_roll: true, roll_group: "pair", weight: 1, out_of: 10 },
      { item_id: 4, name: "Right", separate_roll: true, roll_group: "pair", weight: 1, out_of: 10 },
    ],
  };
  const at = (roll) => {
    Math.random = () => roll;
    try {
      return NpcDrops.__internals.rollOnce(table, table.entries, main, true, null, []).map((drop) => drop.itemId).sort();
    } finally {
      Math.random = realRandom;
    }
  };
  assert.deepEqual(at(0.74), [1], "2.96 of 4 is the coins; 7.4 of 10 misses the pair");
  assert.deepEqual(at(0.76), [2], "3.04 of 4 is the whip");
  assert.deepEqual(at(0.05), [1, 3], "0.5 of 10 is the group's first");
  assert.deepEqual(at(0.15), [1, 4], "1.5 of 10 is its second");
});

test("the world's boss rare multiplier stays out of the main roll for everyone", () => {
  const Drops = require("../plugins/npcs/NpcDrops.plugin");
  Drops.register({
    core,
    getPluginConfig: (key, fallback) => (key === "NpcDrops:bossRareMultiplier" ? 10 : fallback),
    getItemOnGroundManager() {}, onCustomEvent() {}, emitCustomEvent() {}, onNpcDeath() {}, registerCommand() {}, log() {},
  });
  const table = { boss: true, main_max_roll: 1000, entries: [{ item_id: 1, name: "Coins", weight: 998 }, { item_id: 2, name: "Bandos hilt", weight: 1, out_of: 1000 }] };
  Math.random = () => 0.9985;
  try {
    assert.deepEqual(Drops.__internals.rollOnce(table, table.entries, character("main", "main"), true, null, []).map((drop) => drop.itemId), [2]);
    Math.random = () => 0.99;
    assert.deepEqual(Drops.__internals.rollOnce(table, table.entries, character("main2", "main"), true, null, []).map((drop) => drop.itemId), [1], "990 of 1000 is still coins at 10x");
  } finally {
    Math.random = realRandom;
    Drops.register({
      core, getPluginConfig: (key, fallback) => fallback,
      getItemOnGroundManager() {}, onCustomEvent() {}, emitCustomEvent: (name, payload) => { for (const handler of custom[name] ?? []) handler(payload); },
      onNpcDeath() {}, registerCommand() {}, log() {},
    });
  }
});

test("an ordinary casket's roll boosts its uniques for a boosted league character, keeping Entrana's filter", () => {
  // The ordinary Open path's roller (Caskets.TreasureTrails), attached to this api so its
  // "drops:chance" reaches the league. Easy uniques are 8.8% of the pool, 32.6% at 5x: a roll
  // of 0.2 lands past them unboosted and inside them boosted.
  const Caskets = require("../plugins/treasuretrails/trails/Caskets.TreasureTrails");
  Caskets(new Proxy({ core, onItemAction() {}, emitCustomEvent: (name, payload) => ask(name, payload) }, { get: (target, key) => target[key] ?? (() => {}) }));
  const { byName } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
  const TABLES = require("../data/definitions/clue-caskets.json").tables;
  const uniques = new Set(TABLES.easy.entries.filter((row) => /clue uniques$/i.test(row.section)).map((row) => row.item_id));
  const rolled = (player, entrana = false) => Caskets.roll(byName.get("easy"), { player, entrana, rolls: 2, random: () => 0.2 }).map((drop) => drop.itemId);
  const boosted = rolled(character("tr8", "league", 8));
  assert.equal(boosted.length, 2);
  assert.ok(boosted.every((id) => uniques.has(id)), "both rolls are easy clue uniques at 5x");
  assert.ok(rolled(character("main", "main")).every((id) => !uniques.has(id)), "a main character keeps the ordinary odds");
  assert.ok(rolled(character("tr0", "league", 0)).every((id) => !uniques.has(id)), "no relic yet");
  assert.ok(rolled(null).every((id) => !uniques.has(id)), "no player, no boost");
  const shared = new Set(TABLES.easy.entries.filter((row) => /shared/i.test(row.section)).map((row) => row.item_id));
  assert.ok(rolled(character("tr8b", "league", 8), true).every((id) => !uniques.has(id) || shared.has(id)), "Entrana still has no clue uniques");
});

test("the casket roller re-weights the uniques a rule names and leaves the rest", () => {
  const Rolls = require("../plugins/treasuretrails/Rolls.RewardCaskets");
  const table = {
    out_of: 100, rolls: [1, 1],
    entries: [
      { item_id: 1, name: "Coins", section: "Hard clue commons", weight: 99, quantity: [1, 1], noted: false },
      { item_id: 2, name: "Robin hood hat", section: "Hard clue uniques", weight: 1, quantity: [1, 1], noted: false },
    ],
  };
  const multiplier = (row) => (/uniques$/.test(row.section) ? 5 : 1);
  // 0.985 of 100 (98.5) is the coins; of 104 (99 + 5, so 102.4) it is the hat.
  assert.deepEqual(Rolls.rollTable(table, 1, () => 0.985).map((drop) => drop.itemId), [1]);
  assert.deepEqual(Rolls.rollTable(table, 1, () => 0.985, multiplier).map((drop) => drop.itemId), [2]);
  assert.deepEqual(Rolls.rollTable(table, 1, () => 0.5, multiplier).map((drop) => drop.itemId), [1], "the commons' part is unchanged");
});

test("minigame points: only the minigames the passive lists are multiplied; the others ask for other content", () => {
  const points = (player, minigame) => ask("minigame:points", { player, minigame, points: 10 }).points;
  const tr2 = character("tr2m", "league", 2);
  for (const minigame of ["pest-control", "hallowed-sepulchre", "barbarian-assault"]) assert.equal(points(tr2, minigame), 30, minigame);
  for (const minigame of ["wintertodt", "tempoross", "forestry", "last-man-standing", "motherlode-mine"]) assert.equal(points(tr2, minigame), 10, minigame);
});

test("minigame boosts beyond the points: chances, molch pearls, queen kills, favour, Trouble Brewing and the chompy count", () => {
  const tr2 = character("tr2c", "league", 2);
  const points = (player, minigame) => ask("minigame:points", { player, minigame, points: 10 }).points;
  for (const minigame of ["aerial-fishing", "barbarian-assault-queen-kills", "guardians-of-the-rift-pearls", "tai-bwo-wannai-cleanup-favour", "trouble-brewing"]) {
    assert.equal(points(tr2, minigame), 30, minigame);
  }
  assert.equal(points(character("re4v", "league", 4, ECHOES), "vale-totems"), 10, "the Vale offerings are Demonic Pacts' alone");
  const chance = (player, minigame, kind) => ask("minigame:chance", { player, minigame, kind, multiplier: 1 }).multiplier;
  for (const [minigame, kind] of [["motherlode-mine", "golden-nugget"], ["fossil-island", "fossil"], ["mining-guild", "unidentified-minerals"], ["rogues-den", "lobby-safe"]]) {
    assert.equal(chance(tr2, minigame, kind), 3, `${minigame}:${kind}`);
    assert.equal(chance(character("tr7c", "league", 7), minigame, kind), 8);
    assert.equal(chance(character("tr1c", "league", 1), minigame, kind), 1, "below the first boost");
    assert.equal(chance(character("mainc", "main"), minigame, kind), 1);
  }
  assert.equal(chance(tr2, "motherlode-mine", "other"), 1, "only the listed finds");
  const kills = (player) => ask("big-chompy-bird-hunting:kill-credit", { player, kills: 1 }).kills;
  assert.deepEqual([kills(tr2), kills(character("tr5k", "league", 5)), kills(character("tr1k", "league", 1)), kills(character("mainK", "main"))], [3, 5, 1, 1]);
});

test("boosted drops: a revenant kill's uniques and Raging Echoes' ancient artefacts, by the revenant's name", () => {
  const Drops = require("../plugins/npcs/revenants/Drops.Revenants");
  const Revenants = require("../plugins/npcs/revenants/Common.Revenants");
  Revenants.init({ core, emitCustomEvent: (name, payload) => ask(name, payload) });
  const AVARICE = 22557;
  const RELIC = 22305;
  const ETHER = 21820;
  const tr8 = Revenants.dropBoost(character("tr8", "league", 8), "Revenant imp");
  assert.equal(tr8(AVARICE), 5, "Trailblazer Reloaded tier 8: the uniques 5x");
  assert.equal(tr8(22547), 5, "Craw's bow (u)");
  assert.equal(tr8(RELIC), 1, "the artefacts are Raging Echoes' row only");
  assert.equal(tr8(ETHER), 1);
  assert.equal(Revenants.dropBoost(character("main", "main"), "Revenant imp")(AVARICE), 1, "a main character");
  // An imp's unique is 1 in 1100 x 26.667: a draw three times past it is a unique only boosted.
  const rolls = (sequence) => { let n = 0; return () => sequence[n++] ?? 0.999; };
  const unique = (boost) => Drops.rollDrops({ npcId: 7881, combat: 7, random: rolls([0.5, 3 / (1100 * 26.667), 0]), boost })
    .some((drop) => drop.itemId === AVARICE);
  assert.equal(unique(undefined), false, "unboosted: past the unique");
  assert.equal(unique(tr8), true, "boosted 5x: a unique");
  // A dragon's artefact table is 1 of 200 slots; at 5x its boosted rows widen it to 3.6.
  const re4 = Revenants.dropBoost(character("re4", "league", 4, ECHOES), "Revenant dragon");
  assert.equal(re4(RELIC), 5);
  assert.equal(re4(1149), 1, "the dragon med helm is not boosted");
  const artefact = (boost) => Drops.rollDrops({ npcId: 7940, combat: 135, random: rolls([0.5, 0.999, 0.01, 0]), boost })[1].itemId;
  assert.ok(Drops.MAIN.some(([id]) => id === artefact(undefined)), "unboosted: the main table");
  assert.equal(artefact(re4), RELIC, "boosted: the artefact table");
  assert.ok(Drops.MAIN.some(([id]) => id === artefact(tr8)), "Trailblazer Reloaded: the artefacts as they are");
});

test("boosted drops: the Barrows chest's equipment roll", () => {
  const Barrows = require("../plugins/minigames/Barrows.plugin");
  const rules = ask("drops:chance", { player: character("tr8", "league", 8), source: "Barrows", rules: [] }).rules;
  assert.equal(rules.length, 1);
  const boost = (itemId) => rules.reduce((value, rule) => (rule.pattern.test(core.ItemDefinition.forId(itemId).getName()) ? value * rule.multiplier : value), 1);
  assert.equal(boost(4708), 5, "Ahrim's hood");
  assert.equal(boost(995), 1, "coins");
  // Six brothers: 1 in 102 per roll, 5 in 102 boosted; a draw of 0.04 is between them.
  const run = () => ({ killed: [0, 1, 2, 3, 4, 5], points: 1000 });
  const equipment = (chestBoost) => {
    Math.random = () => 0.04;
    try {
      return Barrows._test.rollRewards(run(), false, chestBoost).filter((item) => boost(item.getId()) > 1).length;
    } finally {
      Math.random = realRandom;
    }
  };
  assert.equal(equipment(null), 0, "unboosted: no equipment");
  assert.equal(equipment(boost), 7, "boosted: a piece on each of the seven rolls");
});

test("boosted drops: the raids' unique rolls (Chambers of Xeric, Theatre of Blood, Tombs of Amascut)", () => {
  const leagueApi = { core, emitCustomEvent: (name, payload) => ask(name, payload) };
  const I = core.ItemIdentifiers;
  // Chambers of Xeric: 8,676 points are a 1% roll, 5% for a tier-8 raider.
  const CoxShared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const Cox = require("../plugins/minigames/cox/Rewards.ChambersOfXeric");
  CoxShared.bind(leagueApi);
  const raider = character("cox8", "league", 8);
  const boosts = Cox.uniqueBoosts([raider, character("coxmain", "main")]);
  assert.deepEqual([...boosts], [["cox8", 5]], "only the league raider is boosted");
  assert.equal(Cox.uniqueRolls(8676, () => 0.03), 0, "unboosted: past the 1%");
  assert.equal(Cox.uniqueRolls(8676, () => 0.03, boosts.get("cox8")), 1, "boosted: inside 5%");

  // Theatre of Blood: a deathless Normal run is 1 in 9.1; a draw of 0.3 is a unique only at 5x.
  const TobShared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");
  const Tob = require("../plugins/minigames/tob/Rewards.TheatreOfBlood");
  TobShared.bind(leagueApi);
  const tobRaid = (player) => ({ players: [player], mode: "normal", size: 1, overallTicks: 1e9, member: () => ({ deaths: 0, rooms: { MAIDEN: { damage: 500 } } }) });
  const draws = () => { let n = 0; return () => (n++ === 0 ? 0.3 : 0); };
  assert.equal(Tob.rollRaid(tobRaid(character("tobmain", "main")), draws()).uniqueWinner, null, "unboosted: no unique");
  const tob8 = character("tob8", "league", 8);
  const tob = Tob.rollRaid(tobRaid(tob8), draws());
  assert.equal(tob.uniqueWinner, tob8, "boosted: the unique");
  assert.equal(tob.uniqueId, I.AVERNIC_DEFENDER_HILT);

  // Tombs of Amascut at raid level 300: 4,500 points are a 1% unique, 5% boosted.
  const ToaShared = require("../plugins/minigames/toa/Shared.TombsOfAmascut");
  const Toa = require("../plugins/minigames/toa/Loot.TombsOfAmascut");
  ToaShared.bind(leagueApi);
  const toaRaid = (player) => ({ players: [player], raidLevel: 300, totalDeaths: 0, lootPoints: () => 4500, settings: { isActive: () => false } });
  Math.random = () => 0.03;
  try {
    assert.equal(Toa.rollRaidLoot(toaRaid(character("toamain", "main"))).uniqueWinner, null, "unboosted: no unique");
    const toa8 = character("toa8", "league", 8);
    assert.equal(Toa.rollRaidLoot(toaRaid(toa8)).uniqueWinner, toa8, "boosted: the unique");
  } finally {
    Math.random = realRandom;
  }
});

test("boosted drops: Wintertodt's cart, Tempoross's reward pool and the Rewards Guardian's rare table", () => {
  const leagueApi = { core, emitCustomEvent: (name, payload) => ask(name, payload) };
  const I = core.ItemIdentifiers;
  // Wintertodt: at a draw of 0.003 a search is warm gloves (1/150); at 5x the tome (5/1000) comes first.
  require("../plugins/minigames/wintertodt/Shared.Wintertodt").bind(leagueApi);
  const Wintertodt = require("../plugins/minigames/wintertodt/Rewards.Wintertodt");
  assert.equal(Wintertodt.roll(character("wtmain", "main"), () => 0.003).id, I.WARM_GLOVES, "unboosted");
  const wt8 = character("wt8", "league", 8);
  assert.equal(Wintertodt.roll(wt8, () => 0.003).id, I.TOME_OF_FIRE_EMPTY_, "boosted 5x");
  assert.equal(Wintertodt.dropBoost(wt8)("Phoenix"), 1, "the pet is not on the page");
  assert.equal(Wintertodt.rollCrate(wt8, () => 0.0003).id, I.DRAGON_AXE, "a supply crate's dragon axe too (3 in 10,000 < 5)");

  // Tempoross: at 0.0004 a search is the tome (1/1600); at 5x the dragon harpoon (5/8000) comes first.
  require("../plugins/minigames/tempoross/Shared.Tempoross").bind(leagueApi);
  const Tempoross = require("../plugins/minigames/tempoross/Rewards.Tempoross");
  Math.random = () => 0.0004;
  try {
    assert.equal(Tempoross.roll(character("tempmain", "main")).id, I.TOME_OF_WATER_EMPTY_, "unboosted");
    assert.equal(Tempoross.roll(character("temp8", "league", 8)).id, I.DRAGON_HARPOON, "boosted 5x");
  } finally {
    Math.random = realRandom;
  }

  // Guardians of the Rift: a lantern draw of 0.005 is 3.5 in 700, a hit only boosted.
  require("../plugins/minigames/guardiansoftherift/Shared.GuardiansOfTheRift").bind(leagueApi);
  const Gotr = require("../plugins/minigames/guardiansoftherift/RewardsGuardian.GuardiansOfTheRift");
  const draws = () => { const sequence = [0.9, 0.9, 0.9, 0.005]; let n = 0; return () => sequence[n++] ?? 0.9; };
  Math.random = draws();
  try {
    assert.equal(Gotr.rareReward(character("gotrmain", "main")), null, "unboosted: nothing rare");
    Math.random = draws();
    assert.equal(Gotr.rareReward(character("gotr8", "league", 8))?.item, "abyssal_lantern", "boosted 5x");
  } finally {
    Math.random = realRandom;
  }
});

test("boosted drops: the Gauntlet, Moons of Peril, Fortis Colosseum, Doom of Mokhaiotl and vyre/elf pickpockets", () => {
  const leagueApi = { core, emitCustomEvent: (name, payload) => ask(name, payload) };
  const I = core.ItemIdentifiers;
  const PACTS = 6;
  const main = character("bdmain", "main");
  const dp4 = character("bd4", "league", 4, PACTS);

  // The Gauntlet: a draw of 0.02 is 2.4 in 120 on each crystal seed, a hit only at 5x.
  require("../plugins/minigames/gauntlet/Shared.Gauntlet").bind(leagueApi);
  const Gauntlet = require("../plugins/minigames/gauntlet/Rewards.Gauntlet");
  const seeds = (boost, mode = "regular") => Gauntlet.rollReward({ kind: "completed", mode }, true, () => 0.02, boost)
    .map((item) => item.id).filter((id) => [Gauntlet.ID.WEAPON_SEED, Gauntlet.ID.ARMOUR_SEED, Gauntlet.ID.ENHANCED_SEED].includes(id));
  assert.equal(Gauntlet.dropBoost(main, "regular"), null, "a main character: nothing boosted");
  assert.deepEqual(seeds(null), [], "unboosted: no seed");
  const gauntlet = Gauntlet.dropBoost(dp4, "regular");
  assert.deepEqual(seeds(gauntlet), [Gauntlet.ID.WEAPON_SEED, Gauntlet.ID.ARMOUR_SEED], "boosted 5x: both seeds");
  assert.equal(gauntlet(Gauntlet.ID.YOUNGLLEF), 1, "the pet is not on the page");
  assert.equal(gauntlet(Gauntlet.ID.CLUE_ELITE), 1, "nor the clue");
  assert.equal(Gauntlet.dropBoost(dp4, "corrupted")(Gauntlet.ID.ENHANCED_SEED), 5, "The Corrupted Gauntlet's own row");

  // Moons of Peril: a draw of 0.05 is 2.8 in 56 on the Moon's unique roll, a piece only at 5x.
  const Moons = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  Moons.init(leagueApi);
  const Chest = require("../plugins/bosses/moonsofperil/Chest.MoonsOfPeril");
  const bloodSet = Moons.data.chest.sets.blood.map((key) => I[key]);
  const moonPieces = (player) => {
    Math.random = () => 0.05;
    try {
      return Chest.roll(player, ["blood"]).filter((entry) => bloodSet.includes(entry.id)).length;
    } finally {
      Math.random = realRandom;
    }
  };
  assert.equal(moonPieces(main), 0, "unboosted: the standard table");
  assert.equal(moonPieces(dp4), 1, "boosted 5x: a blood moon piece");
  assert.equal(moonPieces(character("bd4e", "league", 4, ECHOES)), 1, "a Raging Echoes row too");
  assert.equal(moonPieces(character("bd4t", "league", 8)), 0, "not on Trailblazer Reloaded's page");

  // Fortis Colosseum wave 12: echo crystals, fanatic pieces and Tonalztics are 400 of 4,800; at 5x 2,000.
  require("../plugins/minigames/colosseum/Shared.Colosseum").bind(leagueApi);
  const Colosseum = require("../plugins/minigames/colosseum/Loot.Colosseum");
  const colosseum = Colosseum.dropBoost(dp4);
  assert.equal(Colosseum.dropBoost(main), null);
  assert.equal(colosseum(28942), 5, "the echo crystal (the page's echo boots row)");
  assert.equal(colosseum(Colosseum.FANATIC), 5, "any sunfire fanatic piece");
  assert.equal(colosseum(28919), 5, "Tonalztics of ralos (uncharged)");
  assert.equal(colosseum(I.UNCUT_ONYX), 1, "the common rows are not boosted");
  // Demonic Pacts drops the echo crystal as echo boots (its combo boss drops), so either counts.
  const rares = new Set([28942, core.CacheDefinitions.getObjId("echo_boots"), 28919, ...Colosseum.FANATIC_PIECES]);
  const wave12 = (player) => {
    let count = 0;
    for (let k = 0; k < 4800; k++) {
      const draw = (k + 0.5) / 4800;
      if (rares.has(Colosseum.roll(12, player, () => draw)[0].id)) count++;
    }
    return count;
  };
  assert.equal(wave12(main), 400, "unboosted: 1 in 12");
  assert.equal(wave12(dp4), 2000, "boosted 5x: 5 in 12");

  // Doom of Mokhaiotl, a deep delve: 1/180 for a unique; a draw of 0.01 is one only at 5x.
  require("../plugins/bosses/doom/Shared.DoomOfMokhaiotl").bind(leagueApi);
  const Doom = require("../plugins/bosses/doom/Loot.DoomOfMokhaiotl");
  const doom = Doom.dropBoost(dp4);
  assert.equal(Doom.dropBoost(main), null);
  for (const id of [Doom.ITEM.MOKHAIOTL_CLOTH, Doom.ITEM.EYE_OF_AYAK, Doom.ITEM.AVERNIC_TREADS]) assert.equal(doom(id), 5, `unique ${id}`);
  assert.equal(doom(Doom.ITEM.DOM), 1, "the pet is not on the page");
  assert.equal(Doom.rollUnique(9, () => 0.01, null), null, "unboosted: no unique");
  assert.ok(Doom.UNIQUES.some(([id]) => id === Doom.rollUnique(9, () => 0.01, doom)), "boosted 5x: a unique");
  assert.equal(Doom.rollUnique(9, () => 0.0054, null), Doom.ITEM.MOKHAIOTL_CLOTH, "unboosted rolls as before");
  assert.equal(Doom.dropBoost(character("bd4e2", "league", 4, ECHOES)), null, "a Demonic Pacts row only");

  // Pickpocketing: a vyre's blood shard is 1/5000, a Prifddinas elf's teleport seed 1/1024.
  const Pickpocket = require("../plugins/skills/thieving/Pickpocket.Thieving");
  Pickpocket.register(new Proxy({ core, emitCustomEvent: (name, payload) => ask(name, payload) }, { get: (target, key) => (key in target ? target[key] : () => {}) }));
  const vyre = Pickpocket.TARGETS.find((target) => target.key === "vyre");
  const elf = Pickpocket.TARGETS.find((target) => target.key === "elf_prifddinas");
  const has = (loot, id) => loot.some((entry) => entry.id === id);
  assert.equal(has(Pickpocket._test.rollLoot(main, vyre, () => 0.0005), 24777), false, "unboosted: no blood shard");
  assert.equal(has(Pickpocket._test.rollLoot(dp4, vyre, () => 0.0005), 24777), true, "boosted 5x: the blood shard");
  const elfDraws = () => { const sequence = [0.5, 0.002]; let n = 0; return () => sequence[n++] ?? 0.5; };
  assert.equal(has(Pickpocket._test.rollLoot(main, elf, elfDraws()), 23959), false, "unboosted: no teleport seed");
  assert.equal(has(Pickpocket._test.rollLoot(dp4, elf, elfDraws()), 23959), true, "boosted 5x: the teleport seed");
  assert.equal(Pickpocket._test.dropBoost(dp4, elf)("Crystal shard"), 1, "the crystal shard is not on the page");
  const man = Pickpocket.TARGETS.find((target) => target.key === "man");
  assert.equal(Pickpocket._test.dropBoost(dp4, man), null, "a target without a row asks nothing");

  // A world without the league mode: nobody answers "drops:chance", so every roll is as before.
  const plainApi = { core, emitCustomEvent() {} };
  require("../plugins/minigames/gauntlet/Shared.Gauntlet").bind(plainApi);
  Moons.init(plainApi);
  require("../plugins/minigames/colosseum/Shared.Colosseum").bind(plainApi);
  require("../plugins/bosses/doom/Shared.DoomOfMokhaiotl").bind(plainApi);
  Pickpocket.register(new Proxy(plainApi, { get: (target, key) => (key in target ? target[key] : () => {}) }));
  assert.equal(Gauntlet.dropBoost(dp4, "regular"), null);
  assert.equal(moonPieces(dp4), 0);
  assert.equal(wave12(dp4), 400);
  assert.equal(Doom.dropBoost(dp4), null);
  assert.equal(has(Pickpocket._test.rollLoot(dp4, vyre, () => 0.0005), 24777), false);
});

test("boosted drops: the minigames' own rare finds (minigame:chance), by their Boosted drops rows", () => {
  const chance = (player, minigame, kind, multiplier = 1) => ask("minigame:chance", { player, minigame, kind, multiplier }).multiplier;
  const tr8 = character("mc8", "league", 8);
  assert.equal(chance(tr8, "pyramid-plunder", "pharaohs-sceptre"), 5, "Pyramid plunder's sceptre, 5x at tier 8");
  assert.equal(chance(tr8, "hallowed-sepulchre", "ring-of-endurance"), 5, "the Grand Hallowed Coffin's ring");
  assert.equal(chance(tr8, "fishing-trawler", "angler-outfit"), 5, "Fishing Trawler's angler pieces");
  assert.equal(chance(tr8, "tai-bwo-wannai-cleanup", "gout-tuber"), 5, "Tai Bwo Wannai's gout tuber");
  assert.equal(chance(tr8, "hallowed-sepulchre", "strange-lockpick"), 1, "the lockpick is not on the page");
  assert.equal(chance(tr8, "aerial-fishing", "golden-tench"), 1, "the golden tench is not on Trailblazer Reloaded's page");
  assert.equal(chance(character("mc4e", "league", 4, ECHOES), "aerial-fishing", "golden-tench"), 5, "a Raging Echoes row");
  assert.equal(chance(character("mc1", "league", 1), "pyramid-plunder", "pharaohs-sceptre", 1.5), 3, "multiplies what others gave");
  assert.equal(chance(character("mcmain", "main"), "pyramid-plunder", "pharaohs-sceptre"), 1, "a main character");
  // Through the plugin's own question: Pyramid Plunder's sceptre roll.
  const Plunder = require("../plugins/minigames/pyramidplunder/Common.PyramidPlunder");
  Plunder.bind({ core, emitCustomEvent: (name, payload) => ask(name, payload) });
  assert.equal(Plunder.sceptreMultiplier(character("ppmain", "main")), 1);
  assert.equal(Plunder.sceptreMultiplier(character("pp8", "league", 8)), 5);
});


test("Demonic Pacts master access bypasses only the master's levels", () => {
  const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
  Tasks.init({ core, emitCustomEvent(name, request) {
    for (const handler of custom[name] ?? []) handler(request);
  } });
  const master = { combat: 70, slayer: 50 };
  const league = character("lowpacts", "league", 0, 6);
  assert.equal(Tasks.meetsMaster(league, master), true, "a starting Demonic Pacts character can use its master");
  for (const [profile, type] of [["main", 6], ["league", 4], ["league", 5]]) {
    const ordinary = character("lowother", profile, 0, type);
    assert.equal(Tasks.meetsMaster(ordinary, master), false, `${profile}/${type} keeps master requirements`);
    for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
      ordinary.getSkillManager().setLevel(skill, 99);
    }
    assert.equal(Tasks.meetsMaster(ordinary, master), false, "combat alone does not bypass Slayer");
    ordinary.getSkillManager().setLevel(core.Skill.SLAYER, 50);
    assert.equal(Tasks.meetsMaster(ordinary, master), true, "meeting both requirements still works");
  }
});

test("boosted drops: a Desert Treasure II boss's unique and orb stages, by their rows' names", () => {
  const dump = require("../data/definitions/npc-drops.json");
  const PACTS = 6;
  const main = character("dt2main", "main");
  const dp4 = character("dt2dp4", "league", 4, PACTS); // 5x
  // The ordered chain's state, as ForgottenFourRewards provides it: a fresh one for each roll.
  (custom["npc-drops:reward-state"] ??= []).push((event) => { if (!event.handled) { event.state = {}; event.handled = true; } });
  (custom["npc-drops:reward-state-commit"] ??= []).push((event) => { event.committed = true; });
  const GOLD_RING = 1635; // the vestige's first hit
  const ORB = 28334; // Awakener's orb
  for (const [boss, tableId] of [["The Whisperer", "the_whisperer"], ["Duke Sucellus", "duke_sucellus"], ["The Leviathan", "the_leviathan"], ["Vardorvis", "vardorvis"]]) {
    const table = dump.tables[tableId];
    const unique = table.reward_chain.stages.find((stage) => stage.key === "tradeable_uniques");
    // A draw halfway to the boosted chance: a hit at 5x, a miss at 1x.
    const draw = 2.5 * unique.weight / unique.out_of;
    const plain = dropsAt(table, main, draw, boss);
    const boosted = dropsAt(table, dp4, draw, boss);
    const uniqueIds = new Set([GOLD_RING, ...unique.entries.map((entry) => entry.item_id)]);
    assert.equal(plain.some((id) => uniqueIds.has(id)), false, `${boss} unboosted: no unique`);
    assert.equal(boosted.some((id) => uniqueIds.has(id)), true, `${boss} boosted 5x: the unique stage hits`);
  }
  // The orb stage on its own (the Whisperer's 1/34), so the unique stage before it can't take the draw.
  const whisperer = dump.tables.the_whisperer;
  const orbStage = whisperer.reward_chain.stages.find((stage) => stage.key === "orb");
  const orbOnly = { ...whisperer, reward_chain: { ...whisperer.reward_chain, stages: [orbStage] } };
  assert.equal(dropsAt(orbOnly, main, 2.5 / 34, "The Whisperer").includes(ORB), false, "the orb unboosted: 1/34");
  assert.equal(dropsAt(orbOnly, dp4, 2.5 / 34, "The Whisperer").includes(ORB), true, "the orb boosted 5x: 5/34");
});

test("an ordered reward stage with only some rows boosted grows by their share, and picks them by their boosted weight", () => {
  const dp4 = character("partial", "league", 4, 6);
  (custom["npc-drops:reward-state"] ??= []).push((event) => { if (!event.handled) { event.state = {}; event.handled = true; } });
  (custom["npc-drops:reward-state-commit"] ??= []).push((event) => { event.committed = true; });
  const table = {
    table_id: "partial_stage", wiki_page: "Abyssal demon", entries: [],
    reward_chain: { type: "ordered_exclusive", state_domain: "partial_stage", stages: [{
      key: "rare", weight: 1, out_of: 100, main_max_roll: 2,
      entries: [{ item_id: 4151, name: "Abyssal whip", quantity: [1, 1], weight: 1 }, { item_id: 995, name: "Coins", quantity: [1, 1], weight: 1 }],
    }] },
  };
  // One of two equal rows at 5x: the stage is (5 + 1) / 2 = 3 times as likely, 3/100, and the whip 5 of the 6.
  assert.deepEqual(dropsAt(table, dp4, 0.029), [4151], "inside 3/100, at the start of the stage: the whip");
  assert.deepEqual(dropsAt(table, dp4, 0.031), [], "past 3/100: nothing");
  const main = character("partialmain", "main");
  assert.deepEqual(dropsAt(table, main, 0.009), [4151], "unboosted: 1/100, the rows half and half");
  assert.deepEqual(dropsAt(table, main, 0.011), []);
});

test("boosted drops: Hunter's own rares (the loot sacks' rares, the tecu salamander, the crystal impling's elven signet)", () => {
  const C = require("../plugins/skills/hunter/Context.Hunter");
  const previous = { api: C.H.api, core: C.H.core };
  C.H.api = { core, emitCustomEvent: (name, payload) => ask(name, payload) };
  C.H.core = core;
  const I = core.ItemIdentifiers;
  const main = character("hmain", "main");
  const dp4 = character("hdp4", "league", 4, 6); // 5x
  const at = (value, body) => {
    Math.random = () => value;
    try { return body(); } finally { Math.random = realRandom; }
  };
  try {
    // A loot sack's rare rolls are each 1/50: a draw of 0.05 is 2.5 in 50, inside 5 in 50 only.
    const Rumours = require("../plugins/skills/hunter/Rumours.Hunter");
    const rares = [I.ENHANCED_QUETZAL_WHISTLE_BLUEPRINT, I.HUNTSMANS_KIT, I.GUILD_HUNTER_HEADWEAR];
    const sackRares = (player) => at(0.05, () => Rumours.sackRewards(player, "adept")).map(([id]) => id).filter((id) => rares.includes(id));
    assert.deepEqual(sackRares(main), [], "unboosted: no rare at 2.5 in 50");
    assert.deepEqual(sackRares(dp4), rares, "boosted 5x: the blueprint, the kit and the outfit piece");

    // The tecu salamander: 1/1,000; a draw of 0.0025 is 2.5 in 1,000.
    const Traps = require("../plugins/skills/hunter/Traps.Hunter");
    const tecu = (player) => at(0.0025, () => Traps.catchRewards({ kind: "tecu", player, creature: { loot: [[I.IMMATURE_TECU_SALAMANDER, 1]], npc: -1 } }))[0][0];
    assert.equal(tecu(main), I.IMMATURE_TECU_SALAMANDER, "unboosted: the immature one");
    assert.equal(tecu(dp4), I.TECU_SALAMANDER, "boosted 5x: an adult tecu salamander");

    // The elven signet: 1/128; a draw of 0.02 is 2.56 in 128.
    const Catching = require("../plugins/skills/hunter/Catching.Hunter");
    const signet = (player) => at(0.02, () => Catching.rewards(player, { key: "CRYSTAL" })).some(([id]) => id === I.ELVEN_SIGNET);
    assert.equal(signet(main), false, "unboosted: no signet at 2.56 in 128");
    assert.equal(signet(dp4), true, "boosted 5x: the elven signet");
    assert.equal(signet(character("hre4", "league", 4, ECHOES)), true, "Raging Echoes' page lists it too");
  } finally {
    Object.assign(C.H, previous);
  }
});

test("combo boss drops: Raging Echoes and Demonic Pacts drop each part as its finished item, for their characters only", () => {
  const DATA = require("../plugins/modes/data/league-combo-drops.json");
  const id = (gameval) => core.CacheDefinitions.getObjId(gameval);
  // No relic yet: the swap is the league's, not a tier's.
  const players = { 4: character("combo4", "league", 0, TRAILBLAZER), 5: character("combo5", "league", 0, ECHOES), 6: character("combo6", "league", 0, 6) };
  const main = character("combomain", "main");
  const npcNamed = (name) => ({ getDefinition: () => ({ getName: () => name }) });
  assert.equal(DATA.items.length, 25);
  for (const { source, part, finished, leagues, npcs } of DATA.items) {
    assert.ok(id(part) > 0 && id(finished) > 0, `${source}: ${part} and ${finished} are in the cache`);
    const npc = npcs ? npcNamed(npcs[0]) : undefined;
    const roll = (player) => ask("npc-drops:roll", { player, npc, drops: [{ itemId: id(part), amount: 3, noted: true }] }).drops[0];
    for (const league of [4, 5, 6]) {
      const expected = leagues.includes(league) ? { itemId: id(finished), amount: 1, noted: false } : { itemId: id(part), amount: 3, noted: true };
      assert.deepEqual(roll(players[league]), expected, `${source} in league ${league}`);
    }
    if (!npcs) {
      const league = players[leagues.at(-1)];
      assert.deepEqual(ask("drops:rolled", { player: league, source, drops: [{ id: id(part), amount: 1 }] }).drops[0], { id: id(finished), amount: 1 }, `${source} on "drops:rolled"`);
    }
    assert.equal(roll(main).itemId, id(part), `${source}: a main character keeps the part`);
  }
  // Raging Echoes finishes the hydra tail from the Alchemical Hydra only; Demonic Pacts from ordinary hydras too.
  const tail = (league, name) => ask("npc-drops:roll", { player: players[league], npc: npcNamed(name), drops: [{ itemId: id("hydra_tail"), amount: 1 }] }).drops[0].itemId;
  assert.equal(tail(6, "Alchemical Hydra"), id("bonecrusher_necklace"));
  assert.equal(tail(6, "Hydra"), id("bonecrusher_necklace"));
  assert.equal(tail(5, "Hydra"), id("hydra_tail"));
  assert.deepEqual(ask("npc-drops:roll", { player: players[6], drops: [{ itemId: core.ItemIdentifiers.COINS, amount: 500 }] }).drops[0], { itemId: core.ItemIdentifiers.COINS, amount: 500 }, "other loot is untouched");
});

test("combo boss drops through the rollers: the Theatre of Blood's avernic defender, the Colosseum's echo boots, the Chambers' kodai wand", () => {
  const leagueApi = { core, emitCustomEvent: (name, payload) => ask(name, payload) };
  const I = core.ItemIdentifiers;
  const dp = () => character(`roller${Math.floor(realRandom() * 1e6)}`, "league", 0, 6);
  const main = () => character(`rollermain${Math.floor(realRandom() * 1e6)}`, "main");

  // The Theatre of Blood: a draw of 0 is a unique, the first of the table (the avernic defender hilt).
  const TobShared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");
  const Tob = require("../plugins/minigames/tob/Rewards.TheatreOfBlood");
  TobShared.bind(leagueApi);
  const tobRaid = (player) => ({ players: [player], mode: "normal", size: 1, overallTicks: 1e9, member: () => ({ deaths: 0, rooms: { MAIDEN: { damage: 500 } } }) });
  const tob = (player) => {
    const { loot, uniqueId } = Tob.rollRaid(tobRaid(player), () => 0);
    return [uniqueId, loot.get(player)[0].id];
  };
  assert.deepEqual(tob(main()), [I.AVERNIC_DEFENDER_HILT, I.AVERNIC_DEFENDER_HILT]);
  assert.deepEqual(tob(dp()), [I.AVERNIC_DEFENDER, I.AVERNIC_DEFENDER], "the avernic defender, in the loot and the announcement");

  // Fortis Colosseum wave 12: the first draw that lands on an echo crystal for a main character lands on it
  // for an unboosted league character too (no relic: the same weights), and is the echo boots there.
  require("../plugins/minigames/colosseum/Shared.Colosseum").bind(leagueApi);
  const Colosseum = require("../plugins/minigames/colosseum/Loot.Colosseum");
  const ECHO_CRYSTAL = core.CacheDefinitions.getObjId("echo_crystal");
  const ECHO_BOOTS = core.CacheDefinitions.getObjId("echo_boots");
  const plain = main();
  let draw = null;
  for (let k = 0; k < 4800 && draw === null; k++) {
    const at = (k + 0.5) / 4800;
    const [first] = Colosseum.roll(12, plain, () => at);
    if (first.id === ECHO_CRYSTAL && first.amount > 1) draw = at;
  }
  assert.ok(draw !== null, "wave 12 drops a stack of echo crystals somewhere");
  assert.deepEqual(Colosseum.roll(12, dp(), () => draw)[0], { id: ECHO_BOOTS, amount: 1 }, "one pair of echo boots for the stack");

  // The Chambers of Xeric: a raid whose points make one unique roll; a draw of 0 gives the first unique, then
  // the kodai insignia is forced by its weight's place.
  const CoxShared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const Cox = require("../plugins/minigames/cox/Rewards.ChambersOfXeric");
  CoxShared.bind(leagueApi);
  const kodaiAt = (() => {
    const total = Cox.UNIQUES.reduce((sum, entry) => sum + entry.weight[0], 0);
    let before = 0;
    for (const entry of Cox.UNIQUES) {
      if (entry.id === I.KODAI_INSIGNIA) return (before + entry.weight[0] / 2) / total;
      before += entry.weight[0];
    }
    return null;
  })();
  assert.ok(kodaiAt !== null);
  const cox = (player) => {
    const name = player.getUsername();
    const raid = { players: [player], original: [name], challenge: false, points: new Map([[name, 8676]]), totalPoints: 8676, pointsOf: () => 8676 };
    // uniqueRolls' draw, the receiver's, then the item's; 0.99 for everything after.
    const draws = [0, 0, kodaiAt];
    Math.random = () => (draws.length ? draws.shift() : 0.99);
    try {
      Cox.generate(raid, false);
    } finally {
      Math.random = realRandom;
    }
    return raid.rewards.get(name).map((entry) => entry.id);
  };
  assert.ok(cox(main()).includes(I.KODAI_INSIGNIA), "a main character: the insignia");
  const wand = cox(dp());
  assert.ok(wand.includes(I.KODAI_WAND) && !wand.includes(I.KODAI_INSIGNIA), "Demonic Pacts: the kodai wand");

  // Demonic Pacts' Challenge Mode: the two scrolls weigh 5, not the main game's 12.
  const weights = (player, challenge) => {
    const table = { player, challenge, weights: {} };
    for (const handler of custom["cox:unique-weights"] ?? []) handler(table);
    return table.weights;
  };
  assert.deepEqual(weights(dp(), true), { 21034: 5, 21079: 5 });
  assert.deepEqual(weights(dp(), false), {});
  assert.deepEqual(weights(main(), true), {});
  const scroll = (player) => {
    const name = player.getUsername();
    const raid = { players: [player], original: [name], challenge: true, duration: 1, points: new Map([[name, 8676]]), totalPoints: 8676, pointsOf: () => 8676 };
    // The item's draw just past the reweighted arcane scroll: a twisted buckler here, still the arcane scroll unweighted.
    const rest = Cox.UNIQUES.reduce((sum, entry) => sum + entry.weight[1], 0) - 24;
    const draws = [0, 0, 11 / (rest + 10)];
    Math.random = () => (draws.length ? draws.shift() : 0.99);
    try {
      Cox.generate(raid, false);
    } finally {
      Math.random = realRandom;
    }
    return raid.rewards.get(name).map((entry) => entry.id);
  };
  assert.ok(scroll(main()).includes(21034) || scroll(main()).includes(21079));
  assert.ok(scroll(dp()).includes(21000), "the buckler");
});

test("slayer: Bigger and Badder bought before Trailblazer Reloaded tier 4 refunds 150 points once (Wiki, TR relics, tier 4)", () => {
  let bought = true;
  const granted = [];
  const has = (request) => { if (request.name === "Bigger and Badder") request.unlocked = bought; };
  const grant = (request) => granted.push([request.player.getUsername(), request.points]);
  custom["slayer:has-unlock"] = [has];
  custom["slayer:grant-points"] = [grant];
  try {
    // Login fires before Slayer restores the saved purchase: nothing is bought yet, then it is restored.
    laterTasks.length = 0; // other tests' logins
    bought = false;
    const saved = character("refundsaved", "league", 4);
    ask("league:login", { player: saved });
    bought = true;
    runLater();
    assert.deepEqual(granted, [["refundsaved", 150]], "the login refund waits for the restored unlock");
    granted.length = 0;
    const tr4 = character("refund4", "league", 4);
    ask("league:login", { player: tr4 });
    ask("league:login", { player: tr4 });
    ask("league:relic-unlocked", { player: tr4 });
    runLater();
    assert.deepEqual(granted, [["refund4", 150]], "once");
    const tr3 = character("refund3", "league", 3);
    ask("league:login", { player: tr3 });
    runLater();
    assert.equal(granted.length, 1, "tier 3 is below the passive");
    ask("league:login", { player: character("refundre", "league", 4, ECHOES) });
    runLater();
    ask("league:login", { player: character("refundmain", "main") });
    runLater();
    assert.equal(granted.length, 1, "Raging Echoes gets it free with no refund; a main character none");
    bought = false;
    const late = character("refundlate", "league", 4);
    ask("league:relic-unlocked", { player: late });
    bought = true; // bought after the tier
    ask("league:relic-unlocked", { player: late });
    ask("league:login", { player: late });
    runLater();
    assert.equal(granted.length, 1, "bought after the tier: no refund");
    bought = false;
    ask("league:login", { player: character("refundnone", "league", 4) });
    runLater();
    assert.equal(granted.length, 1, "nothing bought, nothing refunded");
  } finally {
    delete custom["slayer:has-unlock"];
    delete custom["slayer:grant-points"];
  }
});

test("Raging Echoes' respawnable items come back three times as fast, as its NPCs do", (t) => {
  const Common = require("../plugins/modes/league/Common.LeagueMode");
  const wait = (world) => {
    t.mock.method(Common.api, "getPluginConfig", (key, fallback) => (key === "league:type" ? world : fallback));
    const request = { ticks: 60 };
    for (const handler of custom["ground-item:respawn"]) handler(request);
    t.mock.restoreAll();
    return request.ticks;
  };
  assert.equal(wait(5), 20);
  assert.equal(wait(4), 60);
});

test("Nightmare Zone and Last Man Standing are shut in every league but Shattered Relics and Twisted", () => {
  const shut = (name, profile, type, minigame) => {
    const request = { player: character(name, profile, 0, type), minigame, closed: false };
    for (const handler of custom["minigame:closed"]) handler(request);
    return request.closed;
  };
  assert.equal(shut("closedecho", "league", 5, "nightmare-zone"), true);
  assert.equal(shut("closedpacts", "league", 6, "last-man-standing"), true);
  assert.equal(shut("closedreloaded", "league", 4, "nightmare-zone"), true);
  assert.equal(shut("closedtrail", "league", 2, "last-man-standing"), true);
  assert.equal(shut("closedshattered", "league", 3, "nightmare-zone"), false);
  assert.equal(shut("closedmain", "main", 5, "last-man-standing"), false);
  assert.equal(shut("closedother", "league", 5, "pest-control"), false);
});

test("no league has Sailing: boarding is refused for a league character, not for a main one", () => {
  const board = (name, profile) => {
    const request = { player: character(name, profile, 0, 6), dock: null, allow: true, reason: null };
    for (const handler of custom["sailing:can-board"]) handler(request);
    return request.allow;
  };
  assert.equal(board("nosailing", "league"), false);
  assert.equal(board("sailor", "main"), true);
});

test("joining Demonic Pacts completes \"I was here first!\"; other leagues do not", () => {
  const asked = [];
  custom["combat-achievements:complete"] = [({ task, silent }) => asked.push(silent ? task : `${task} (announced)`)];
  for (const [name, type] of [["herefirstpacts", 6], ["herefirstecho", 5]]) {
    const player = character(name, "league", 0, type);
    asked.length = 0;
    for (const handler of custom["league:login"]) handler({ player, league: type });
    runLater();
    assert.equal(asked.includes("I was here first!"), type === 6, name);
  }
});
