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
  core.RegionManager.init(); // the Barrows chest redraws the tunnels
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
  attach({ onItemAction: (name, actions) => { items[name] = actions; }, onObjectInteraction() {}, onItemOnObject() {}, onNpcInteraction() {}, onCustomEvent() {} });
  return items;
}

const shades = () => ({
  Common: require("../plugins/minigames/shadesofmortton/Common.ShadesOfMortton"),
  Catacombs: require("../plugins/minigames/shadesofmortton/Catacombs.ShadesOfMortton"),
  Rewards: require("../plugins/minigames/shadesofmortton/Rewards.ShadesOfMortton"),
});
const shadeChestLoc = (metal, colour) =>
  new core.GameObject(core.CacheDefinitions.getLocId(`shadechest_${metal}_${colour}`), new core.Location(3480, 9720, 0), 10, 0, null);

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
    const loot = Loot.lootOf(p).map((item) => [item.id, item.amount]);
    Loot.setLoot(p, []);
    return loot;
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
  "Barrows chest": ["elite", "Clue scroll", (p) => taken(p, () => {
    const Barrows = require("../plugins/minigames/Barrows.plugin")._test;
    Object.assign(Barrows.getRun(p), { killed: [0], points: 0, chestOpen: true, looted: false });
    drawing(() => Barrows.searchChest(p, 1));
  })],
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
    const { Common, Catacombs } = shades();
    p.getInventory().add(new core.Item(Common.objId("shadekey_bronze_bloodred"), 1), false);
    const { register } = core.ObjectManager;
    core.ObjectManager.register = () => {};
    try {
      return taken(p, () => drawing(() => Catacombs.chest({ player: p, object: shadeChestLoc("bronze", "bloodred") }), 46 / 98.56));
    } finally { core.ObjectManager.register = register; Catacombs.forgetZealots({ player: p }); }
  }],
  // Their rows name the item `id`; the drop goes through npc-drops:roll.
  "Gauntlet and Doom rows": ["elite", "Clue scroll", (p) => {
    const drops = [{ id: core.ItemIdentifiers.CLUE_SCROLL_ELITE_, amount: 1 }];
    PM.emitCustomEvent("npc-drops:roll", { player: p, drops });
    return drops.map((item) => [item.id, item.amount]);
  }],
  "Barbarian Assault high gamble": ["elite", "Clue scroll", (p) => taken(p, () => {
    const Points = require("../plugins/minigames/barbarianassault/Points.BarbarianAssault");
    const Gambles = require("../plugins/minigames/barbarianassault/Gambles.BarbarianAssault");
    Points.setQueenKilled(p, true);
    Points.setWave(p, 10);
    Points.addPoints(p, "attacker", 500);
    // Past the rares, the first row, its lowest amount, the clue, no pet.
    const draws = [0.5, 0, 0, 0, 0.99];
    assert.equal(Gambles.gamble(p, "high", "attacker", () => draws.shift()).allowed, true);
  })],
  // Past the baguette, the first clue slot, the lowest tier.
  "mystery box": ["easy", "Clue scroll", (p) => drawing(() => require("../plugins/npcs/random-events/MysteryBox.RandomEvents").roll(PM.createApi("RandomEvents"), p), 0.5, 12.5 / 15)
    .map((item) => [item.id, item.amount])],
  "reward casket": ["master", "Clue scroll", (p) => require("../plugins/treasuretrails/trails/Caskets.TreasureTrails")
    .clueRewards(p, [{ itemId: core.ItemIdentifiers.CLUE_SCROLL_MASTER_, amount: 1, noted: false }]).map((drop) => [drop.itemId, drop.amount])],
  "kingdom of Miscellania": ["easy", "Clue scroll", (p) => collectKingdom(p, 1)],
  "ent seed": ["beginner", "Clue nest", (p) => taken(p, () => {
    const ent = core.NPC.create(core.CacheDefinitions.getNpcId("ent_totems_ent_destination_1"), p.getLocation().clone());
    const { registers } = core.ItemOnGroundManager;
    core.ItemOnGroundManager.registers = () => {};
    p.getInventory().adds(31018, 1);
    try {
      drawing(() => PM.emitItemOnNpc({ player: p, target: ent, item: new core.Item(31018), itemId: 31018,
        definition: ent.getCurrentDefinition(p), npcId: ent.getContentId(p), slot: 0, handled: false }), 0.99);
    } finally { core.ItemOnGroundManager.registers = registers; }
  })],
};

/** Collects a kingdom that has gathered `clues` easy clues, and takes them out of the bank again. */
function collectKingdom(p, clues) {
  const { Common, Ghrim } = require("../plugins/world/ManagingMiscellania.plugin")._test;
  const { gather } = Common;
  if (!Common.ruler(p)) {
    const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "throne_of_miscellania");
    assert.equal(quest.complete(p, { scroll: false, announce: false }), true);
  }
  Common.gather = () => new Map([["clue", clues]]);
  Common.save(p, { ...Common.freshKingdom(Common.today()), points: 100 });
  try { assert.equal(Ghrim.collect(p), true); } finally { Common.gather = gather; }
  const got = [];
  for (let tab = 0; tab < core.Bank.TOTAL_BANK_TABS; tab++) {
    for (const item of p.getBank(tab).getValidItems()) if (isClue(item.getId())) got.push([item.getId(), item.getAmount()]);
    p.getBank(tab).resetItems();
  }
  return got;
}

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

for (const source of ["Tombs of Amascut", "Barrows chest"]) {
  test(`${source}: an elite clue the player can hold no more of is mentioned once, with the tier's warning on`, (t) => {
    const p = character(t, "quest");
    const suspicions = () => p.lines.filter((line) => /suspicion/.test(line));
    p.getPacketSender().sendVarbit(10724, 1);
    SOURCES[source][2](p);
    assert.deepEqual(suspicions(), [], "one that is given is not");
    p.getInventory().add(new core.Item(core.ItemIdentifiers.SCROLL_BOX_ELITE_, 2), false);
    p.getPacketSender().sendVarbit(10724, 0);
    SOURCES[source][2](p);
    assert.deepEqual(suspicions(), [], "nor is one with the warning off");
    p.getPacketSender().sendVarbit(10724, 1);
    SOURCES[source][2](p);
    assert.deepEqual(suspicions(), ["You have a sneaking suspicion that you would have received an elite scroll box."]);
  });
}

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
  // A trawled or rod-fished catch, through the event the shoals' plugin sends.
  const trawl = (p) => drawing(() => PM.emitCustomEvent("fishing:clue-bottles", { player: p, base: 741600 }));
  // One line for each of the five tiers rolled.
  assert.deepEqual(linesOf(null, mine), Array(5).fill([SPAM, "You find a clue geode!"]));
  assert.deepEqual(linesOf("quest", mine), Array(5).fill([SPAM, "You find a scroll box!"]));
  assert.deepEqual(linesOf(null, fish), Array(5).fill([SPAM, "You catch a clue bottle!"]));
  assert.deepEqual(linesOf("quest", fish), Array(5).fill([SPAM, "You catch a scroll box!"]));
  assert.deepEqual(linesOf(null, trawl), Array(5).fill([SPAM, "You catch a clue bottle!"]));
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

const HARD_BOX = () => core.ItemIdentifiers.SCROLL_BOX_HARD_;
const packed = (p, free) => {
  while (p.getInventory().getFreeSlots() > free) p.getInventory().add(new core.Item(core.ItemIdentifiers.POT, 1), false);
};

test("an intricate pouch names a boxed clue and shows it beside the other item", (t) => {
  const lines = [];
  const shown = [];
  const open = (p) => {
    t.mock.method(p.getPacketSender(), "sendTypedMessage", (type, line) => { lines.push(line); return p.getPacketSender(); });
    t.mock.method(p.getDialogueManager(), "startDialogues", (chain) => { shown.push([...chain.getDialogues().values()][0]); });
    SOURCES["intricate pouch"][2](p);
  };
  const p = character(t, "quest");
  open(p);
  assert.deepEqual(lines, ["You find a clue scroll at the bottom of the pouch."]);
  assert.equal(shown[0].getItemIds()[1], HARD_BOX());
  assert.equal(shown[0].getText(), "You open the intricate pouch and find something inside!");
  p.getInventory().add(new core.Item(HARD_BOX(), 2), false);
  open(p);
  assert.equal(lines.length, 1, "no line without a clue");
  assert.equal(shown[1].constructor.name, "ItemStatementDialogue");
});

test("a Tempoross casket's clue falls to the floor when the casket's item takes the last slot", (t) => {
  const p = character(t, "quest");
  const { CASKET } = require("../plugins/minigames/tempoross/Shared.Tempoross").ITEM;
  p.getInventory().add(new core.Item(CASKET, 2), false);
  packed(p, 1);
  const dropped = [];
  t.mock.method(core.ItemOnGroundManager, "registers", (_, item) => { dropped.push(item.getId()); });
  const { Casket } = handlers(require("../plugins/minigames/tempoross/Rewards.Tempoross").attachRewards);
  drawing(() => Casket.Open({ player: p, itemId: CASKET }));
  const { SCROLL_BOX_EASY_, SCROLL_BOX_MEDIUM_, SCROLL_BOX_HARD_ } = core.ItemIdentifiers;
  assert.equal(p.getInventory().getFreeSlots(), 0);
  assert.deepEqual(dropped, [SCROLL_BOX_EASY_, SCROLL_BOX_MEDIUM_, SCROLL_BOX_HARD_]);
});

/** Opens a shade chest with its first draws at `draws`; the chest itself stays shut on the map. */
function openShadeChest(t, p, metal, colour, ...draws) {
  const { chest, forgetZealots } = shades().Catacombs;
  t.mock.method(core.ObjectManager, "register", () => {});
  p.lines.length = 0;
  drawing(() => chest({ player: p, object: shadeChestLoc(metal, colour) }), ...draws);
  forgetZealots({ player: p });
}
/** The bronze chest of the red key. */
const shadeChest = (t, p, ...draws) => openShadeChest(t, p, "bronze", "bloodred", ...draws);
const shadeKey = (metal = "bronze", colour = "bloodred") => core.CacheDefinitions.getObjId(`shadekey_${metal}_${colour}`);
const suspicions = (p) => p.lines.filter((line) => /suspicion/.test(line)).length;
const makeRoom = (p) => p.getInventory().deleteNumber(core.ItemIdentifiers.POT, 5);
const CLUE_ROW = 46 / 98.56;

test("a shade chest keeps its reward for the key until there is room for it", (t) => {
  const p = character(t, "quest");
  const inventory = p.getInventory();
  inventory.add(new core.Item(shadeKey(), 1), false);
  packed(p, 0);
  const noRoom = require("../plugins/minigames/shadesofmortton/Common.ShadesOfMortton").message("noRoom");
  shadeChest(t, p, CLUE_ROW);
  assert.deepEqual(p.lines, [noRoom]);
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  assert.ok(PlayerSave.persistentAttributeKeys.has("shades-of-mortton:chest-rewards"));
  const saved = JSON.stringify(p.getAttribute("shades-of-mortton:chest-rewards"));
  p.setAttribute("shades-of-mortton:chest-rewards", JSON.parse(saved));
  shadeChest(t, p, 0);
  assert.equal(JSON.stringify(p.getAttribute("shades-of-mortton:chest-rewards")), saved);
  inventory.deleteNumber(core.ItemIdentifiers.POT, 5);
  shadeChest(t, p, 0);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.SCROLL_BOX_EASY_), 1);
  assert.equal(inventory.getAmount(shadeKey()), 0);
  assert.deepEqual(p.getAttribute("shades-of-mortton:chest-rewards"), {});
});

test("a shade chest mentions a clue past the cap once, as it opens", (t) => {
  const p = character(t, "quest");
  const inventory = p.getInventory();
  p.getPacketSender().sendVarbit(10694, 1);
  inventory.add(new core.Item(core.ItemIdentifiers.SCROLL_BOX_EASY_, 2), false);
  inventory.add(new core.Item(shadeKey(), 1), false);
  packed(p, 0);
  shadeChest(t, p, CLUE_ROW);
  assert.equal(suspicions(p), 0);
  makeRoom(p);
  shadeChest(t, p, CLUE_ROW);
  assert.equal(suspicions(p), 1);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.SCROLL_BOX_EASY_), 2);
  assert.equal(inventory.getAmount(shadeKey()), 0);
});

test("a shade chest's kept clue is decided as the chest opens, and takes no place under the cap until then", (t) => {
  const { SCROLL_BOX_EASY_, CLUE_SCROLL_EASY_ } = core.ItemIdentifiers;
  const refused = (unlocked) => {
    const p = character(t, unlocked);
    p.getPacketSender().sendVarbit(10694, 1);
    p.getInventory().add(new core.Item(shadeKey(), 1), false);
    packed(p, 0);
    shadeChest(t, p, CLUE_ROW);
    makeRoom(p);
    return p;
  };
  const allowed = (p) => {
    const request = { player: p, tier: "easy", allowed: null };
    PM.emitCustomEvent("treasure-trails:can-receive", request);
    return request.allowed;
  };
  const coins = (p) => p.getInventory().getAmount(995);

  const filled = refused("quest");
  filled.getInventory().add(new core.Item(SCROLL_BOX_EASY_, 1), false);
  assert.equal(allowed(filled), true, "one held and one kept: another can still be received");
  filled.getInventory().add(new core.Item(SCROLL_BOX_EASY_, 1), false);
  shadeChest(t, filled);
  assert.equal(filled.getInventory().getAmount(SCROLL_BOX_EASY_), 2, "the cap was reached in the meantime");
  assert.ok(coins(filled) > 0);
  assert.equal(suspicions(filled), 1);
  assert.equal(filled.getInventory().getAmount(shadeKey()), 0);

  const freed = refused(null);
  freed.getInventory().add(new core.Item(CLUE_SCROLL_EASY_, 1), false);
  packed(freed, 0);
  shadeChest(t, freed);
  assert.equal(suspicions(freed), 0, "refused at the cap too, without the line");
  freed.getInventory().deleteNumber(CLUE_SCROLL_EASY_, 1);
  makeRoom(freed);
  shadeChest(t, freed);
  assert.equal(freed.getInventory().getAmount(CLUE_SCROLL_EASY_), 1, "a plain clue while boxes are locked");
  assert.equal(suspicions(freed), 0);

  const unlocked = refused(null);
  unlocked.setProfile("league");
  unlocked.setAttribute("league:type", 4);
  unlocked.setAttribute("league:relics", { 0: 1 });
  shadeChest(t, unlocked);
  assert.equal(unlocked.getInventory().getAmount(SCROLL_BOX_EASY_), 1, "a box once boxes are unlocked");
});

test("a silver shade chest's kept clue is decided as the chest opens too", (t) => {
  const { Rewards, Common } = shades();
  const rows = Rewards.mainRows("bloodred", false, true);
  const clue = rows.findIndex((row) => row.id === Common.objId("trail_clue_hard_map001"));
  const weigh = (list) => list.reduce((sum, row) => sum + row.weight, 0);
  const draws = [0.99, 0.99, (weigh(rows.slice(0, clue)) + 0.5) / weigh(rows)];
  for (const held of [1, 2]) {
    const p = character(t, "quest");
    p.getPacketSender().sendVarbit(10723, 1);
    p.getInventory().add(new core.Item(shadeKey("silver"), 1), false);
    packed(p, 0);
    openShadeChest(t, p, "silver", "bloodred", ...draws);
    makeRoom(p);
    p.getInventory().add(new core.Item(HARD_BOX(), held), false);
    openShadeChest(t, p, "silver", "bloodred");
    assert.equal(p.getInventory().getAmount(HARD_BOX()), 2, `${held} held`);
    assert.equal(suspicions(p), held - 1);
  }
});

test("two silver shade chests' kept rewards give the first book and the Flamtaer bag once", (t) => {
  const { Rewards, Common } = shades();
  const [{ book, scroll }] = Rewards.BOOKS;
  const p = character(t, null);
  const inventory = p.getInventory();
  for (const colour of ["bloodred", "brown"]) inventory.add(new core.Item(shadeKey("silver", colour), 1), false);
  packed(p, 0);
  // Past the locks, onto the first book; then the lowest coins and paste, and the bag.
  for (const colour of ["bloodred", "brown"]) openShadeChest(t, p, "silver", colour, 0.99);
  makeRoom(p);
  const amounts = () => [book, scroll, "flamtaer_bag", "swamppaste"].map((name) => inventory.getAmount(Common.objId(name)));
  openShadeChest(t, p, "silver", "bloodred");
  assert.deepEqual(amounts(), [1, 0, 1, 0]);
  const coins = inventory.getAmount(995);
  openShadeChest(t, p, "silver", "brown");
  assert.deepEqual(amounts(), [1, 1, 1, 25]);
  const [lowest] = Common.data.chests.coinRolls.silver;
  const worth = core.CacheDefinitions.getItem(Common.objId(scroll)).price;
  assert.equal(inventory.getAmount(995) - coins, Math.max(0, Math.floor((lowest - worth) / 3)), "the coins left over the runescroll's value");
});

/** Each place where won loot waits, holding `items` for the player. */
const WAITING = {
  "the Doom of Mokhaiotl's run": (p, items, t) => {
    const Run = require("../plugins/bosses/doom/Run.DoomOfMokhaiotl");
    const Shared = require("../plugins/bosses/doom/Shared.DoomOfMokhaiotl");
    t.mock.method(Run.DoomRun.prototype, "enter", () => {});
    t.mock.method(Shared, "fadeMove", () => {});
    Run.start(p).loot = items;
  },
  "the Doom of Mokhaiotl's lobby chest": (p, items) => p.setAttribute("doom:unclaimed", items),
  "the Tombs of Amascut's chest": (p, items) => p.setAttribute("toa:loot", items),
  "the Theatre of Blood's chest": (p, items) => p.setAttribute("tob:loot", items),
  "the Chambers of Xeric's private storage": (p, items) => p.setAttribute("cox:private-storage", items),
  "the Chambers of Xeric's chest": (p, items, t) => {
    const Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
    const raid = { rewards: new Map([[p.getUsername(), items]]) };
    t.mock.method(Raid, "raidOf", () => raid);
  },
  "the Fractured Archive's chest": (p, items, t) => {
    const Raid = require("../plugins/minigames/tfa/RaidState.FracturedArchive");
    const { VaultRoom } = require("../plugins/minigames/tfa/Vault.FracturedArchive");
    const room = Object.assign(Object.create(VaultRoom.prototype), { loot: new Map([[p.getUsername(), { entries: items }]]) });
    const raid = { id: -1, room };
    Raid.raids.set(raid.id, raid);
    t.after(() => Raid.raids.delete(raid.id));
    p.setAttribute(Raid.ATTR_RAID, raid);
  },
  "the Fractured Archive's owed loot": (p, items) => p.setAttribute("tfa:unclaimed-held", items),
  "a harvested drift net": (p, items) => p.setAttribute("hunter.drift-nets",
    { nets: { 1: { count: 1, rewards: items.map((item) => [item.id, item.amount]) } }, stored: 0, until: 0 }),
};

for (const [place, hold] of Object.entries(WAITING)) {
  test(`clues waiting in ${place} count towards the cap`, (t) => {
    const p = character(t, "quest");
    const { SCROLL_BOX_ELITE_, CLUE_SCROLL_ELITE_ } = core.ItemIdentifiers;
    const allowed = () => {
      const request = { player: p, tier: "elite", allowed: null };
      PM.emitCustomEvent("treasure-trails:can-receive", request);
      const drops = [{ itemId: CLUE_SCROLL_ELITE_, amount: 1 }];
      PM.emitCustomEvent("npc-drops:roll", { player: p, drops });
      return [request.allowed, drops.length];
    };
    hold(p, [{ id: SCROLL_BOX_ELITE_, amount: 1 }], t);
    assert.deepEqual(allowed(), [true, 1], "one waiting, two allowed");
    p.getInventory().add(new core.Item(SCROLL_BOX_ELITE_, 1), false);
    assert.deepEqual(allowed(), [false, 0], "one waiting and one held");
  });
}

/** The clue scroll warnings' varbits, All Settings 374-379. */
const WARNING = { beginner: 10693, easy: 10694, medium: 10695, hard: 10723, elite: 10724, master: 10725 };
const missedLine = (tier, form = "scroll box") => `You have a sneaking suspicion that you would have received ${/^e/.test(tier) ? "an" : "a"} ${tier} ${form}.`;
const suspicionsOf = (p) => p.lines.filter((line) => /suspicion/.test(line));

for (const source of ["Barbarian Assault high gamble", "mystery box", "reward casket", "kingdom of Miscellania", "ent seed"]) {
  test(`${source}: a clue past the cap gives the tier's warning once, when it is on`, (t) => {
    const [tier, , roll] = SOURCES[source];
    const p = character(t, "quest");
    const warn = (on) => p.getPacketSender().sendVarbit(WARNING[tier], on);
    warn(1);
    roll(p);
    assert.deepEqual(suspicionsOf(p), [], "one that is given is not mentioned");
    p.getInventory().add(new core.Item(core.ItemIdentifiers[`SCROLL_BOX_${tier.toUpperCase()}_`], 2), false);
    warn(0);
    roll(p);
    assert.deepEqual(suspicionsOf(p), [], "nor is one with the warning off");
    warn(1);
    roll(p);
    assert.deepEqual(suspicionsOf(p), [missedLine(tier)]);
  });
}

test("a kingdom's collection gives the clues there is room for and mentions the rest once", (t) => {
  const p = character(t, "quest");
  p.getPacketSender().sendVarbit(WARNING.easy, 1);
  assert.deepEqual(collectKingdom(p, 5), [[core.ItemIdentifiers.SCROLL_BOX_EASY_, 2]]);
  assert.deepEqual(suspicionsOf(p), [missedLine("easy")]);
});

test("an ent seed's clue nest past the cap becomes another nest, after the warning", (t) => {
  const p = character(t, null);
  p.getPacketSender().sendVarbit(WARNING.beginner, 1);
  p.getInventory().add(new core.Item(core.ItemIdentifiers.CLUE_SCROLL_BEGINNER_, 1), false);
  const [[nest]] = SOURCES["ent seed"][2](p);
  assert.ok([5074, 22798, 5070, 5071, 5072].includes(nest));
  assert.deepEqual(suspicionsOf(p), [missedLine("beginner", "clue scroll")]);
});

test("a mystery box's missed clue is mentioned before the box's own line", (t) => {
  // rsprox 235/941, tick 795.
  const p = character(t, "quest");
  p.getPacketSender().sendVarbit(WARNING.easy, 1);
  p.getInventory().add(new core.Item(core.ItemIdentifiers.SCROLL_BOX_EASY_, 2), false);
  p.getInventory().add(new core.Item(core.ItemIdentifiers.MYSTERY_BOX, 1), false);
  const slot = p.getInventory().getItems().findIndex((item) => item?.getId() === core.ItemIdentifiers.MYSTERY_BOX);
  drawing(() => PM.emitItemAction({ player: p, item: p.getInventory().getItems()[slot], itemId: core.ItemIdentifiers.MYSTERY_BOX, slot, clickType: 1,
    option: "Open", interfaceId: core.Inventory.INTERFACE_ID, handled: false }), 0.5, 12.5 / 15);
  assert.deepEqual(p.lines.slice(-2), [missedLine("easy"), "Inside the box you find absolutely nothing! What a shame."]);
});
