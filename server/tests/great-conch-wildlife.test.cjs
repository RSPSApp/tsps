// Run after `yarn build`: node --test tests/great-conch-wildlife.test.cjs
// The Great Conch's creatures (docs/npc-spawns.md, "The Great Conch's wildlife"): the id, home and wander radius of
// each, against every tile rsprox recordings show it on.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const spawns = require("../data/definitions/npc-spawns.json");

/**
 * id: [wander radius, [home x, home y, recorded min x, max x, min y, max y, recording@tick of its first add]].
 * No recording: only in the contributor's own.
 */
const WILDLIFE = {
  // the level 1 scorpion
  14940: [6, [
    [3098, 2514, 3096, 3099, 2513, 2517, "3724@1409"],
    [3105, 2492, 3104, 3105, 2491, 2495, "3724@1395"],
    [3108, 2486, 3107, 3107, 2483, 2483, "3724@1391"],
    [3111, 2531, 3109, 3114, 2529, 2532],
    [3121, 2512, 3116, 3117, 2509, 2510],
    [3234, 2359, 3234, 3239, 2357, 2360, "3724@1275"],
    [3239, 2365, 3237, 3241, 2362, 2370],
    [3241, 2352, 3235, 3246, 2350, 2357, "939@1224"],
    [3244, 2365, 3240, 3248, 2361, 2370, "3724@1276"],
    [3256, 2350, 3254, 3256, 2348, 2350, "939@1229"],
    [3260, 2357, 3257, 3262, 2354, 2359],
    [3262, 2356, 3256, 3264, 2355, 2358],
  ]],
  // snake, dry ground
  13002: [5, [
    [3094, 2523, 3094, 3094, 2523, 2523, "3724@1412"],
    [3106, 2532, 3106, 3106, 2532, 2532],
    [3107, 2477, 3107, 3107, 2477, 2478, "3724@1387"],
    [3107, 2496, 3105, 3108, 2495, 2498],
    [3114, 2518, 3113, 3116, 2516, 2520],
    [3124, 2482, 3121, 3127, 2478, 2482, "3456@1633"],
    [3128, 2511, 3124, 3132, 2508, 2514],
    [3161, 2462, 3157, 3165, 2460, 2467, "3456@1649"],
    [3166, 2473, 3162, 3169, 2469, 2476, "939@1109"],
    [3171, 2493, 3170, 3173, 2492, 2498, "3456@1672"],
    [3173, 2464, 3168, 3175, 2459, 2468, "939@1106"],
    [3187, 2513, 3185, 3188, 2511, 2515],
    [3216, 2384, 3215, 3218, 2381, 2386],
    [3221, 2372, 3217, 3225, 2369, 2373, "939@1210"],
    [3233, 2383, 3230, 3236, 2380, 2386],
    [3267, 2358, 3264, 3272, 2357, 2362],
  ]],
  // snake, by the southern jungle
  14916: [5, [
    [3109, 2431, 3104, 3112, 2432, 2436, "3456@950"],
    [3112, 2405, 3107, 3117, 2400, 2409, "3456@950"],
    [3119, 2421, 3114, 3124, 2416, 2424, "3456@943"],
    [3133, 2428, 3128, 3135, 2425, 2431, "3456@940"],
    [3162, 2442, 3161, 3166, 2440, 2447, "939@1109"],
    [3189, 2449, 3184, 3194, 2444, 2452, "939@1101"],
    [3200, 2457, 3195, 3205, 2453, 2461, "939@3619"],
    [3206, 2451, 3201, 3210, 2447, 2456, "939@3612"],
  ]],
  // flies
  13007: [7, [
    [3150, 2472, 3145, 3156, 2467, 2478, "3456@1645"],
    [3159, 2467, 3152, 3166, 2463, 2472, "3456@1647"],
    [3159, 2491, 3154, 3161, 2485, 2493, "3456@1668"],
    [3165, 2460, 3159, 3172, 2455, 2467, "939@1110"],
    [3175, 2453, 3171, 3182, 2448, 2460, "939@1051"],
    [3175, 2473, 3168, 3178, 2467, 2479, "939@1108"],
    [3216, 2382, 3213, 3220, 2375, 2389],
    [3221, 2420, 3218, 3223, 2418, 2422],
    [3222, 2373, 3218, 3227, 2367, 2380, "939@1211"],
    [3226, 2410, 3221, 3230, 2403, 2412],
    [3227, 2379, 3220, 3230, 2375, 2383],
    [3231, 2369, 3225, 3234, 2365, 2375, "939@1214"],
    [3266, 2346, 3264, 3269, 2341, 2343],
    [3271, 2337, 3266, 3276, 2334, 2341],
    [3277, 2342, 3270, 3278, 2341, 2347],
    [3286, 2334, 3283, 3291, 2330, 2335],
  ]],
  // crab_1
  1553: [6, [
    [3089, 2513, 3087, 3090, 2511, 2515, "939@610"],
    [3093, 2488, 3092, 3098, 2486, 2493, "3724@1394"],
    [3093, 2545, 3092, 3094, 2543, 2547, "939@588"],
    [3094, 2549, 3094, 3099, 2549, 2550, "939@585"],
    [3097, 2482, 3096, 3099, 2479, 2485, "3724@1389"],
    [3097, 2498, 3095, 3101, 2496, 2502, "3724@1399"],
    [3098, 2475, 3097, 3100, 2472, 2479, "939@657"],
    [3122, 2544, 3120, 3124, 2543, 2545, "939@575"],
    [3129, 2546, 3128, 3130, 2546, 2546, "939@573"],
    [3152, 2535, 3148, 3155, 2532, 2538, "938@1406"],
    [3163, 2388, 3157, 3169, 2387, 2390, "939@728"],
    [3163, 2534, 3158, 3167, 2531, 2537, "939@563"],
    [3174, 2531, 3170, 3179, 2526, 2534, "938@1453"],
    [3181, 2538, 3178, 3187, 2536, 2541, "939@557"],
    [3187, 2533, 3181, 3193, 2527, 2539, "939@552"],
    [3195, 2378, 3190, 3200, 2374, 2383, "939@1015"],
    [3195, 2528, 3189, 3201, 2523, 2531, "939@550"],
    [3196, 2375, 3192, 3201, 2373, 2378, "939@1016"],
    [3243, 2506, 3238, 3247, 2502, 2510, "939@531"],
    [3250, 2504, 3245, 3256, 2498, 2507, "939@531"],
    [3253, 2497, 3250, 3257, 2491, 2503, "939@521"],
    [3265, 2417, 3265, 3268, 2412, 2417, "939@488"],
    [3269, 2407, 3267, 3269, 2403, 2411, "939@1432"],
    [3273, 2384, 3269, 3278, 2378, 2390, "939@474"],
    [3279, 2373, 3276, 3283, 2370, 2376, "939@470"],
  ]],
  // crab_3
  14939: [4, [
    [3172, 2388, 3168, 3176, 2384, 2392, "939@727"],
    [3178, 2385, 3174, 3182, 2382, 2389, "939@729"],
    [3188, 2380, 3184, 3192, 2376, 2384, "939@780"],
    [3193, 2380, 3189, 3197, 2376, 2384, "939@1014"],
    [3212, 2367, 3210, 3215, 2365, 2369, "939@1202"],
    [3248, 2499, 3245, 3252, 2496, 2503, "939@529"],
    [3251, 2458, 3251, 3255, 2456, 2461, "939@506"],
    [3252, 2451, 3249, 3256, 2449, 2454, "939@501"],
    [3253, 2483, 3251, 3256, 2480, 2486, "939@523"],
    [3255, 2478, 3252, 3258, 2475, 2482, "939@521"],
    [3276, 2376, 3272, 3280, 2374, 2380, "939@473"],
  ]],
  // large green skink
  12972: [8, [
    [3124, 2458, 3121, 3128, 2457, 2464, "3456@1622"],
    [3140, 2438, 3137, 3141, 2435, 2440, "3456@1546"],
    [3162, 2497, 3160, 3165, 2497, 2498],
    [3184, 2462, 3180, 3191, 2454, 2470, "939@1108"],
    [3217, 2377, 3213, 3222, 2374, 2382, "939@1204"],
    [3221, 2426, 3221, 3221, 2426, 2426],
    [3227, 2442, 3226, 3230, 2437, 2443, "939@3622"],
    [3270, 2344, 3269, 3274, 2343, 2350],
  ]],
  // small green skink
  12973: [7, [
    [3118, 2444, 3114, 3123, 2441, 2446, "3456@1601"],
    [3135, 2504, 3133, 3137, 2502, 2504],
    [3136, 2453, 3132, 3141, 2447, 2460, "3456@1606"],
    [3162, 2447, 3158, 3166, 2441, 2452, "939@1046"],
    [3226, 2404, 3223, 3229, 2399, 2409],
    [3240, 2375, 3237, 3243, 2370, 2379],
  ]],
  // conch_eagle_winged_land
  286: [5, [
    [3106, 2488, 3104, 3108, 2486, 2490, "3724@1392"],
    [3108, 2528, 3107, 3110, 2527, 2529],
    [3109, 2497, 3106, 3110, 2493, 2501],
    [3113, 2510, 3112, 3113, 2509, 2512],
    [3118, 2506, 3114, 3123, 2504, 2508],
  ]],
};
const onIsland = (s) => s.x >= 3050 && s.x <= 3400 && s.y >= 2250 && s.y <= 2620;

let core;
before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  process.env.NODE_ENV = "test";
  require("../dist/Server").Server.installProductionPathResolver();
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
});

for (const [id, [radius, homes]] of Object.entries(WILDLIFE)) {
  test(`${id}: each has its recorded home, and its walk covers every tile it was seen on`, () => {
    const rows = spawns.filter((s) => s.id === Number(id) && onIsland(s)).map((s) => [s.x, s.y, s.wanderRadius]).sort();
    assert.deepEqual(rows, homes.map(([x, y]) => [x, y, radius]).sort());
    for (const [x, y, minX, maxX, minY, maxY] of homes) {
      assert.ok(Math.max(x - minX, maxX - x, y - minY, maxY - y) <= radius, `${x},${y}`);
    }
  });
}

test("the ids the Wiki sync had put there are gone", () => {
  const old = { Scorpion: 3024, Snake: 2845, Flies: 758 };
  for (const [name, id] of Object.entries(old)) assert.deepEqual(spawns.filter((s) => s.id === id && onIsland(s)), [], name);
});

test("the Tool Leprechaun by Guppa's patch spawns facing south (3456@941)", () => {
  const rows = spawns.filter((s) => s.name === "Tool Leprechaun" && onIsland(s));
  assert.deepEqual(rows.map((s) => [s.id, s.x, s.y, s.wanderRadius]), [[0, 3128, 2409, 0]]);
  const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
  const { Direction } = require("../dist/game/model/Direction");
  const { World } = require("../dist/game/World");
  const loader = new NpcSpawnDefinitionLoader();
  loader.applyToWorld(rows.map((row) => loader.toDefinition(row, "test")));
  try {
    NpcSpawnDefinitionLoader.activateNear(new core.Location(3128, 2409, 0));
    const [leprechaun] = [...World.getNpcs(), ...World.getAddNPCQueue()].filter((npc) => npc?.getId() === 0);
    assert.equal(leprechaun.getFace().getDirection(), Direction.SOUTH);
  } finally {
    loader.applyToWorld([]);
  }
});

test("every home is open ground on the real map", () => {
  const blocked = (x, y) => {
    core.RegionManager.loadMapFiles(x, y);
    return core.RegionManager.blocked(new core.Location(x, y, 0), null);
  };
  assert.equal(blocked(3157, 2391), true, "the rocks behind the southern beach");
  for (const [id, [, homes]] of Object.entries(WILDLIFE)) {
    for (const [x, y] of homes) assert.equal(blocked(x, y), false, `${id} at ${x},${y}`);
  }
});

test("the scorpions and snakes fight with their own animations", async () => {
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  await new NpcDefinitionLoader().load();
  const anims = (id) => { const d = core.NpcDefinition.forId(id); return [d.getAttackAnim(), d.getDefenceAnim(), d.getDeathAnim()]; };
  assert.deepEqual(anims(14940), [6261, 6259, 6260]);
  for (const id of [13002, 14916]) assert.deepEqual(anims(id), [275, 276, 278]);
});
