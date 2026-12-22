// Run after `yarn build`: node --test tests/collection-log-item-varbits.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const Data = require("../plugins/achievements/collectionlog/Data.CollectionLog");
const Progress = require("../plugins/achievements/collectionlog/Progress.CollectionLog");
const ItemVarbits = require("../plugins/achievements/collectionlog/ItemVarbits.CollectionLog");

/** Cache script 4103's category struct -> completion varbit, by the category it names. */
const EXPECTED_PAGE_VARBITS = {
  "Abyssal Sire": 11963,
  "Aerial Fishing": 12032,
  "Alchemical Hydra": 12030,
  "All Pets": 12026,
  "Amoxliatl": 11288,
  "Araxxor": 11009,
  "Barbarian Assault": 12005,
  "Barracuda Trials": 18187,
  "Barrows Chests": 11964,
  "Beginner Treasure Trails": 11996,
  "Boat Paints": 18188,
  "Brimhaven Agility Arena": 12043,
  "Brutus": 20100,
  "Bryophyta": 11965,
  "Callisto and Artio": 11966,
  "Camdozaal": 12129,
  "Castle Wars": 12003,
  "Cerberus": 11967,
  "Chambers of Xeric": 11995,
  "Champion's Challenge": 12019,
  "Chaos Elemental": 11968,
  "Chaos Fanatic": 11969,
  "Chompy Bird Hunting": 12028,
  "Colossal Wyrm Agility": 11414,
  "Commander Zilyana": 11970,
  "Corporeal Beast": 11971,
  "Crazy Archaeologist": 11972,
  "Creature Creation": 12034,
  "Cyclopes": 12023,
  "Dagannoth Kings": 11973,
  "Deranged Archaeologist": 16559,
  "Doom of Mokhaiotl": 17794,
  "Duke Sucellus": 15251,
  "Easy Treasure Trails": 11997,
  "Elder Chaos Druids": 12024,
  "Elite Treasure Trails": 12000,
  "Elite Treasure Trails (Rare)": 12045,
  "Fishing Trawler": 12009,
  "Forestry": 14953,
  "Fortis Colosseum": 9990,
  "Fossil Island Notes": 12036,
  "General Graardor": 11974,
  "Giant Mole": 11975,
  "Giants' Foundry": 13957,
  "Glough's Experiments": 12017,
  "Gnome Restaurant": 12010,
  "Grotesque Guardians": 11976,
  "Guardians of the Rift": 13785,
  "Hallowed Sepulchre": 12011,
  "Hard Treasure Trails": 11999,
  "Hard Treasure Trails (Rare)": 12044,
  "Hespori": 12033,
  "Hunter Guild": 9991,
  "K'ril Tsutsaroth": 11981,
  "Kalphite Queen": 11977,
  "King Black Dragon": 11978,
  "Kraken": 11979,
  "Kree'arra": 11980,
  "Last Man Standing": 12041,
  "Lost Schematics": 18184,
  "Maggot King": 15457,
  "Magic Training Arena": 12004,
  "Mahogany Homes": 12015,
  "Master Treasure Trails": 12001,
  "Master Treasure Trails (Rare)": 12046,
  "Mastering Mixology": 11287,
  "Medium Treasure Trails": 11998,
  "Miscellaneous": 12025,
  "Monkey Backpacks": 12040,
  "Moons of Peril": 9989,
  "Motherlode Mine": 12021,
  "My Notes": 12037,
  "Nex": 13191,
  "Obor": 11982,
  "Ocean Encounters": 18185,
  "Pest Control": 12007,
  "Phantom Muspah": 6642,
  "Random Events": 12029,
  "Revenants": 12016,
  "Rogues' Den": 12012,
  "Rooftop Agility": 12035,
  "Royal Titans": 16085,
  "Sailing Miscellaneous": 18189,
  "Sarachnis": 12031,
  "Scorpia": 11983,
  "Scroll Cases": 16609,
  "Scurrius": 9595,
  "Sea Treasures": 18186,
  "Shades of Mort'ton": 12006,
  "Shared Treasure Trail Rewards": 12002,
  "Shayzien Armour": 12022,
  "Shellbane Gryphon": 18183,
  "Shooting Stars": 12048,
  "Skilling Pets": 12020,
  "Skotizo": 11984,
  "Slayer": 12018,
  "Soul Wars": 12047,
  "Temple Trekking": 12008,
  "Tempoross": 12049,
  "The Fight Caves": 11987,
  "The Gauntlet": 12038,
  "The Hueycoatl": 11289,
  "The Inferno": 11986,
  "The Leviathan": 15253,
  "The Mad Angel": 15752,
  "The Nightmare": 12039,
  "The Whisperer": 15252,
  "Theatre of Blood": 11994,
  "Thermonuclear Smoke Devil": 11985,
  "Tithe Farm": 12014,
  "Tombs of Amascut": 14475,
  "Tormented Demons": 10941,
  "Trouble Brewing": 12013,
  "TzHaar": 12027,
  "Vale Totems": 17795,
  "Vardorvis": 15254,
  "Venenatis and Spindel": 11988,
  "Vet'ion and Calvar'ion": 11989,
  "Volcanic Mine": 12042,
  "Vorkath": 11990,
  "Wintertodt": 11991,
  "Yama": 16254,
  "Zalcano": 11992,
  "Zulrah": 11993,
};

/** Every named (unnoted) alias this cache should build. A cache bump that adds a lookalike fails here. */
const EXPECTED_NAMED_ALIASES = {
  764: 12019,
  766: 12020,
  6657: 6654,
  6659: 6656,
  13323: 13324,
  13325: 13324,
  20667: 20665,
  20669: 20665,
  20671: 20665,
  20673: 20665,
  20675: 20665,
  20677: 20665,
  20679: 20665,
  20681: 20665,
  20683: 20665,
  20685: 20665,
  20687: 20665,
  20689: 20665,
  20691: 20665,
  21187: 13321,
  21188: 13321,
  21189: 13321,
  21190: 13321,
  21191: 13321,
  21192: 13321,
  21193: 13321,
  21194: 13321,
  21195: 13321,
  21196: 13321,
  21197: 13321,
  21340: 13321,
  21358: 13321,
  21359: 13321,
  21360: 13321,
  21990: 20665,
  25617: 10859,
  25624: 13273,
  25627: 12019,
  25628: 12020,
  25629: 24882,
  25630: 12854,
  25842: 23495,
  25843: 23495,
  29992: 29990,
  30805: 30803,
  31276: 13321,
};

function progressApi(events) {
  return {
    core,
    persistAttribute() {},
    onPlayerLogin() {},
    onCustomEvent() {},
    getTaskManager: () => ({ submit() {} }),
    emitCustomEvent(name, request) {
      if (name !== "collection-log:item-obtained") return;
      events.push(request);
      ItemVarbits.onItemObtained(request);
    },
  };
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Data({ core });
  Progress(progressApi([]));
  ItemVarbits.init({ core, onPlayerLogin() {}, onCustomEvent() {} });
});

function player(items = {}) {
  const sent = new Map();
  const attributes = new Map([["clog.items", { ...items }]]);
  const sender = {
    sendVarbit: (id, value) => sent.set(id, value),
    sendConfig: (id, value) => sent.set(id, value),
    sendInterfaceRemoval: () => sender,
    sendSubInterface: () => sender,
  };
  return {
    sent,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    sendMessage() {},
    isRegistered: () => true,
  };
}

test("every current category's page completion varbit is mapped", () => {
  const categories = new Set(Data.tabs().flatMap((tab) => tab.categories).map((category) => category.name));
  const sent = Object.fromEntries(ItemVarbits.pageFlags.map((flag) => [flag.category.name, flag.varbit]));
  const expected = { ...EXPECTED_PAGE_VARBITS };
  // Revision 243 script 4103 adds struct 1102 -> varbit 16947.
  if (CachePipeline.getActive().revision >= 243) expected["Prison of Ræun"] = 16947;
  assert.deepEqual(sent, expected, "cache script 4103's exact page mapping");
  const completion = [...core.CacheDefinitions.getVarbitNames()]
    .filter(([, name]) => /^collection_.+_completed$/.test(name));
  // A cache page that no current category has: venators has no struct in this revision.
  const unmapped = new Set(["collection_other_venators_completed"]);
  for (const [varbit, name] of completion) {
    if (unmapped.has(name)) {
      assert.equal(ItemVarbits.PAGE_ALIASES[name.replace(/^collection_/, "").replace(/_completed$/, "")], undefined);
      continue;
    }
    const slug = name.replace(/^collection_/, "").replace(/_completed$/, "");
    const category = ItemVarbits.PAGE_ALIASES[slug];
    assert.ok(category, `${name} maps to a category`);
    assert.ok(categories.has(category), `${name} -> ${category} exists`);
    assert.ok(ItemVarbits.pageFlags.some((flag) => flag.varbit === varbit), `${name} is sent`);
  }
  assert.ok(ItemVarbits.pageFlags.some((flag) => flag.category.name === "Easy Treasure Trails"));
  assert.ok(ItemVarbits.pageFlags.some((flag) => flag.category.name === "Motherlode Mine"));
  assert.equal(ItemVarbits.itemFlags.length, 64);
});

test("a complete page sends its flag and an incomplete page sends zero", () => {
  const volcanic = ItemVarbits.pageFlags.find((flag) => flag.category.name === "Volcanic Mine");
  const complete = Object.fromEntries(volcanic.category.items.map((id) => [id, 1]));
  const p = player(complete);
  ItemVarbits.sendFlags(p);
  assert.equal(p.sent.get(volcanic.varbit), 1);
  const other = ItemVarbits.pageFlags.find((flag) => flag.category.name === "Forestry");
  assert.equal(p.sent.get(other.varbit), 0);
});

test("the outfit alone does not complete Motherlode Mine, and all six items do", () => {
  const page = ItemVarbits.pageFlags.find((flag) => flag.category.name === "Motherlode Mine");
  const outfit = page.category.items.filter((id) => id !== 12019 && id !== 12020);
  assert.equal(outfit.length, 4);
  const four = player(Object.fromEntries(outfit.map((id) => [id, 1])));
  ItemVarbits.sendFlags(four);
  assert.equal(four.sent.get(page.varbit), 0, "4/6 is incomplete");
  const six = player(Object.fromEntries(page.category.items.map((id) => [id, 1])));
  ItemVarbits.sendFlags(six);
  assert.equal(six.sent.get(page.varbit), 1);
});

test("obtaining the last item sends the completed page flag through the real obtain event", () => {
  const page = ItemVarbits.pageFlags.find((flag) => flag.category.name === "Motherlode Mine");
  const last = page.category.items.at(-1);
  const earlier = Object.fromEntries(page.category.items.filter((id) => id !== last).map((id) => [id, 1]));
  const p = player(earlier);
  const events = [];
  Progress(progressApi(events));
  assert.equal(Progress.obtain(p, last, 1, { silent: true }), true);
  assert.equal(p.sent.get(page.varbit), 1, "the page turns green on its last slot");
});

test("Easy Treasure Trails is not green with no items and is once all 131 are obtained", () => {
  const page = ItemVarbits.pageFlags.find((flag) => flag.category.name === "Easy Treasure Trails");
  assert.equal(page.category.items.length, 131);
  const empty = player();
  ItemVarbits.sendFlags(empty);
  assert.equal(empty.sent.get(page.varbit), 0);
  const complete = player(Object.fromEntries(page.category.items.map((id) => [id, 1])));
  ItemVarbits.sendFlags(complete);
  assert.equal(complete.sent.get(page.varbit), 1);
});

test("an older same-named item id fills the current log slot", () => {
  const p = player();
  const events = [];
  Progress(progressApi(events));
  assert.equal(Progress.obtain(p, 764, 1, { silent: true }), true, "the old Coal bag id");
  assert.equal(Progress.obtain(p, 766, 1, { silent: true }), true, "the old Gem bag id");
  assert.equal(Progress.obtained(p, 12019), 1);
  assert.equal(Progress.obtained(p, 12020), 1);
  assert.equal(Progress.obtained(p, 764), 1, "the alias query reads the slot's count");
  assert.equal(Progress.obtained(p, 766), 1);
  assert.deepEqual(Data.categoriesOf(764).map((category) => category.name), ["Motherlode Mine"]);
  assert.deepEqual(events.map((event) => [event.itemId, event.amount]), [[12019, 1], [12020, 1]]);
  for (const id of [4041, 4561, 9589, 8015, 2425, 12765]) {
    assert.equal(Data.logItemId(id), null, `${id} only shares a name, not the item definition`);
  }
  assert.equal(Data.logItemId(11236), 11235, "a noted copy fills its unnoted slot");
  assert.equal(Data.logItemId(4152), 4151);
  const named = Object.fromEntries([...Data.load().aliasById]
    .filter(([id]) => core.CacheDefinitions.getItem(id)?.noteTemplate < 0));
  assert.deepEqual(named, EXPECTED_NAMED_ALIASES, "the exact named-alias list");
  for (const id of [4037, 4039, 4038, 4040]) {
    assert.equal(Data.logItemId(id), null, `${id} is a Castle Wars game standard, not the reward banner`);
  }
  assert.equal(Data.logItemId(27693), null, "the Volcanic Mine ore pack is not the Giants' Foundry slot");
  assert.equal(Data.logItemId(33371), null, "this Mark of Grace has its own released form");
  assert.equal(Progress.obtain(p, 27693, 1, { silent: true }), false);
  assert.equal(Progress.obtained(p, 27019), 0);
  assert.equal(Data.logItemId(20667), 20665, "a pet variant still fills the base pet's slot");
  assert.equal(Data.logItemId(21187), 13321);
  assert.equal(Progress.obtain(p, 11236, 1, { silent: true }), true);
  assert.equal(Progress.obtained(p, 11235), 1, "the noted copy logs the unnoted slot");
});

test("an item varbit follows the obtained quantity", () => {
  const flag = ItemVarbits.itemFlags[0];
  const p = player({ [flag.itemId]: 1 });
  ItemVarbits.sendFlags(p);
  assert.equal(p.sent.get(flag.varbit), 1);
  const empty = player();
  ItemVarbits.sendFlags(empty);
  assert.equal(empty.sent.get(flag.varbit), 0);
});

test("item varbits carry the count, not a 0/1 flag, clamped to their width", () => {
  const flag = ItemVarbits.itemFlags.find((entry) => entry.itemId === 22446); // vial of blood, 16 bits
  assert.ok(flag, "the vial of blood has a count varbit");
  const p = player({ [flag.itemId]: 5261 });
  ItemVarbits.sendFlags(p);
  assert.equal(p.sent.get(flag.varbit), 5261);
  const capped = player({ [flag.itemId]: 70000 });
  ItemVarbits.sendFlags(capped);
  assert.equal(capped.sent.get(flag.varbit), ItemVarbits.varbitMask(flag.varbit));
});

test("every obtain resends the count, including a repeat fill", () => {
  const flag = ItemVarbits.itemFlags[0];
  const p = player({ [flag.itemId]: 1 });
  const events = [];
  Progress(progressApi(events)); // capture the obtain event and route it to ItemVarbits
  assert.equal(Progress.obtain(p, flag.itemId, 1, { silent: true }), false, "already logged: counted, no first fill");
  assert.equal(Progress.obtained(p, flag.itemId), 2);
  assert.deepEqual(events.map((event) => [event.itemId, event.amount]), [[flag.itemId, 2]]);
  assert.equal(p.sent.get(flag.varbit), 2, "the repeat fill's count is sent");
});
