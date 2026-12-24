// Run after `yarn build`: node --test tests/retrieval-service-gaps.test.cjs
// Item retrieval services (Wiki, Item Retrieval Service; Items Kept on Death):
// - "All non-protected items are stored in that associated interface": untradeables too;
// - "Items already in any Item Retrieval Service anywhere in Gielinor are deleted upon any unsafe death".
// Real engine: every plugin loaded, each fight entered by its own code, the real death task.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const Runtime = require("../plugins/quests/QuestRuntime");
const openDeathScreen = require("./helpers/death-screen.cjs");
const UNSAFE_DEATH = "item-retrieval:unsafe-death";

const WHIP = 4151, SHARK = 385, COINS = 995, BONES = 526, RUNE_SCIMITAR = 1333, DEATH_RUNE = 560;
const BAG = 22586, RUNE_POUCH = 12791, FIRE_CAPE = 6570, BARROWS_GLOVES = 7462, CHRONICLE = 13660;
const RETRIEVAL_INTERFACE = 602;
const LUMBRIDGE = [3222, 3218, 0];

let core;
let nextIndex = 1850;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const [queue, add] of [[core.World.getAddNPCQueue(), true], [core.World.getRemoveNPCQueue(), false]]) {
      while (queue.length > 0) {
        const npc = queue.shift();
        if (!npc || npc.isRegistered() === add) continue;
        core.World.getNpcs()[add ? "add" : "remove"](npc);
        npc.setRegistered(add);
      }
    }
  }
}

function makePlayer(t, mode, [x, y, z = 0]) {
  const player = new Player(null);
  const vars = new Map();
  let modal = null;
  const sender = new Proxy({}, { get: (_target, key) => (...args) => {
    if (key === "getVarbit" || key === "getVarp") return vars.get(args[0]) ?? 0;
    if (key === "sendVarbit") vars.set(args[0], args[1]);
    if (key === "sendInterfaceRemoval") modal = null;
    if (key === "sendSubInterface" && args[1] === RETRIEVAL_INTERFACE) modal = args[1];
    return key === "isSubInterfaceOpen" ? modal !== null && args[0] === modal : key === "getChatboxGroupId" ? -1 : sender;
  } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, write: () => true, getChannel: () => null });
  player.setIndex(nextIndex++);
  player.setUsername(`retrieval${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.needsPlacement = false;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.SLAYER, core.Skill.HUNTER, core.Skill.FISHING, core.Skill.FARMING]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  player.resetAttributes();
  player.setHitpoints(99);
  player.setAttribute("ironman:mode", mode);
  core.RegionManager.loadMapFiles(x, y, true);
  player.setLocation(new core.Location(x, y, z));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  return player;
}

function count(entries) {
  const total = {};
  for (const [id, amount] of entries) total[id] = (total[id] ?? 0) + amount;
  return total;
}
const holds = (player) => count([...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()].map((item) => [item.getId(), item.getAmount()]));
/** A lot's items by id, whichever way the service writes them. */
const lotOf = (entries) => count(entries.map((entry) => (Array.isArray(entry) ? entry : [entry.id, entry.amount])));

/** Goes in, dies of a monster (or `killer`), and gets up: what lies on the floor, and the grave. */
function die(player, { enter = null, load = () => {}, skulled = true, killer = null } = {}) {
  enter?.(player);
  for (let i = 0; i < 40 && enter && !player.getPrivateArea(); i++) tick();
  if (enter) assert.ok(player.getPrivateArea(), "in the instance");
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  load(player);
  player.setSkullTimer(skulled ? 100 : 0);
  player.setHitpoints(99);
  const floor = new Set(core.World.getItems());
  if (killer) {
    const at = player.getLocation().clone();
    PlayerDeathTask.returnKeptItems(player, PlayerDeathTask.dropItems(player, killer, at));
    PM.emitCustomEvent("player:died", { player, killer, itemsLost: true, area: null });
  } else {
    player.appendDeath();
    tick(9);
    AreaManager.process(player);
    tick(3);
  }
  const items = [...core.World.getItems()].filter((item) => !floor.has(item) && !item.isPendingRemoval() && item.getItem().getId() !== BONES);
  return { floor: count(items.map((item) => [item.getItem().getId(), item.getItem().getAmount()])),
    grave: count((player.getAttribute("gravestones:grave")?.items ?? []).map(({ id, amount }) => [id, amount])) };
}

function questsDone(t) {
  for (const entry of Runtime.getRegisteredQuests()) {
    if (["getting_ahead", "a_porcine_of_interest", "vampyre_slayer"].includes(entry.key)) continue;
    t.mock.method(entry, "isComplete", () => true);
  }
}

const attribute = (key) => (player) => player.getAttribute(key)?.items ?? [];
/** The shared interface's button: pays, then takes what fits. */
const button = (open) => (player) => {
  open(player);
  assert.ok(player.getPacketSender().isSubInterfaceOpen(RETRIEVAL_INTERFACE), "the interface opens");
  const buttonId = core.CacheDefinitions.getComponentId("gravestone_retrieval:button");
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("gravestone_disable_warning"), 1); // paying doesn't ask first
  for (let i = 0; i < 2; i++) PM.emitInterfaceActionClick({ player, buttonId, action: 1, opId: 1, slot: -1, handled: false });
};
const keeper = (target) => button((player) => PM.emitCustomEvent("npc-dialogue:action", { player, action: "open_interface", target }));
const dream = (phosani) => (player) => {
  const { Dream } = require("../plugins/bosses/nightmare/Dream.Nightmare");
  const entered = new Dream(phosani);
  require("../plugins/bosses/nightmare/Fight.Nightmare").open(entered);
  entered.addPlayer(player);
  entered.area.enter(player);
  player.moveTo(entered.tile(require("../plugins/bosses/nightmare/Common.Nightmare").data.arena.arrival));
};
const nex = (player) => {
  const Nex = require("../plugins/bosses/nex/Instance.Nex");
  const instance = new Nex.Instance(player);
  Nex.instances.set(player, instance);
  instance.addPlayer(player);
  instance.area.enter(player);
  player.moveTo(instance.tile(require("../plugins/bosses/nex/Common.Nex").data.chamber.entry));
};
const nexChest = (player) => {
  require("../plugins/bosses/nex/Reclaim.Nex").claim({ player });
  const prompt = core.MultiChatboxPrompt.getPending(player);
  if (prompt) core.MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, action: 1, slot: 1 });
};
const farm = (player) => require("../plugins/skills/farming/Patches.Farming").farmFor(player);

/** [service, where the player starts, how they get in, what it holds, how it is claimed, its fee] */
const RETRIEVALS = [
  ["Vorkath", [2272, 4065], (p) => {
    const Vorkath = require("../plugins/bosses/vorkath/Area.Vorkath");
    const area = new (Vorkath._test.getAreaClass())(p.getUsername());
    p.setAttribute("vorkath:instance-area", area);
    area.enter(p);
  }, (p) => require("../plugins/bosses/vorkath/Retrieval.Vorkath").held(p)?.items ?? [],
  button((p) => require("../plugins/bosses/vorkath/Retrieval.Vorkath").open(p)), 100000],
  ["Nex", [2905, 5203], nex, (p) => p.getAttribute("nex:reclaim") ?? [], nexChest, 100000],
  ["Zulrah", [2213, 3056], (p) => require("../plugins/bosses/zulrah/Fight.Zulrah").start(p, {}),
    (p) => attribute(require("../plugins/bosses/zulrah/Shared.Zulrah").ATTR.RETRIEVAL)(p),
    (p) => {
      const collect = (player) => require("../plugins/bosses/zulrah/Retrieval.Zulrah").collect({ player });
      (p.getAttribute("ironman:mode") === "ultimate" ? collect : button(collect))(p);
    }, 0],
  ["The Nightmare", [3808, 9755, 1], dream(false), (p) => attribute(require("../plugins/bosses/nightmare/Common.Nightmare").HELD_ITEMS_ATTRIBUTE)(p),
    keeper("Shura's Item Retrieval Service"), 60000],
  ["Phosani's Nightmare", [3808, 9755, 1], dream(true), (p) => attribute(require("../plugins/bosses/nightmare/Common.Nightmare").HELD_ITEMS_ATTRIBUTE)(p),
    keeper("Sister Senga's Item Retrieval Service"), 60000],
  ["Hespori", [1230, 3730], (p) => {
    const Patches = require("../plugins/skills/farming/Patches.Farming");
    const patch = require("../plugins/skills/farming/Data.Farming").CACHE.patches.find(({ type }) => type === "HESPORI");
    const bank = farm(p).deathbank;
    farm(p).deathbank = []; // Arno's warning about the items he holds, answered
    Patches.stateFor(p, patch).status = "grown";
    require("../plugins/skills/farming/Hespori.Farming").harvestHespori(p, patch);
    Patches.tick();
    farm(p).deathbank = bank;
  }, (p) => farm(p).deathbank ?? [], (p) => {
    const Patches = require("../plugins/skills/farming/Patches.Farming");
    const choose = Patches.choose;
    Patches.choose = (_player, [[, collect]]) => collect();
    try {
      require("../plugins/skills/farming/Hespori.Farming").hesporiNpc({ player: p, npc: { getLocation: () => p.getLocation() },
        definition: { getName: () => "Arno", getActions: () => ["Talk-to", "Collect"] }, clickType: 2 });
    } finally { Patches.choose = choose; }
  }, 25000],
  ["the Mimic", [1646, 3578, 1], (p) => {
    p.getInventory().add(new core.Item(core.ItemIdentifiers.MIMIC, 1), false);
    require("../plugins/bosses/mimic/Lair.Mimic").enterArena(p);
  }, (p) => require("../plugins/bosses/mimic/Retrieval.Mimic").held(p)?.items ?? [],
  button((p) => require("../plugins/bosses/mimic/Retrieval.Mimic").open(p)), 90000],
  ["the Hallowed Sepulchre", [2400, 5984], (p) => require("../plugins/minigames/hallowedsepulchre/Run.HallowedSepulchre").start(p),
    (p) => require("../plugins/minigames/hallowedsepulchre/Retrieval.HallowedSepulchre").held(p)?.items ?? [],
    button((p) => require("../plugins/minigames/hallowedsepulchre/Retrieval.HallowedSepulchre").open(p)), 25000],
];
/** The player's saved attributes, through JSON, on a new player with nothing carried. */
function reload(t, player, tile) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const saved = PlayerSave.fromPlayer(player);
  saved.attributes = JSON.parse(JSON.stringify(saved.attributes));
  const again = makePlayer(t, player.getAttribute("ironman:mode"), tile);
  saved.applyToPlayer(again);
  again.setLocation(new core.Location(...tile));
  again.getInventory().resetItems();
  again.getEquipment().resetItems();
  return again;
}

const service = (name) => RETRIEVALS.find(([key]) => key === name);

/** Worn and carried untradeables, two tradeables and a looting bag. */
function load(player) {
  const inventory = player.getInventory();
  [WHIP, FIRE_CAPE, SHARK, RUNE_POUCH, BAG].forEach((id, slot) => inventory.setItem(slot, new core.Item(id, 1)));
  const { store } = require("../plugins/items/LootingBag.plugin")._test;
  store(inventory.getItems()[4], new core.Item(DEATH_RUNE, 500));
  player.getEquipment().setItem(9, new core.Item(BARROWS_GLOVES, 1));
}
const CARRIED = { [WHIP]: 1, [FIRE_CAPE]: 1, [SHARK]: 1, [RUNE_POUCH]: 1, [BARROWS_GLOVES]: 1, [DEATH_RUNE]: 500 };
const ONE_BY_ONE = ["Nex", "Zulrah", "The Nightmare", "Phosani's Nightmare", "Hespori"];

// ---------------------------------------------------------------- untradeables

for (const name of ONE_BY_ONE) for (const mode of ["none", "standard", "ultimate"]) {
  test(`${name}, ironman mode "${mode}": untradeables go to the service with the rest, once`, (t) => {
    questsDone(t);
    const [, start, enter, held, claim] = service(name);
    const player = makePlayer(t, mode, start);
    assert.deepEqual(die(player, { enter, load }), { floor: {}, grave: {} });
    assert.deepEqual(holds(player), {}, "nothing given back");
    assert.deepEqual(lotOf(held(player)), CARRIED);

    const again = reload(t, player, start);
    assert.deepEqual(lotOf(held(again)), CARRIED, "after a save and reload");
    again.getInventory().adds(COINS, 100000);
    claim(again);
    const { [COINS]: _left, ...claimed } = holds(again);
    assert.deepEqual(claimed, CARRIED, "all claimed");
    assert.deepEqual(lotOf(held(reload(t, again, start))), {}, "nothing left");
  });
}

for (const name of ONE_BY_ONE) {
  test(`${name}: an unskulled player keeps three items; an item never kept is destroyed, not stored`, (t) => {
    questsDone(t);
    const [, start, enter, held] = service(name);
    const player = makePlayer(t, "none", start);
    const { floor, grave } = die(player, { enter, skulled: false, load: (p) => {
      load(p);
      p.getInventory().setItem(10, new core.Item(CHRONICLE, 1));
    } });
    assert.deepEqual([floor, grave], [{}, {}]);
    const kept = holds(player);
    assert.equal(Object.values(kept).reduce((a, b) => a + b, 0), 3, "three kept");
    assert.deepEqual(count([...Object.entries(kept), ...Object.entries(lotOf(held(player)))].map(([id, n]) => [id, n])), CARRIED, "kept or stored, each once");
  });
}

test("Zulrah's list keeps the pouch in its inventory place (rsprox 237/01161); an Ultimate Ironman is handed it first (Wiki)", (t) => {
  questsDone(t);
  const [, start, enter, held, claim] = service("Zulrah");
  for (const mode of ["none", "ultimate"]) {
    const player = makePlayer(t, mode, start);
    die(player, { enter, load });
    assert.deepEqual(held(player).map(({ id }) => id), [WHIP, FIRE_CAPE, SHARK, RUNE_POUCH, BARROWS_GLOVES, DEATH_RUNE], mode);
    const again = reload(t, player, start);
    claim(again);
    const order = again.getInventory().getValidItems().map((item) => item.getId());
    assert.deepEqual(order, mode === "ultimate"
      ? [RUNE_POUCH, WHIP, FIRE_CAPE, SHARK, BARROWS_GLOVES, DEATH_RUNE] : [WHIP, FIRE_CAPE, SHARK, RUNE_POUCH, BARROWS_GLOVES, DEATH_RUNE], mode);
  }
});

// ---------------------------------------------------------------- losing what a service holds

const farmAttribute = "farming:state";
/** Every service's own store with an older lot, paid for and half taken where that is possible. */
const lots = () => ({
  Nex: ["nex:reclaim", [[RUNE_SCIMITAR, 1]]],
  Zulrah: [require("../plugins/bosses/zulrah/Shared.Zulrah").ATTR.RETRIEVAL, { items: [[RUNE_SCIMITAR, 1]], paid: true }],
  "The Nightmare": [require("../plugins/bosses/nightmare/Common.Nightmare").HELD_ITEMS_ATTRIBUTE, { holder: "shura", items: [[RUNE_SCIMITAR, 1, null]], paid: true }],
  Hespori: [farmAttribute, { deathbank: [{ id: RUNE_SCIMITAR, amount: 1 }], deathbankPaid: true }],
  Vorkath: [require("../plugins/bosses/vorkath/Retrieval.Vorkath").ATTR, { items: [{ id: RUNE_SCIMITAR, amount: 1 }], paid: true }],
  "the Mimic": [require("../plugins/bosses/mimic/Retrieval.Mimic").ATTR, { items: [{ id: RUNE_SCIMITAR, amount: 1 }], paid: true }],
  "the Hallowed Sepulchre": [require("../plugins/minigames/hallowedsepulchre/Retrieval.HallowedSepulchre").ATTR, { items: [{ id: RUNE_SCIMITAR, amount: 1 }], paid: true }],
  "Sins of the Father": ["sins-of-the-father:veliaf-items", { items: [{ id: RUNE_SCIMITAR, amount: 1 }], paid: true }],
  "Volcanic Mine": [require("../plugins/minigames/volcanicmine/Common.VolcanicMine").data.attributes.stored, [{ id: RUNE_SCIMITAR, amount: 1 }]],
  "Tombs of Amascut": [require("../plugins/minigames/toa/Retrieval.TombsOfAmascut").ATTR_STORED, { items: [{ id: RUNE_SCIMITAR, amount: 1 }], paid: true, fee: 1 }],
  "Theatre of Blood": [require("../plugins/minigames/tob/Retrieval.TheatreOfBlood").ATTR_STORED, { items: [{ id: RUNE_SCIMITAR, amount: 1 }], paid: true }],
});
function withLots(t, mode, tile) {
  const player = makePlayer(t, mode, tile);
  for (const [key, value] of Object.values(lots())) {
    if (key === farmAttribute) Object.assign(require("../plugins/skills/farming/Patches.Farming").farmFor(player), value);
    else player.setAttribute(key, value);
  }
  player.setAttribute("nex:reclaim-paid", true);
  return player;
}
/** The services still holding their old scimitar. */
const holding = (player) => Object.entries(lots()).filter(([, [key]]) => {
  const value = player.getAttribute(key);
  const items = key === farmAttribute ? value?.deathbank : Array.isArray(value) ? value : value?.items;
  return lotOf(items ?? [])[RUNE_SCIMITAR] > 0;
}).map(([name]) => name);
const ALL = () => Object.keys(lots());

/** The line each told of its items with; the others have none on record. */
const TOLD = {
  Nex: "A magical chest has retrieved some of your items. You can collect them from it in the Ancient Prison.",
  Zulrah: "Priestess Zul-Gwenwynig has retrieved some of your items. You can collect them from her at the pier in Zul-Andra.",
  "The Nightmare": "Shura has retrieved some of your items. You can collect them from her in the Sisterhood Sanctuary.",
  Vorkath: "Torfinn has retrieved some of your items. You can collect them from him in Rellekka.",
  "Sins of the Father": "Veliaf has retrieved some of your items. You can collect them from him in the Icyene Graveyard.",
  "Volcanic Mine": "Petrified Pete has retrieved some of your items. You can collect them from him on Fossil Island.",
  "Tombs of Amascut": "A magical chest has retrieved some of your items. You can collect them from it in the Tombs of Amascut lobby.",
  "Theatre of Blood": "A magical chest has retrieved some of your items. You can collect them from it outside the Theatre of Blood.",
};

test("the Items Kept on Death screen says what each service holds, and that another death loses it (rsprox 2222)", (t) => {
  for (const [name, [key, value]] of Object.entries(lots())) {
    const player = makePlayer(t, "none", LUMBRIDGE);
    assert.equal(openDeathScreen(PM, player).message, "", "nothing held");
    if (key === farmAttribute) Object.assign(farm(player), value);
    else player.setAttribute(key, value);
    assert.equal(openDeathScreen(PM, player).message, `${TOLD[name] ?? "You have items stored in an item retrieval service."}<br>If you <col=ffffff>die again</col> `
      + "before collecting those items, they will be <col=ff0000>deleted</col>, and cannot be retrieved.", name);
    die(player);
    assert.equal(openDeathScreen(PM, player).message, "", `${name}: lost, as it said`);
  }
});

for (const mode of ["none", "standard", "ultimate"]) {
  test(`an unsafe death anywhere loses what every service holds, mode "${mode}"`, (t) => {
    const player = withLots(t, mode, LUMBRIDGE);
    assert.deepEqual(holding(player), ALL());
    die(player, { load: (p) => p.getInventory().adds(WHIP, 1) });
    assert.deepEqual(holding(player), []);
    assert.equal(player.getAttribute("nex:reclaim-paid"), false, "the paid remainder at Nex is gone, and the payment with it");
    assert.deepEqual(holding(reload(t, player, LUMBRIDGE)), [], "nor back after a reload");
  });
}

test("a death that loses nothing, and one to another player, are unsafe deaths too", (t) => {
  const empty = withLots(t, "none", LUMBRIDGE);
  die(empty);
  assert.deepEqual(holding(empty), []);
  const victim = withLots(t, "none", [3100, 3600]);
  const { floor } = die(victim, { killer: makePlayer(t, "none", [3100, 3600]), load: (p) => p.getInventory().adds(WHIP, 1) });
  assert.deepEqual(holding(victim), []);
  assert.deepEqual(floor, { [WHIP]: 1 }, "the killer's loot as before");
});

test("a safe death (Ferox Enclave's free-for-all) loses nothing any service holds", (t) => {
  const player = withLots(t, "none", [3327, 4790]);
  die(player, { load: (p) => p.getInventory().adds(WHIP, 1) });
  assert.equal(holds(player)[WHIP], 1, "a safe death");
  assert.deepEqual(holding(player), ALL());
  assert.equal(player.getAttribute("nex:reclaim-paid"), true);
});

for (const name of ["Vorkath", ...ONE_BY_ONE]) {
  test(`a death at ${name} loses what every service held, its own included`, (t) => {
    questsDone(t);
    const [, start, enter, held] = service(name);
    const player = withLots(t, "none", start);
    die(player, { enter, load });
    assert.deepEqual(holding(player), []);
    assert.deepEqual(lotOf(held(player)), CARRIED, "only this death's items");
  });
}

for (const name of ONE_BY_ONE) {
  test(`${name}: a death there with nothing on loses the old lot; one with only an untradeable replaces it`, (t) => {
    questsDone(t);
    const [, start, enter, held] = service(name);
    const empty = withLots(t, "none", start);
    die(empty, { enter });
    assert.deepEqual(lotOf(held(empty)), {});
    const player = withLots(t, "none", start);
    die(player, { enter, load: (p) => p.getInventory().adds(FIRE_CAPE, 1) });
    assert.deepEqual(lotOf(held(player)), { [FIRE_CAPE]: 1 });
    if (name === "Nex") assert.equal(player.getAttribute("nex:reclaim-paid"), false, "a new lot isn't paid for");
  });
}

test("Nex: what was paid for but didn't fit is lost with the next unsafe death", (t) => {
  const [, start, enter, held, claim] = service("Nex");
  const player = makePlayer(t, "none", start);
  const { store } = require("../plugins/items/LootingBag.plugin")._test;
  die(player, { enter, load: (p) => {
    const bag = new core.Item(BAG, 1);
    for (let i = 0; i < 28; i++) store(bag, new core.Item(SHARK, 1));
    p.getInventory().setItem(0, bag);
    for (let slot = 1; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(WHIP, 1));
  } });
  player.getInventory().resetItems();
  player.getInventory().adds(COINS, 100000);
  claim(player);
  assert.ok(held(player).length > 0, "some left");
  assert.equal(player.getAttribute("nex:reclaim-paid"), true);
  player.moveTo(new core.Location(...LUMBRIDGE));
  die(player);
  assert.deepEqual(held(player), []);
  assert.equal(player.getAttribute("nex:reclaim-paid"), false);
});

/** A party in the Maiden's fight. */
function theatre(t, mode, names) {
  const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
  const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
  const party = Parties.create(names[0]);
  party.mode = mode;
  for (const other of names.slice(1)) { party.apply(other); party.accept(other); }
  const raid = Raid.begin(names[0]);
  for (const player of names) raid.enter(player);
  tick(2);
  raid.room.start();
  for (const player of names) Object.assign(raid.member(player), { roomKey: raid.room.key, inFight: true });
  t.after(() => raid.dispose());
  return raid;
}
const TOB = [3677, 3219, 0];

test("the Theatre of Blood: a death there loses what every service holds though the party fights on; Entry Mode's doesn't", (t) => {
  const [dead, alive] = [withLots(t, "none", TOB), withLots(t, "none", TOB)];
  const raid = theatre(t, "normal", [dead, alive]);
  dead.getInventory().adds(WHIP, 1);
  raid.onPlayerDied(dead);
  assert.deepEqual(holding(dead), []);
  assert.equal(holds(dead)[WHIP], 1, "nothing carried is lost while the party lives");
  assert.deepEqual(holding(alive), ALL());

  const learner = withLots(t, "none", TOB);
  const entry = theatre(t, "entry", [learner]);
  entry.onPlayerDied(learner);
  tick(6);
  assert.deepEqual(holding(learner), ALL());
});

test("the Theatre of Blood: a logout in a fight is a death, whatever became of the fight on return", (t) => {
  for (const won of [false, true]) {
    const [away, other] = [withLots(t, "none", TOB), withLots(t, "none", TOB)];
    const raid = theatre(t, "normal", [away, other]);
    raid.onLogout(away);
    if (won) raid.room.complete();
    assert.equal(raid.rejoin(away), true);
    assert.deepEqual(holding(away), [], `won meanwhile: ${won}`);
    assert.deepEqual(holding(other), ALL());
  }
  const [idle, other] = [withLots(t, "none", TOB), withLots(t, "none", TOB)];
  const raid = theatre(t, "normal", [idle, other]);
  raid.member(idle).inFight = false;
  raid.onLogout(idle);
  assert.equal(raid.rejoin(idle), true);
  assert.deepEqual(holding(idle), ALL(), "a logout outside the fight is safe");
});

/** A party in the Guardian's fight, the Fractured Archive's first. */
function archive(t, names) {
  const Parties = require("../plugins/minigames/tfa/Parties.FracturedArchive");
  const Raid = require("../plugins/minigames/tfa/RaidState.FracturedArchive");
  const party = Parties.create(names[0]);
  party.members.push(...names.slice(1));
  const raid = Raid.begin(names[0]);
  for (const player of names) raid.enter(player);
  tick(10);
  t.after(() => raid.dispose());
  raid.room.start();
  for (const player of names) raid.member(player).fighting = true;
  assert.ok(raid.room.isStarted());
  return raid;
}
const ARCHIVE = [4128, 5559, 0];

test("the Fractured Archive: a death there loses what every service holds though the party fights on", (t) => {
  const [dead, alive] = [withLots(t, "none", ARCHIVE), withLots(t, "none", ARCHIVE)];
  const raid = archive(t, [dead, alive]);
  dead.getInventory().adds(WHIP, 1);
  dead.appendDeath();
  tick(9);
  assert.equal(raid.member(dead).dead, true);
  assert.equal(holds(dead)[WHIP], 1, "nothing carried is lost while the party lives");
  assert.deepEqual(holding(dead), []);
  assert.deepEqual(holding(alive), ALL());
});

test("the Fractured Archive: a logout in a fight is a death, whether the fight is on, won or the raid over on return", (t) => {
  for (const outcome of ["on", "won", "over"]) {
    const [away, other] = [withLots(t, "none", ARCHIVE), withLots(t, "none", ARCHIVE)];
    const raid = archive(t, [away, other]);
    raid.onLogout(away);
    if (outcome === "won") raid.room.complete();
    if (outcome === "over") raid.dispose();
    const back = reload(t, away, ARCHIVE);
    assert.equal(raid.rejoin(away), outcome !== "over");
    assert.deepEqual(holding(away), [], outcome);
    assert.deepEqual(holding(back), [], `${outcome}, from the save`);
    assert.deepEqual(holding(other), ALL());
  }
  const [idle, other] = [withLots(t, "none", ARCHIVE), withLots(t, "none", ARCHIVE)];
  const raid = archive(t, [idle, other]);
  raid.member(idle).fighting = false;
  raid.onLogout(idle);
  assert.deepEqual(holding(reload(t, idle, ARCHIVE)), ALL(), "a logout outside the fight is safe");
});

test("Zul-Gwenwynig loses her lot to a raid's wipe with nothing carried, which sends no \"player:died\"", (t) => {
  const player = withLots(t, "none", ARCHIVE);
  PlayerDeathTask.loseItemsAsDeath(player, player.getLocation());
  assert.deepEqual(holding(player), []);
});

test("the Theatre of Blood, Entry Mode: a logout in a fight loses nothing any service holds, also when it ends the raid", (t) => {
  const Theatre = require("../plugins/minigames/tob/Retrieval.TheatreOfBlood");
  for (const paid of [true, false]) {
    const player = withLots(t, "none", TOB);
    player.setAttribute(Theatre.ATTR_STORED, { items: [{ id: RUNE_SCIMITAR, amount: 1 }], paid });
    theatre(t, "entry", [player]).onLogout(player);
    player.getInventory().adds(WHIP, 1);
    PM.emitPlayerLogin({ player, username: player.getUsername() });
    assert.deepEqual(holding(player), ALL());
    assert.deepEqual(holds(player), {});
    const { items, paid: free } = Theatre.held(player);
    assert.deepEqual(lotOf(items), { [RUNE_SCIMITAR]: 1, [WHIP]: 1 }, "the chest has both lots");
    assert.equal(free, paid, "a fee still owed stays owed, once");
  }
  const [away, other] = [withLots(t, "none", TOB), withLots(t, "none", TOB)];
  const raid = theatre(t, "entry", [away, other]);
  raid.onLogout(away);
  assert.equal(raid.rejoin(away), true);
  assert.deepEqual(holding(away), ALL());
});

/** A run of the Gauntlet, past its fade in. */
function gauntlet(t, player, options) {
  const Run = require("../plugins/minigames/gauntlet/RunState.Gauntlet");
  // The entry waits for a save.
  t.mock.method(core.GameConstants.PLAYER_PERSISTENCE, "save", () => {});
  t.mock.method(core.GameConstants.PLAYER_PERSISTENCE, "flush", () => {});
  // An Echo run needs a Leagues session to set its Hunllef up.
  const api = require("../plugins/minigames/gauntlet/Shared.Gauntlet").api(), emit = api.emitCustomEvent;
  t.mock.method(api, "emitCustomEvent", (name, event) => {
    if (name === "echo-boss:configure") event.configured = true;
    else emit.call(api, name, event);
  });
  Run.startRun(player, options);
  for (let i = 0; i < 20 && !Run.runInside(player); i++) tick();
  const run = Run.runInside(player);
  assert.ok(run, "in a run");
  t.after(() => run.end("exit", { fade: false }));
  return run;
}
const GAUNTLET = [3032, 6127, 1];

test("the Gauntlet, normal, Corrupted and Echo: a death in a run loses what every service holds", (t) => {
  for (const options of [{ corrupted: false }, { corrupted: true }, { corrupted: true, echo: { token: "test" } }]) {
    const player = withLots(t, "none", GAUNTLET);
    player.getInventory().adds(WHIP, 1);
    gauntlet(t, player, options);
    player.appendDeath();
    tick(12);
    assert.deepEqual(holding(player), [], JSON.stringify(options));
    assert.equal(holds(player)[WHIP], 1, "what was brought is given back");
  }
});

test("the Gauntlet: leaving, escaping or logging out isn't a death", (t) => {
  for (const reason of ["exit", "escape", "logout"]) for (const echo of [undefined, { token: "test" }]) {
    const player = withLots(t, "none", GAUNTLET);
    gauntlet(t, player, { corrupted: true, echo }).end(reason, { fade: false });
    tick(5);
    assert.deepEqual(holding(player), ALL(), reason);
  }
});

test("a raid that fails for good keeps its new lot and loses the rest: Theatre of Blood, Tombs of Amascut", (t) => {
  const Theatre = require("../plugins/minigames/tob/Retrieval.TheatreOfBlood");
  const Tombs = require("../plugins/minigames/toa/Retrieval.TombsOfAmascut");
  for (const [chest, wipe] of [[Theatre, Theatre.storeAfterWipe], [Tombs, Tombs.storeLost]]) {
    const player = withLots(t, "none", TOB);
    player.setSkullTimer(100);
    player.getInventory().adds(WHIP, 1);
    wipe(player);
    assert.deepEqual(holding(player), []);
    assert.deepEqual(lotOf(chest.held(player).items), { [WHIP]: 1 });
    player.setLocation(new core.Location(...LUMBRIDGE));
    die(player);
    assert.equal(chest.held(player), null, "a later unsafe death loses it");
  }
});

test("what an older save left with Yama's Voice isn't lost to a raid", (t) => {
  const { HELD_ITEMS_ATTRIBUTE } = require("../plugins/bosses/yama/Common.Yama");
  const player = makePlayer(t, "none", LUMBRIDGE);
  player.setAttribute(HELD_ITEMS_ATTRIBUTE, { items: [[WHIP, 1, null]], paid: false });
  PM.emitCustomEvent(UNSAFE_DEATH, { player });
  assert.equal(player.getAttribute(HELD_ITEMS_ATTRIBUTE).items.length, 1);
});

// ---------------------------------------------------------------- what other content asks

test("every service answers item-retrieval:items, Nex's chest and Petrified Pete included", (t) => {
  const request = { player: withLots(t, "none", LUMBRIDGE), items: [] };
  PM.emitCustomEvent("item-retrieval:items", request);
  assert.deepEqual(request.items, ALL().map(() => ({ itemId: RUNE_SCIMITAR, amount: 1 })));
});

test("leaving a Group Ironman group as a ranked one takes the tradeables from every service, and leaves the rest", (t) => {
  const { wipeTradeables } = require("../plugins/modes/groupironman/Leaving.GroupIronman");
  const player = withLots(t, "group", LUMBRIDGE);
  player.setAttribute("nex:reclaim", [[RUNE_SCIMITAR, 1], [FIRE_CAPE, 1]]);
  wipeTradeables(player);
  assert.deepEqual(holding(player), []);
  assert.deepEqual(player.getAttribute("nex:reclaim"), [[FIRE_CAPE, 1]]);
  assert.equal(player.getAttribute("nex:reclaim-paid"), true, "the rest stays paid for");

  const all = withLots(t, "group", LUMBRIDGE);
  wipeTradeables(all);
  assert.deepEqual(all.getAttribute("nex:reclaim"), []);
  assert.equal(all.getAttribute("nex:reclaim-paid"), false, "an emptied chest owes nothing");
});
