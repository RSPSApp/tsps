// Run after `yarn build`: node --test tests/transport-last-clicks.test.cjs
// The last click of a trip's talk or menu, for the transports outside the ferries plugin (ferry-fare-talks.test.cjs and
// quest-ferry-talks.test.cjs have those) and the trips a quest's talk ends in: the plain trip with its fare, then a click that isn't answered, which takes nothing.
// Real plugins, players and clicks.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { maySetOff, tileOf } = require("../plugins/world/LastClick");
const Balloons = require("../plugins/world/balloontransport/Common.BalloonTransport");
const Quetzals = require("../plugins/world/quetzals/Common.Quetzals");
const Charters = require("../plugins/world/CharterShips.plugin")._test;
const Gliders = require("../plugins/world/GnomeGliders.plugin")._test;

const COINS = 995, SHIP_TICKET = 621, LOGS = 1511, CARRIED = 5000;
const LEVER_WARNING = 219;
/** fever_gold: Bill Teach has paid up after Cabin Fever. */
const BILLS_GOLD = 1765;
const ECTO_TOKEN = 4278, GHOSTSPEAK = 552, LAW_RUNE = 563, MOLTEN_GLASS = 1775, VIAL = 229, MAGICAL_ORB = 6950, OAK_PLANK = 8778, STEEL_NAILS = 1539, HAMMER = 2347, EYE_AMULET = 26903, INCANTATION = 26905, WATER = 1929, PRAYER_BOOK = 10890, HOLY_SYMBOL = 1718, LIMPWURT_ROOT = 225;
const POT = 1931, POT_LID = 4440, GOLD_HELMET = 4567, DIRECTIONS = 6770, GROWN_CAT = 1561, GAS_MASK = 1506, AXE = 5056, REDBERRY_PIE = 2325, SAPPHIRE = 1607, GREEGREE = 19525, CATSPEAK = 6544, IRON_BAR = 2351;
/** Copies of the map for one player start here. */
const COPIES = 6400;
const ROBES = [29566, 29568, 29570];
const SPIRIT_TREES = 187, MINECARTS = 187, MUSHTREES = 608, CANOE_MAP = 953;

const button = (group, child, slot = -1) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, slot, buttonNum: 1, opId: 1 });
const onComponent = (id, slot = -1) => button(id >>> 16, id & 0xffff, slot);
const pause = (group, child, slot) => ({ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: slot });
const varbit = (f, name, value) => f.player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId(name), value);
const zanik = (f) => h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, pages: [{ page: "Another Slice of H.A.M." }], text: "Zanik starts following the player." });
/** The levels a quest asks for at its start. */
/** Harmony is in the gas by then: beside the granary the player would faint. */
const diving = (f) => [["HEAD_SLOT", 7534], ["CAPE_SLOT", 7535]].forEach(([slot, id]) => f.player.getEquipment().setItem(h.core.Equipment[slot], new h.core.Item(id, 1)));
const skilled = (f) => [h.core.Skill.CRAFTING, h.core.Skill.CONSTRUCTION, h.core.Skill.PRAYER, h.core.Skill.RANGED, h.core.Skill.THIEVING].forEach((skill) => f.player.getSkillManager().setMaxLevel(skill, 60));
const wear = (f, slot, id) => f.player.getEquipment().setItem(h.core.Equipment[slot], new h.core.Item(id, 1));
const robed = (f) => ROBES.forEach((id, i) => f.player.getEquipment().setItem(i, new h.core.Item(id, 1)));
const able = (f) => [h.core.Skill.COOKING, h.core.Skill.FARMING, h.core.Skill.CRAFTING, h.core.Skill.THIEVING, h.core.Skill.MAGIC, h.core.Skill.FIREMAKING].forEach((skill) => f.player.getSkillManager().setMaxLevel(skill, 60));
/**
 * Every roll the same, where the talk or the landing is rolled for. Once a test, however many travellers it has: of two mocks
 * the runner puts the first one back at the end, which would fix the rolls of every later test and keep each call.
 */
const evenly = (f) => Math.random.mock ?? f.t.mock.method(Math, "random", () => 0);
const canoe = (f) => varbit(f, "canoestation_state_lumbridge", 14);
const balloons = (f) => {
  for (const station of Balloons.data.stations) Balloons.openRoute(f.player, station);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.FIREMAKING, 99, false);
};
const charterTo = (slug) => () => onComponent(h.core.CacheDefinitions.getComponentId("sailing_menu:content"), 2 * Charters.destinations().findIndex((port) => port.slug === slug) + 1);

/**
 * npc: id and tile, with the option (op); obj: loc id or gameval and tile, with its option (the first if none); at: the player's tile; then `picks`, the
 * menus' answers (a map's or a list's as the client's packet). to: the landing (`random`: anywhere up to that many tiles west and south of it);
 * cost: the coins it takes, item: [id, amount] of anything else. stages: quests not complete, by key; read: an item id and its option, with no NPC or obj;
 * once: the quest has moved on by the last click, and goes on without the trip. movesMidTalk: a scene in the talk moves the player (WGS's interrogation, to 2987,3342) before the landing, so that move is not the trip's.
 */
const TRIPS = {
  "carpet, menu": { npc: [17, 3311, 3109, 0], at: [3311, 3108, 0], op: "Travel", picks: ["Uzer"], cost: 200, to: [3470, 3113, 0], ticks: 80 },
  "carpet, talk": { npc: [17, 3311, 3109, 0], at: [3311, 3108, 0], op: "Talk-to", picks: ["Yes please.", /Bedabin/], cost: 200, ticks: 80 },
  "charter ship": { npc: [1331, 2954, 3157, 0], at: [2954, 3156, 0], op: "Charter", picks: [charterTo("portkhazard"), () => pause(219, 1, 1)], cost: 200, to: [2674, 3141, 1] },
  "glider": { npc: [6089, 3284, 3212, 0], at: [3284, 3211, 0], op: "Glider", picks: [() => button(138, Gliders.DESTINATIONS.find((to) => to.name === "Ta Quir Priw").button)], to: [2465, 3500, 3] },
  "Lady of the Waves": { npc: [5364, 2763, 2961, 0], at: [2763, 2960, 0], op: "Talk-to", items: [SHIP_TICKET], picks: [/./, /./, /./, /./], item: [SHIP_TICKET, 1] },
  "Lake Molch": { obj: [33614, 1405, 3611], at: [1407, 3611, 0], picks: ["Molch"], to: [1341, 3645, 0] },
  "Shilo cart, talk": { npc: [5357, 2834, 2954, 0], at: [2834, 2953, 0], op: "Talk-to", picks: [/^Yes/], cost: 200, to: [2776, 3214, 0] },
  "Shilo cart, Board": { obj: [2265, 2831, 2952], option: "Board", at: [2834, 2953, 0], picks: [/^Yes/], cost: 200, to: [2776, 3214, 0] },
  "Lovakengj minecart": { npc: ["Mogrim", 1590, 3620, 0], at: [1590, 3619, 0], op: "Travel", picks: [() => pause(MINECARTS, 3, 0)], to: [1669, 3833, 0], stages: { the_forsaken_tower: 0 }, cost: 20 },
  "Renu": { npc: [13355, 1696, 3141, 0], at: [1697, 3140, 0], op: "Travel", with: (f) => h.PM.emitCustomEvent("quetzal:unlock", { player: f.player }),
    picks: [() => onComponent(Quetzals.menu("quetzal_menu").icons, Quetzals.landingSites().findIndex((site) => site.autoUnlocked && site.id !== 1))], to: [1437, 3171, 0] },
  "first trip to Varlamore": { npc: [13370, 3281, 3413, 0], at: [3281, 3412, 0], op: "Talk-to", with: (f) => { varbit(f, "varlamore_visited", 0); varbit(f, "vmq2_first_travel", 2); }, picks: [/^Let's do it/], to: [1700, 3141, 0] },
  "mushtree": { obj: [30924, 3758, 3756], at: [3757, 3757, 0], attributes: { "magic-mushtrees:discovered": 15 }, picks: [() => button(MUSHTREES, 4)], to: [3764, 3879, 1] },
  "spirit tree, Travel": { obj: [1293, 2543, 3168], at: [2542, 3170, 0], option: "Travel", picks: [() => pause(SPIRIT_TREES, 3, 2)], to: [2555, 3259, 0] },
  "spirit tree, Talk-to": { obj: [1293, 2543, 3168], at: [2542, 3170, 0], option: "Talk-to", picks: [() => pause(SPIRIT_TREES, 3, 2)], to: [2555, 3259, 0] },
  "canoe": { obj: ["canoeing_canoestation_lumbridge", 3241, 3235], at: [3243, 3235, 0], with: canoe, picks: [() => button(CANOE_MAP, 17)], to: [3109, 3415, 0], ticks: 60 },
  "canoe into the Wilderness": { obj: ["canoeing_canoestation_lumbridge", 3241, 3235], at: [3243, 3235, 0], with: canoe, picks: [() => button(CANOE_MAP, 28), /^Yes/], ticks: 60 },
  "balloon": { npc: [4715, 2809, 3355, 0], at: [2809, 3354, 0], op: "Fly", items: [LOGS, LOGS], with: balloons,
    picks: [() => button(Balloons.ids.map, [...Balloons.ids.buttons].find(([, station]) => station.key === "taverley")[0])], item: [LOGS, 1] },
  "Slepe boat": { obj: ["myq5_slepe_boat", 3663, 3274], at: [3663, 3277, 0], picks: ["Burgh de Rott."] },
  "Musa Point, Seaman Lorris": { npc: [3645, 3028, 3221, 0], at: [3028, 3220, 0], op: "Talk-to", picks: ["Yes please."], cost: 30, to: [2956, 3146, 0] },
  "Port Sarim, customs officer": { npc: [14984, 2953, 3147, 0], at: [2953, 3148, 0], op: "Talk-to", picks: ["Can I journey on this ship?", "Ok."], cost: 30 },
  "Port Sarim, Seaman Morris": { npc: [8631, 3064, 3003, 0], at: [3064, 3002, 0], op: "Talk-to", picks: ["Yes please.", "I'd like to go to Port Sarim."], cost: 30 },
  "Corsair Cove, Colin": { npc: [1064, 2910, 3226, 0], at: [2910, 3227, 0], op: "Talk-to", picks: [/^Yes/], to: [2578, 2837, 1] },
  "Bill Teach, lift": { npc: [4016, 3683, 2948, 1], at: [3683, 2947, 1], op: "Talk-to", with: (f) => f.player.getPacketSender().sendVarbit(BILLS_GOLD, 1), picks: [/lift/] },
  "Bill Teach, back to the battle": { npc: [4013, 3713, 3497, 1], at: [3713, 3496, 1], op: "Talk-to", stages: { cabin_fever: 3 }, picks: [/^Let's go/], to: [1815, 4833, 1] },
  "essence mine, Aubury": { npc: [2886, 3253, 3402, 0], at: [3253, 3401, 0], op: "Talk-to", picks: [/teleport/i, /teleport/i] },
  "Abyss, Mage of Zamorak": { npc: [2581, 3106, 3558, 0], at: [3106, 3557, 0], op: "Talk-to", stages: { temple_of_the_eye: 0 }, picks: [/teleport me/i] },
  "Edgeville lever": { obj: ["edgeville_wildy_lever", 3090, 3475], at: [3090, 3475, 0], picks: [() => pause(LEVER_WARNING, 1, 1)], to: [3154, 3924, 0] },
  "Mountain Guide": { npc: [14529, 1360, 3309, 0], at: [1360, 3308, 0], op: "Talk-to", picks: ["Yes."], to: [1486, 3232, 0] },
  "League Navigator": { npc: [14145, 1486, 3234, 0], at: [1486, 3233, 0], op: "Talk-to", picks: ["Yes."], to: [1194, 3452, 0] },
  "Dwarven Ferryman": { npc: [4896, 2839, 10128, 0], at: [2839, 10127, 0], op: "Talk-to", picks: [/^Yes/, /./], cost: 2, to: [2837, 10143, 0], random: [1, 0] },
  "Dwarven Boatman": { npc: [2433, 2888, 10227, 0], at: [2888, 10226, 0], op: "Talk-to", picks: [/^Yes/], to: [2838, 10127, 0] },
  "Kazgar": { npc: [5325, 3231, 9610, 0], at: [3231, 9609, 0], op: "Talk-to", picks: [/mines|way/i, /^Yes/i], to: [3309, 9613, 0] },
  "Elkoy": { npc: [6266, 2514, 3159, 0], at: [2514, 3160, 0], op: "Talk-to", picks: [/^Yes/], to: [2504, 3191, 0] },
  "Mosol Rei": { npc: [8695, 2883, 2951, 0], at: [2883, 2950, 0], op: "Talk-to", picks: [/^Yes/, /^Yes/], to: [2866, 2952, 0] },
  "Archeio": { npc: [7614, 1624, 3808, 0], at: [1624, 3807, 0], op: "Talk-to", picks: [/^Yes/], to: [1552, 10221, 0] },
  "Pagida": { npc: [7608, 1554, 10221, 0], at: [1554, 10220, 0], op: "Talk-to", stages: { tale_of_the_righteous: 1 }, picks: ["I have a question about King Shayzien VII.", "Yes please."], to: [1588, 10199, 0] },
  "Sorceress's apprentice": { npc: [1808, 3321, 3139, 0], at: [3321, 3138, 0], op: "Talk-to", attributes: { "sorceress-s-garden:teleported": true }, picks: [/teleport|garden|yes/i, /./, /./], to: [2912, 5474, 0] },
  "Grand Exchange trapdoor": { obj: [16168, 3140, 3504], at: [3141, 3504, 0], option: "Inspect", picks: [/^Yes/] },
  "Dragontooth Island": { npc: [3005, 3703, 3487, 0], at: [3703, 3488, 0], op: "Talk-to", worn: [GHOSTSPEAK], items: Array(30).fill(ECTO_TOKEN), picks: [/25 ectotokens/], item: [ECTO_TOKEN, 25], to: [3792, 3559, 0] },
  "Port Phasmatys": { npc: [3005, 3792, 3560, 0], at: [3792, 3559, 0], op: "Talk-to", worn: [GHOSTSPEAK], picks: [/25 ectotokens/], to: [3702, 3487, 0] },
  "Goblin Cave": { npc: [11398, 2704, 5364, 0], at: [2704, 5363, 0], op: "Talk-to", stages: { land_of_the_goblins: 8 }, picks: ["I'm ready."], to: [2610, 9807, 0] },
  "Goblin Cave again": { npc: [11398, 2704, 5364, 0], at: [2704, 5363, 0], op: "Talk-to", stages: { land_of_the_goblins: 12 }, items: [LAW_RUNE, LAW_RUNE, MOLTEN_GLASS], picks: [/teleport me/, "Okay."], item: [LAW_RUNE, 2], to: [2610, 9807, 0] },
  "Goblin Village": { npc: [11398, 2704, 5364, 0], at: [2704, 5363, 0], op: "Talk-to", stages: { another_slice_of_ham: 4, land_of_the_goblins: 0 }, with: zanik, picks: [], to: [2960, 3502, 0] },
  "Goblin Village again": { npc: [11398, 2704, 5364, 0], at: [2704, 5363, 0], op: "Talk-to", stages: { another_slice_of_ham: 5, land_of_the_goblins: 0 }, with: zanik, picks: [], to: [2960, 3502, 0] },
  "Betty's shop": { npc: [881, 2588, 3087, 0], at: [2588, 3086, 0], op: "Talk-to", stages: { hand_in_the_sand: 70 }, items: [VIAL, MAGICAL_ORB], picks: [/sandy problem/, "Can you help me more?", /^Yes/], item: [VIAL, 1], to: [3014, 3259, 0] },
  "iceberg": { npc: [828, 2707, 3734, 0], at: [2707, 3733, 0], op: "Talk-to", picks: [/iceberg/] },
  "Rellekka from the iceberg": { npc: [829, 2661, 3990, 1], at: [2661, 3989, 1], op: "Talk-to", picks: [/Rellekka/] },
  "iceberg from the zoo": { npc: [827, 2597, 3266, 0], at: [2597, 3265, 0], op: "Talk-to", stages: { cold_war: 5 }, items: [...Array(10).fill(OAK_PLANK), HAMMER], with: (f) => f.player.getInventory().adds(STEEL_NAILS, 10), picks: [/^Yes, I have/, "Yes"] },
  "Crash Island": { npc: [1446, 2649, 4517, 0], at: [2649, 4516, 0], op: "Talk-to", picks: [/^Yes/], to: [2893, 2727, 0] },
  "stronghold from Crash Island": { npc: [1446, 2893, 2728, 0], at: [2893, 2727, 0], op: "Talk-to", picks: [/return|kingdom/], to: [2395, 3500, 0] },
  "stronghold from Crash Island, during the quest": { npc: [1446, 2893, 2728, 0], at: [2893, 2727, 0], op: "Talk-to", stages: { monkey_madness_i: 6 }, attributes: { "quest.monkey_madness_i.waydar-crash": true }, picks: ["Can you take me back to your kingdom?"], to: [2395, 3500, 0] },
  "Ape Atoll": { npc: [1454, 2893, 2728, 0], at: [2893, 2727, 0], op: "Talk-to", picks: [/./], to: [2802, 2707, 0] },
  "Lithkren": { npc: [8102, 3658, 3849, 0], at: [3659, 3850, 0], op: "Talk-to", stages: { dragon_slayer_ii: 6 }, attributes: { "dragon-slayer-ii:lithkren-rowboat-built": true }, picks: ["I'm ready."], to: [3583, 3973, 0] },
  "Karamja by glider": { npc: [6091, 2464, 3501, 3], at: [2464, 3500, 3], op: "Talk-to", stages: { grand_tree: 80 }, picks: [/^Take me/] },
  "Abyss, one time": { npc: [2581, 3106, 3558, 0], at: [3106, 3557, 0], op: "Talk-to", stages: { temple_of_the_eye: 20 }, items: [EYE_AMULET, WATER], picks: [/./, /./, /./], to: [3040, 4838, 0], random: [1, 2] },
  "Wizards' Tower, one time": { npc: [11436, 3284, 3231, 0], at: [3284, 3230, 0], op: "Talk-to", stages: { temple_of_the_eye: 60 }, items: [INCANTATION], picks: [/^Yes/, /^Yes/], to: [3114, 3169, 0], random: [2, 1] },
  "Killerwatt plane": { obj: ["draynor_killerwatt_portal_hidden", 3110, 3362], at: [3110, 3363, 2], picks: [/not scared/], to: [2677, 5214, 2] },
  "essence mine, Sedridor during Temple of the Eye": { npc: [11432, 3104, 9571, 0], at: [3104, 9570, 0], op: "Talk-to", stages: { temple_of_the_eye: 65 }, picks: [/teleport me/] },
  "Brimstail, during The Eyes of Glouphrie": { npc: [4913, 2409, 9817, 0], at: [2409, 9816, 0], op: "Talk-to", stages: { the_eyes_of_glouphrie: 5 }, picks: [/teleport/i] },
  "Harmony Island": { npc: [1953, 3681, 2963, 0], at: [3681, 2962, 0], op: "Talk-to", stages: { great_brain_robbery: 0 }, with: skilled, picks: ["Yes."], to: [3785, 2826, 0] },
  "port from Harmony Island": { npc: [1954, 3787, 2824, 0], at: [3787, 2823, 0], op: "Talk-to", stages: { great_brain_robbery: 1 }, picks: [/back to port/], to: [3678, 2963, 0] },
  "port, for the book": { npc: [1954, 3787, 2824, 0], at: [3787, 2823, 0], op: "Talk-to", stages: { great_brain_robbery: 2 }, picks: [], to: [3678, 2963, 0] },
  "Harmony Island with the book": { npc: [1953, 3681, 2963, 0], at: [3681, 2962, 0], op: "Talk-to", stages: { great_brain_robbery: 4 }, items: [PRAYER_BOOK], worn: [HOLY_SYMBOL],
    attributes: { "quest.great_brain_robbery.book-read": true }, picks: [], to: [3785, 2826, 0] },
  "port, for the doctor": { npc: [1954, 3787, 2824, 0], at: [3787, 2823, 0], op: "Talk-to", stages: { great_brain_robbery: 6 }, with: diving, picks: ["Yes, please."], again: ["Yes please."], to: [3678, 2963, 0] },
  "Harmony Island, to the doctor": { npc: [1953, 3681, 2963, 0], at: [3681, 2962, 0], op: "Talk-to", stages: { great_brain_robbery: 14 }, picks: ["Yes, please."], to: [3785, 2826, 0] },
  "port, after The Great Brain Robbery": { npc: [1954, 3787, 2824, 0], at: [3787, 2823, 0], op: "Talk-to", picks: ["Yes, please."], to: [3678, 2963, 0] },
  "Winelda": { npc: [3447, 2656, 9875, 0], at: [2656, 9874, 0], op: "Talk-to", stages: { temple_of_ikov: 50 }, items: Array(20).fill(LIMPWURT_ROOT), picks: [], item: [LIMPWURT_ROOT, 20], to: [2664, 9876, 0] },
  "Winelda again": { npc: [3447, 2656, 9875, 0], at: [2656, 9874, 0], op: "Talk-to", stages: { temple_of_ikov: 60 }, picks: [], to: [2664, 9876, 0] },
  "Cromperty's block": { npc: [5314, 2683, 3326, 0], at: [2683, 3325, 0], op: "Talk-to", stages: { tribal_totem: 1 }, picks: [/^So what/, /^Can I be teleported/, /^Yes/], to: [2649, 3271, 0] },
  "Aeonisig": { npc: [3774, 3224, 3473, 0], at: [3224, 3472, 0], op: "Talk-to", stages: { darkness_of_hallowvale: 160 }, picks: [/Morytania/, /teleport/, /^Yes/], to: [3421, 9888, 0] },
  "Gujuo": { npc: [3956, 2862, 2927, 0], at: [2862, 2926, 0], op: "Talk-to", stages: { legends_quest: 4 }, picks: [/attract/, /lost/, /^Yes/], to: [2865, 2941, 0] },
  "Eluned": { npc: [7780, 2289, 3146, 0], at: [2289, 3147, 0], op: "Talk-to", stages: { mournings_end_part_i: 0 }, with: skilled, picks: ["I'm ready.", "Yes."], to: [2352, 3170, 0] },
  "zoo from the farm": { npc: [1980, 3212, 3263, 0], at: [3212, 3262, 0], op: "Talk-to", stages: { cold_war: 50 }, picks: ["Yes"], to: [2595, 3266, 0] },
  "iceberg, the hide unfinished": { npc: [828, 2707, 3734, 0], at: [2707, 3733, 0], op: "Talk-to", stages: { cold_war: 5 }, attributes: { "cold-war:hide": 1 }, picks: ["Yes"] },
  "Fishing Colony": { npc: [1783, 2991, 3269, 0], at: [2991, 3268, 0], op: "Talk-to", stages: { swan_song: 120 }, items: [POT, POT_LID],
    attributes: { "quest.swan_song.bones-given": 7, "quest.swan_song.crafter-told": 1 }, picks: [/spoken to the master crafter/], once: true },
  "Lletya from the valley": { npc: [8897, 3051, 4486, 0], at: [3051, 4485, 0], op: "Talk-to", stages: { song_of_the_elves: 120 }, attributes: { "quest.song_of_the_elves.valley-figure": true }, picks: ["Beautiful."], to: [2333, 3172, 0] },
  "Burthorpe from the Sphinx": { npc: [4209, 3300, 2784, 0], at: [3300, 2783, 0], op: "Talk-to", stages: { a_tail_of_two_cats: 6 }, worn: [CATSPEAK], picks: [/^Ask/, /^View/, /teleport me/] },
  "Burthorpe after Bob's voyage": { npc: [8034, 3186, 3423, 0], at: [3186, 3422, 0], op: "Talk-to", stages: { a_tail_of_two_cats: 50, dragon_slayer_ii: 0 }, worn: [CATSPEAK], picks: [],
    // From tick 6 the scene is a copy of the map, which a death leaves for Unferth's house: tail-of-two-cats-holiday.
    deaths: [1, 2, 3, 4, 5] },
  "Dondakan's mine": { npc: [4891, 2822, 10167, 0], at: [2822, 10166, 0], op: "Talk-to", with: (f) => { wear(f, "HEAD_SLOT", GOLD_HELMET); evenly(f); }, picks: [/shoot me/], ticks: 80 },
  "mansion by the directions": { read: [DIRECTIONS, "Read"], at: [2563, 3320, 0], stages: { ratcatchers: 4 }, items: [GROWN_CAT], picks: [/^Follow/], to: [2848, 5064, 0] },
  "West Ardougne, the first time": { npc: [8804, 2559, 3266, 0], at: [2559, 3265, 0], op: "Talk-to", stages: { biohazard: 4 }, with: (f) => wear(f, "HEAD_SLOT", GAS_MASK), picks: [/let'?s do it/i] },
  "West Ardougne": { npc: [8804, 2559, 3266, 0], at: [2559, 3265, 0], op: "Talk-to", stages: { biohazard: 5 }, picks: [/let'?s do it/i] },
  "East Ardougne": { npc: [8805, 2556, 3266, 0], at: [2556, 3265, 0], op: "Talk-to", stages: { biohazard: 5 }, picks: ["Yes I do."] },
  // The talk sets the player down in Kingstown as its cutscene opens (rsprox 832babad tick 2043); the scene then plays to the house
  // (akd-cutscenes.test.cjs).
  "Councillor Hughes' house": { npc: [10922, 1614, 3668, 0], at: [1614, 3667, 0], op: "Talk-to", stages: { a_kingdom_divided: 1 }, picks: ["Let's get going."], to: [1668, 3673, 0] },
  "the drunken dwarf's house": { npc: [6045, 2826, 10215, 0], at: [2826, 10214, 0], op: "Talk-to", stages: { forgettable_tale: 0 }, with: able, picks: ["Very interested!", "No.", "Yes."] },
  "Keldagrim, The Giant Dwarf": { npc: [2432, 2842, 10129, 0], at: [2842, 10128, 0], op: "Talk-to", stages: { giant_dwarf: 0 }, with: able, once: true, picks: [/deal/, "Yes.", /^Play/], to: [2827, 10216, 0], ticks: 230,
    // From tick 5 the scene is a copy of the map, which a death leaves for the headquarters: quest-scene-return-state.
    deaths: [1, 2, 3, 4] },
  "Keldagrim, without the scene": { npc: [2432, 2842, 10129, 0], at: [2842, 10128, 0], op: "Talk-to", stages: { giant_dwarf: 0 }, with: able, once: true, picks: [/deal/, "Yes.", /^Skip/] },
  // He works on the axe first, and holds the player meanwhile.
  "Keldagrim from Thurgo": { pauses: true, npc: [4733, 3001, 3144, 0], at: [3001, 3143, 0], op: "Talk-to", stages: { giant_dwarf: 20 }, items: [AXE, IRON_BAR, REDBERRY_PIE, SAPPHIRE, SAPPHIRE, SAPPHIRE], picks: [/axe/, /redberry pie/, /axe/, /^Return/], once: true },
  "the Hollows": { obj: [6969, 3523, 3284], at: [3522, 3285, 0], option: "Board", picks: [() => pause(219, 1, 1)], cost: 10, to: [3498, 3380, 0], ticks: 60 },
  "airship platform": { npc: [6811, 2801, 2707, 0], at: [2801, 2706, 0], op: "Talk-to", stages: { monkey_madness_ii: 80 }, picks: [/going on/, /platform\?/, /visit/] },
  "Grand Tree from Zooknock": { npc: [7113, 2130, 5646, 0], at: [2130, 5645, 0], op: "Talk-to", stages: { monkey_madness_ii: 170 }, items: [GREEGREE], picks: ["Yes."], to: [2465, 3496, 0] },
  "Auburnvale, the two boys": { npc: [14215, 1298, 9757, 0], at: [1298, 9756, 0], op: "Talk-to", stages: { shadows_of_custodia: 12 }, picks: [] },
  "Auburnvale, Antos": { npc: [14209, 1337, 9753, 0], at: [1336, 9753, 0], op: "Talk-to", stages: { shadows_of_custodia: 20 }, attributes: { "quest.shadows_of_custodia.flags": 1 << 11 }, picks: [] },
  "Koftik leads out": { npc: [4532, 2012, 4713, 0], at: [2012, 4712, 0], op: "Talk-to", stages: { underground_pass: 10 }, picks: [] },
  "Akrisae's cell": { npc: [13543, 2989, 3342, 0], at: [2989, 3341, 0], op: "Talk-to", stages: { while_guthix_sleeps: 620 }, with: robed, picks: [/ready/], to: [4136, 4849, 2] },
  "Ice Mountain": { npc: [13543, 2989, 3342, 0], at: [2989, 3341, 0], op: "Talk-to", stages: { while_guthix_sleeps: 400 }, picks: [/./], to: [3019, 3486, 0] },
  "Draynor, for the spy": { npc: [13543, 2989, 3342, 0], at: [2989, 3341, 0], op: "Talk-to", stages: { while_guthix_sleeps: 220 }, picks: [/^Yes/], once: true, to: [3093, 3248, 0] },
  "Port Sarim from Falador": { npc: [13511, 2990, 3342, 0], at: [2989, 3341, 0], op: "Talk-to", stages: { while_guthix_sleeps: 240 }, picks: [/Port Sarim/], once: true, to: [3013, 3258, 0], movesMidTalk: true },
  "the graveyard with Safalaan": { npc: [8216, 3700, 3190, 0], at: [3700, 3189, 0], op: "Talk-to", stages: { sins_of_the_father: 122 }, picks: [], to: [3706, 3187, 0] },
  "the ghetto with Vertida": { npc: [8220, 3627, 9617, 0], at: [3627, 9616, 0], op: "Talk-to", stages: { darkness_of_hallowvale: 190 }, picks: [/lead the way/] },
  "Ivandis' tomb": { npc: [9530, 3722, 3358, 1], at: [3722, 3357, 1], op: "Talk-to", stages: { the_blood_moon_rises: 30 }, with: (f) => f.player.setAttribute("quest.the_blood_moon_rises.slepe-story", { monksCleared: true, upstairsTalked: true, booksPlaced: true, writingsGiven: true, writingsRead: true }), attributes: { "quest.sins_of_the_father.tome-chapters": 6 }, picks: [/^Lead/], to: [3507, 9860, 0] },
  "Burgh de Rott with Ivan": { npc: [15855, 3606, 3416, 0], at: [3606, 3415, 0], op: "Talk-to", stages: { the_blood_moon_rises: 80 }, attributes: { "quest.the_blood_moon_rises.theatre-native-stage": 126 }, picks: [], to: [3491, 9628, 0] },
  "Braindeath Island": { npc: [601, 3680, 3537, 0], at: [3680, 3536, 0], op: "Talk-to", with: evenly, picks: ["Okay!"], to: [2162, 5114, 1] },
  "Port Phasmatys from Braindeath Island": { npc: [602, 2162, 5115, 1], at: [2162, 5114, 1], op: "Talk-to", with: evenly, picks: ["Okay!"], to: [3680, 3536, 0] },
};

/** More ways of the same trips, for the deaths alone: on one click where there are no `picks`. */
const ONE_CLICK = {
  "Captain Tobias, Travel": { npc: [14978, 3028, 3221, 0], at: [3028, 3220, 0], op: "Travel" },
  "customs officer, Travel": { npc: [14984, 2954, 3147, 0], at: [2954, 3148, 0], op: "Travel" },
  "customs officer, The Pandemonium": { npc: [14985, 2954, 3147, 0], at: [2954, 3148, 0], op: "The Pandemonium" },
  "Seaman Morris, Port Sarim": { npc: [8631, 3064, 3003, 0], at: [3064, 3002, 0], op: "Port Sarim" },
  "Seaman Morris, Musa Point": { npc: [8631, 3064, 3003, 0], at: [3064, 3002, 0], op: "Musa Point" },
  "Dwarven Boatman, Travel": { npc: [2433, 2888, 10227, 0], at: [2888, 10226, 0], op: "Travel" },
  "Dwarven Boatman, back": { npc: [7726, 2838, 10128, 0], at: [2838, 10127, 0], op: "Travel" },
  "Ferryman Sathwood": { npc: [10610, 3272, 3144, 0], at: [3272, 3143, 0], op: "Ferry" },
  "Ferryman Nathwood": { npc: [10611, 3148, 2843, 0], at: [3148, 2842, 0], op: "Ferry" },
  "Sorceress's apprentice, Teleport": { npc: [1808, 3321, 3139, 0], at: [3321, 3138, 0], op: "Teleport", attributes: { "sorceress-s-garden:teleported": true } },
  "Cyreg Paddlehorn": { npc: [5046, 3521, 3284, 0], at: [3521, 3283, 0], op: "Travel" },
  "Larry, to the iceberg": { npc: [828, 2706, 3734, 0], at: [2706, 3733, 0], op: "Travel" },
  "Bill Teach, Travel": { npc: [4016, 3683, 2948, 1], at: [3683, 2947, 1], op: "Travel" },
  "Bill Teach, Return-Home": { npc: [4014, 1816, 4833, 1], at: [1815, 4833, 1], op: "Return-Home", stages: { cabin_fever: 3 }, picks: [/back now/] },
  "Elkoy, Follow": { npc: [4968, 2514, 3159, 0], at: [2514, 3160, 0], op: "Follow" },
  "Mistag, Cellar": { npc: [7299, 3318, 9613, 0], at: [3318, 9612, 0], op: "Cellar" },
  "Mistag, Watermill": { npc: [7299, 3318, 9613, 0], at: [3318, 9612, 0], op: "Watermill" },
  "Kazgar, Mines": { npc: [7301, 3231, 9610, 0], at: [3231, 9609, 0], op: "Mines" },
  "Dartog, Mines": { npc: [997, 3231, 9610, 0], at: [3231, 9609, 0], op: "Mines" },
};

before(() => h.setup(Object.values({ ...TRIPS, ...ONE_CLICK }).map(({ at }) => at.slice(0, 2)), { definitions: true }));
after(() => h.teardown());

const place = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const amount = (f, id) => f.player.getInventory().getAmount(id);
/** The lever's warning is a chat menu of its own kind, without a text. */
const ownMenu = (f) => f.player.getDialogueManager().getCurrent() instanceof h.core.OptionDialogue;
const showing = (f) => h.shown(f) || f.player.getInterfaceId() > 0 || ownMenu(f);

/**
 * Puts the player on a tile with their menu still up, so the click itself has to refuse them: `moveTo` counts as a
 * teleport, which closes an unanswered question (question-ends-on-a-move.test.cjs).
 */
const stand = (f, x, y, z) => f.player.setLocation(new h.core.Location(x, y, z));

const STATES = {
  "not beside": (f) => { const [x, y, z] = place(f); stand(f, x + 6, y, z); h.ticks(f, 2); },
  busy: (f) => f.player.getMovementQueue().setBlockMovement(true),
  refused: (f) => f.player.getTimers().registers(h.core.TimerKey.STUN, 200),
};

function traveller(t, trip) {
  h.core.World.getNpcs().releaseHeldSlots();
  h.key = "lost_city";
  // As the world does each cycle; without it the NPC slots run out over this many travellers.
  h.core.World.getNpcs().releaseHeldSlots();
  const f = h.actor(t, { at: trip.at, done: [], items: [...(trip.read ?? []).slice(0, 1), ...(trip.items ?? [])], attributes: trip.attributes ?? {} });
  for (const quest of h.QuestRuntime.getRegisteredQuests()) {
    const stage = trip.stages?.[quest.key] ?? quest.completionValue;
    if (stage != null) quest.setStage(f.player, stage);
  }
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.moveTo(new h.core.Location(...trip.at));
  f.player.getInventory().adds(COINS, CARRIED);
  if (trip.npc) {
    const [id, ...tile] = trip.npc;
    const npcId = typeof id === "string" ? require("../plugins/world/lovakengjminecarts/Common.LovakengjMinecarts").data.stations.find((station) => station.name === id).npcId : id;
    f.npc = h.spawn(f, npcId, tile);
    f.npc.getMovementQueue().setBlockMovement(true);
  }
  for (const id of trip.worn ?? []) f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(id, 1));
  trip.with?.(f);
  h.ticks(f, 2);
  f.messages.length = 0;
  return f;
}

async function open(f, trip) {
  if (trip.npc) {
    const definition = f.npc.getCurrentDefinition?.(f.player) ?? f.npc.getDefinition();
    const option = definition.getActions().indexOf(trip.op);
    assert.ok(option >= 0, `${trip.op} in ${JSON.stringify(definition.getActions())}`);
    await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: option + 1 }]);
  } else if (trip.read) {
    const [itemId, option] = trip.read;
    await f.connection.dispatch([{ type: "inventory_action", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16, option, optionIndex: 1 }]);
  } else {
    const [id, x, y] = trip.obj;
    const loc = typeof id === "string" ? h.core.CacheDefinitions.getLocId(id) : id;
    const options = h.core.ObjectDefinition.forPlayer(loc, f.player).getInteractions();
    const clickType = trip.option ? options.indexOf(trip.option) + 1 : 1;
    assert.ok(options[clickType - 1], `${trip.option} in ${JSON.stringify(options)}`);
    await f.connection.dispatch([{ type: "object_option", id: loc, x, y, clickType }]);
  }
  for (let i = 0; i < 15 && !showing(f); i++) h.tick(f);
}

/** Clicks through the talk or the menu; `before(n)` runs ahead of click n. The clicks it took. */
async function click(f, trip, before = () => {}) {
  await open(f, trip);
  const from = place(f).join();
  const picks = [...trip.picks];
  let clicks = 0;
  for (let idle = 0; clicks < 90 && idle < (trip.pauses ? 12 : 5);) {
    const blocked = f.player.getMovementQueue().isMovementBlocked();
    if (((blocked && !(trip.pauses && picks.length)) || place(f).join() !== from) && !(trip.movesMidTalk && showing(f))) break;
    const line = h.shown(f);
    if (trip.pauses && blocked && !line) { idle++; h.tick(f); continue; }
    if (!line && !showing(f)) { idle++; h.tick(f); continue; }
    idle = 0;
    if (before(clicks) === false) return clicks;
    clicks++;
    if (!line && picks.length) { await f.connection.dispatch([picks.shift()()]); h.tick(f); continue; }
    if (line?.who !== "menu") { if (line) await h.continueLine(f); else h.tick(f); continue; }
    const prompt = h.MultiChatboxPrompt.getPending(f.player);
    if (!prompt) break; // The state change in before() can close the menu immediately.
    const wanted = picks.shift();
    const option = prompt.options.find((text) => typeof wanted === "string" ? text === wanted : wanted?.test(text));
    assert.ok(option, `${wanted} in ${line.text}`);
    await h.choose(f, option);
  }
  return clicks;
}

/** The player's tile; for a `random` landing the one named, where it is any of them. */
function landing(f, trip) {
  const [x, y, z] = place(f);
  if (x >= COPIES) return "a copy of the map";
  const [west, south] = trip.random ?? [0, 0];
  const [dx, dy] = trip.to ? [trip.to[0] - x, trip.to[1] - y] : [0, 0];
  return dx >= 0 && dx <= west && dy >= 0 && dy <= south ? [x + dx, y + dy, z] : [x, y, z];
}

const spent = (f, trip) => [CARRIED - amount(f, COINS), ...(trip.item ? [(trip.items ?? []).filter((id) => id === trip.item[0]).length - amount(f, trip.item[0])] : [])];

for (const [name, trip] of Object.entries(TRIPS)) {
  test(name, async (t) => {
    const plain = traveller(t, trip);
    const from = place(plain);
    const clicks = await click(plain, trip);
    h.ticks(plain, trip.ticks ?? 30);
    if (trip.to) assert.deepEqual(landing(plain, trip), trip.to);
    else assert.notDeepEqual(place(plain), from);
    assert.deepEqual(spent(plain, trip), [trip.cost ?? 0, ...(trip.item ? [trip.item[1]] : [])]);

    for (const [state, set] of Object.entries(STATES)) {
      const f = traveller(t, trip);
      let stood;
      await click(f, trip, (n) => {
        if (stood) return false;
        if (n === clicks - 1) { set(f); if (state === "not beside" && trip.movesMidTalk) { const [x, y, z] = place(f); stand(f, x + 6, y, z); h.ticks(f, 2); } stood = place(f); }
      });
      h.ticks(f, trip.ticks ?? 30);
      assert.deepEqual(place(f), stood, state);
      assert.deepEqual(spent(f, trip), spent(f, trip).map(() => 0), state);
      assert.ok(!showing(f), `${state}: the talk or menu is closed`);
      if (state !== "not beside" || !trip.stages || trip.once) continue;
      // During a quest the trip can be asked for again.
      f.player.moveTo(new h.core.Location(...trip.at));
      h.ticks(f, 2);
      await click(f, { ...trip, picks: trip.again ?? trip.picks });
      h.ticks(f, trip.ticks ?? 30);
      assert.deepEqual([landing(f, trip), spent(f, trip)], [landing(plain, trip), spent(plain, trip)], "asked for again");
    }

    // An NPC who has gone off while the player reads is no matter either.
    if (trip.npc) {
      const alone = traveller(t, trip), [, x, y, z] = trip.npc;
      await click(alone, trip, (n) => {
        if (n === clicks - 1) alone.npc.moveTo(new h.core.Location(x + 8, y, z));
      });
      h.ticks(alone, trip.ticks ?? 30);
      assert.deepEqual([landing(alone, trip), spent(alone, trip)], [landing(plain, trip), spent(plain, trip)], "he has gone off");
    }

    // A freeze is no matter, as for the click that opened it.
    const frozen = traveller(t, trip);
    await click(frozen, trip, (n) => {
      if (n === clicks - 1) frozen.player.getTimers().registers(h.core.TimerKey.FREEZE, 200);
    });
    h.ticks(frozen, trip.ticks ?? 30);
    assert.deepEqual([landing(frozen, trip), spent(frozen, trip)], [landing(plain, trip), spent(plain, trip)], "frozen");
  });
}

// A player who dies on the way stays where they fell: the trip neither lands nor pulls them back later.
const VALUABLES = [1127, 1079, 1163, 1201, 1333];
const RESPAWN_TICKS = 60;

/** Whether all the death left, in a grave or on the ground, is where the player fell, or as near as there is room for a grave. */
function leftWhere(f, [x, y, z]) {
  const grave = f.player.getAttribute("gravestones:grave");
  const floor = h.core.World.getItems().filter((entry) => entry.getOwner() === f.player.getUsername() && !entry.isPendingRemoval())
    .map((entry) => entry.getPosition()).map((tile) => ({ x: tile.getX(), y: tile.getY(), z: tile.getZ() }));
  const left = [...(grave ? [grave] : []), ...floor];
  return left.length > 0 && left.every((tile) => tile.z === z && Math.abs(tile.x - x) <= 2 && Math.abs(tile.y - y) <= 2);
}

/** The trip up to its last click, then each tick with `each(n)` after it, n from 1, while it returns true. */
async function ride(f, trip, each) {
  const plain = h.tick;
  let last = null;
  h.tick = (g) => {
    plain(g);
    if (g === f && last !== null) each(g.tick - last);
  };
  try {
    if (trip.picks) await click(f, trip, (n) => { if (n === f.lastClick) last = f.tick; });
    else {
      const definition = f.npc.getCurrentDefinition?.(f.player) ?? f.npc.getDefinition();
      const option = definition.getActions().indexOf(trip.op);
      assert.ok(option >= 0, `${trip.op} in ${JSON.stringify(definition.getActions())}`);
      last = f.tick;
      await f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: option + 1 }]);
    }
    h.ticks(f, (trip.ticks ?? 30) + RESPAWN_TICKS);
  } finally {
    h.tick = plain;
  }
}

for (const [name, trip] of Object.entries({ ...TRIPS, ...ONE_CLICK })) {
  test(`a death on the way: ${name}`, async (t) => {
    let clicks = null;
    if (trip.picks) clicks = await click(traveller(t, trip), trip) - 1;
    const plain = traveller(t, trip);
    plain.lastClick = clicks;
    let was = place(plain).join(), landed = 0;
    await ride(plain, trip, (n) => {
      if (place(plain).join() !== was) [was, landed] = [place(plain).join(), n];
    });
    assert.ok(landed > 0, "control: the trip is made");
    const failed = [];
    for (const death of trip.deaths ?? Array.from({ length: landed - 1 }, (_, i) => i + 1)) {
      assert.ok(death < landed, "a death before the arrival");
      const f = traveller(t, trip);
      f.lastClick = clicks;
      h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
      f.player.getInventory().resetItems();
      for (const id of [...(trip.read ?? []).slice(0, 1), ...(trip.items ?? []), ...VALUABLES]) f.player.getInventory().adds(id, 1);
      trip.with?.(f);
      f.player.getInventory().adds(COINS, CARRIED);
      let fell = null, respawned = null;
      const moves = [];
      await ride(f, trip, (n) => {
        if (n === death) {
          f.player.setHitpoints(0);
          fell = place(f).join();
        } else if (fell && !respawned && !f.player.isDyingReturn()) respawned = place(f).join();
        else if (fell && place(f).join() !== (respawned ?? fell)) moves.push([n, place(f).join()]);
      });
      const there = leftWhere(f, fell.split(",").map(Number));
      if (!respawned || moves.length || !there) failed.push(`${death}: fell ${fell}, ${moves.length ? "moved " + moves[0].join(" ") : "stayed"}, respawned ${respawned}${there ? "" : ", items elsewhere"}`);
    }
    assert.deepEqual(failed, []);
  });
}

for (const name of ["Dondakan's mine", "Auburnvale, the two boys", "Auburnvale, Antos", "Koftik leads out", "the graveyard with Safalaan", "Braindeath Island", "Port Phasmatys from Braindeath Island"]) {
  test(`a death on the way leaves out what follows the arrival: ${name}`, async (t) => {
    const trip = TRIPS[name];
    const clicks = await click(traveller(t, trip), trip) - 1;
    const f = traveller(t, trip);
    f.lastClick = clicks;
    h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
    const stages = () => h.QuestRuntime.getRegisteredQuests().map((quest) => [quest.key, quest.getStage(f.player)]);
    let before = null, talk = null;
    await ride(f, trip, (n) => {
      if (n === 2) {
        before = stages();
        f.player.setHitpoints(0);
      } else if (n > 2 && h.shown(f) && !f.player.isDyingReturn()) talk ??= h.shown(f);
    });
    assert.deepEqual(stages(), before, "no quest moves on");
    assert.equal(talk, null, "no talk follows them");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "and they can walk");
    assert.equal(f.player.busy(), false, "and act");
  });
}

/** The NPC walks, a tile a tick, to the nearest tile `apart` from the player. */
function walkOff(f, apart = 6) {
  const { Location, RegionManager } = h.core;
  const at = f.player.getLocation(), start = f.npc.getLocation().clone();
  const paths = [[start]], seen = new Set([`${start.getX()},${start.getY()}`]);
  let path = null;
  while (!path && paths.length) {
    const next = paths.shift(), last = next.at(-1);
    if (Math.max(Math.abs(last.getX() - at.getX()), Math.abs(last.getY() - at.getY())) >= apart) { path = next; break; }
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const tile = new Location(last.getX() + dx, last.getY() + dy, last.getZ()), key = `${tile.getX()},${tile.getY()}`;
      if (seen.has(key) || !RegionManager.canMovestart(last, tile, 1, 1, null)) continue;
      seen.add(key);
      paths.push([...next, tile]);
    }
  }
  assert.ok(path, "somewhere to walk to");
  const queue = f.npc.getMovementQueue().setBlockMovement(false);
  for (const tile of path.slice(1)) {
    queue.walkStep(tile.getX() - f.npc.getLocation().getX(), tile.getY() - f.npc.getLocation().getY());
    h.tick(f);
    queue.process();
  }
  assert.ok(f.npc.getLocation().equals(path.at(-1)), "he has walked off");
  queue.setBlockMovement(true);
}

/** How far the player is from where the talk began, and whether the trip still goes. */
const AWAY = [["stays put", [0, 0, 0], true], ["is a tile further", [1, 0, 0], true], ["is somewhere else", [20, 0, 0], false], ["is a floor up", [0, 0, 1], false]];
for (const name of ["Mosol Rei", "Abyss, Mage of Zamorak", "Dwarven Ferryman", "Mountain Guide", "Elkoy"]) {
  for (const [where, [dx, dy, dz], goes] of AWAY) {
    // Mosol Rei's menu closes by itself when the player is moved.
    if (name === "Mosol Rei" && (dx || dz)) continue;
    test(`${name} walks off while his menu is up, the player ${where}`, async (t) => {
      const trip = TRIPS[name], f = traveller(t, trip), picks = [...trip.picks];
      await open(f, trip);
      while (h.shown(f).who !== "menu") await h.continueLine(f);
      walkOff(f);
      const [x, y, z] = place(f), stood = [x + dx, y + dy, z + dz];
      if (dx || dy || dz) stand(f, ...stood);
      for (let line = h.shown(f); line && place(f).join() === stood.join(); line = h.shown(f)) {
        if (line.who !== "menu") { await h.continueLine(f); continue; }
        const wanted = picks.shift();
        await h.choose(f, line.text.split("|").find((text) => typeof wanted === "string" ? text === wanted : wanted.test(text)));
      }
      h.ticks(f, trip.ticks ?? 30);
      assert.deepEqual(spent(f, trip), [goes ? trip.cost ?? 0 : 0]);
      if (!goes) assert.deepEqual([place(f), f.messages.some(({ text }) => text === "I can't reach that!")], [stood, true]);
      else if (trip.to) assert.deepEqual(landing(f, trip), trip.to);
      else assert.notDeepEqual(place(f), stood);
    });
  }
}

test("the same tile in another copy of the map is another place", (t) => {
  const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
  const f = traveller(t, TRIPS["Mosol Rei"]);
  const from = tileOf(f.player), here = f.player.getArea(), copy = new (class extends PrivateArea {})([]);
  const beside = { npc: f.npc, from }, menu = { from };
  assert.deepEqual([maySetOff(f.player, beside), maySetOff(f.player, menu)], [true, true]);
  f.player.setArea(copy);
  assert.deepEqual([maySetOff(f.player, beside), maySetOff(f.player, menu)], [false, false]);
  f.player.setArea(here);
  assert.deepEqual([maySetOff(f.player, beside), maySetOff(f.player, menu)], [true, true]);
});
