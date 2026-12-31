"use strict";

// OSRS requirements/rewards; the identifiers describe this server's rev237 cache.
// https://oldschool.runescape.wiki/w/Hunter
function build(core) {
  const { ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O } = core;
  // Trap stages by cache gameval: the loc while it is being set, the empty trap, the catch or miss
  // (shown two ticks before the full or failed loc) and the sounds they play (rsprox captures).
  const loc = name => core.CacheDefinitions.getLocId(name);
  // Box traps look for prey every 3 ticks within 2 tiles (a 5x5 square), dismantle a catch with an area
  // sound at the trap, and Reset lays the new trap in 3 ticks where Lay takes 2. A rumour's rare part comes before the
  // dismantle lines (rsprox captures 1104, 1108, 1118, 1129, 4002: 8 of 8).
  const BOX = { face: 2, respawnTicks: 7, layTicks: 2, resetLayTicks: 3, lureTicks: 3, lureRange: 2, layMessage: "You begin setting up the trap.", laySound: 2636,
    dismantle: 5212, caughtDismantleAreaSound: true, partBeforeLines: true, trappingSound: 2627, fullSound: 362,
    collapse: ["The box trap that you laid has collapsed.", core.ChatType.SPAM] };
  // Net traps: a catch plays 739 with the trapping sound, the player's animations play out, and Reset turns the
  // young tree into its setting loc 4 ticks after the dismantle, starts setting up a tick later and stands a tick after that.
  const NET = { layTicks: 1, layMessage: "You begin setting up a trap.", laySound: 2644, layAreaSound: true, dismantle: 5207,
    dismantleSoundFirst: true, trappingSound: 2652, catchSound: 739, settingAnimation: 5266, keepsAnimation: true,
    resetDelay: 4, resetSettingLead: 1, refusal: "You need a net trap to set this trap.",
    collapse: ["The net trap that you set has collapsed.", core.ChatType.SPAM] };
  const sapling = colour => ({ tree: loc(`hunting_sapling_up_${colour}`), setting: loc(`hunting_sapling_setting_${colour}`),
    idleTree: loc(`hunting_sapling_set_${colour}`), idle: loc(`hunting_sapling_net_set_${colour}`),
    failing: loc(`hunting_sapling_failing_${colour}`), failTree: loc(`hunting_sapling_up_reset_${colour}`),
    fail: loc(`hunting_sapling_net_reset_${colour}`) });
  const traps = {
    // Every laid snare and box trap stands at rotation 2. A snare's bird lands on it (bird_landontrap) before it
    // closes, and snares laid in a row go down on the skilling timer (README, "Trap, catch and trail feedback").
    bird: { level: 1, item: I.BIRD_SNARE, face: 2, respawnTicks: 6, landing: 5171, laysOnTimer: true, lureRange: 2, idle: loc("hunting_ojibway_trap"), failing: loc("hunting_ojibway_trap_failing"),
      fail: loc("hunting_ojibway_trap_broken"), animation: 5208, layTicks: 3, layMessage: "You begin setting up the trap.", laySound: 2646,
      dismantle: 5207, trappingSound: 2637, fullSound: 2625, collapse: ["The bird snare that you laid has fallen over.", core.ChatType.GAME] },
    box: { level: 27, item: I.BOX_TRAP, idle: loc("hunting_boxtrap_empty"), failing: loc("hunting_boxtrap_failing"),
      fail: loc("hunting_boxtrap_failed"), animation: 5208, ...BOX },
    magic: { level: 71, item: I.MAGIC_BOX, lureRange: 2, idle: O.MAGIC_BOX, fail: O.MAGIC_BOX_FAILED, animation: 5212 },
    deadfall: { level: 23, idle: loc("hunting_deadfall_trap"), fail: loc("hunting_deadfall_boulder"), setting: loc("hunting_deadfall_setting"),
      // A miss: the failing loc for 3 ticks, then the bare boulder (rsprox 242/911691 tick 8757, set again at 8774;
      // 242/920303 tick 17415; 242/920514 tick 5150). All three are kebbits; no recording has a pyre fox's miss, and
      // the cache has the one failing loc.
      failing: loc("hunting_deadfall_failing"), failingTicks: 3, freeOnMiss: true, animation: 5212, knife: true, logs: true, max: 2, layTicks: 1, keepsAnimation: true,
      // What the catch completes comes before the dismantle lines (rsprox captures 1105, 1108, 1757: 22 of 23).
      successBeforeLines: true, layMessage: "You begin setting up a trap.", laySound: 2645, dismantle: 5212, trappingSound: 2631,
      // rsprox captures (20261112T001359 tick 36, rev 242; rsprox.net 1108 ticks 17710, 18947): Set-trap
      // without the logs or the knife; an untouched deadfall collapses with a game message (1108 tick 19220).
      refusal: "You need some logs and a knife to set a deadfall trap.",
      limitMessage: "You can only have two deadfall traps set up at a time.", // rsprox 242/900298 tick 32
      // Wiki (Deadfall): "a 75% chance to preserve the log". Recorded 22 of 30 times, as the trap stands and with no
      // message (rsprox 242/900294, 900297, 900298).
      keepLogChance: 0.75,
      // Wiki (Deadfall, 23 September 2026): it uses logs in the log basket, the inventory's first.
      basketLogs: true,
      // Prey first heads for it 13 ticks after it stands (rsprox 242/900298 ticks 61 to 74, 242/900294 317 to 330, 242/911691
      // 8669 to 8682); none of 60 seen being set closed before tick 14. It was 20 before the 19 August 2026 update, which the
      // Wiki gives as 15 ticks cut to 8.
      firstLureTicks: 13,
      collapse: ["The deadfall trap that you constructed has collapsed.", core.ChatType.GAME] },
    pit: { level: 31, idle: O.SPIKED_PIT, fail: O.COLLAPSED_TRAP, animation: 5212, knife: true, logs: true, layTicks: 1, laySound: 2639,
      dismantle: 5212, dismantleTicks: 1, dismantleSound: 2649, caughtSuffix: "!", refusal: "You need some logs and a knife to set a pitfall trap.",
      // rsprox captures 1108, 4046, 4051: an untouched set pit collapses with this game message.
      collapse: ["The pitfall trap that you constructed has collapsed.", core.ChatType.GAME] },
    orange: { level: 47, ...sapling("orange"), bait: I.MARRENTILL_TAR, animation: 5215, ...NET },
    red: { level: 59, ...sapling("red"), bait: I.TARROMIN_TAR, animation: 5215, ...NET },
    black: { level: 67, ...sapling("black"), bait: I.HARRALANDER_TAR, animation: 5215, ...NET },
    swamp: { level: 29, ...sapling("swamp"), bait: I.GUAM_TAR, animation: 5215, ...NET },
    // Wiki (Net trap): "irit tar cannot be used as bait for tecu salamanders, nor is it possible to smoke the traps."
    tecu: { level: 79, ...sapling("mountain"), animation: 5215, ...NET, noBait: true, noSmoke: true },
    // The cache's own locs for it; no recording shows one. A miss leaves the bare boulder, free to set again (`freeOnMiss`).
    monkey: { level: 60, idle: loc("hunting_monkeytrap_set"), setting: loc("hunting_monkeytrap_setting"), failing: loc("hunting_monkeytrap_failing"),
      fail: loc("hunting_monkeytrap_unset"), freeOnMiss: true, animation: 7259, max: 1, inputs: [[I.BANANA, 1]] },
    rabbit: { level: 27, item: I.RABBIT_SNARE, idle: O.RABBIT_SNARE, fail: O.RABBIT_SNARE, animation: 5208 },
  };
  const creatures = [
    // npc, trap, level, xp, caught loc, level-one / level-99 success thresholds, rewards
    [N.CRIMSON_SWIFT, "bird", 1, 34, O.BIRD_SNARE_7, 100, 420, [[I.BONES, 1], [I.RAW_BIRD_MEAT, 1], [I.RED_FEATHER, 5, 10]]],
    [N.GOLDEN_WARBLER, "bird", 5, 47, O.BIRD_SNARE_11, 92, 400, [[I.BONES, 1], [I.RAW_BIRD_MEAT, 1], [I.YELLOW_FEATHER, 5, 10]]],
    [N.COPPER_LONGTAIL, "bird", 9, 61.2, O.BIRD_SNARE_13, 85, 390, [[I.BONES, 1], [I.RAW_BIRD_MEAT, 1], [I.ORANGE_FEATHER, 5, 10]]],
    [N.CERULEAN_TWITCH, "bird", 11, 64.5, O.BIRD_SNARE_9, 82, 380, [[I.BONES, 1], [I.RAW_BIRD_MEAT, 1], [I.BLUE_FEATHER, 5, 10]]],
    [N.TROPICAL_WAGTAIL, "bird", 19, 95.2, O.BIRD_SNARE_5, 75, 370, [[I.BONES, 1], [I.RAW_BIRD_MEAT, 1], [I.STRIPY_FEATHER, 5, 10]]],
    // The Birds and the Wasps (Wiki, Honey Buzzard / Black Honey Buzzard): bones and feathers, no meat; the brown feathers'
    // "Varies" is the 8-15 the user's capture (local 1002658) caught. The rows are the forms Bea's farm's multinpcs
    // 16878/16880 take for a player far enough into the quest (Traps' creatureFor). Ours: the catch thresholds, the
    // level 1 and 19 birds' (no published rate).
    [N.HONEY_BUZZARD_2, "bird", 1, 34, O.BIRD_SNARE_15, 100, 420, [[I.BONES, 1], [I.BROWN_FEATHER, 8, 15]]],
    [N.BLACK_HONEY_BUZZARD_2, "bird", 17, 87.4, O.BIRD_SNARE_17, 75, 370, [[I.BONES, 1], [I.BLACK_FEATHER, 10, 24]]],
    [N.FERRET, "box", 27, 115, O.SHAKING_BOX_4, 100, 420, [[I.FERRET, 1]]],
    [N.CHINCHOMPA, "box", 53, 198.4, O.SHAKING_BOX_2, 6, 268, [[I.CHINCHOMPA_2, 1]]],
    [N.CARNIVOROUS_CHINCHOMPA, "box", 63, 265, O.SHAKING_BOX_3, -78, 228, [[I.RED_CHINCHOMPA_2, 1]]],
    [N.BLACK_CHINCHOMPA, "box", 73, 315, O.SHAKING_BOX, -78, 228, [[I.BLACK_CHINCHOMPA, 1]]],
    [N.WILD_KEBBIT, "deadfall", 23, 102.4, O.BOULDER_19, 29, 385, [[I.BONES, 1], [I.KEBBIT_CLAWS, 1]]],
    [N.BARB_TAILED_KEBBIT, "deadfall", 33, 134.4, O.BOULDER_18, -220, 1037, [[I.BONES, 1], [I.BARB_TAIL_HARPOON, 1]]],
    [N.PRICKLY_KEBBIT, "deadfall", 37, 147.2, O.BOULDER_16, -70, 331, [[I.BONES, 1], [I.KEBBIT_SPIKE, 1]]],
    [N.SABRE_TOOTHED_KEBBIT, "deadfall", 51, 160, O.BOULDER_17, -434, 820, [[I.BONES, 1], [I.KEBBIT_TEETH, 1]]],
    [N.SWAMP_LIZARD, "swamp", 29, 152, O.NET_TRAP_17, 52, 360, [[I.SWAMP_LIZARD, 1]]],
    [N.ORANGE_SALAMANDER, "orange", 47, 224, O.NET_TRAP_2, 16, 288, [[I.ORANGE_SALAMANDER, 1]]],
    [N.RED_SALAMANDER, "red", 59, 272, O.NET_TRAP_7, 0, 240, [[I.RED_SALAMANDER, 1]]],
    [N.BLACK_SALAMANDER, "black", 67, 319.2, O.NET_TRAP_12, 0, 212, [[I.BLACK_SALAMANDER, 1]]],
    [N.SPINED_LARUPIA, "pit", 31, 180, O.COLLAPSED_TRAP_4, 40, 256, [[I.BIG_BONES, 1], [I.LARUPIA_FUR, 1]]],
    [N.HORNED_GRAAHK, "pit", 41, 240, O.COLLAPSED_TRAP_3, 0, 256, [[I.BIG_BONES, 1], [I.GRAAHK_FUR, 1]]],
    [N.SABRE_TOOTHED_KYATT, "pit", 55, 300, O.COLLAPSED_TRAP_5, -40, 256, [[I.BIG_BONES, 1], [I.KYATT_FUR, 1]]],
    [N.IMP, "magic", 71, 450, O.MAGIC_BOX_3, 0, 197, [[I.IMP_IN_A_BOX_2_, 1]]],
    [N.EMBERTAILED_JERBOA, "box", 39, 137, O.SHAKING_BOX_5, 6, 268, [[I.JERBOA_TAIL, 1]]],
    [N.PYRE_FOX, "deadfall", 57, 177.6, O.BOULDER_36, -475, 750, [[I.BONES, 1], [I.RAW_PYRE_FOX, 1], [I.FOX_FUR, 1]]],
    [N.TECU_SALAMANDER, "tecu", 79, 344, O.NET_TRAP_22, 1, 212, [[I.IMMATURE_TECU_SALAMANDER, 1]]],
    [N.SUNLIGHT_ANTELOPE, "pit", 72, 380, O.COLLAPSED_TRAP_9, 255, 255,
      [[I.BIG_BONES, 1], [I.SUNLIGHT_ANTELOPE_ANTLER, 1], [I.SUNLIGHT_ANTELOPE_FUR, 1], [I.RAW_SUNLIGHT_ANTELOPE, 1], [I.SUNFIRE_SPLINTERS, 2, 6]]],
    [N.MOONLIGHT_ANTELOPE, "pit", 91, 450, O.COLLAPSED_TRAP_9, 255, 255,
      [[I.BIG_BONES, 1], [I.MOONLIGHT_ANTELOPE_ANTLER, 1], [I.MOONLIGHT_ANTELOPE_FUR, 1], [I.RAW_MOONLIGHT_ANTELOPE, 1]]],
    [N.MANIACAL_MONKEY_3, "monkey", 60, 1000, O.LARGE_BOULDER_4, -79, 227, [[I.DAMAGED_MONKEY_TAIL, 1]]],
  ].map(([npc, trap, level, xp, caught, low, high, loot]) => ({ npc, trap, level, xp, caught, low, high, loot }));
  // release: the graphic of a barehanded catch let go (cache spotanim gameval).
  const butterflies = [
    [N.RUBY_HARVEST, I.RUBY_HARVEST, 15, 24, 25, 44, core.Skill.ATTACK, "ruby"],
    [N.SAPPHIRE_GLACIALIS, I.SAPPHIRE_GLACIALIS, 25, 34, 35, 54, core.Skill.DEFENCE, "glacialis"],
    [N.SNOWY_KNIGHT, I.SNOWY_KNIGHT, 35, 44, 45, 64, core.Skill.HITPOINTS, "snowy"],
    [N.BLACK_WARLOCK, I.BLACK_WARLOCK, 45, 54, 55, 74, core.Skill.STRENGTH, "warlock"],
  ].map(([npc, jar, level, xp, hands, handsXp, boost, kind]) => ({ npc, jar, level, xp, hands, handsXp, boost, low: 20, high: 296,
    release: `hunting_butterfly_${kind}_out_spot_anim` }));
  butterflies.push(
    { npc: N.SUNLIGHT_MOTH, jar: I.SUNLIGHT_MOTH_2, level: 65, hands: 75, xp: 74, handsXp: 94, boost: "restore", low: 20, high: 296, handsLow: 20, handsHigh: 296,
      release: "hunting_moth_sunlight_out_spot_anim" },
    { npc: N.MOONLIGHT_MOTH, jar: I.MOONLIGHT_MOTH_2, level: 75, hands: 85, xp: 84, handsXp: 104, boost: core.Skill.PRAYER, low: 0, high: 276, handsLow: 20, handsHigh: 286,
      release: "hunting_moth_moonlight_out_spot_anim" });
  const implings = [
    ["BABY", 17, 27, 20, 18, 79, 402], ["YOUNG", 22, 32, 22, 20, 69, 351],
    ["GOURMET", 28, 38, 24, 22, 61, 325], ["EARTH", 36, 46, 27, 25, 51, 302],
    ["ESSENCE", 42, 52, 29, 27, 40, 275], ["ECLECTIC", 50, 60, 32, 30, 30, 250],
    ["NATURE", 58, 68, 36, 34, 20, 200], ["MAGPIE", 65, 75, 216, 44, 15, 177],
    ["NINJA", 74, 84, 240, 50, 10, 151], ["DRAGON", 83, 93, 300, 65, 5, 125],
    ["CRYSTAL", 80, 90, 280, 280, 8, 141], ["LUCKY", 89, 99, 380, 80, 3, 100],
  ].map(([key, level, hands, xp, puroXp, low, high]) => ({ key, level, hands, xp, puroXp, low, high, jar: I[`${key}_IMPLING_JAR`],
    // Wiki (Implings, Puro-Puro): fixed spawns return 50 ticks after a catch for earth and essence implings, 7 for the rest.
    puroRespawn: key === "EARTH" || key === "ESSENCE" ? 50 : 7,
    npcs: Object.entries(N).filter(([name]) => new RegExp(`^${key}_IMPLING(?:_\\d+)?$`).test(name)).map(([, id]) => id) }));
  const falconry = [
    [N.SPOTTED_KEBBIT, 43, 104, I.SPOTTED_KEBBIT_FUR, N.GYR_FALCON, null],
    [N.DARK_KEBBIT, 57, 132, I.DARK_KEBBIT_FUR, N.GYR_FALCON_2, null],
    // Wiki (Dashing kebbit): bones, fur and a raw dashing kebbit, always.
    [N.DASHING_KEBBIT, 69, 156, I.DASHING_KEBBIT_FUR, N.GYR_FALCON_3, I.RAW_DASHING_KEBBIT],
  ].map(([npc, level, xp, fur, falcon, meat]) => ({ npc, level, xp, fur, falcon, meat, low: npc === N.SPOTTED_KEBBIT ? 26 : 0, high: npc === N.SPOTTED_KEBBIT ? 310 : npc === N.DARK_KEBBIT ? 253 : 205 }));
  const birdhouses = [
    [I.BIRD_HOUSE, I.LOGS, 5, 5, 15, 112], [I.OAK_BIRD_HOUSE, I.OAK_LOGS, 15, 14, 20, 168],
    [I.WILLOW_BIRD_HOUSE, I.WILLOW_LOGS, 25, 24, 25, 224], [I.TEAK_BIRD_HOUSE, I.TEAK_LOGS, 35, 34, 30, 280],
    [I.MAPLE_BIRD_HOUSE, I.MAPLE_LOGS, 45, 44, 35, 369], [I.MAHOGANY_BIRD_HOUSE, I.MAHOGANY_LOGS, 50, 49, 40, 480],
    [I.YEW_BIRD_HOUSE, I.YEW_LOGS, 60, 59, 45, 612], [I.MAGIC_BIRD_HOUSE, I.MAGIC_LOGS, 75, 74, 50, 969],
    [I.REDWOOD_BIRD_HOUSE, I.REDWOOD_LOGS, 90, 89, 55, 1200],
  ].map(([item, logs, crafting, level, craftXp, xp], index) => ({ item, logs, crafting, level, craftXp, xp, index }));
  const aerialFish = [
    [I.BLUEGILL, 35, 43, 16.5, 11.5, 3.5], [I.COMMON_TENCH, 51, 56, 45, 40, 10],
    [I.MOTTLED_EEL, 68, 73, 90, 65, 20], [I.GREATER_SIREN, 87, 91, 130, 100, 25],
  ].map(([item, hunter, fishing, hunterXp, fishingXp, cookingXp]) => ({ item, hunter, fishing, hunterXp, fishingXp, cookingXp }));
  // Lines on a checked catch that aren't "You've caught a <npc name>." (rsprox captures 1104, 1128, 1757).
  const catchLines = {
    [N.EMBERTAILED_JERBOA]: ["You dismantle the trap.", "You've caught an embertailed jerboa... or maybe not."],
    [N.TECU_SALAMANDER]: ["The salamander that pops out of the net doesn't look to be fully grown.", "You dismantle the trap."],
    [N.SABRE_TOOTHED_KYATT]: ["You dismantle the trap.", "You've caught a sabretoothed kyatt!"],
  };
  creatures.push(...registeredCreatures(core));
  const data = { traps, creatures, catchLines, butterflies, implings, falconry, birdhouses, aerialFish };
  // Fail on a stale enum at startup instead of creating invalid items/objects in-game.
  const stages = ["idle", "fail", "failing", "setting", "tree", "idleTree", "failTree"];
  for (const value of [...creatures.map(c => [c.npc, c.caught, ...c.loot.map(l => l[0])]),
    ...Object.values(traps).map(def => stages.filter(key => key in def).map(key => def[key])),
    ...butterflies.map(c => [c.npc, c.jar, core.CacheDefinitions.getSpotanimId(c.release)]), ...implings.map(c => [c.jar, ...c.npcs]),
    ...falconry.map(c => [c.npc, c.fur, c.falcon, ...(c.meat === null ? [] : [c.meat])]), ...birdhouses.map(c => [c.item, c.logs]), ...aerialFish.map(c => [c.item])].flat()) {
    if (!Number.isInteger(value)) throw new Error("Hunter data references an unavailable cache identifier");
  }
  return data;
}

/**
 * { npc, level, xp, loot: [[item, amount]], needs?, low?, high? }: a creature of another plugin that box traps catch
 * (content:services, `hunter`), before the server starts: from its cache:ready handler. `needs`: the bait it only comes for.
 * `low` and `high`: the catch chance in 256 at level 1 and 99, 100 and 420 when they aren't there.
 */
const registered = [];
function registerCreature(row) {
  if (![row.npc, row.level, ...(row.loot ?? [undefined]).map((line) => line?.[0])].every(Number.isInteger)) throw new Error("registerCreature needs npc, level and loot numbers");
  if (registered.some(({ npc }) => npc === row.npc)) throw new Error(`registerCreature: NPC ${row.npc} is a creature already`);
  registered.push(row);
}
const registeredCreatures = (core) => registered.map(({ npc, level, xp, loot, needs, low = 100, high = 420 }) =>
  ({ npc, trap: "box", level, xp, caught: core.ObjectIdentifiers.SHAKING_BOX_4, low, high, loot, ...(needs !== undefined && { needs }) }));

module.exports = { build, registerCreature };
