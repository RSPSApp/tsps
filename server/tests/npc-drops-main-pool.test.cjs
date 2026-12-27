// Run after `yarn build`: node --test tests/npc-drops-main-pool.test.cjs
// The main roll of tables whose rows exclude each other or come with a shared table, through the real loader, roller and
// drop viewer on the generated export: dragons (Monkey Madness II, Barbarian Training), ankous (place), lizards (herbs).
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const Drops = require("../plugins/npcs/NpcDrops.plugin");
const { buildDrops } = require("../plugins/interface/monsterexamine/Drops.MonsterExamine");

const { rollTable, rollOnce, tablesByNpc, loadDrops, withoutOtherLocations, withoutOtherPlayers, withSouthWestTile } = Drops.__internals;
const COINS = 995, FIRE_RUNE = 554, LAW_RUNE = 563, DRAGON_TIPS = 19582, RUNE_HASTA = 11377, RUNE_SPEAR = 1247;
const LUMBRIDGE = new Location(3222, 3218, 0), CEMETERY = new Location(2975, 3750, 0), STRONGHOLD = new Location(2330, 5210, 0);
const customEvents = new Map();
let quests = {}, started = {}, smithing = null;

before(() => {
  CachePipeline.initialize();
  const api = new Proxy({
    core: PluginManager.getCoreApi(),
    getPluginConfig: (_key, fallback) => fallback,
    onCustomEvent: (name, handler) => customEvents.set(name, handler),
    emitCustomEvent: (name, event) => {
      if (name === "quest:is-complete" && event.key in quests) event.complete = quests[event.key];
      if (name === "quest:is-started" && event.key in started) event.started = started[event.key];
      if (name === "barbarian-training:sections-complete" && event.sections.join() === "smithing") event.complete = smithing;
    },
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  Drops.register(api);
  loadDrops();
});

const player = { getEquipment: () => ({ get: () => null, getItems: () => [], getAmount: () => 0 }), getAttribute: () => undefined,
  getInventory: () => ({ getAmount: () => 0 }), getBanks: () => [], getLocation: () => LUMBRIDGE };
const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const tableOf = (id) => [...tablesByNpc.values()].flat().find((table) => table.table_id === id);
const npcAt = (location) => ({ getId: () => 1, getLocation: () => location, getCurrentDefinition: () => ({ getName: () => "Monster", getCombatLevel: () => 50 }) });
const isMain = (row) => !row.always && !row.pre_roll && !row.separate_roll;
const eligible = (id, location = LUMBRIDGE) => withoutOtherPlayers(withoutOtherLocations(tableOf(id), npcAt(location)), player);
const slots = (table) => table.entries.filter(isMain).reduce((sum, row) => sum + row.weight, 0);
const weights = (table, itemId, name) => table.entries.filter((row) => isMain(row) && row.item_id === itemId && (!name || row.name === name)).map((row) => row.weight);

test("every main row of the export is stated over its table's roll", () => {
  const raw = require("../data/definitions/npc-drops.json").tables;
  const wrong = Object.values(raw).filter((table) => table.entries?.some((row) => isMain(row) && row.out_of !== table.main_max_roll));
  assert.deepEqual(wrong.map((table) => table.table_id), []);
});

test("a dragon drops coins before Monkey Madness II, dragon javelin tips after it, and the rest at the same rate", () => {
  for (const [id, size, tips] of [["red_dragon", 128, 10], ["lava_dragon", 128, 7], ["steel_dragon", 128, 5], ["rune_dragon", 127, 5]]) {
    quests = { monkey_madness_ii: false };
    const before = eligible(id);
    quests = { monkey_madness_ii: true };
    const after = eligible(id);
    assert.deepEqual([slots(before), slots(after), before.main_max_roll], [size, size, size], id);
    assert.deepEqual([weights(before, DRAGON_TIPS), weights(after, DRAGON_TIPS)], [[], [tips]], id);
  }
});

test("an ancient feral vyre drops vampyre dust only after The Blood Moon Rises, a vyrewatch always", () => {
  const VAMPYRE_DUST = 3325;
  const drops = (id) => rollTable(tableOf(id), player, npcAt(LUMBRIDGE)).filter((drop) => drop.itemId === VAMPYRE_DUST).length;
  quests = { the_blood_moon_rises: false };
  assert.deepEqual([drops("ancient_feral_vyre"), drops("vyrewatch")], [0, 1]);
  quests = { the_blood_moon_rises: true };
  assert.deepEqual([drops("ancient_feral_vyre"), drops("vyrewatch")], [1, 1]);
});

test("a monkey leaves its bones until Tai Bwo Wannai Trio is started, its corpse from then on", () => {
  const MONKEY_BONES = 3183, MONKEY_CORPSE = 3166;
  const remains = () => rollTable(tableOf("monkey_monster"), player, npcAt(LUMBRIDGE)).map((drop) => drop.itemId).filter((id) => id === MONKEY_BONES || id === MONKEY_CORPSE);
  started = { tai_bwo_wannai_trio: false };
  assert.deepEqual(remains(), [MONKEY_BONES]);
  started = { tai_bwo_wannai_trio: true };
  assert.deepEqual(remains(), [MONKEY_CORPSE]);
  // A free world never leaves the members-only corpse: bones, whatever the quest says.
  const world = require("../dist/game/definition/WorldDefinition");
  const original = world.isMembersWorld;
  world.isMembersWorld = () => false;
  try {
    assert.deepEqual(remains(), [MONKEY_BONES]);
    started = { tai_bwo_wannai_trio: false };
    assert.deepEqual(remains(), [MONKEY_BONES]);
  } finally {
    world.isMembersWorld = original;
  }
});

test("a brutal black dragon drops the spear until Otto has heard of the hasta", () => {
  quests = { monkey_madness_ii: true };
  smithing = false;
  assert.deepEqual([weights(eligible("brutal_black_dragon"), RUNE_SPEAR), weights(eligible("brutal_black_dragon"), RUNE_HASTA)], [[10], []]);
  assert.equal(slots(eligible("brutal_black_dragon")), 127, "one slot of 128 is empty on the Wiki");
  smithing = true;
  assert.deepEqual([weights(eligible("brutal_black_dragon"), RUNE_SPEAR), weights(eligible("brutal_black_dragon"), RUNE_HASTA)], [[], [10]]);
  assert.equal(slots(eligible("brutal_black_dragon")), 127, "one slot of 128 is empty on the Wiki");
});

test("an ankou's rows fill its roll of 100 at each of its places", () => {
  for (const [location, law] of [[LUMBRIDGE, 7], [CEMETERY, 3], [STRONGHOLD, 4]]) {
    const table = eligible("ankou", location);
    assert.equal(slots(table), 100);
    assert.deepEqual(weights(table, LAW_RUNE), [law]);
  }
});

test("no row is cut off when nobody answers which side of a choice the player gets", (t) => {
  quests = {};
  smithing = null;
  const table = eligible("brutal_black_dragon");
  assert.ok(slots(table) > table.main_max_roll);
  const rows = table.entries.filter(isMain), last = rows.at(-1);
  t.mock.method(Math, "random", () => 1 - 1e-9);
  const plain = rows.map((row) => ({ item_id: row === last ? COINS : FIRE_RUNE, quantity: [1, 1], weight: row.weight }));
  const rolled = rollOnce({ ...table, entries: plain }, plain, player).map((drop) => drop.itemId);
  assert.deepEqual(rolled, [COINS]);
});

test("a lizard's 42 fire runes come alone or with its herb, as the drop viewer says", (t) => {
  t.mock.method(Math, "random", seeded(2026));
  const table = tableOf("lizard"), npc = npcAt(LUMBRIDGE), kills = 40_000;
  const herbs = new Set(require("../data/definitions/npc-drop-subtables.json").herb.entries.map((row) => row.item_id));
  let runes = 0, withHerb = 0;
  for (let kill = 0; kill < kills; kill++) {
    const drops = rollTable(table, player, npc);
    if (!drops.some((drop) => drop.itemId === FIRE_RUNE && drop.amount === 42)) continue;
    runes++;
    if (drops.some((drop) => herbs.has(drop.itemId))) withHerb++;
  }
  assert.ok(Math.abs(runes / kills - 14 / 128) < 0.01, `${runes / kills}`);
  assert.ok(Math.abs(withHerb / kills - 10 / 128) < 0.01, `${withHerb / kills}`);
  const [npcId] = [...tablesByNpc].find(([, tables]) => tables[0].table_id === "lizard");
  const request = { npcId, npc, player };
  customEvents.get("npc-drops:describe")(request);
  const shown = buildDrops(request.source, (id) => `Item ${id}`).rows.filter((row) => row.icon === FIRE_RUNE && /\bx42\b/.test(row.detail));
  assert.deepEqual(shown.map((row) => row._rate).sort(), [4 / 128, 10 / 128]);
  assert.ok(shown.some((row) => /together with a roll of the herb table/.test(row.terms)));
});

const BRONZE_DEFENDER = 8844, RUNE_DEFENDER = 8850, IRON_TWO_HANDED = 1309, BONE_CLUB = 5018, BONE_SPEAR = 5016;
const share = (id, itemId) => tableOf(id).entries.filter((row) => isMain(row) && row.item_id === itemId)
  .reduce((sum, row) => sum + row.weight / tableOf(id).main_max_roll, 0);
const near = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} for ${expected}`);

test("a half slot on the Wiki is a half slot here", () => {
  const RAW_SHARK = 383, IRON_ORE = 440, RUNE_MED_HELM = 1147, RUSTY_SWORD = 686, HAM_SHIRT = 4298, MANTA_RAY = 391;
  near(share("drake", RAW_SHARK), 1.5 / 93, "drake, raw shark");
  near(share("guardian_drake", RAW_SHARK), 1.5 / 93, "guardian drake, raw shark");
  near(share("sulphur_lizard", IRON_ORE), 21.5 / 128, "sulphur lizard, iron ore");
  near(share("cave_kraken", RUNE_MED_HELM), 6.5 / 200, "cave kraken, rune med helm");
  near(share("kraken", RUSTY_SWORD), 1.75 / 128, "kraken, rusty sword");
  near(share("h_amguard", HAM_SHIRT), 1.33 / 110, "H.A.M. Guard, ham shirt");
  near(share("phantom_muspah", RAW_SHARK), 3.75 / 235, "Phantom Muspah, raw shark");
  near(share("phantom_muspah", MANTA_RAY), 2.5 / 235, "Phantom Muspah, manta ray");
});

test("items the Wiki drops together come in one roll, and never one without the other", (t) => {
  t.mock.method(Math, "random", seeded(1224));
  quests = { monkey_madness_ii: true };
  for (const [id, chance, first, second] of [
    ["chaos_fanatic", 5 / 128, [1622, 6], [1624, 4]],
    ["crazy_archaeologist", 5 / 128, [1622, 6], [1624, 4]],
    ["zombie_sepulchre_of_death", 5 / 256, [526, 3], [532, 6]],
  ]) {
    const kills = 30_000, table = tableOf(id), npc = npcAt(LUMBRIDGE);
    const has = (drops, [itemId, amount]) => drops.some((drop) => (drop.itemId === itemId || drop.itemId === itemId - 1 && drop.noted) && drop.amount === amount);
    let together = 0;
    for (let kill = 0; kill < kills; kill++) {
      const drops = rollTable(table, player, npc);
      if (!has(drops, first)) continue;
      assert.ok(has(drops, second), `${id}: ${JSON.stringify(drops)}`);
      together++;
    }
    assert.ok(Math.abs(together / kills - chance) < 0.006, `${id}: ${together / kills}`);
  }
  const [axe] = tableOf("mithril_dragon").entries.filter((row) => row.bonus_drops?.length);
  assert.deepEqual([axe.name, axe.weight, axe.bonus_drops.map((row) => row.name)], ["Rune battleaxe", 4, ["Shark"]]);
  assert.equal(slots(eligible("mithril_dragon")), 128);
});

test("a rate over thousands is read past its comma: the Sepulchre zombie's curved bone is 1/5,012.5, not 1/5", () => {
  const CURVED_BONE = 10977;
  const [bone] = tableOf("zombie_sepulchre_of_death").tertiary.filter((row) => row.item_id === CURVED_BONE);
  assert.deepEqual([bone.weight, bone.out_of], [1, 5013]);
});

test("a table holds no more than its one roll", () => {
  quests = { monkey_madness_ii: true };
  for (const [id, size] of [["chaos_fanatic", 128], ["crazy_archaeologist", 128], ["mithril_dragon", 128], ["sea_snake_hatchling", 128],
    ["sea_snake_young", 128], ["giant_sea_snake", 128], ["zombie_sepulchre_of_death", 256], ["cyclops_drop_table_warriors_guild_top_floor", 100]]) {
    assert.equal(tableOf(id).main_max_roll, size, id);
    assert.ok(slots(eligible(id)) <= size, id);
  }
});

test("each cave goblin guard drops the weapon of its own version", () => {
  for (const [npcId, own, other] of [[5335, BONE_CLUB, BONE_SPEAR], [5334, BONE_SPEAR, BONE_CLUB], [2316, BONE_CLUB, BONE_SPEAR], [2317, BONE_SPEAR, BONE_CLUB]]) {
    const [table, ...more] = tablesByNpc.get(npcId);
    assert.deepEqual([more.length, table.main_max_roll, weights(table, own), weights(table, other)], [0, 128, [20], []], String(npcId));
  }
});

test("a top-floor cyclops's defenders take nothing from its other drops, and the drop viewer still lists them", () => {
  const id = "cyclops_drop_table_warriors_guild_top_floor";
  near(share(id, IRON_TWO_HANDED), 2 / 100, "iron 2h sword");
  const [npcId] = [...tablesByNpc].find(([, tables]) => tables[0].table_id === id);
  const request = { npcId, npc: npcAt(LUMBRIDGE), player };
  customEvents.get("npc-drops:describe")(request);
  const { rows } = buildDrops(request.source, (itemId) => `Item ${itemId}`);
  for (const defender of [BRONZE_DEFENDER, RUNE_DEFENDER]) {
    near(rows.find((row) => row.icon === defender)._rate, 2 / 100, `defender ${defender}`);
  }
});

const SEA_SNAKES = [["sea_snake_hatchling", 60], ["sea_snake_young", 60], ["giant_sea_snake", 59]];
const sharedItems = (name) => new Set(require("../data/definitions/npc-drop-subtables.json")[name].entries.map((row) => row.item_id));

test("a sea snake's herb and seed slots are 44 coins, except to a player on its south-west tile", (t) => {
  t.mock.method(Math, "random", seeded(1101));
  const herbs = sharedItems("herb"), seeds = sharedItems("uncommonSeed"), kills = 20_000;
  const at = (location) => ({ ...player, getLocation: () => location });
  const under = new Location(3222, 3218, 0), beside = new Location(3221, 3218, 0), above = new Location(3222, 3218, 1);
  for (const [id, coins] of SEA_SNAKES) {
    const table = tableOf(id), npc = npcAt(LUMBRIDGE);
    assert.equal(slots(withSouthWestTile(table, at(under), npc.getLocation())), 128, id);
    for (const [tile, expected] of [[under, [coins - 19, 5, 14]], [beside, [coins, 0, 0]], [above, [coins, 0, 0]]]) {
      const seen = [0, 0, 0];
      for (let kill = 0; kill < kills; kill++) {
        const drops = rollTable(table, at(tile), npc);
        if (drops.some((drop) => drop.itemId === COINS && drop.amount === 44)) seen[0]++;
        if (drops.some((drop) => herbs.has(drop.itemId))) seen[1]++;
        if (drops.some((drop) => seeds.has(drop.itemId))) seen[2]++;
      }
      seen.forEach((count, index) => assert.ok(expected[index] === 0 ? count === 0 : Math.abs(count / kills - expected[index] / 128) < 0.012,
        `${id} at ${tile}: ${seen.map((n) => n / kills * 128)} of 128 for ${expected}`));
    }
  }
});

test("the drop viewer lists a sea snake's herbs and seeds under their condition", () => {
  const herbs = sharedItems("herb"), seeds = sharedItems("uncommonSeed");
  for (const [id, coins] of SEA_SNAKES) {
    const [npcId] = [...tablesByNpc].find(([, tables]) => tables[0].table_id === id);
    const request = { npcId, npc: npcAt(LUMBRIDGE), player };
    customEvents.get("npc-drops:describe")(request);
    const { rows } = buildDrops(request.source, (itemId) => `Item ${itemId}`);
    const secret = rows.filter((row) => herbs.has(row.icon) || seeds.has(row.icon));
    assert.equal(secret.length, herbs.size + seeds.size, id);
    for (const row of secret) {
      assert.equal(row.group, "conditional", `${id}: ${row.name}`);
      assert.match(row.terms, /Only for a player standing on its south-west tile as it dies, in place of some of the coins\./);
    }
    // The Wiki rounds the seeds' own rates, so they add up to a little less than one.
    const shown = secret.reduce((sum, row) => sum + row._rate, 0);
    assert.ok(Math.abs(shown - 19 / 128) < 0.001, `${id}, herbs and seeds: ${shown}`);
    assert.deepEqual(rows.filter((row) => row.icon === COINS && /\bx44\b/.test(row.detail)).map((row) => row._rate), [coins / 128], id);
  }
});
