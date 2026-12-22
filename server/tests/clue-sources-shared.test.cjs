// Run after `yarn build`: node --test tests/clue-sources-shared.test.cjs
// Every source that rolls a clue gives what the shared clue services answer (treasuretrails/Capacity.ClueCapacity.js):
// a scroll box once boxes are unlocked, by X Marks the Spot or by a league's passive, and nothing past the tier's cap.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { GameConstants } = require("../dist/game/GameConstants");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const realRandom = Math.random;
let core;
let next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "LeagueMode:enabled": true, "league:type": 4 };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

function character(t, unlocked) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`cluesource${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  player.lines = [];
  player.sendMessage = (line) => { player.lines.push(line); };
  if (unlocked === "quest") {
    const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "x_marks_the_spot");
    assert.equal(quest.complete(player, { scroll: false, announce: false }), true);
    player.getInventory().resetItems();
  }
  if (unlocked === "league") {
    player.setProfile("league");
    player.setAttribute("league:type", 4);
    player.setAttribute("league:relics", { 0: 1 });
  }
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

/** `roll` with every draw at 0, or at `draws` first. */
function drawing(roll, ...draws) {
  Math.random = () => draws.shift() ?? 0;
  try { return roll(); } finally { Math.random = realRandom; }
}

const nameOf = (id) => core.ItemDefinition.forId(id).getName();
const isClue = (id) => /^(Clue |Scroll box)/.test(nameOf(id));
const carried = (player) => player.getInventory().getValidItems().map((item) => [item.getId(), item.getAmount()]);
/** What a source hands straight to the inventory, taken out again. */
function taken(player, give) {
  const held = new Map(carried(player));
  give();
  const gained = carried(player).map(([id, amount]) => [id, amount - (held.get(id) ?? 0)]).filter(([, amount]) => amount > 0);
  for (const [id, amount] of gained) player.getInventory().deleteNumber(id, amount);
  return gained;
}
function handlers(attach) {
  const items = {};
  attach({ onItemAction: (name, actions) => { items[name] = actions; }, onObjectInteraction() {}, onItemOnObject() {}, onNpcInteraction() {} });
  return items;
}

/** Each source with a certain clue: [tier, plain form, player => [[id, amount], ...]]. */
const SOURCES = {
  "impling jar": ["hard", "Clue scroll", (p) => drawing(() => require("../plugins/skills/hunter/Catching.Hunter").rewards(p, { key: "NINJA" }))],
  "bird house": ["elite", "Clue nest", (p) => drawing(() => require("../plugins/skills/hunter/Birdhouses.Hunter").loot(p, { tier: 8 }))],
  "aerial fishing": ["elite", "Clue bottle", (p) => taken(p, () => drawing(() => require("../plugins/skills/hunter/Aerial.Hunter").rollClues(p)))],
  "drift net": ["medium", "Clue bottle", (p) => drawing(() => require("../plugins/skills/hunter/DriftNets.Hunter").rewards(p, 1), 0.5)],
  "H.A.M. pickpocket": ["easy", "Clue scroll", (p) => {
    const Pickpocket = require("../plugins/skills/thieving/Pickpocket.Thieving");
    return Pickpocket._test.rollLoot(p, Object.values(Pickpocket.TARGETS).find((target) => target.key === "ham"), () => 0).map((item) => [item.id, item.amount]);
  }],
  "Rogues' chest": ["hard", "Clue scroll", (p) => require("../plugins/items/WildernessChests.plugin")._test.roguesLoot(p, true, () => 0).loot
    .map((item) => [item.getId(), item.getAmount()])],
  "Tombs of Amascut": ["elite", "Clue scroll", (p) => {
    const Loot = require("../plugins/minigames/toa/Loot.TombsOfAmascut");
    drawing(() => Loot.rollRaidLoot({ players: [p], raidLevel: 300, totalDeaths: 1, lootPoints: () => 20000, settings: { isActive: () => false } }));
    return Loot.lootOf(p).map((item) => [item.id, item.amount]);
  }],
  "Theatre of Blood": ["elite", "Clue scroll", (p) => require("../plugins/minigames/tob/Rewards.TheatreOfBlood").rollRaid({ players: [p], mode: "normal", size: 1,
    overallTicks: 1e9, member: () => ({ deaths: 0, rooms: { MAIDEN: { damage: 500 } } }) }, () => 0).loot.get(p).map((item) => [item.id, item.amount])],
  "Chambers of Xeric": ["elite", "Clue scroll", (p) => {
    const name = p.getUsername();
    const raid = { players: [p], original: [name], challenge: false, totalPoints: 0, points: new Map([[name, 0]]), pointsOf: () => 0 };
    drawing(() => require("../plugins/minigames/cox/Rewards.ChambersOfXeric").generate(raid, false));
    return [...raid.rewards.get(name)].map((item) => [item.id, item.amount]);
  }],
  "Fractured Archive": ["elite", "Clue scroll", (p) => {
    const Vault = require("../plugins/minigames/tfa/Vault.FracturedArchive");
    return Vault.toEntries(drawing(() => Vault.rollLoot(p))).entries.map((item) => [item.id, item.amount]);
  }],
  "Tempoross casket": ["hard", "Clue scroll", (p) => taken(p, () => {
    const { Casket } = handlers(require("../plugins/minigames/tempoross/Rewards.Tempoross").attachRewards);
    const { CASKET } = require("../plugins/minigames/tempoross/Shared.Tempoross").ITEM;
    drawing(() => Casket.Open({ player: p, itemId: CASKET }));
  })],
  "intricate pouch": ["hard", "Clue scroll", (p) => taken(p, () => {
    const { attach } = require("../plugins/minigames/guardiansoftherift/RewardsGuardian.GuardiansOfTheRift");
    const open = handlers(attach)["Intricate pouch"].Open;
    p.getInventory().add(new core.Item(core.CacheDefinitions.getObjId("gotr_intricate_pouch"), 1), false);
    drawing(() => open({ player: p }));
  })],
  "giant's chest": ["beginner", "Clue scroll", (p) => {
    const dropped = [];
    const manager = core.ItemOnGroundManager;
    const { registerLocation } = manager;
    manager.registerLocation = (_, item) => { dropped.push([item.getId(), item.getAmount()]); };
    try {
      const { lairs } = require("../plugins/bosses/giantlairs/Common.GiantLairs");
      require("../plugins/bosses/giantlairs/Lair.GiantLairs").dropLoot({ player: p, lair: lairs[0], area: null },
        [{ itemId: core.ItemIdentifiers.CLUE_SCROLL_BEGINNER_, amount: 1 }]);
    } finally { manager.registerLocation = registerLocation; }
    return dropped;
  }],
  // The clue's row starts 45 into the bronze table's 98.56.
  "shade chest": ["easy", "Clue scroll", (p) => {
    const loot = drawing(() => require("../plugins/minigames/shadesofmortton/Catacombs.ShadesOfMortton").rollLoot("bronze", p), 46 / 98.56);
    return loot ? [[loot.id, loot.amount]] : [];
  }],
  // Their rows name the item `id`; the drop goes through npc-drops:roll.
  "Gauntlet and Doom rows": ["elite", "Clue scroll", (p) => {
    const drops = [{ id: core.ItemIdentifiers.CLUE_SCROLL_ELITE_, amount: 1 }];
    PM.emitCustomEvent("npc-drops:roll", { player: p, drops });
    return drops.map((item) => [item.id, item.amount]);
  }],
};

const clueOf = (rolled, tier) => rolled.filter(([id]) => isClue(id) && nameOf(id).endsWith(`(${tier})`)).map(([id, amount]) => `${nameOf(id)} x${amount}`);

for (const [source, [tier, plain, roll]] of Object.entries(SOURCES)) {
  const box = () => core.ItemIdentifiers[`SCROLL_BOX_${tier.toUpperCase()}_`];
  const hold = (p, amount) => p.getInventory().add(new core.Item(box(), amount), false);

  test(`${source}: the plain clue before boxes are unlocked, none while one is held`, (t) => {
    const p = character(t, null);
    assert.deepEqual(clueOf(roll(p), tier), [`${plain} (${tier}) x1`]);
    hold(p, 1);
    assert.deepEqual(clueOf(roll(p), tier), []);
  });

  test(`${source}: a scroll box after X Marks the Spot, up to the tier's cap`, (t) => {
    const p = character(t, "quest");
    assert.deepEqual(clueOf(roll(p), tier), [`Scroll box (${tier}) x1`]);
    hold(p, 1);
    assert.deepEqual(clueOf(roll(p), tier), [`Scroll box (${tier}) x1`], "one held, two allowed");
    hold(p, 1);
    assert.deepEqual(clueOf(roll(p), tier), [], "two held");
  });

  test(`${source}: always a scroll box, without a cap, under the league passive`, (t) => {
    const p = character(t, "league");
    hold(p, 7);
    assert.deepEqual(clueOf(roll(p), tier), [`Scroll box (${tier}) x1`]);
  });
}

test("a raid clue the player can hold no more of is mentioned once, with the tier's warning on", (t) => {
  const p = character(t, "quest");
  p.getInventory().add(new core.Item(core.ItemIdentifiers.SCROLL_BOX_ELITE_, 2), false);
  p.getPacketSender().sendVarbit(10724, 1);
  SOURCES["Tombs of Amascut"][2](p);
  assert.deepEqual(p.lines.filter((line) => /suspicion/.test(line)), ["You have a sneaking suspicion that you would have received an elite scroll box."]);
});

test("the Rogues' chest gives its prayer potion in place of a clue past the cap", (t) => {
  const p = character(t, "quest");
  p.getInventory().add(new core.Item(core.ItemIdentifiers.SCROLL_BOX_HARD_, 2), false);
  assert.equal(SOURCES["Rogues' chest"][2](p).at(-1)[0], core.ItemIdentifiers.PRAYER_POTION_2_);
});

const DriftNets = () => require("../plugins/skills/hunter/DriftNets.Hunter");
/** Three shoals that all roll a clue: no fossil (0.5), then the 1 in 600 (0). */
const threeClues = (p) => drawing(() => DriftNets().rewards(p, 3), 0.5, 0, 0.5, 0, 0.5, 0).map(([id]) => nameOf(id));

test("a drift net's clues fill the cap within one harvest", (t) => {
  assert.deepEqual(threeClues(character(t, null)), ["Clue bottle (medium)", "Pufferfish", "Pufferfish"]);
  const quest = character(t, "quest");
  assert.deepEqual(threeClues(quest), ["Scroll box (medium)", "Scroll box (medium)", "Pufferfish"]);
  quest.getInventory().add(new core.Item(core.ItemIdentifiers.SCROLL_BOX_MEDIUM_, 1), false);
  assert.deepEqual(threeClues(quest), ["Scroll box (medium)", "Pufferfish", "Pufferfish"]);
  assert.deepEqual(threeClues(character(t, "league")), Array(3).fill("Scroll box (medium)"));
});

test("a kill's beginner clue follows a cap lifted by the league passive", (t) => {
  const { CLUE_SCROLL_BEGINNER_, SCROLL_BOX_BEGINNER_ } = core.ItemIdentifiers;
  const killWithSevenHeld = (unlocked) => {
    const p = character(t, unlocked);
    p.getInventory().add(new core.Item(SCROLL_BOX_BEGINNER_, 7), false);
    const drops = [{ itemId: CLUE_SCROLL_BEGINNER_, amount: 1 }];
    PM.emitCustomEvent("npc-drops:roll", { player: p, drops });
    return drops.map((drop) => drop.itemId);
  };
  assert.deepEqual(killWithSevenHeld("league"), [SCROLL_BOX_BEGINNER_]);
  assert.deepEqual(killWithSevenHeld("quest"), []);
});

test("mining and fishing name a boxed clue in a spam line", (t) => {
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => true);
  const linesOf = (unlocked, roll) => {
    const p = character(t, unlocked);
    const lines = [];
    t.mock.method(p.getPacketSender(), "sendTypedMessage", (type, line) => { lines.push([type, line]); return p.getPacketSender(); });
    roll(p);
    return lines;
  };
  const mine = (p) => require("../plugins/skills/mining/ClueGeodes.Mining").rollClueGeodes({ player: p, skill: core.Skill.MINING, petBase: 741600 }, () => 0);
  const fish = (p) => require("../plugins/skills/fishing/ClueBottles.Fishing").rollClueBottles(p, 741600, () => 0);
  const { SPAM } = core.ChatType;
  // One line for each of the five tiers rolled.
  assert.deepEqual(linesOf(null, mine), Array(5).fill([SPAM, "You find a clue geode!"]));
  assert.deepEqual(linesOf("quest", mine), Array(5).fill([SPAM, "You find a scroll box!"]));
  assert.deepEqual(linesOf(null, fish), Array(5).fill([SPAM, "You catch a clue bottle!"]));
  assert.deepEqual(linesOf("quest", fish), Array(5).fill([SPAM, "You catch a scroll box!"]));
});

test("a stack of scroll boxes needs a free slot to open one", (t) => {
  const p = character(t, "quest");
  const { SCROLL_BOX_EASY_, POT } = core.ItemIdentifiers;
  const inventory = p.getInventory();
  inventory.add(new core.Item(SCROLL_BOX_EASY_, 2), false);
  while (inventory.getFreeSlots() > 0) inventory.add(new core.Item(POT, 1), false);
  p.lines.length = 0;
  PM.emitItemAction({ player: p, item: inventory.getItems()[0], itemId: SCROLL_BOX_EASY_, slot: 0, clickType: 1, option: "Open", interfaceId: core.Inventory.INTERFACE_ID, handled: false });
  assert.deepEqual(p.lines, ["The clue box refuses to open - you don't have enough space for a clue."]);
  assert.equal(inventory.getAmount(SCROLL_BOX_EASY_), 2);
});
