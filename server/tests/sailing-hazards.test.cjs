// Run after `yarn build`: node --test tests/sailing-hazards.test.cjs
// The sea's hazards (docs/sailing.md, Sea hazards) against the rsprox captures: where they are, what
// they do to a boat without the parts for them, the crew's panic, salvaging, and the sea's edge.
const assert = require("node:assert/strict");
const { before, beforeEach, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
before(() => CachePipeline.initialize());

const { PluginManager } = require("../dist/plugins/PluginManager");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { BoatMoveMode } = require("../dist/game/content/sailing/Boat");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const { Mobile } = require("../dist/game/entity/impl/Mobile");
const { Location } = require("../dist/game/model/Location");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const { emptySailingState } = require("../dist/game/content/sailing/SailingState");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { World } = require("../dist/game/World");

const { areaAt } = require("../plugins/skills/sailing/hazards/Areas.Hazards");
const charting = require("../plugins/skills/sailing/data/charting.json");
const common = require("../plugins/skills/sailing/crew/Common.Crew");
const assign = require("../plugins/skills/sailing/crew/Assign.Crew");
const facilities = require("../plugins/skills/sailing/BoatFacilities.Sailing");
const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");
const hazards = require("../plugins/skills/sailing/Hazards.Sailing");

const SAILING = "Sailing";
const RED = "<col=ff3045>";
const JIM = 1;
const SLOT0_POSITION = 19478;
const SIDEPANEL_POSITION0 = 19238;
const OPEN_SEA = [2990, 3000];
const STORM = [3050, 2850];
const CRANDOR = [2804, 3280];
const AEHECATL = [1180, 3006];
const CRYSTAL = [2118.75, 3315.5];
const PROFANE = [3463.5, 2236.5];
const SUNBAKED = [1674.5, 2476.25];
const FETID = [2460, 2881];
const KELP = [2057, 2317];
const ICY = [2144, 4067];
const ETERNAL_COLD = [1500, 4050];
const SCALDING = [3000, 4050];

let api;
/** The salvaging plugin's own object handler: a hook's Deploy. */
let deployHook;
before(() => {
  content();
  api = { ...PluginManager.createApi("SailingHazardsTest"), persistAttribute() {}, sendMultiChatboxPrompt: () => true };
  require("../plugins/skills/sailing/Panel.Sailing").register(api);
  require("../plugins/skills/sailing/Crew.Sailing").register(api);
  require("../plugins/skills/sailing/Helm.Sailing").register({ ...api, onObjectInteraction() {}, onObjectRoute() {} });
  require("../plugins/skills/sailing/Salvaging.Sailing").register({ ...api, onObjectInteraction: (...args) => { deployHook ??= args.at(-1); }, onServerStartup() {} });
  require("../plugins/skills/sailing/SeaCombat.Sailing").register({ ...api, onObjectInteraction() {}, onServerStartup() {} });
  require("../plugins/skills/sailing/ShipCombat.Sailing").attach(api);
  hazards.register(api);
});
// Open water everywhere: this harness loads no map.
beforeEach((t) => {
  t.mock.method(RegionManager, "isWater", () => true);
  t.mock.method(RegionManager, "getClipping", () => 0);
});

let nextIndex = 900;
/** Every player, their timers running with the ticks. */
const captains = new Set();
/** A player on the real Mobile prototype, with varbits, attributes, levels and what they're sent. */
function captain({ level = 99 } = {}) {
  const player = Object.create(Mobile.prototype);
  const index = nextIndex++;
  const varbits = new Map();
  const varps = new Map();
  const attributes = new Map();
  const sent = [];
  const said = [];
  const xp = [];
  const hurt = [];
  const prayers = [];
  const levels = new Map([[SAILING, level], ["Prayer", 60]]);
  let location = new Location(3060, 2980, 0);
  let sailing = emptySailingState();
  let dialogue;
  let current;
  const sender = new Proxy({}, {
    get: (_t, key) => (...args) => {
      if (key === "getVarbit") return varbits.get(args[0]) ?? 0;
      if (key === "getVarp") return varps.get(args[0]) ?? 0;
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendConfig") varps.set(args[0], args[1]);
      sent.push([key, ...args]);
      return sender;
    },
  });
  Object.assign(player, {
    varbits, varps, attributes, sent, said, xp, levels, hurt, prayers, hitpoints: 99, timers: new Map(), graphics: [],
    messages: () => sent.filter(([key]) => key === "sendMessage" || key === "sendTypedMessage").map((entry) => entry.at(-1)),
    getIndex: () => index,
    isPlayer: () => true,
    isNpc: () => false,
    isRegistered: () => true,
    getAsPlayer: () => player,
    getUsername: () => "captain", getDisplayName: () => "captain",
    sendMessage: (message) => sent.push(["sendMessage", message]),
    forceChat: (text) => { said.push(text); return player; },
    performAnimation() {},
    setPositionToFace() { return player; },
    getLocation: () => location,
    getTimers: () => ({ registers: (key, ticks) => player.timers.set(key, ticks), cancel: (key) => player.timers.delete(key), has: (key) => player.timers.has(key), getTicks: (key) => player.timers.get(key) ?? 0,
      extendOrRegister: (key, ticks) => player.timers.set(key, Math.max(ticks, player.timers.get(key) ?? 0)) }),
    performGraphic: (graphic) => player.graphics.push(graphic.getId()),
    setLocation: (next) => { location = next; return player; },
    getMovementQueue: () => ({ reset() {}, handleRegionChange() {}, size: () => 0 }),
    setNeedsPlacement() {},
    setResetMovementQueue() {},
    setMobileInteraction() {},
    getLocalPlayers: () => [],
    getSailing: () => sailing,
    setSailing: (next) => { sailing = next; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => levels.get(skill.getName?.() ?? skill) ?? 1,
      getMaxLevel: (skill) => levels.get(skill.getName?.() ?? skill) ?? 1,
      addExperiences: (skill, amount) => xp.push(amount),
      decreaseCurrentLevel: (skill, amount, low) => levels.set(skill.getName(), Math.max(low, (levels.get(skill.getName()) ?? 1) - amount)),
    }),
    getEquipment: () => ({ get: () => undefined, getItems: () => [], contains: () => false }),
    getHitpoints: () => player.hitpoints,
    getPrayerActive: () => prayers,
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => hits.forEach((hit) => { hurt.push(hit.getDamage()); player.hitpoints = Math.max(0, player.hitpoints - hit.getDamage()); }) }) }),
    getLocalNpcs: () => [],
    getDialogueManager: () => ({
      startDialogues: (chain) => { dialogue = chain; current = [...chain.getDialogues().values()][0]; },
      getCurrent: () => current,
      reset() { current = undefined; },
    }),
    dialogue: () => dialogue,
    getPacketSender: () => sender,
    getInterfaceId: () => player.interfaceId ?? -1,
    setInterfaceId: (id) => { player.interfaceId = id; },
  });
  captains.add(player);
  player.inventory = new Inventory(player);
  player.inventory.resetItems();
  player.getInventory = () => player.inventory;
  World.getPlayers().get = ((get) => (i) => (i === index ? player : get(i)))(World.getPlayers().get.bind(World.getPlayers()));
  return player;
}

function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    for (const player of captains) for (const [key, left] of player.timers) player.timers.set(key, Math.max(0, left - 1));
    World.processCycle = (World.processCycle | 0) + 1;
    TaskManager.process();
    BoatManager.tick();
  }
}

function place(boat, [x, y]) {
  BoatManager.teleport(boat, { fineX: Math.round(x * 128), fineY: Math.round(y * 128) });
}

/** Out at sea on a skiff, with a crewmate if asked, its parts all the first tier unless given. */
function atSea(player, { parts = {}, crew = [] } = {}) {
  common.update(player, (state) => crew.forEach((id, slot) => {
    state.recruited.push(id);
    state.slots[slot] = id;
  }));
  Sailing.giveBoat(player, "skiff", "the_pandemonium");
  const owned = Sailing.activeBoat(player);
  Object.assign(owned.parts, parts);
  assert.equal(Sailing.board(player, "the_pandemonium"), null);
  const boat = Sailing.instanceAboard(player);
  boat.helmPlayerId = player.getIndex();
  place(boat, OPEN_SEA);
  tick(2);
  player.sent.length = 0;
  return { owned, boat };
}

function ashore(player) {
  if (Sailing.instanceAboard(player)) Sailing.disembark(player, "the_pandemonium");
}

/** The ticks (from 1) of the next `count` a red message comes on, with the boat's HP lost and the player's on each. */
function effects(player, owned, count) {
  const found = [];
  for (let at = 1; at <= count; at++) {
    const damage = owned.damage ?? 0;
    const seen = player.messages().length;
    const hurt = player.hurt.length;
    tick();
    const red = player.messages().slice(seen).filter((message) => message.startsWith(RED));
    for (const message of red) found.push([at, (owned.damage ?? 0) - damage, player.hurt[hurt] ?? 0, message.slice(RED.length)]);
  }
  return found;
}

/** The first helm that moves through kelp. */
function kelpHelm(owned) {
  const { boatStats } = require("../plugins/skills/sailing/BoatParts.Sailing");
  return Array.from({ length: 9 }, (_, tier) => tier).find((helm) => boatStats({ ...owned, parts: { ...owned.parts, helm } }).tangledKelpResistance > 0);
}

function sounds(player) {
  return player.sent.filter(([key]) => key === "sendSoundEffect").map(([, id]) => id);
}

// Where recorded boats were (1: hurt by the hazard; 0: not, yet or any more), by recording. Boats in
// the beta (1001238) were let go sooner than the sea's scenery ends now, so only its hits count.
const RECORDED = [
  ["jagged", 0, 2801.5, 3275], ["jagged", 1, 2801.5, 3276.75], ["jagged", 1, 2846.5, 3321.75], ["jagged", 0, 2843.5, 3322.5], // 940
  ["jagged", 0, 2868.75, 3308.5], ["jagged", 0, 2855, 3321], ["jagged", 1, 2859.75, 3319], // 3467, 3795
  ["jagged", 1, 2814.5, 3227.5], ["jagged", 0, 2808.25, 3224.75], ["jagged", 1, 2802, 3282.75], // 1002485
  ["jagged", 0, 1179.5, 3000], ["jagged", 1, 1179.5, 3001], ["jagged", 1, 1184.5, 3001], // 944
  ["stormy", 0, 3013.25, 2932.25], ["stormy", 1, 3010, 2929], ["stormy", 1, 3010.25, 2929.75], ["stormy", 0, 3007, 2933], // 3834
  ["stormy", 0, 2993.75, 2933.5], ["stormy", 1, 3117, 2907.75], ["stormy", 1, 3126.75, 2848], // 1002499, 1002175
  ["sunbaked", 1, 1674.5, 2476.25], ["sunbaked", 0, 1677.5, 2475.25], ["sunbaked", 0, 1670.25, 2482.75], // 944
  ["sunbaked", 1, 3454.25, 2616.5], ["sunbaked", 1, 3456.75, 2611], // 1001238
  ["crystalFlecked", 1, 2144, 3069.75], ["crystalFlecked", 1, 2118.75, 3315.5], ["crystalFlecked", 1, 2159, 3322.5], ["crystalFlecked", 1, 2123, 3367], // 1001238
  ["profane", 1, 3597.5, 2727.5], ["profane", 1, 3463.5, 2236.5], // 1001238
  ["fetid", 0, 2582.5, 2830.5], ["fetid", 1, 2580.5, 2829.75], ["fetid", 1, 2580, 2827.5], ["fetid", 0, 2580, 2825], // 3467
  ["fetid", 0, 2507.25, 2716.75], ["fetid", 1, 2507, 2717], ["fetid", 1, 2508.25, 2719.25], ["fetid", 0, 2509.75, 2719.75], // 948
  ["fetid", 0, 2514, 2690.75], ["fetid", 0, 2509.5, 2688.75], ["fetid", 0, 2504, 2686.25], ["fetid", 0, 2498.5, 2683.75], // 948
  ["icy", 0, 1941.5, 3921.5], ["icy", 1, 1941.5, 3922], ["icy", 1, 1943.5, 3923.25], ["icy", 0, 1944.75, 3918], // 1029
  ["eternalCold", 0, 1760.5, 4098.75], ["eternalCold", 1, 1760.5, 4098.25], ["eternalCold", 1, 1760.5, 4094.25], ["eternalCold", 0, 1762.75, 4093.75], // 951
];

test("the hazards are where recorded boats met them, and not where they didn't, to within a tile", () => {
  const offsets = [-1, -0.5, 0, 0.5, 1];
  const wrong = RECORDED.filter(([hazard, inside, x, y]) =>
    !offsets.some((dx) => offsets.some((dy) => (areaAt(x + dx, y + dy)?.hazard === hazard) === Boolean(inside))));
  assert.deepEqual(wrong, []);
  assert.equal(areaAt(...CRANDOR).damage, 5);
  assert.equal(areaAt(...AEHECATL).damage, 20);
});

test("the whole of each recorded way through the reefs is in them (rsprox 940, 944, 3795)", () => {
  const ways = [
    [2801.5, 3276.75], [2801.5, 3279.75], [2802, 3281.25], [2801, 3283.75], [2800.75, 3284.25], // 940
    [2846.5, 3321.75], [2845, 3322], // 940
    [2859.25, 3319.25], [2861.25, 3318.25], [2863.25, 3317.25], [2865.25, 3316.25], // 3795
    [1179.5, 3001], [1182, 3001], [1184.5, 3001], // 944
  ];
  assert.deepEqual(ways.filter(([x, y]) => areaAt(x, y)?.hazard !== "jagged"), []);
});

test("every charting task the cache tags with a hazard lies in it", () => {
  const location = (key) => Object.values(charting).map((group) => group?.[key]).find(Boolean).location;
  const tagged = {
    stormy: ["current_duck_storm_tempor", "generic_desert_trout", "generic_lightning_rod", "spyglass_kharazi_cave", "spyglass_unkah_ship", "weather_troll_storm_tempor"],
    crystalFlecked: ["current_duck_porth_neigwl", "current_duck_tirannwn_bight", "current_duck_porth_gwenith", "drink_crate_crystal_water",
      "drink_crate_underground_milk", "drink_crate_elven_wine", "generic_halberd_poles", "generic_river_mine", "generic_crystal_dinghy",
      "mermaid_guide_porth_neigwl", "mermaid_guide_tirannwn_bight", "mermaid_guide_porth_gwenith", "mermaid_guide_piscatoris_sea",
      "spyglass_tyras_camp", "spyglass_prifddinas_gate", "weather_troll_zul_egil", "weather_troll_porth_neigwl", "weather_troll_tirannwn_bight", "weather_troll_porth_gwenith"],
    fetid: ["current_duck_mythic_sea", "current_duck_breakbone_strait", "current_duck_backwater", "drink_crate_goldless_ale",
      "drink_crate_destructors_cocktail", "drink_crate_zogres_kiss", "drink_crate_zul_rye", "generic_abandoned_camp", "generic_army_attire",
      "generic_diseased_coral", "generic_poison_spill", "mermaid_guide_mythic_sea", "mermaid_guide_backwater", "spyglass_myths_guild",
      "spyglass_cape_soul_island", "spyglass_toad_ponds", "spyglass_zul_andra", "weather_troll_breakbone_strait"],
    tangledKelp: ["current_duck_rainbow_reef", "drink_crate_platinum_rum", "drink_crate_puzzlers_poteen", "generic_gnome_ball", "generic_edge_boat",
      "generic_nothing_sign", "mermaid_guide_rainbow_reef", "mermaid_guide_southern_expanse", "weather_troll_southern_expanse"],
    // Not current_duck_winters_edge: it starts south of the ice, 24 tiles off, and swims into it.
    icy: ["current_duck_everwinter_sea", "current_duck_kannski_tides", "current_duck_weissmere", "current_duck_stoneheart_sea", "current_duck_weiss_melt",
      "drink_crate_soul_juice", "drink_crate_suqah_cola", "drink_crate_winter_sun", "drink_crate_dwarvern_wizard", "drink_crate_kgp_martini",
      "drink_crate_corpse_reviver", "drink_crate_weiss_meltwater", "generic_toad_spawn", "generic_kebbit_burrow", "generic_dead_livid",
      "generic_lunar_brooms", "generic_fearless_fremennik", "generic_discarded_sled", "generic_shark_corpse", "generic_kgp_periscope",
      "generic_ice_ship", "mermaid_guide_vs_belt", "mermaid_guide_idestia_strait", "mermaid_guide_winters_edge", "mermaid_guide_lunar_sea",
      "mermaid_guide_everwinter_sea", "mermaid_guide_kannski_tides", "mermaid_guide_weissmere", "mermaid_guide_stoneheart_sea",
      "mermaid_guide_shiverwake_expanse", "spyglass_river_of_souls", "spyglass_lunar_sea", "spyglass_kannski_tides", "spyglass_weissmere",
      "spyglass_stoneheart_sea", "spyglass_shiverwake_expanse", "spyglass_weiss_melt", "weather_troll_winters_edge", "weather_troll_idestia_strait",
      "weather_troll_everwinter_sea", "weather_troll_stoneheart_sea", "weather_troll_shiverwake_expanse", "weather_troll_weiss_melt"],
  };
  for (const [hazard, keys] of Object.entries(tagged)) {
    assert.deepEqual(keys.filter((key) => areaAt(...location(key))?.hazard !== hazard), [], hazard);
  }
});

test("stormy seas: 10 damage every 12 ticks without oak sails, at full speed (rsprox 3834, 1002175)", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  try {
    place(boat, STORM);
    boat.velocity = 192;
    boat.moveMode = BoatMoveMode.Full;
    const text = "The sails are not strong enough to withstand the lightning in these stormy seas!";
    assert.deepEqual(effects(player, owned, 25), [[1, 10, 0, text], [13, 10, 0, text], [25, 10, 0, text]]);
    assert.deepEqual(sounds(player).filter((id) => id === 10700).length, 3);
    assert.equal(boat.speedLimits.has("hazard"), false);
    assert.equal(boat.velocity, 192, "storms don't slow");
  } finally { ashore(player); }
});

test("a boat with the parts for a hazard sails through it untouched", () => {
  for (const [spot, parts] of [[STORM, { sails: 1 }], [CRYSTAL, { keel: 4 }]]) {
    const player = captain();
    const { owned, boat } = atSea(player, { parts });
    try {
      place(boat, spot);
      assert.deepEqual(effects(player, owned, 20), []);
      assert.equal(boat.speedLimits.size, 0);
      assert.equal(hazards.hazardOf(player), undefined);
    } finally { ashore(player); }
  }
  // One tier short: mithril keels don't hold against the crystals.
  const player = captain();
  const { owned, boat } = atSea(player, { parts: { keel: 3 } });
  try {
    place(boat, CRYSTAL);
    assert.equal(effects(player, owned, 1).length, 1);
  } finally { ashore(player); }
});

test("jagged reefs: 5 damage off Crandor and 20 off Aehecatl every 15 ticks, and the way off the boat at once (rsprox 940, 944)", () => {
  for (const [spot, damage] of [[CRANDOR, 5], [AEHECATL, 20]]) {
    const player = captain();
    const { owned, boat } = atSea(player, { parts: { hull: 6, keel: 8, sails: 8, helm: 8 } });
    try {
      place(boat, spot);
      const text = "The jagged reefs here shred the underside of the boat! No hull nor keel can withstand them!";
      boat.velocity = 384;
      assert.deepEqual(effects(player, owned, 1), [[1, damage, 0, text]], "no part keeps them off");
      assert.equal(boat.velocity, 64, "half a tile a tick");
      boat.velocity = -200;
      place(boat, spot);
      assert.deepEqual(effects(player, owned, 14), []);
      assert.ok(boat.velocity >= -64, "backing up too");
      place(boat, spot);
      assert.deepEqual(effects(player, owned, 1), [[1, damage, 0, text]]);
      place(boat, OPEN_SEA);
      tick();
      assert.equal(boat.speedLimits.has("hazard"), false, "free of it outside");
    } finally { ashore(player); }
  }
});

test("leaving and coming straight back neither adds a hit nor skips one (rsprox 3467)", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  try {
    place(boat, CRANDOR);
    assert.equal(effects(player, owned, 3).length, 1);
    place(boat, OPEN_SEA);
    tick(2);
    place(boat, CRANDOR);
    assert.deepEqual(effects(player, owned, 10), [], "still within the 15 ticks");
    assert.equal(effects(player, owned, 1).length, 1, "15 ticks after the first");
    place(boat, OPEN_SEA);
    tick(40);
    place(boat, CRANDOR);
    assert.equal(effects(player, owned, 1).length, 1, "long gone: at once again");
  } finally { ashore(player); }
});

test("crystal-flecked waters: 20 damage every 6 ticks, crystals shattering by the boat (beta 1001238)", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  try {
    place(boat, CRYSTAL);
    const text = "The keel is not strong enough to withstand the sharp crystals floating in the water!";
    owned.damage = -1000; // enough HP for three
    assert.deepEqual(effects(player, owned, 13).map(([at, , , message]) => [at, message]), [[1, text], [7, text], [13, text]]);
    const graphics = player.sent.filter(([key]) => key === "sendGraphic");
    assert.deepEqual(graphics.map(([, graphic]) => graphic.getId()), [3333, 3333, 3333]);
    for (const [, , at] of graphics) assert.ok(Math.abs(at.getX() - 2118) <= 3 && Math.abs(at.getY() - 3315) <= 3);
    assert.equal(sounds(player).filter((id) => id === 3821).length, 3);
  } finally { ashore(player); }
});

test("profane waters: 5 to boat, player and Prayer every 12 ticks, 7 to a player out of Prayer, and no prayers", (t) => {
  const player = captain();
  player.levels.set("Prayer", 7);
  const { owned, boat } = atSea(player);
  t.mock.method(PrayerHandler, "deactivatePrayers", (who) => who.prayers.fill(false));
  try {
    player.prayers[3] = true;
    const refused = () => { const event = { player, disabled: null }; return PluginManager.emitPrayerDisabled(player, {}) ?? event.disabled; };
    assert.equal(refused(), null);
    place(boat, PROFANE);
    const text = "No boat can withstand these profane waters!";
    assert.deepEqual(effects(player, owned, 1), [[1, 5, 5, text]]);
    assert.equal(player.levels.get("Prayer"), 2);
    assert.deepEqual(player.prayers, [undefined, undefined, undefined, false].fill(false), "prayers go out");
    assert.equal(refused().message, "You can't use prayers in these profane waters.");
    assert.deepEqual(effects(player, owned, 24), [[12, 5, 5, text], [24, 5, 7, text]], "out of Prayer: 7");
    assert.equal(player.levels.get("Prayer"), 0);
    place(boat, OPEN_SEA);
    tick();
    assert.equal(refused(), null);
  } finally { ashore(player); }
});

test("sunbaked seas: a warning, then 1 to 13 to the player every 18 ticks, whatever they drink (rsprox 381, 944, Wiki)", (t) => {
  const player = captain();
  const { owned, boat } = atSea(player);
  const answer = (request) => { if (request.player === player && player.water) request.found = true; };
  api.onCustomEvent("desert-heat:carries-protection", answer);
  try {
    place(boat, SUNBAKED);
    let roll = 0;
    t.mock.method(Math, "random", () => roll);
    const warning = "The heat of the sunbaked seas builds around you. You will soon start to die of thirst!";
    assert.deepEqual(effects(player, owned, 19), [[1, 0, 0, warning],
      [19, 0, 1, "You feel yourself dying of thirst due to the heat of the sunbaked seas!"]]);
    player.water = true;
    roll = 0.999;
    assert.deepEqual(effects(player, owned, 18), [[18, 0, 13, "You can't quench your thirst against the heat of the sunbaked seas!"]]);
  } finally { ashore(player); }
});

test("a hazard can sink the boat: the player washes up ashore", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  require("../plugins/skills/sailing/seacombat/BoatHp.SeaCombat").damage(player, owned, 0);
  owned.damage = owned.hitpoints - 4;
  place(boat, CRANDOR);
  tick();
  assert.equal(Sailing.instanceAboard(player), undefined);
  assert.equal(owned.location.kind, "sunk");
  tick(20);
});

test("the crew panic in hazardous waters and take no orders until the boat picks up speed outside (rsprox 940, 3467)", () => {
  const player = captain();
  const { owned, boat } = atSea(player, { crew: [JIM] });
  try {
    const [jim] = common.crewAboard(boat);
    const helm = assign.helmJob(owned);
    assign.order(player, boat, owned, jim, helm);
    assert.equal(player.varbits.get(SLOT0_POSITION), helm.position);
    const played = [];
    jim.npc.performAnimation = (animation) => played.push(animation.getId());
    place(boat, STORM);
    tick();
    for (let slot = 0; slot < 5; slot++) assert.equal(player.varbits.get(SLOT0_POSITION + slot), 1, "every slot (rsprox)");
    assert.equal(player.varbits.get(SIDEPANEL_POSITION0), 1);
    assert.equal(boat.helmCrew, undefined, "off the helm");
    const said = player.said.length;
    assign.order(player, boat, owned, jim, helm);
    assert.equal(player.said.length, said, "no order given");
    tick(9);
    assert.ok(played.some((id) => id === 863 || id === 860), "waving or crying");
    place(boat, OPEN_SEA);
    tick();
    assert.equal(player.varbits.get(SLOT0_POSITION), 1);
    tick();
    for (let slot = 0; slot < 5; slot++) assert.equal(player.varbits.get(SLOT0_POSITION + slot), 0);
    assert.equal(player.varbits.get(SIDEPANEL_POSITION0), 0);
    assert.equal(jim.position, common.POSITION.IDLE, "their orders are gone");
    assign.order(player, boat, owned, jim, helm);
    assert.equal(player.varbits.get(SLOT0_POSITION), helm.position, "and they listen again");
  } finally { ashore(player); }
});

test("leaving the boat mid-panic leaves nobody panicking", () => {
  const player = captain();
  const { boat } = atSea(player, { crew: [JIM] });
  place(boat, STORM);
  tick();
  ashore(player);
  assert.equal(player.varbits.get(SLOT0_POSITION), 0);
  assert.deepEqual(common.state(player).positions, [0, 0, 0, 0, 0]);
});

function withHook(owned) {
  const hotspot = facilities.hotspotsOf(owned.type).find((candidate) => candidate.allowed.some((row) => /salvaging hook/i.test(facilities.facilityRequirements(row).name)));
  facilities.setFacility(owned, hotspot.id, hotspot.allowed.find((row) => /mithril salvaging hook/i.test(facilities.facilityRequirements(row).name)));
  return hotspot;
}

test("no salvaging a wreck in waters unsafe for the boat, from inside or out; protected boats do (rsprox 1002499, 3538)", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  try {
    const wreck = { x: 3010, y: 2925 };
    place(boat, [2993.75, 2933.5]);
    assert.equal(hazards.unsafeToSalvage(boat, owned, wreck), true, "from just outside the storm");
    place(boat, OPEN_SEA);
    assert.equal(hazards.unsafeToSalvage(boat, owned, { x: 2991, y: 3002 }), false);
    owned.parts.sails = 1;
    place(boat, STORM);
    assert.equal(hazards.unsafeToSalvage(boat, owned, wreck), false);
  } finally { ashore(player); }
});

test("Deploy on a wreck in the storm: refused without the sails for it, cast with them (rsprox 1002499)", () => {
  const shipwrecks = require("../plugins/skills/sailing/Shipwrecks.Salvaging");
  const player = captain();
  Sailing.giveBoat(player, "skiff", "the_pandemonium");
  const owned = Sailing.activeBoat(player);
  const hotspot = withHook(owned);
  assert.equal(Sailing.board(player, "the_pandemonium"), null);
  const boat = Sailing.instanceAboard(player);
  try {
    shipwrecks.start();
    const wreck = shipwrecks.all().find((candidate) => candidate.raised);
    Object.assign(wreck, { x: 3010, y: 2928, z: 0 });
    place(boat, [3009, 2934]);
    const hook = BoatManager.getSpec(boat).locs.find((loc) => loc.hotspot === hotspot.id);
    const deploy = () => deployHook({ player, clickType: 1, objectId: hook.id,
      location: { x: boat.deckBaseX + hook.x, y: boat.deckBaseY + hook.y, z: 0 },
      definition: { getName: () => "Mithril salvaging hook", getInteractions: () => ["Deploy", null, null, null, "Modify"] } });
    deploy();
    assert.equal(player.messages().at(-1), "It's not safe to salvage shipwrecks that are in hazardous waters.");
    owned.parts.sails = 1;
    deploy();
    assert.equal(player.messages().at(-1), "You cast out your salvaging hook towards the shipwreck...");
    tick(4);
    // Out of the sails for it, and the line comes in.
    owned.parts.sails = 0;
    tick();
    assert.equal(player.messages().at(-1), "It's not safe to salvage shipwrecks that are in hazardous waters.");
  } finally { ashore(player); }
});

test("a crewmate at a salvaging hook says why they stop, and won't work a wreck out in the storm (rsprox 958, 959)", () => {
  const shipwrecks = require("../plugins/skills/sailing/Shipwrecks.Salvaging");
  const player = captain();
  common.update(player, (state) => { state.recruited.push(JIM); state.slots[0] = JIM; });
  Sailing.giveBoat(player, "skiff", "the_pandemonium");
  const owned = Sailing.activeBoat(player);
  withHook(owned);
  assert.equal(Sailing.board(player, "the_pandemonium"), null);
  const boat = Sailing.instanceAboard(player);
  place(boat, OPEN_SEA);
  tick(2);
  try {
    const [jim] = common.crewAboard(boat);
    const said = [];
    jim.npc.forceChat = (text) => said.push(text);
    shipwrecks.start();
    // Just outside the storm, the wreck just inside.
    const wreck = shipwrecks.all().find((candidate) => candidate.raised);
    Object.assign(wreck, { x: 3010, y: 2928, z: 0 });
    place(boat, [3009, 2934]);
    assert.equal(areaAt(3009, 2934), undefined);
    const job = assign.crewFacilities(owned)[0];
    assign.order(player, boat, owned, jim, job);
    tick(22);
    const unsafe = "It's not safe to salvage while in hazardous waters.";
    assert.deepEqual(said.filter((text) => text === unsafe), [unsafe], "said once");
    place(boat, STORM);
    tick();
    assert.deepEqual(said.filter((text) => text === unsafe).length, 2);
    assert.equal(jim.job, undefined);
  } finally { ashore(player); }
});

test("the edge of the sea: a message every 5 ticks, the sea rumbling from 16 ticks in, every 6 (rsprox 966)", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  const border = () => player.messages().filter((text) => text === "<col=ff0000>The seas here are dangerous. You cannot sail any further this way.").length;
  try {
    owned.parts.helm = kelpHelm(owned); // kelp grows up to this edge
    place(boat, [1943.5, 2114.25]);
    tick();
    assert.equal(border(), 0);
    place(boat, [1943.5, 2111]);
    tick();
    assert.equal(border(), 1);
    tick(4);
    assert.equal(border(), 1);
    tick();
    assert.equal(border(), 2);
    tick(10);
    assert.equal(border(), 4);
    assert.ok(!sounds(player).includes(2218));
    tick();
    const shakes = () => player.sent.filter(([key]) => key === "sendCameraShake");
    assert.equal(sounds(player).filter((id) => id === 2218).length, 1, "16 ticks after the first message");
    assert.deepEqual(shakes().map(([, axis]) => axis), [0, 1, 2]);
    assert.ok(shakes().every(([, , random, amplitude, rate]) => random >= 2 && random <= 5 && amplitude === 0 && rate === 0));
    tick(6);
    assert.equal(shakes().length, 6);
    place(boat, [1943.5, 2114.5]);
    tick();
    assert.ok(player.sent.some(([key]) => key === "sendCameraReset"), "the shaking stops");
    assert.equal(owned.damage ?? 0, 0, "no damage");
  } finally { ashore(player); }
});

test("lightning clouds do no damage to sails of full storm resistance, 3 to 5 to partial (rsprox 939, 940)", () => {
  const clouds = require("../plugins/skills/sailing/barracudatrials/StormClouds.BarracudaTrials");
  require("../plugins/skills/sailing/barracudatrials/Common.BarracudaTrials").init?.(api);
  const { boatStats } = require("../plugins/skills/sailing/BoatParts.Sailing");
  for (const resistance of [0, 1, 2]) {
    const player = captain();
    const { owned, boat } = atSea(player);
    try {
      owned.parts.sails = Array.from({ length: 9 }, (_, tier) => tier).find((tier) => boatStats({ ...owned, parts: { ...owned.parts, sails: tier } }).stormResistance === resistance);
      const shown = [];
      const { hpNpcOf } = require("../plugins/skills/sailing/seacombat/BoatHp.SeaCombat");
      hpNpcOf(boat).showHitsplat = (amount) => shown.push(amount);
      clouds.hit(player, boat);
      const damage = owned.damage ?? 0;
      const [low, high] = [[6, 10], [3, 5], [0, 0]][resistance];
      assert.ok(damage >= low && damage <= high, `${damage} at ${resistance}`);
      assert.deepEqual(shown, [damage], "a hitsplat, blocked or not");
      assert.equal(player.messages().at(-1), "<col=ff3045>A lightning strike reduces the speed of the boat!");
      assert.equal(boat.speedBonuses.get("lightning"), -64, "slowed all the same");
    } finally { ashore(player); }
  }
});

test("lightning stands on the deck for 2 ticks with each strike of a storm (rsprox 3834)", () => {
  const player = captain();
  const { boat } = atSea(player);
  const bolts = () => [...World.getNpcs()].filter((npc) => npc?.getId?.() === 15492 && BoatManager.getDeck(boat)?.hasMember(npc)).length;
  try {
    place(boat, STORM);
    tick();
    assert.equal(bolts(), 1);
    tick(3);
    assert.equal(bolts(), 0);
    tick(9);
    assert.equal(bolts(), 1, "the next strike");
  } finally { ashore(player); }
});

test("a guest leaving at the sea's edge takes no shaking camera ashore", () => {
  const player = captain();
  const guest = captain();
  const { boat } = atSea(player);
  const resets = (who) => who.sent.filter(([key]) => key === "sendCameraReset").length;
  try {
    place(boat, [1943.5, 2111]);
    tick(18);
    api.emitCustomEvent("sailing:guest-left", { player: guest, boat, reason: "teleport" });
    assert.equal(resets(guest), 1);
    assert.equal(resets(player), 0, "still there");
  } finally { ashore(player); }
});

const { TimerKey } = require("../dist/util/timers/TimerKey");
/** [tick, boat damage, player damage] of each red message starting with `text`. */
const hitsOf = (found, text) => found.filter(([, , , message]) => message.startsWith(text)).map((entry) => entry.slice(0, 3));

test("fetid water: a warning, then 5 to the player every 6 ticks, each with the disease at its worst (rsprox 948, 3467; Wiki)", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  const inflicted = [];
  const inflict = (request) => { if (request.player === player) inflicted.push([request.value, request.keepClock]); };
  api.onCustomEvent("disease:inflict", inflict);
  try {
    place(boat, FETID);
    boat.velocity = 192;
    const found = effects(player, owned, 31);
    assert.deepEqual(hitsOf(found, "Without an inoculation station, the acrid environment will soon start to infect you!"), [[1, 0, 0]]);
    assert.deepEqual(hitsOf(found, "Without an inoculation station, the acrid environment infects you with disease!"), [[19, 0, 5], [25, 0, 5], [31, 0, 5]]);
    assert.equal(found.length, 4);
    assert.deepEqual(inflicted, [[20, true], [20, true], [20, true]]);
    assert.equal(boat.speedLimits.get("hazard"), 64);
  } finally { ashore(player); }
});

test("tangled kelp: 4 to the boat every 6 ticks (Wiki)", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  try {
    place(boat, KELP);
    const text = "The helm is not strong enough to move through the tangled kelp in these waters!";
    assert.deepEqual(effects(player, owned, 13), [[1, 4, 0, text], [7, 4, 0, text], [13, 4, 0, text]]);
  } finally { ashore(player); }
});

test("icy seas: the crew freeze at once, the player 18 ticks on, and the cold bites harder (rsprox 1029; Wiki)", () => {
  const player = captain();
  const { owned, boat } = atSea(player, { crew: [JIM] });
  try {
    const [jim] = common.crewAboard(boat);
    const graphics = [];
    jim.npc.performGraphic = (graphic) => graphics.push(graphic.getId());
    jim.npc.performAnimation = () => {};
    place(boat, ICY);
    const found = effects(player, owned, 18);
    assert.deepEqual(found, [[1, 0, 0, "Without a brazier's warmth, the icy seas will soon freeze you to your core!"]]);
    assert.deepEqual(graphics, [369]);
    assert.equal(player.varbits.get(SLOT0_POSITION), 1);
    assert.ok(!player.timers.has(TimerKey.FREEZE));
    const cold = effects(player, owned, 37);
    assert.deepEqual(hitsOf(cold, "Without a brazier's warmth, the icy seas freeze you to your core, locking you in place!"),
      [[1, 2, 2], [7, 4, 4], [13, 6, 6], [19, 8, 8], [25, 10, 10], [31, 10, 10], [37, 10, 10]]);
    assert.ok(player.timers.get(TimerKey.FREEZE) > 0, "held");
    assert.deepEqual(player.graphics, [369], "once");
    place(boat, OPEN_SEA);
    tick();
    assert.ok(!player.timers.has(TimerKey.FREEZE), "thawed outside");
  } finally { ashore(player); }
});

test("from icy seas into the eternal cold the player stays frozen; a longer freeze of something else's outlives both", () => {
  const player = captain();
  const { owned, boat } = atSea(player, { crew: [] });
  try {
    place(boat, ICY);
    tick(19);
    assert.deepEqual(player.graphics, [369]);
    place(boat, ETERNAL_COLD);
    let renewed = 0;
    for (let i = 0; i < 40; i++) {
      owned.damage = 0;
      const before = player.timers.get(TimerKey.FREEZE);
      tick();
      const left = player.timers.get(TimerKey.FREEZE);
      assert.ok(before > 1 && left > 1, "never lapses, before the boats move either");
      if (left >= before) renewed++;
    }
    assert.ok(renewed <= 5, "not restarted every tick: the buff bar would be too");
    player.timers.set(TimerKey.FREEZE, 32);
    tick();
    assert.equal(player.timers.get(TimerKey.FREEZE), 31, "not shortened");
    place(boat, OPEN_SEA);
    tick();
    assert.equal(player.timers.get(TimerKey.FREEZE), 30, "nor ended");
  } finally { ashore(player); }
});

test("a player who leaves the boat leaves the cold's hold with it", () => {
  const player = captain();
  const { boat } = atSea(player);
  place(boat, ICY);
  tick(19);
  assert.ok(player.timers.has(TimerKey.FREEZE));
  Sailing.escape(player);
  assert.ok(!player.timers.has(TimerKey.FREEZE));
});

test("eternal cold: 50 to the boat on entering and every 15 ticks, the player frozen as by icy seas but twice as hard (rsprox 951; Wiki)", () => {
  const player = captain();
  const { owned, boat } = atSea(player, { parts: { brazier: 1 } });
  require("../plugins/skills/sailing/seacombat/BoatHp.SeaCombat").damage(player, owned, 0);
  const full = owned.hitpoints;
  try {
    place(boat, ETERNAL_COLD);
    const found = [];
    for (let at = 1; at <= 31; at++) {
      owned.damage = 0;
      found.push(...effects(player, owned, 1).map((entry) => [at, ...entry.slice(1)]));
    }
    assert.ok(full > 50, "or the first sinks it");
    assert.deepEqual(hitsOf(found, "You feel the warmth sap from your body."), [[1, 50, 0], [16, 50, 0], [31, 50, 12]], "the last with the player's on its tick");
    assert.deepEqual(hitsOf(found, "The endless winter freezes you in place.").map(([at, , hit]) => [at, hit]), [[19, 4], [25, 8], [31, 12]]);
  } finally { ashore(player); }
});

test("scalding seas: 10 to the boat and 4 to the player, and a burn, every tick (Wiki)", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  let burns = 0;
  const burn = ({ target, attacker }) => { if (target === player && attacker === undefined) burns++; };
  api.onCustomEvent("combat:burn", burn);
  try {
    place(boat, SCALDING);
    const text = "The scalding seas sear your flesh. No boat can withstand these waters!";
    assert.deepEqual(effects(player, owned, 3), [[1, 10, 4, text], [2, 10, 4, text], [3, 10, 4, text]]);
    assert.equal(burns, 3);
  } finally { ashore(player); }
});

test("the station, helm and brazier for them keep fetid water, kelp and icy seas off", () => {
  const player = captain();
  const { owned, boat } = atSea(player);
  try {
    Object.assign(owned.parts, { helm: kelpHelm(owned), brazier: 1 });
    const isStation = (row) => /inoculation station/i.test(facilities.facilityRequirements(row).name);
    const hotspot = facilities.hotspotsOf(owned.type).find(({ allowed }) => allowed.some(isStation));
    facilities.setFacility(owned, hotspot.id, hotspot.allowed.find(isStation));
    for (const at of [FETID, KELP, ICY]) {
      place(boat, at);
      assert.deepEqual(effects(player, owned, 20), []);
      assert.ok(!boat.speedLimits.has("hazard"));
    }
  } finally { ashore(player); }
});
