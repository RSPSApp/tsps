const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { Misc } = require("../../src/main/typescript/elvarg/util/Misc");
const { ItemIds, NpcIds } = require("../../src/main/typescript/elvarg/util/IdEnums");
const WorldDefinition = require("../../src/main/typescript/elvarg/game/definition/WorldDefinition");
const { CacheDefinitions } = require("../../src/main/typescript/elvarg/game/cache/CacheDefinitions");
const QuestRuntime = require("../quests/QuestRuntime");
const Storage = require("../items/storage/Common.StorageItems");
const InfernalHarpoon = require("./fishing/InfernalHarpoon.Fishing");
const CrystalHarpoon = require("./fishing/CrystalHarpoon.Fishing");
const Guild = require("./fishing/Guild.Fishing");
const AnglerOutfit = require("./fishing/AnglerOutfit.Fishing");
const MinnowPlatform = require("./fishing/MinnowPlatform.Fishing");
const RadasBlessing = require("./fishing/RadasBlessing.Fishing");
const SpiritFlakes = require("./fishing/SpiritFlakes.Fishing");
const KarambwanVessel = require("./fishing/Karambwan.Fishing");
const ClueBottles = require("./fishing/ClueBottles.Fishing");
const Relocation = require("./fishing/Relocation.Fishing");
const { pauseForLevelUp, modalPause, scaledTicks, actionExperience, giveBonusItem, recipeItemFacts, recipeOutput, recipeGranted, giveRecipeBonus } = require("./SkillActions");
const SkillingTimer = require("./SkillingTimer");

// Ticks per resource roll (Wiki: Game tick/Action lengths): rods 5, net, cage and harpoon
// spots 6, karambwan vessels 4. Spots the table leaves out keep the rods' 5.
const FISHING_ACTION_INTERVAL_TICKS = 5;
const NET_CAGE_HARPOON_INTERVAL_TICKS = 6;
const KARAMBWAN_INTERVAL_TICKS = 4;
// rsprox captures (rev 237, recordings 1098, 1102, 1106, 1149): the first roll comes 3 ticks
// after the start line for nets and cages, 4 for harpoons and rods, then every interval.
const NET_CAGE_FIRST_ROLL_TICKS = 3;
const HARPOON_ROD_FIRST_ROLL_TICKS = 4;
// Tools without animateOnRoll restart their animation this often instead.
const FISHING_ANIMATION_INTERVAL_TICKS = 5;
// rsprox 231/00381 t11716-11764 (barehand shark): after the start sequence the ready loop is sent on
// every tick but a roll's; a roll plays only its result, the fish's finish on a catch or this one on a
// miss, and the loop is back the tick after.
const BAREHAND_MISS_SEQ = "brut_player_hand_fishing_end_blank";
let fishingTick = 0;

// Rods cast once (human_fishing_casting), then wait on the spot (human_fish_onspot) on every
// roll; the barbarian rod has its own pair (rsprox captures 75, 1098, 1102, 1149).
const ANIM = Object.freeze({
  HARPOON: 618, CAGE: 619, BIG_NET: 620, NET: 621, ROD: 622, ROD_ON_SPOT: 623, VESSEL: 1193,
  BARBARIAN_ROD: 9349, BARBARIAN_ROD_ON_SPOT: 9350,
});

// rsprox captures 552, 1106, 3276 and 3285: a full inventory stops fishing with this message
// box, a reset animation and this sound, on the tick after the last catch.
const FULL_INVENTORY_STATEMENT = "You can't carry any more fish.";
const FULL_INVENTORY_SOUND = 2277;
/** lavacast: a line cast into lava. */
const LAVA_CAST_SOUND = 2602;

// tracking_fish_caught: one per item a catch lands, by its amount (rsprox captures 227/00075 and
// 1000407: karambwanji +12..+18 a catch; 227/01718 t4253: big net boots and mackerel +1 each; 241/1001563
// and 242/1001799: harpoonfish and its extra +2; 227/01710 t849: a league-relic auto-cooked catch +1).
// Clue bottles and scroll boxes never move it (227/00101, 234/00789). Sent at login like the logs and
// ore ones. Ours: a catch the infernal harpoon cooks away counts too, as that cooked catch did.
const FISH_CAUGHT_VARP = "tracking_fish_caught";
const FISH_CAUGHT_ATTRIBUTE = "fishing:fish-caught";

// Start lines (rsprox captures): nets 7 recordings, harpoons 12, rods 8, lobster pots 6.
const CAST_NET = "You cast out your net...";
const CAST_LINE = "You cast out your line...";
const CAST_AND_ATTEMPT = "You cast out your line...<br>You attempt to catch a fish.";
const START_HARPOON = "You start harpooning fish.";
/** Barehanded fishing's start line: rsprox_transcripts/231/00381.txt (sharks) and 237/01149.txt (tuna). */
const START_BAREHAND = "You start to lure the fish.";

// Missing bait is a message box (rsprox captures 75, 1149, 1710, 1718, 1757, 1858, 3275).
const NO_FISHING_BAIT = "You don't have any fishing bait.";
const NO_FEATHERS = "You don't have any suitable feathers left.";
const NO_BARBARIAN_BAIT = "You don't have any suitable bait left.";
// Ours: no capture or Wiki quote has the refusal at a lantern spot without a lit lantern, or at a boat
// spot from off a boat or from a boat bigger than the raft it needs.
const NO_LIT_LANTERN = "You need a lit lantern to fish here.";
const NOT_ON_BOAT = "You need to be on a boat to fish here.";
const NOT_ON_RAFT = "You need to be on a raft to fish here.";
// The level gate names the option (rsprox captures 1102 for the harpoon, 1718 for bait).
const harpoonLevel = (level) => `You need to be at least level ${level} Fishing to harpoon these fish.`;
const baitLevel = (level) => `You need at least level ${level} Fishing to bait these fish.`;

class Fish {
  /**
   * rolls: Wiki skilling success chart values [low, high] (out of 256, at levels 1 and 99).
   * Most fish have one; a big net's mackerel has two, so one cast can net two.
   * requires/extraXp: other skills barbarian fishing needs and trains.
   * amount: how many of the fish one catch lands (minnows come 10-14 at a time).
   * message: the catch message, when it isn't "You catch <caught>." (given the amount landed).
   * junk: not a fish (a big net's boots), so no pet roll and no "fishing:success".
   * catchAnimation: this fish's own finishing animation, in place of the tool's (barehanded fishing).
   * big: [item id, 1 in n, name]: the trophy fish that lands in place of this one (Wiki: Big bass).
   */
  constructor({ id, level, rolls, xp, caught, petBase = null, requires = [], extraXp = [], amount = null, message = null, junk = false,
    catchAnimation = null, big = null }) {
    this.id = id;
    this.level = level;
    this.rolls = rolls;
    this.experience = xp;
    /** What "You catch ..." names, matching OSRS since the 2024 raw-fish message update. */
    this.caught = caught;
    /** Heron base chance (Wiki); null where the Wiki gives no rate, so no pet roll. */
    this.petBase = petBase;
    this.requires = requires;
    this.extraXp = extraXp;
    this.fixedAmount = amount === null;
    this.amount = amount ?? (() => 1);
    this.message = message ?? (() => `You catch ${caught}.`);
    this.junk = junk;
    this.catchAnimation = catchAnimation;
    this.big = big && Object.assign(Object.create(Fish.prototype), this, {
      id: big[0], chance: big[1], caught: `an enormous ${big[2]}`, message: () => `You catch an enormous ${big[2]}!`, big: null,
    });
  }
}

/**
 * Wiki (Big bass, Big swordfish, Big shark): "a 1/1,000 [1/2,500, 1/5,000] chance to receive a big bass in place of a
 * raw bass", with the raw fish's XP and the line "You catch an enormous bass!". No recording lands one.
 */
function bigOrFish(fish, random = Math.random) {
  return fish.big && random() < 1 / fish.big.chance ? fish.big : fish;
}

class FishingTool {
  /**
   * fish: highest level first. OSRS rolls them in that order (the Wiki charts' "cascade")
   * and the first success is the catch, unless multi: then every roll stands on its own and
   * one cast can land several items, as a big net does.
   * variants: items that count as this tool, best first, each with a level and catch bonus.
   * bait: any one of these is used up per catch. worn: one must be equipped.
   * quest: required once that quest is implemented here.
   * unlock: training permission answered by content through "fishing:unlocked"; unanswered means locked.
   * interval: ticks between attempts, or a function giving them. unboostable: the level must be the real one.
   * spot: a module that moves its own spots and can take over a catch (minnows' flying fish).
   * vessel: a module holding the bait in the tool itself, used up by every attempt (karambwan).
   * stationary: its spots never move, so a session runs until the player stops it.
   * moveTicks: [min, max] ticks between its spots' moves, when not the usual 250-530 (Relocation.Fishing).
   * firstRoll: ticks from the start line to the first roll, when it isn't the interval.
   * animation plays with the start line; loopAnimation (the same unless given) on every roll, or
   * every few ticks without animateOnRoll; catchAnimation, when given, plays on a successful roll.
   * startMessage, missMessage: what a cast and a missed attempt say, when they say anything.
   * followMessage: a second start line, a tick after the first.
   * noToolStatement, noBaitStatement: the message boxes shown without the tool or the bait.
   * noToolMessage: the chat line shown without the tool, where it is one instead of a box.
   * table: a spot that lands one item off a drop table a catch, not its fish charts: { rolls, preRoll,
   * weighted, tertiary } (see rollTable). `fish` then lists every item on it.
   * levelStatement: the message box (given the level) shown below the tool's level.
   * lantern: a lit lantern must be carried or worn too (lantern harpooning).
   * haste: after a catch, the chance that the next roll comes a tick sooner (diabolic worms).
   */
  constructor({
    id, level, animation, loopAnimation = animation, catchAnimation = null, fish, variants, bait = [], worn = [], quest = null, multi = false,
    unlock = null, unlockMessage = "You need to learn this fishing method before you can fish here.",
    requires = [], interval = FISHING_ACTION_INTERVAL_TICKS, firstRoll = null, animateOnRoll = true, unboostable = false, spot = null,
    vessel = null, stationary = false, moveTicks = null, startMessage = "You begin to fish..", startSound = null, followMessage = null, missMessage = null,
    noToolStatement = null, noBaitStatement = null, noToolMessage = null, levelStatement = null, table = null, barehand = false, clueBase = null,
    lantern = false, haste = 0, keepsAttempt = false,
  }) {
    this.id = id;
    this.level = level;
    this.animationId = animation;
    this.loopAnimationId = loopAnimation;
    this.catchAnimationId = catchAnimation;
    this.fish = fish;
    this.variants = variants ?? [{ ids: [id], level: 1, bonus: 100 }];
    this.bait = bait;
    this.worn = worn;
    this.quest = quest;
    this.unlock = unlock;
    this.unlockMessage = unlockMessage;
    this.multi = multi;
    this.requires = requires;
    this.interval = interval;
    this.firstRoll = firstRoll;
    this.clueBase = clueBase;
    this.animateOnRoll = animateOnRoll;
    this.unboostable = unboostable;
    this.spot = spot;
    this.vessel = vessel;
    this.stationary = stationary;
    this.moveTicks = moveTicks;
    this.startMessage = startMessage;
    this.startSound = startSound;
    this.followMessage = followMessage;
    this.missMessage = missMessage;
    this.noToolStatement = noToolStatement;
    this.noToolMessage = noToolMessage;
    this.table = table;
    this.noBaitStatement = noBaitStatement;
    this.levelStatement = levelStatement;
    this.barehand = barehand;
    this.lantern = lantern;
    this.haste = haste;
    /** A click on the spot leaves an attempt under way as it is, until it lands a catch. */
    this.keepsAttempt = keepsAttempt;
  }
}

/** Wiki (Game tick/Action lengths): a pike roll takes 6 ticks one time in 5, else 5. */
function pikeInterval(random = Math.random) {
  return random() < 0.2 ? NET_CAGE_HARPOON_INTERVAL_TICKS : FISHING_ACTION_INTERVAL_TICKS;
}

function rollInterval(tool) {
  return typeof tool.interval === "function" ? tool.interval() : tool.interval;
}

// Wiki: dragon-tier harpoons catch 20% more and a charged crystal harpoon 35% more
// (bonus is a percentage of the chart's low/high). The inactive crystal harpoon works as
// a dragon harpoon, and a barb-tail is a plain harpoon you can wield.
const HARPOONS = Object.freeze([
  // The league's Echo harpoon (Wiki): a crystal harpoon with no requirement and no charges.
  { ids: [ItemIds.ECHO_HARPOON], level: 1, bonus: 135 },
  // Trailblazer Reloaded's Infernal Gathering harpoon (custom item 50005, Wiki): the same.
  { ids: [50005], level: 1, bonus: 135 },
  // Charged crystal harpoons consume one charge per fish (./fishing/CrystalHarpoon.Fishing.js).
  { ids: [ItemIds.CRYSTAL_HARPOON, ItemIds.CRYSTAL_HARPOON_3], level: 71, agility: 50, bonus: 135, crystal: true },
  // Charged infernal harpoons can cook what they catch (./fishing/InfernalHarpoon.Fishing.js).
  {
    ids: [ItemIds.INFERNAL_HARPOON, ItemIds.INFERNAL_HARPOON_OR_, ItemIds.INFERNAL_HARPOON_OR__3],
    level: 75,
    bonus: 120,
    infernal: true,
  },
  {
    ids: [
      ItemIds.INFERNAL_HARPOON_UNCHARGED_, ItemIds.INFERNAL_HARPOON_UNCHARGED__2, ItemIds.INFERNAL_HARPOON_UNCHARGED__4,
    ],
    level: 75,
    bonus: 120,
  },
  { ids: [ItemIds.CRYSTAL_HARPOON_INACTIVE_], level: 71, agility: 50, bonus: 120 },
  { ids: [ItemIds.DRAGON_HARPOON, ItemIds.DRAGON_HARPOON_OR_, ItemIds.DRAGON_HARPOON_OR__3], level: 61, bonus: 120 },
  { ids: [ItemIds.HARPOON, ItemIds.BARB_TAIL_HARPOON], level: 1, bonus: 100 },
]);

// Pearl rods fish exactly as their plain versions.
const rod = (...ids) => [{ ids, level: 1, bonus: 100 }];
const FISHING_RODS = rod(ItemIds.FISHING_ROD, ItemIds.PEARL_FISHING_ROD);
const FLY_FISHING_RODS = rod(ItemIds.FLY_FISHING_ROD, ItemIds.PEARL_FLY_FISHING_ROD);
const OILY_FISHING_RODS = rod(ItemIds.OILY_FISHING_ROD, ItemIds.OILY_PEARL_FISHING_ROD);
const BARBARIAN_RODS = rod(ItemIds.BARBARIAN_ROD, ItemIds.PEARL_BARBARIAN_ROD);

const barbarian = (strengthAndAgility, xp) => ({
  requires: [[Skill.STRENGTH, strengthAndAgility], [Skill.AGILITY, strengthAndAgility]],
  extraXp: [[Skill.STRENGTH, xp], [Skill.AGILITY, xp]],
});

/** An item the park pond lands: level 1, 7.5 XP, "You find <what>." */
const parkFind = (caught) => ({ level: 1, rolls: [], xp: 7.5, caught, message: () => `You find ${caught}.`, junk: true });

// Levels, XP and charts: each fish's Wiki page. Pet bases: Wiki "Heron".
const FISH = Object.freeze({
  SHRIMP: new Fish({ id: ItemIds.RAW_SHRIMPS, level: 1, rolls: [[48, 256]], xp: 10, caught: "some raw shrimps", petBase: 870330 }),
  ANCHOVY: new Fish({ id: ItemIds.RAW_ANCHOVIES, level: 15, rolls: [[24, 128]], xp: 40, caught: "some raw anchovies", petBase: 870330 }),
  SARDINE: new Fish({ id: ItemIds.RAW_SARDINE, level: 5, rolls: [[32, 192]], xp: 20, caught: "a raw sardine", petBase: 1056000 }),
  HERRING: new Fish({ id: ItemIds.RAW_HERRING, level: 10, rolls: [[24, 128]], xp: 30, caught: "a raw herring", petBase: 1056000 }),
  // rsprox captures (8 recordings): the fly rod's catch lines have no full stop.
  TROUT: new Fish({ id: ItemIds.RAW_TROUT, level: 20, rolls: [[32, 192]], xp: 50, caught: "a raw trout", petBase: 923616, message: () => "You catch a raw trout" }),
  PIKE: new Fish({ id: ItemIds.RAW_PIKE, level: 25, rolls: [[16, 96]], xp: 60, caught: "a pike", petBase: 305792 }),
  SALMON: new Fish({ id: ItemIds.RAW_SALMON, level: 30, rolls: [[16, 96]], xp: 70, caught: "a raw salmon", petBase: 923616, message: () => "You catch a raw salmon" }),
  // No OSRS source has the catch line; only RSPS code does (OpenRune-Server builds "You catch a rainbow fish.").
  RAINBOW_FISH: new Fish({ id: ItemIds.RAW_RAINBOW_FISH, level: 38, rolls: [[8, 64]], xp: 80, caught: "a rainbow fish", petBase: 137739 }),
  TUNA: new Fish({ id: ItemIds.RAW_TUNA, level: 35, rolls: [[8, 64]], xp: 80, caught: "a raw tuna", petBase: 257770 }),
  LOBSTER: new Fish({ id: ItemIds.RAW_LOBSTER, level: 40, rolls: [[6, 95]], xp: 90, caught: "a lobster", petBase: 116129 }),
  SWORDFISH: new Fish({ id: ItemIds.RAW_SWORDFISH, level: 50, rolls: [[4, 48]], xp: 100, caught: "a raw swordfish", petBase: 257770,
    big: [ItemIds.BIG_SWORDFISH, 2500, "swordfish"] }),
  SHARK: new Fish({
    id: ItemIds.RAW_SHARK, level: 76, rolls: [[3, 40]], xp: 110, caught: "a shark", petBase: 82243, message: () => "You catch a shark!",
    big: [ItemIds.BIG_SHARK, 5000, "shark"],
  }),
  // Wiki (Barbarian Training#Barehanded fishing): barehand shark gives 11 Strength XP too.
  SHARK_BAREHAND: new Fish({
    id: ItemIds.RAW_SHARK, level: 76, rolls: [[3, 40]], xp: 110, caught: "a shark", petBase: 82243,
    message: () => "You catch a shark!", extraXp: [[Skill.STRENGTH, 11]], big: [ItemIds.BIG_SHARK, 5000, "shark"],
  }),
  // Wiki (Barbarian Training#Barehanded fishing): tuna at 55 Fishing and 35 Strength (80 XP, 8 Strength XP), swordfish
  // at 70 and 50 (100, 10), on the harpoon charts. rsprox_transcripts/237/01149.txt: "You catch a raw tuna." with
  // brut_player_hand_fishing_end_tuna_2 (6711). No capture lands a swordfish: _1 (6707), as the shark's captured _1.
  TUNA_BAREHAND: new Fish({
    id: ItemIds.RAW_TUNA, level: 55, rolls: [[8, 64]], xp: 80, caught: "a raw tuna", petBase: 257770,
    requires: [[Skill.STRENGTH, 35]], extraXp: [[Skill.STRENGTH, 8]], catchAnimation: 6711,
  }),
  SWORDFISH_BAREHAND: new Fish({
    id: ItemIds.RAW_SWORDFISH, level: 70, rolls: [[4, 48]], xp: 100, caught: "a raw swordfish", petBase: 257770,
    requires: [[Skill.STRENGTH, 50]], extraXp: [[Skill.STRENGTH, 10]], catchAnimation: 6707,
    big: [ItemIds.BIG_SWORDFISH, 2500, "swordfish"],
  }),

  // Big net: charts from the Wiki (Fishing spot (big net, harpoon)); lines from rsprox captures
  // 1102 and 1718, whose XP drops give 1 for boots, gloves and seaweed and 10 for oysters and caskets.
  LEATHER_BOOTS: new Fish({ id: ItemIds.LEATHER_BOOTS, level: 16, rolls: [[10, 10]], xp: 1, caught: "some boots", junk: true }),
  SEAWEED: new Fish({ id: ItemIds.SEAWEED, level: 16, rolls: [[10, 10]], xp: 1, caught: "some seaweed", junk: true }),
  LEATHER_GLOVES: new Fish({ id: ItemIds.LEATHER_GLOVES, level: 16, rolls: [[5, 5]], xp: 1, caught: "some gloves", junk: true }),
  OYSTER: new Fish({ id: ItemIds.OYSTER, level: 16, rolls: [[3, 7]], xp: 10, caught: "an oyster shell", junk: true }),
  CASKET: new Fish({ id: ItemIds.CASKET, level: 16, rolls: [[1, 2]], xp: 10, caught: "a casket", junk: true }),
  MACKEREL: new Fish({ id: ItemIds.RAW_MACKEREL, level: 16, rolls: [[5, 65], [10, 10]], xp: 20, caught: "a raw mackerel", petBase: 1147827 }),
  COD: new Fish({ id: ItemIds.RAW_COD, level: 23, rolls: [[4, 55]], xp: 45, caught: "a raw cod", petBase: 1147827 }),
  BASS: new Fish({ id: ItemIds.RAW_BASS, level: 46, rolls: [[3, 40]], xp: 100, caught: "a raw bass", petBase: 1147827,
    big: [ItemIds.BIG_BASS, 1000, "bass"] }),
  MONKFISH: new Fish({ id: ItemIds.RAW_MONKFISH, level: 62, rolls: [[48, 90]], xp: 120, caught: "a raw monkfish", petBase: 138583 }),

  FROG_SPAWN: new Fish({ id: ItemIds.FROG_SPAWN, level: 33, rolls: [[16, 96]], xp: 75, caught: "some frog spawn" }),
  CAVE_EEL: new Fish({ id: ItemIds.RAW_CAVE_EEL, level: 38, rolls: [[10, 80]], xp: 80, caught: "a raw cave eel", petBase: 257770 }),
  // Slimy eels give 80 XP in the caves and 65 in Mort Myre (Wiki: Raw slimy eel).
  SLIMY_EEL: new Fish({ id: ItemIds.RAW_SLIMY_EEL, level: 28, rolls: [[10, 80]], xp: 80, caught: "a raw slimy eel" }),
  SWAMP_SLIMY_EEL: new Fish({ id: ItemIds.RAW_SLIMY_EEL, level: 28, rolls: [[10, 80]], xp: 65, caught: "a raw slimy eel" }),
  LAVA_EEL: new Fish({ id: ItemIds.RAW_LAVA_EEL, level: 53, rolls: [[16, 96]], xp: 60, caught: "a lava eel" }),
  INFERNAL_EEL: new Fish({ id: ItemIds.INFERNAL_EEL, level: 80, rolls: [[30, 93]], xp: 95, caught: "an infernal eel", petBase: 165000,
    message: () => "You catch an infernal eel. It hardens as you handle it with your ice gloves.",
  }),
  SACRED_EEL: new Fish({ id: ItemIds.SACRED_EEL, level: 87, rolls: [[0, 60]], xp: 105, caught: "a sacred eel", petBase: 99000 }),
  ANGLERFISH: new Fish({ id: ItemIds.RAW_ANGLERFISH, level: 82, rolls: [[3, 36]], xp: 120, caught: "a raw anglerfish", petBase: 78649 }),
  // Wiki (Raw anglerfish, rev 15411021): diabolic worms roll 13-100 and give 79.2 XP a catch.
  ANGLERFISH_DIABOLIC: new Fish({ id: ItemIds.RAW_ANGLERFISH, level: 82, rolls: [[13, 100]], xp: 79.2, caught: "a raw anglerfish", petBase: 78649 }),
  // Lantern harpooning (Wiki: Lantern harpooning, rev 15382089): swordtip squid from 52 (55 XP), jumbo squid from 69
  // (75 XP). The Wiki has no chart (Fishing spot (lantern), rev 15242555, is in "Needs skilling success chart"), so
  // ours are fitted to what it observed: about 31% of catches jumbo at 69, 380 in 1,000 at 91, and about 400 squid an
  // hour at 86 with a crystal harpoon. These give 33% at 69, 38% at 91, and at 86 with a crystal harpoon 441 squid from
  // an hour's 1,000 rolls, about 400 with a tenth of the hour spent banking. No Heron rate is known for squid: no pet roll.
  JUMBO_SQUID: new Fish({ id: ItemIds.RAW_JUMBO_SQUID, level: 69, rolls: [[4, 36]], xp: 75, caught: "a raw jumbo squid" }),
  SWORDTIP_SQUID: new Fish({ id: ItemIds.RAW_SWORDTIP_SQUID, level: 52, rolls: [[48, 64]], xp: 55, caught: "a raw swordtip squid" }),
  // Wiki (Raw dark crab), Mod Ash: "The standard roll is 3-40", but with the elite Wilderness Diary "you roll 13-55",
  // and "If that fails, you still do the standard roll" (16% to 34% at 99).
  DARK_CRAB: Object.assign(new Fish({ id: ItemIds.RAW_DARK_CRAB, level: 85, rolls: [[3, 40]], xp: 130, caught: "a raw dark crab", petBase: 149434 }),
    { diaryRolls: { diary: "wilderness", tier: "elite", rolls: [[13, 55], [3, 40]] } }),
  // Wiki (Raw karambwanji): floor(level / 5) + 1 a catch, 5 XP and one pet roll per catch.
  KARAMBWANJI: new Fish({
    id: ItemIds.RAW_KARAMBWANJI, level: 5, rolls: [[100, 250]], xp: 5, caught: "some Karambwanji", petBase: 443697,
    amount: (player) => Math.floor(getFishingLevel(player) / 5) + 1,
    message: (amount) => `You catch ${amount} Karambwanji.`,
  }),
  KARAMBWAN: new Fish({
    id: ItemIds.RAW_KARAMBWAN, level: 65, rolls: [[5, 160]], xp: 50, caught: "a Karambwan", petBase: 170874,
    message: () => "You catch a Karambwan!",
  }),

  MINNOW: new Fish({
    id: ItemIds.MINNOW, level: 82, rolls: [MinnowPlatform.CATCH_CHART], xp: 26.1, caught: "some minnows", petBase: 977778,
    amount: MinnowPlatform.minnowsPerCatch,
  }),

  // Civitas illa Fortis's park pond (Wiki: Fishing spot (Civitas illa Fortis)): 7.5 XP a catch,
  // whatever it lands, and nothing is a fish. Lines: rsprox capture 237/01098 for the glass, the
  // casket, the net and the keys; the rest follow them (the Wiki gives none).
  PARK_BROKEN_GLASS: new Fish({ id: ItemIds.BROKEN_GLASS_2, ...parkFind("some broken glass") }),
  PARK_OLD_BOOT: new Fish({ id: ItemIds.OLD_BOOT, ...parkFind("an old boot") }),
  PARK_BIG_FISHING_NET: new Fish({ id: ItemIds.BIG_FISHING_NET, ...parkFind("a big fishing net") }),
  PARK_CASKET: new Fish({ id: ItemIds.CASKET, ...parkFind("a casket") }),
  PARK_HOUSE_KEYS: new Fish({ id: ItemIds.HOUSE_KEYS, ...parkFind("some house keys") }),
  PARK_JADE: new Fish({ id: ItemIds.JADE, ...parkFind("a jade") }),
  PARK_RED_TOPAZ: new Fish({ id: ItemIds.RED_TOPAZ, ...parkFind("a red topaz") }),
  // The moon key's loop half: a tertiary, on top of the catch and its experience.
  // Its line is the Wiki's (Transcript:Loop half of key (moon key)). keychests/LoopHalf finds the rest of Varlamore's.
  PARK_LOOP_HALF: new Fish({ id: ItemIds.LOOP_HALF_OF_KEY_4, ...parkFind("a key half"), message: () => "You find a key half!", xp: 0 }),

  // The Stranglewood's dock (Wiki: Fishing spot (The Stranglewood)): 7.5 XP a catch, whatever it lands.
  // "You find <what>." is the park pond's wording, ours here (no capture of the Stranglewood).
  STRANGLE_NEWSPAPER: new Fish({ id: ItemIds.NEWSPAPER, ...parkFind("a newspaper") }),
  STRANGLE_PIKE: new Fish({ id: ItemIds.RAW_PIKE, ...parkFind("a raw pike"), junk: false, message: () => "You catch a pike." }),
  STRANGLE_LOBSTER_POT: new Fish({ id: ItemIds.LOBSTER_POT, ...parkFind("a lobster pot") }),
  STRANGLE_OLD_BOOT: new Fish({ id: ItemIds.OLD_BOOT, ...parkFind("an old boot") }),
  STRANGLE_CASKET: new Fish({ id: ItemIds.CASKET, ...parkFind("a casket") }),
  STRANGLE_ACORN: new Fish({ id: ItemIds.ACORN, ...parkFind("an acorn"), message: () => "You find an acorn. How noteworthy." }),
  STRANGLE_RED_TOPAZ: new Fish({ id: ItemIds.RED_TOPAZ, ...parkFind("a red topaz") }),
  STRANGLE_CHROMIUM_INGOT: new Fish({ id: ItemIds.CHROMIUM_INGOT, ...parkFind("a chromium ingot") }),

  LEAPING_TROUT: new Fish({ id: ItemIds.LEAPING_TROUT, level: 48, rolls: [[32, 192]], xp: 50, caught: "a leaping trout", petBase: 1280862, ...barbarian(15, 5) }),
  LEAPING_SALMON: new Fish({ id: ItemIds.LEAPING_SALMON, level: 58, rolls: [[16, 96]], xp: 70, caught: "a leaping salmon", petBase: 1280862, ...barbarian(30, 6) }),
  LEAPING_STURGEON: new Fish({ id: ItemIds.LEAPING_STURGEON, level: 70, rolls: [[8, 64]], xp: 80, caught: "a leaping sturgeon", petBase: 1280862, ...barbarian(45, 7) }),
});

// Tools of one kind share their start line, first-roll delay and refusals, so the spots without
// captures (dark crabs, monkfish, eels, anglerfish) follow the ones recorded.
const NET = { firstRoll: NET_CAGE_FIRST_ROLL_TICKS, startMessage: CAST_NET };
const CAGE = { firstRoll: NET_CAGE_FIRST_ROLL_TICKS };
const HARPOON = { firstRoll: HARPOON_ROD_FIRST_ROLL_TICKS, startMessage: START_HARPOON, levelStatement: harpoonLevel };
const ROD = { animation: ANIM.ROD, loopAnimation: ANIM.ROD_ON_SPOT, firstRoll: HARPOON_ROD_FIRST_ROLL_TICKS };
const BAIT_ROD = { ...ROD, startMessage: CAST_LINE, noBaitStatement: NO_FISHING_BAIT, levelStatement: baitLevel };

// Wiki (Fishing spots): "the sacred eel and infernal eel spots move between 100 ticks (1 minute) and
// 300 ticks (3 minutes), and anglerfish spots move between 8 ticks (5 seconds) and 830 ticks".
const EEL_MOVE_TICKS = Object.freeze([100, 300]);
const ANGLERFISH_MOVE_TICKS = Object.freeze([8, 830]);

// Wiki (Lantern harpooning, rev 15382089): any lit lantern, carried or worn: candle (white or black), oil, bug,
// bullseye, sapphire, emerald or abyssal. An abyssal lantern gives light only with logs in it (Darkness.plugin.js).
const LIT_LANTERNS = new Set([
  ItemIds.CANDLE_LANTERN_3, // lit white candle lantern
  ItemIds.CANDLE_LANTERN_6, // lit black candle lantern
  ItemIds.OIL_LANTERN_3, // lit oil lantern
  ItemIds.LIT_BUG_LANTERN,
  ItemIds.BULLSEYE_LANTERN_3, // lit bullseye lantern
  ItemIds.SAPPHIRE_LANTERN_3, // lit sapphire lantern
  ItemIds.EMERALD_LANTERN_2, // lit emerald lantern
  ItemIds.ABYSSAL_LANTERN_NORMAL_LOGS_,
  ItemIds.ABYSSAL_LANTERN_BLUE_LOGS_,
  ItemIds.ABYSSAL_LANTERN_RED_LOGS_,
  ItemIds.ABYSSAL_LANTERN_WHITE_LOGS_,
  ItemIds.ABYSSAL_LANTERN_PURPLE_LOGS_,
  ItemIds.ABYSSAL_LANTERN_GREEN_LOGS_,
  ItemIds.ABYSSAL_LANTERN_OAK_LOGS_,
  ItemIds.ABYSSAL_LANTERN_WILLOW_LOGS_,
  ItemIds.ABYSSAL_LANTERN_MAPLE_LOGS_,
  ItemIds.ABYSSAL_LANTERN_YEW_LOGS_,
  ItemIds.ABYSSAL_LANTERN_BLISTERWOOD_LOGS_,
  ItemIds.ABYSSAL_LANTERN_MAGIC_LOGS_,
  ItemIds.ABYSSAL_LANTERN_REDWOOD_LOGS_,
]);

const TOOLS = Object.freeze({
  NET: new FishingTool({
    id: ItemIds.SMALL_FISHING_NET, level: 1, animation: ANIM.NET, fish: [FISH.ANCHOVY, FISH.SHRIMP],
    interval: NET_CAGE_HARPOON_INTERVAL_TICKS, ...NET,
  }),
  // Sea bait says its two lines a tick apart, casting again with the second (rsprox captures 75, 1098, 1710).
  FISHING_ROD: new FishingTool({
    id: ItemIds.FISHING_ROD, level: 5, fish: [FISH.HERRING, FISH.SARDINE],
    variants: FISHING_RODS, bait: [ItemIds.FISHING_BAIT], ...BAIT_ROD, followMessage: "You attempt to catch a fish.",
  }),
  PIKE_ROD: new FishingTool({
    id: ItemIds.FISHING_ROD, level: 25, fish: [FISH.PIKE],
    variants: FISHING_RODS, bait: [ItemIds.FISHING_BAIT], interval: () => pikeInterval(), ...BAIT_ROD,
    startMessage: CAST_AND_ATTEMPT,
  }),
  FLY_FISHING_ROD: new FishingTool({
    id: ItemIds.FLY_FISHING_ROD, level: 20, fish: [FISH.SALMON, FISH.TROUT],
    variants: FLY_FISHING_RODS, bait: [ItemIds.FEATHER], ...ROD, startMessage: CAST_AND_ATTEMPT, noBaitStatement: NO_FEATHERS,
  }),
  // Wiki (Fishing): stripy feathers "work the same as normal feathers, but players will only be able to fish
  // rainbow fish". The spot's Lure becomes this rod when luresRainbowFish says so.
  RAINBOW_FLY_ROD: new FishingTool({
    id: ItemIds.FLY_FISHING_ROD, level: 38, fish: [FISH.RAINBOW_FISH],
    variants: FLY_FISHING_RODS, bait: [ItemIds.STRIPY_FEATHER], ...ROD, startMessage: CAST_AND_ATTEMPT, noBaitStatement: NO_FEATHERS,
  }),
  HARPOON: new FishingTool({
    id: ItemIds.HARPOON, level: 35, animation: ANIM.HARPOON, fish: [FISH.SWORDFISH, FISH.TUNA], variants: HARPOONS,
    interval: NET_CAGE_HARPOON_INTERVAL_TICKS, ...HARPOON,
  }),
  // Wiki (Lantern harpooning): any harpoon (barehanded fishing does not work) and a lit lantern, a six-tick action.
  // No recording fishes here, so the start line and first roll are the other harpoons'.
  LANTERN_HARPOON: new FishingTool({
    id: ItemIds.HARPOON, level: 52, animation: ANIM.HARPOON, fish: [FISH.JUMBO_SQUID, FISH.SWORDTIP_SQUID], variants: HARPOONS,
    interval: NET_CAGE_HARPOON_INTERVAL_TICKS, ...HARPOON, lantern: true,
  }),
  SHARK_HARPOON: new FishingTool({
    id: ItemIds.HARPOON, level: 76, animation: ANIM.HARPOON, fish: [FISH.SHARK], variants: HARPOONS,
    interval: NET_CAGE_HARPOON_INTERVAL_TICKS, ...HARPOON,
  }),
  // Wiki (Barbarian Training#Barehanded fishing): barehand shark needs 96 Fishing and 76
  // Strength, 110 Fishing XP and 11 Strength XP. Cache revision 241 sequences 6703 (start),
  // 6704 (ready loop) and 6706 (shark finish; 6705 is frame-identical); the empty ids variant
  // means "no tool, bare hands". Wiki: barehand speed and catch rate equal a harpoon's.
  BAREHAND_SHARK: new FishingTool({
    id: ItemIds.HARPOON, level: 96, animation: 6703, loopAnimation: 6704, catchAnimation: 6706, fish: [FISH.SHARK_BAREHAND],
    variants: [{ ids: [], level: 96, bonus: 100, barehand: true }], requires: [[Skill.STRENGTH, 76]],
    interval: NET_CAGE_HARPOON_INTERVAL_TICKS, firstRoll: HARPOON_ROD_FIRST_ROLL_TICKS, barehand: true,
    startMessage: START_BAREHAND, levelStatement: (level) => `You need to be at least level ${level} Fishing to catch sharks with your bare hands.`,
  }),
  // The tuna and swordfish spots' Harpoon without a harpoon (Wiki: Barbarian Training#Barehanded fishing).
  BAREHAND_HARPOON: new FishingTool({
    id: ItemIds.HARPOON, level: 55, animation: 6703, loopAnimation: 6704, fish: [FISH.SWORDFISH_BAREHAND, FISH.TUNA_BAREHAND],
    variants: [{ ids: [], level: 55, bonus: 100, barehand: true }], requires: [[Skill.STRENGTH, 35]],
    interval: NET_CAGE_HARPOON_INTERVAL_TICKS, firstRoll: HARPOON_ROD_FIRST_ROLL_TICKS, barehand: true,
    startMessage: START_BAREHAND, levelStatement: (level) => `You need to be at least level ${level} Fishing to catch tuna with your bare hands.`,
  }),
  LOBSTER_POT: new FishingTool({
    id: ItemIds.LOBSTER_POT, level: 40, animation: ANIM.CAGE, fish: [FISH.LOBSTER], interval: NET_CAGE_HARPOON_INTERVAL_TICKS,
    ...CAGE, startMessage: "You attempt to catch a lobster.",
  }),

  // Every roll stands on its own, in Mod Ash's order (Wiki: Fishing spot (big net, harpoon)), with
  // the junk first as the capture's lines are.
  BIG_NET: new FishingTool({
    id: ItemIds.BIG_FISHING_NET, level: 16, animation: ANIM.BIG_NET,
    fish: [FISH.LEATHER_BOOTS, FISH.SEAWEED, FISH.LEATHER_GLOVES, FISH.OYSTER, FISH.CASKET, FISH.MACKEREL, FISH.COD, FISH.BASS],
    multi: true, interval: NET_CAGE_HARPOON_INTERVAL_TICKS, ...NET,
  }),
  MONKFISH_NET: new FishingTool({
    id: ItemIds.SMALL_FISHING_NET, level: 62, animation: ANIM.NET, fish: [FISH.MONKFISH], quest: "Swan Song", ...NET,
  }),
  FROG_SPAWN_NET: new FishingTool({ id: ItemIds.SMALL_FISHING_NET, level: 33, animation: ANIM.NET, fish: [FISH.FROG_SPAWN], ...NET }),
  CAVE_EEL_ROD: new FishingTool({
    id: ItemIds.FISHING_ROD, level: 28, fish: [FISH.CAVE_EEL, FISH.SLIMY_EEL],
    variants: FISHING_RODS, bait: [ItemIds.FISHING_BAIT], ...BAIT_ROD,
  }),
  SWAMP_EEL_ROD: new FishingTool({
    id: ItemIds.FISHING_ROD, level: 28, fish: [FISH.SWAMP_SLIMY_EEL],
    variants: FISHING_RODS, bait: [ItemIds.FISHING_BAIT], ...BAIT_ROD,
  }),
  LAVA_EEL_ROD: new FishingTool({
    // rsprox.com 41b45f22d0cc4629a80c3d544dcaea0c ticks 961-967: lavacast (2602) with the first line, the second a tick
    // later, and the cast animation again while waiting. Clicks on the spot before the catch (962, 963) change nothing;
    // one after it (965) casts again.
    id: ItemIds.OILY_FISHING_ROD, level: 53, fish: [FISH.LAVA_EEL],
    variants: OILY_FISHING_RODS, bait: [ItemIds.FISHING_BAIT], ...BAIT_ROD, loopAnimation: ANIM.ROD,
    followMessage: "You attempt to catch an eel.", startSound: LAVA_CAST_SOUND, keepsAttempt: true,
  }),
  // rsprox capture 543 only shows the cast animation here, repeated.
  INFERNAL_EEL_ROD: new FishingTool({
    id: ItemIds.OILY_FISHING_ROD, level: 80, fish: [FISH.INFERNAL_EEL],
    variants: OILY_FISHING_RODS, bait: [ItemIds.FISHING_BAIT], worn: [ItemIds.ICE_GLOVES, ItemIds.SMITHS_GLOVES_I_],
    ...BAIT_ROD, loopAnimation: ANIM.ROD, moveTicks: EEL_MOVE_TICKS,
  }),
  SACRED_EEL_ROD: new FishingTool({
    id: ItemIds.FISHING_ROD, level: 87, fish: [FISH.SACRED_EEL],
    variants: FISHING_RODS, bait: [ItemIds.FISHING_BAIT], ...BAIT_ROD, moveTicks: EEL_MOVE_TICKS,
  }),
  ANGLERFISH_ROD: new FishingTool({
    id: ItemIds.FISHING_ROD, level: 82, fish: [FISH.ANGLERFISH],
    variants: FISHING_RODS, bait: [ItemIds.SANDWORMS], ...BAIT_ROD, noBaitStatement: null, moveTicks: ANGLERFISH_MOVE_TICKS,
  }),
  // An anglerfish spot's Bait with diabolic worms (getSpotTool). Wiki (Diabolic worms, rev 15324649): "upon its
  // consumption, the player's next 'catch' roll has a 50% chance to occur a tick faster".
  ANGLERFISH_DIABOLIC_ROD: new FishingTool({
    id: ItemIds.FISHING_ROD, level: 82, fish: [FISH.ANGLERFISH_DIABOLIC],
    variants: FISHING_RODS, bait: [ItemIds.DIABOLIC_WORMS], ...BAIT_ROD, noBaitStatement: null, moveTicks: ANGLERFISH_MOVE_TICKS,
    haste: 0.5,
  }),
  DARK_CRAB_POT: new FishingTool({
    id: ItemIds.LOBSTER_POT, level: 85, animation: ANIM.CAGE, fish: [FISH.DARK_CRAB], bait: [ItemIds.DARK_FISHING_BAIT], ...CAGE,
  }),
  // Wiki (Minnow): 82 Fishing that boosts can't reach, though boosts still speed up the catch.
  MINNOW_NET: new FishingTool({
    id: ItemIds.SMALL_FISHING_NET, level: 82, animation: ANIM.NET, fish: [FISH.MINNOW], unboostable: true,
    // Its 2-tick rolls are too often to restart the net animation on each.
    interval: MinnowPlatform.ATTEMPT_INTERVAL_TICKS, spot: MinnowPlatform, startMessage: CAST_NET, animateOnRoll: false,
  }),
  BARBARIAN_ROD: new FishingTool({
    id: ItemIds.BARBARIAN_ROD, level: 48, ...ROD, animation: ANIM.BARBARIAN_ROD, loopAnimation: ANIM.BARBARIAN_ROD_ON_SPOT,
    fish: [FISH.LEAPING_STURGEON, FISH.LEAPING_SALMON, FISH.LEAPING_TROUT], variants: BARBARIAN_RODS,
    // Wiki: Barbarian rod. Any of these baits the rod.
    bait: [ItemIds.FISHING_BAIT, ItemIds.FEATHER, ItemIds.FISH_OFFCUTS, ItemIds.ROE, ItemIds.CAVIAR],
    unlock: "barbarian_rod", requires: FISH.LEAPING_TROUT.requires,
    unlockMessage: "You need to speak to Otto Godblessed about fishing with a barbarian rod first.",
    startMessage: CAST_AND_ATTEMPT, noBaitStatement: NO_BARBARIAN_BAIT,
  }),
  // Holy Lake: karambwanji first, else shrimps (Wiki: Fishing spot (karambwanji); captures 75 and
  // 1102 for the messages).
  KARAMBWANJI_NET: new FishingTool({
    id: ItemIds.SMALL_FISHING_NET, level: 5, animation: ANIM.NET, fish: [FISH.KARAMBWANJI, FISH.SHRIMP],
    interval: NET_CAGE_HARPOON_INTERVAL_TICKS, ...NET,
  }),
  // Civitas illa Fortis's park pond (Wiki: Fishing spot (Civitas illa Fortis)): level 1, never moves,
  // one item off its table a catch. rsprox capture 237/01098 (7 casts): human_largenet every tick
  // and the catches 4 to 10 ticks apart, so a roll a tick; the wrong net is a chat line. The Wiki
  // gives no catch rate: 21/256 a tick is the recording's (6 catches in about 66 ticks).
  PARK_NET: new FishingTool({
    id: ItemIds.BIG_FISHING_NET, level: 1, animation: ANIM.BIG_NET, stationary: true, interval: 1, firstRoll: 1,
    fish: [FISH.PARK_BROKEN_GLASS, FISH.PARK_OLD_BOOT, FISH.PARK_BIG_FISHING_NET, FISH.PARK_CASKET, FISH.PARK_HOUSE_KEYS,
      FISH.PARK_JADE, FISH.PARK_RED_TOPAZ, FISH.PARK_LOOP_HALF],
    table: {
      rolls: [[20, 20]],
      preRoll: [[FISH.PARK_JADE, 1 / 100], [FISH.PARK_RED_TOPAZ, 1 / 505]],
      weighted: [[FISH.PARK_BROKEN_GLASS, 3], [FISH.PARK_OLD_BOOT, 2], [FISH.PARK_BIG_FISHING_NET, 2], [FISH.PARK_CASKET, 2], [FISH.PARK_HOUSE_KEYS, 1]],
      tertiary: [[FISH.PARK_LOOP_HALF, 1 / 1014]],
    },
    startMessage: CAST_NET,
    noToolMessage: "This is the wrong size net for fishing here.",
  }),
  // The Stranglewood's dock (Wiki: Fishing spot (The Stranglewood)): a fishing rod and bait at level 1, a
  // spot that never moves, one item off its table a catch. The 21/256 roll every 5 ticks models
  // ~98 catches/hour, approximating Wiki Money making guide/Stranglewood fishing's 100; not captured.
  STRANGLEWOOD_ROD: new FishingTool({
    id: ItemIds.FISHING_ROD, level: 1, variants: FISHING_RODS, bait: [ItemIds.FISHING_BAIT], stationary: true, clueBase: 99000, ...BAIT_ROD,
    fish: [FISH.STRANGLE_NEWSPAPER, FISH.STRANGLE_PIKE, FISH.STRANGLE_LOBSTER_POT, FISH.STRANGLE_OLD_BOOT, FISH.STRANGLE_CASKET,
      FISH.STRANGLE_ACORN, FISH.STRANGLE_RED_TOPAZ, FISH.STRANGLE_CHROMIUM_INGOT, FISH.PARK_LOOP_HALF],
    table: {
      rolls: [[20, 20]],
      preRoll: [[FISH.STRANGLE_ACORN, 1 / 500], [FISH.STRANGLE_RED_TOPAZ, 1 / 5000], [FISH.STRANGLE_CHROMIUM_INGOT, 1 / 500000]],
      weighted: [[FISH.STRANGLE_NEWSPAPER, 3], [FISH.STRANGLE_PIKE, 2], [FISH.STRANGLE_LOBSTER_POT, 2], [FISH.STRANGLE_OLD_BOOT, 2], [FISH.STRANGLE_CASKET, 1]],
      tertiary: [[FISH.PARK_LOOP_HALF, 1 / 660]],
    },
  }),
  // Wiki (Fishing): the spots never move. Captures 75, 83, 96, 792 and 1779 for the messages.
  KARAMBWAN_VESSEL: new FishingTool({
    id: ItemIds.KARAMBWAN_VESSEL, level: 65, animation: ANIM.VESSEL, fish: [FISH.KARAMBWAN],
    // Wiki (Karambwan vessel): "players must first learn from Lubufu". The refusal is ours: neither the Wiki nor a
    // recording has one. At his own spot he answers himself (Lubufu.TaiBwoWannaiTrio.js).
    unlock: "karambwan_vessel", unlockMessage: "You need to learn from Lubufu how to fish for Karambwan first.",
    variants: [{ ids: [ItemIds.KARAMBWAN_VESSEL_3, ItemIds.KARAMBWAN_VESSEL], level: 1, bonus: 100 }],
    interval: KARAMBWAN_INTERVAL_TICKS, vessel: KarambwanVessel, stationary: true,
    startMessage: "You lower the Karambwan vessel.",
    missMessage: "A Karambwan deftly snatches the Karambwanji from your vessel!",
    noToolStatement: "You need a Karambwan vessel to fish here.",
  }),
});

// A spot fishes by its full option list in the cache, so every id with the same options
// (e.g. all ~30 "Cage/Harpoon" spots) behaves alike. "Bait" means sea fish on a
// "Small Net/Bait" spot but pike on a river "Lure/Bait" spot.
const SPOT_TOOLS_BY_OPTIONS = new Map([
  ["Small Net/Bait", { "Small Net": TOOLS.NET, Bait: TOOLS.FISHING_ROD }],
  // Lumbridge Swamp's and the Isle of Souls' small net/bait spots label the net "Net" (Wiki:
  // Fishing spot (small net, bait), options "Small net/Net, Bait"). The cave "Net/Bait" spots
  // (frog spawn and eels) go by id below.
  ["Net/Bait", { Net: TOOLS.NET, Bait: TOOLS.FISHING_ROD }],
  ["Lure/Bait", { Lure: TOOLS.FLY_FISHING_ROD, Bait: TOOLS.PIKE_ROD }],
  ["Cage/Harpoon", { Cage: TOOLS.LOBSTER_POT, Harpoon: TOOLS.HARPOON }],
  ["Big Net/Harpoon", { "Big Net": TOOLS.BIG_NET, Harpoon: TOOLS.SHARK_HARPOON }],
  // Older spots label the big net "Net" (Wiki: Fishing spot (big net, harpoon)).
  ["Net/Harpoon", { Net: TOOLS.BIG_NET, Harpoon: TOOLS.SHARK_HARPOON }],
  ["Use-rod", { "Use-rod": TOOLS.BARBARIAN_ROD }],
  // Only the Wilderness dark crab spots offer a lone "Cage" (Wiki: Fishing spot (dark crab)).
  ["Cage", { Cage: TOOLS.DARK_CRAB_POT }],
]);

const FROG_SPAWN_AND_EELS = { "Small Net": TOOLS.FROG_SPAWN_NET, Net: TOOLS.FROG_SPAWN_NET, Bait: TOOLS.CAVE_EEL_ROD };
const CAMDOZAAL_FISHING_SPOTS = [10686, 10687, 10688]; // cache camdozaal_fishingspot_1/2/3, Wiki Fishing spot (Camdozaal)
const CAMDOZAAL_TOOLS = require("./fishing/Camdozaal.Fishing")(Fish, FishingTool, ItemIds);

// Option lists that mean different fish at different spots, so they go by id. Spot types are
// the Wiki's "Fishing spot (...)" pages, which list each type's ids.
const SPOT_TOOLS_BY_NPC = new Map([
  ...CAMDOZAAL_FISHING_SPOTS.map(id => [id, CAMDOZAAL_TOOLS]),
  // Tutorial Island's shrimp pond only offers "Net".
  [NpcIds.FISHING_SPOT_43, { Net: TOOLS.NET }],
  // Piscatoris: small net for monkfish, harpoon for tuna/swordfish.
  [NpcIds.FISHING_SPOT_55, { Net: TOOLS.MONKFISH_NET, Harpoon: TOOLS.HARPOON }],
  // Frog spawn and eels, underground around Lumbridge and Dorgesh-Kaan.
  [NpcIds.FISHING_SPOT_2, FROG_SPAWN_AND_EELS],
  [NpcIds.FISHING_SPOT_3, FROG_SPAWN_AND_EELS],
  [NpcIds.FISHING_SPOT_4, FROG_SPAWN_AND_EELS],
  [NpcIds.FISHING_SPOT_5, FROG_SPAWN_AND_EELS],
  [NpcIds.FISHING_SPOT_92, FROG_SPAWN_AND_EELS],
  // Mort Myre swamp.
  [NpcIds.FISHING_SPOT_40, { Bait: TOOLS.SWAMP_EEL_ROD }],
  [NpcIds.FISHING_SPOT_41, { Bait: TOOLS.SWAMP_EEL_ROD }],
  [NpcIds.FISHING_SPOT_42, { Bait: TOOLS.SWAMP_EEL_ROD }],
  // Lava eels: Taverley Dungeon, Lava Maze and the rest.
  [NpcIds.FISHING_SPOT_63, { Bait: TOOLS.LAVA_EEL_ROD }],
  [NpcIds.FISHING_SPOT_6, { Bait: TOOLS.LAVA_EEL_ROD }],
  [NpcIds.FISHING_SPOT_130, { Bait: TOOLS.LAVA_EEL_ROD }],
  // Zul-Andra.
  [NpcIds.FISHING_SPOT_68, { Bait: TOOLS.SACRED_EEL_ROD }],
  // Port Piscarilius.
  [NpcIds.ROD_FISHING_SPOT_16, { Bait: TOOLS.ANGLERFISH_ROD }],
  // Mor Ul Rek.
  [NpcIds.ROD_FISHING_SPOT_20, { Bait: TOOLS.INFERNAL_EEL_ROD }],
  // Kylie Minnow's platform at the Fishing Guild.
  [NpcIds.FISHING_SPOT_87, { "Small Net": TOOLS.MINNOW_NET }],
  [NpcIds.FISHING_SPOT_88, { "Small Net": TOOLS.MINNOW_NET }],
  [NpcIds.FISHING_SPOT_89, { "Small Net": TOOLS.MINNOW_NET }],
  [NpcIds.FISHING_SPOT_90, { "Small Net": TOOLS.MINNOW_NET }],
  // Karamja: karambwanji in the Holy Lake, karambwan north of the shipyard and by Lubufu.
  [NpcIds.FISHING_SPOT_58, { Net: TOOLS.KARAMBWANJI_NET }],
  [NpcIds.FISHING_SPOT_60, { Fish: TOOLS.KARAMBWAN_VESSEL }],
  [NpcIds.FISHING_SPOT_61, { Fish: TOOLS.KARAMBWAN_VESSEL }],
  [NpcIds.FISHING_SPOT_62, { Fish: TOOLS.KARAMBWAN_VESSEL }],
  // Civitas illa Fortis's park pond (civitas_park_fishingspot_hmm), its lone "Cast".
  [NpcIds.FISHING_SPOT_101, { Cast: TOOLS.PARK_NET }],
  // The Stranglewood's dock (Desert Treasure II's Fishing spot, "Cast").
  [NpcIds.FISHING_SPOT_96, { Cast: TOOLS.STRANGLEWOOD_ROD }],
  // Lantern harpooning, one id an island (the cache names each by its map square): the Onyx Crest
  // (0_46_35_lanternfish), Wintumber Island (0_32_40), Laguna Aurorae (0_18_42) and Buccaneers' Haven (0_32_57).
  [NpcIds.FISHING_SPOT_116, { Harpoon: TOOLS.LANTERN_HARPOON }],
  [NpcIds.FISHING_SPOT_120, { Harpoon: TOOLS.LANTERN_HARPOON }],
  [NpcIds.FISHING_SPOT_123, { Harpoon: TOOLS.LANTERN_HARPOON }],
  [NpcIds.FISHING_SPOT_127, { Harpoon: TOOLS.LANTERN_HARPOON }],
  // Boat spots whose options mean other fish than ashore (Wiki: Fishing spots, "Boat fishing spots", rev 15396235).
  // The Bay of Sarim's, Rimmington Strait's and Catherby Bay's go by their options, as the shore spots do.
  [NpcIds.FISHING_SPOT_137, { Fish: TOOLS.KARAMBWAN_VESSEL }], // Mudskipper Sound
  [NpcIds.FISHING_SPOT_138, { Bait: TOOLS.ANGLERFISH_ROD }], // Gulf of Kourend
  [NpcIds.FISHING_SPOT_139, { Net: TOOLS.MONKFISH_NET, Harpoon: TOOLS.HARPOON }], // Fremennik Strait, as Piscatoris
]);

// Lookups by option ignore case: the boat spots spell "Small net" and "Big net" (cache 16338, 16339).
const SPOT_TOOLS_BY_OPTION_LIST = new Map([...SPOT_TOOLS_BY_OPTIONS].map(([options, tools]) => [options.toLowerCase(), tools]));

// Boat fishing spots (Wiki: Fishing spots, "Boat fishing spots", rev 15396235): fished from a boat's deck
// only, and they never move. Most need a raft; `anyBoat` lists the tools a skiff or sloop fishes with too.
const BOAT_SPOTS = new Map([
  [NpcIds.FISHING_SPOT_134, { anyBoat: [TOOLS.FISHING_ROD] }], // Bay of Sarim: small net from a raft, bait from any boat
  [NpcIds.FISHING_SPOT_135, { anyBoat: [] }], // Rimmington Strait: big net, harpoon
  [NpcIds.FISHING_SPOT_136, { anyBoat: [] }], // Catherby Bay: cage, harpoon
  [NpcIds.FISHING_SPOT_137, { anyBoat: [] }], // Mudskipper Sound: karambwan
  [NpcIds.FISHING_SPOT_138, { anyBoat: [TOOLS.ANGLERFISH_ROD, TOOLS.ANGLERFISH_DIABOLIC_ROD] }], // Gulf of Kourend
  [NpcIds.FISHING_SPOT_139, { anyBoat: [] }], // Fremennik Strait: small net (monkfish), harpoon
]);

// Clue bottle bases are the documented heron bases for these catches. Other catches with no
// sourced base remain unsupported here; this is not a claim that they cannot yield bottles.
const CLUE_BOTTLE_FISH = new Set([
  FISH.SHRIMP, FISH.ANCHOVY, FISH.SARDINE, FISH.HERRING, FISH.TROUT, FISH.SALMON, FISH.RAINBOW_FISH,
  FISH.PIKE, FISH.TUNA, FISH.LOBSTER, FISH.SWORDFISH, FISH.SHARK, FISH.SHARK_BAREHAND, FISH.TUNA_BAREHAND, FISH.SWORDFISH_BAREHAND,
  FISH.MACKEREL, FISH.COD, FISH.BASS, FISH.MONKFISH, FISH.CAVE_EEL, FISH.INFERNAL_EEL,
  FISH.SACRED_EEL, FISH.ANGLERFISH, FISH.ANGLERFISH_DIABOLIC, FISH.DARK_CRAB, FISH.KARAMBWANJI, FISH.KARAMBWAN,
  FISH.MINNOW, FISH.LEAPING_TROUT, FISH.LEAPING_SALMON, FISH.LEAPING_STURGEON,
]);
const PARK_CLUE_BASE = 152120; // Wiki: Fortis park uses the catfish base.

const FISHING_SPOT_NAMES = ["Fishing spot", "Rod Fishing spot"];
// Options are hooked by their exact text, so the boat spots' lower-case nets are listed too.
const FISHING_SPOT_OPTIONS = ["Small Net", "Small net", "Net", "Big Net", "Big net", "Bait", "Lure", "Cage", "Harpoon", "Use-rod", "Fish", "Cast"];

const TOOL_NAMES = new Map(Object.entries(TOOLS).map(([name, tool]) => [tool, name]));

/** The tools a spot fishes with, by option: [{ clickType, tool: "LOBSTER_POT" }] (bots index spots by tool). */
function spotTools(npcId, definition) {
  const actions = definition?.getActions?.() ?? [];
  const found = [];
  for (let clickType = 1; clickType <= actions.length; clickType++) {
    const tool = getSpotTool(npcId, definition, clickType);
    if (tool) found.push({ clickType, tool: TOOL_NAMES.get(tool) });
  }
  return found;
}

/** The FishingTools of every option a spot NPC offers. */
function npcSpotTools(npc) {
  const definition = npc.getDefinition?.();
  const actions = definition?.getActions?.() ?? [];
  const tools = [];
  for (let clickType = 1; clickType <= actions.length; clickType++) {
    const tool = getSpotTool(npc.getId(), definition, clickType);
    if (tool) tools.push(tool);
  }
  return tools;
}

function getSpotTool(npcId, definition, clickType, player = null) {
  const actions = definition?.getActions?.() ?? [];
  const option = actions[clickType - 1];
  const tools = SPOT_TOOLS_BY_NPC.get(npcId) ??
    SPOT_TOOLS_BY_OPTION_LIST.get(actions.filter(Boolean).join("/").toLowerCase());
  const tool = option && tools ? Object.entries(tools).find(([key]) => key.toLowerCase() === option.toLowerCase())?.[1] : undefined;
  // No harpoon carried or wielded: the harpoon option falls back to Barbarian barehanding, once
  // Otto has taught it (otherwise the harpoon's own "no harpoon" refusal).
  if (tool === TOOLS.SHARK_HARPOON && player && !hasHarpoon(player) && barehandTaught(player)) return TOOLS.BAREHAND_SHARK;
  if (tool === TOOLS.HARPOON && player && !hasHarpoon(player) && barehandTaught(player)) return TOOLS.BAREHAND_HARPOON;
  if (tool === TOOLS.FLY_FISHING_ROD && player && luresRainbowFish(player)) return TOOLS.RAINBOW_FLY_ROD;
  if (tool === TOOLS.ANGLERFISH_ROD && player) return anglerfishRod(tool, player);
  return tool;
}

/**
 * Whether an anglerfish spot's Bait uses diabolic worms: some are carried (inventory or tackle box). With sandworms
 * too, the worms go first. Ours: nothing says which bait live takes when both are carried; the worms are the
 * Wiki's "superior alternative to sandworms", and a player who brings them means to use them.
 */
function baitsDiabolicWorms(player) {
  const usableHere = WorldDefinition.isMembersWorld() || CacheDefinitions.getItem(ItemIds.DIABOLIC_WORMS)?.isMembers !== true;
  return usableHere && (player.getInventory().contains(ItemIds.DIABOLIC_WORMS) || storedAmount(player, ItemIds.DIABOLIC_WORMS) > 0);
}

/**
 * The anglerfish rod for the bait carried now: diabolic worms while any are left, then sandworms. A session re-picks
 * it before every check, so one that uses up its worms goes on with sandworms, and with neither left it stops on the
 * anglerfish rod's usual no-bait line. Ours, as is the worms-first order: no recording or Wiki line says what live
 * does when the worms run out mid-session. Any other tool is returned as it is.
 */
function anglerfishRod(tool, player) {
  if (tool !== TOOLS.ANGLERFISH_ROD && tool !== TOOLS.ANGLERFISH_DIABOLIC_ROD) return tool;
  return baitsDiabolicWorms(player) ? TOOLS.ANGLERFISH_DIABOLIC_ROD : TOOLS.ANGLERFISH_ROD;
}

/** A lit lantern carried or worn, for lantern harpooning. */
function hasLitLantern(player) {
  const has = (id) => player.getInventory().contains(id) || player.getEquipment?.()?.contains(id);
  return [...LIT_LANTERNS].some(has);
}

/**
 * Why the player can't fish this boat spot with this tool, or null if they can: off a boat, or on a skiff or
 * sloop where the tool needs a raft (BOAT_SPOTS). Other spots never refuse here.
 */
function boatRefusal(player, npcId, tool) {
  const spot = BOAT_SPOTS.get(npcId);
  if (!spot) return null;
  const { BoatManager } = pluginApi.core;
  const boat = BoatManager.getBoatAboard(player);
  if (!boat) return NOT_ON_BOAT;
  if (spot.anyBoat.includes(tool)) return null;
  return BoatManager.getSpec(boat)?.type === "raft" ? null : NOT_ON_RAFT;
}

/**
 * Whether the player is still by the spot: within 2 tiles of any of its tiles. Boat spots are 5x5 and fished from a
 * deck, whose own tiles lie elsewhere, so there it is the sea tile under the player that counts, and the reach is the
 * deck click's: MovementQueue.reachedProjectedNpc takes the spot from its size (range 1, plus the size less one) of
 * its south-west tile. Measured from any of the spot's tiles here, so a session the click started never ends at once.
 */
function nearSpot(player, npc) {
  const aboard = BOAT_SPOTS.has(npc.getId());
  const at = aboard ? pluginApi.core.BoatManager.rootLocation(player) : player.getLocation();
  const spot = npc.getLocation();
  if (at.getZ() !== spot.getZ()) return false;
  const size = Math.max(1, npc.getSize?.() ?? 1);
  const reach = aboard ? size : 2;
  const dx = Math.max(0, spot.getX() - at.getX(), at.getX() - (spot.getX() + size - 1));
  const dy = Math.max(0, spot.getY() - at.getY(), at.getY() - (spot.getY() + size - 1));
  return dx <= reach && dy <= reach;
}

/**
 * Whether Lure fishes rainbow fish: stripy feathers are carried (inventory or tackle box). With plain
 * feathers too, the stripy ones come first from 38 Fishing (no OSRS source; only RSPS code, OpenRune-Server,
 * tries rainbow fish first); below that the plain ones fish trout and salmon, as does a plain rod that needs
 * no bait (a league relic's bare hands). Stripy feathers are a members item, unusable on a free world.
 */
function luresRainbowFish(player) {
  const holds = (id) => player.getInventory().contains(id) || storedAmount(player, id) > 0;
  const usableHere = WorldDefinition.isMembersWorld() || CacheDefinitions.getItem(ItemIds.STRIPY_FEATHER)?.isMembers !== true;
  if (!usableHere || !holds(ItemIds.STRIPY_FEATHER)) return false;
  if (getFishingLevel(player) >= TOOLS.RAINBOW_FLY_ROD.level) return true;
  return !holds(ItemIds.FEATHER) && !findTool(player, TOOLS.FLY_FISHING_ROD)?.baitless;
}

/**
 * "fishing:barehand-unlocked" { player, allowed }: Barbarian Training answers whether Otto has
 * set the harpoon section (Wiki: Barbarian Training#Barehanded fishing). No answer locks it: the
 * members-only Barbarian Training isn't loaded on a free world.
 */
function barehandTaught(player) {
  const request = { player, allowed: null };
  pluginApi?.emitCustomEvent("fishing:barehand-unlocked", request);
  return request.allowed === true;
}

function hasHarpoon(player) {
  const has = (id) => player.getInventory().contains(id) || player.getEquipment?.()?.contains(id);
  return HARPOONS.some((variant) => variant.ids.some(has));
}

function getFishingLevel(player) {
  return player.getSkillManager().getCurrentLevel(Skill.FISHING);
}

/**
 * The level catch rolls use. Wiki (Fishing Guild, citing Mod Ash): a visible level above
 * 99 counts as 99, and the guild adds an invisible +7 on top that never unlocks a fish.
 */
function catchLevel(player) {
  return Math.min(99, getFishingLevel(player)) + Guild.invisibleBoost(player);
}

function meetsLevels(player, requires) {
  return requires.every(([skill, level]) => player.getSkillManager().getCurrentLevel(skill) >= level);
}

// A quest gates its fish only once this server implements it, so an unwritten quest
// does not lock its fishing away for good.
function questAllows(player, name) {
  const quest = QuestRuntime.getRegisteredQuests().find((registered) => registered.name === name);
  return !quest || quest.isComplete(player);
}

/** The best variant of the tool the player can use, carried or wielded; null if none. */
function findTool(player, tool) {
  const level = getFishingLevel(player);
  // Free worlds: a members tool (dragon, infernal or crystal harpoon) is no tool there, as Mining and Woodcutting rule.
  const usableHere = (id) => WorldDefinition.isMembersWorld() || CacheDefinitions.getItem(id)?.isMembers !== true;
  const has = (id) => (player.getInventory().contains(id) || player.getEquipment?.()?.contains(id)) && usableHere(id);
  // Wiki (Crystal harpoon): "71 Fishing, 70 Attack, and 50 Agility to wield".
  const agility = player.getSkillManager().getCurrentLevel(Skill.AGILITY);
  const found = tool.variants.find((variant) => variant.level <= level && agility >= (variant.agility ?? 1) &&
    (variant.ids.length === 0 || variant.ids.some(has))) ?? null;
  if (found) return found;
  // Content may stand in for the tool ("fishing:tool") and supply its own start and loop sequences.
  const request = { player, variants: tool.variants, variant: null };
  pluginApi?.emitCustomEvent("fishing:tool", request);
  return request.variant;
}

/** Ticks to the next catch roll: the tool's, as content adjusts it ("fishing:interval", a league relic's faster harpoon). */
function catchInterval(player, tool, limit = Infinity) {
  const request = { player, ticks: rollInterval(tool), tool };
  pluginApi?.emitCustomEvent("fishing:interval", request);
  return scaledTicks(pluginApi, "Fishing", Math.min(limit, request.ticks | 0));
}

/**
 * What a miss turned into a catch lands (a relic's second chance): one of the fish the player can
 * land, each as likely, not the highest; a table's roll on it. The Wiki's chart for Barbarian
 * Gathering (Module:Echo skill success xp chart, echoInterp: standard + echo / count) splits the
 * second chance evenly, so at 77 a harpoon spot still lands slightly more tuna than swordfish.
 */
function rescuedCatch(player, tool, random = Math.random) {
  if (tool.table) return rollTable(tool.table, random);
  const landable = tool.fish.filter((fish) => !fish.junk && getFishingLevel(player) >= fish.level && meetsLevels(player, fish.requires) &&
    (WorldDefinition.isMembersWorld() || CacheDefinitions.getItem(fish.id)?.isMembers !== true));
  return landable.length ? [landable[Math.floor(random() * landable.length)]] : [];
}

/** The best fish the player can land with this tool (the tool lists them highest first); a table's roll on it. */
function bestCatch(player, tool) {
  if (tool.table) return rollTable(tool.table);
  const fish = tool.fish.find((candidate) => !candidate.junk && getFishingLevel(player) >= candidate.level && meetsLevels(player, candidate.requires));
  return fish ? [fish] : [];
}

/** Bait in the inventory first, then in a carried container (the tackle box, "storage:amount"). */
function findBait(player, tool) {
  return tool.bait.find((id) => player.getInventory().contains(id)) ??
    tool.bait.find((id) => storedAmount(player, id) > 0);
}

function storedAmount(player, itemId) {
  const request = { player, itemId, amount: 0 };
  pluginApi?.emitCustomEvent("storage:amount", request);
  return request.amount;
}

function useBait(player, bait, regularCatch) {
  if (regularCatch && (bait === ItemIds.FISHING_BAIT || bait === ItemIds.FEATHER)) {
    const request = { player, itemId: bait, consume: true };
    pluginApi.emitCustomEvent("fishing:bait-consumption", request);
    if (request.consume === false) {
      spam(player, "You save some bait.");
      return;
    }
  }
  if (player.getInventory().contains(bait)) {
    player.getInventory().deleteNumber(bait, 1);
    return;
  }
  pluginApi?.emitCustomEvent("storage:take", { player, itemId: bait, amount: 1, taken: 0 });
}

/** Whether an open container (the fish barrel, "storage:room") would take this fish. */
function storageRoom(player, itemId) {
  // `skill`: the skill gathering it, so content storing one skill's resources answers only for those.
  const request = { player, itemId, skill: pluginApi?.core?.Skill?.FISHING, room: false };
  pluginApi?.emitCustomEvent("storage:room", request);
  return request.room;
}

/**
 * A catch the player keeps, for the collection log: the big fish and Camdozaal's barronite handle. A chromium ingot
 * from the Stranglewood does not fill its slot (Wiki: Chromium ingot).
 */
function logCatch(player, itemId, amount) {
  if (amount > 0 && itemId !== ItemIds.CHROMIUM_INGOT) pluginApi?.emitCustomEvent("collection-log:obtain", { player, itemId, amount });
}

/** An open container takes the catch first ("storage:gather"); the rest goes to the inventory. */
function giveCatch(player, itemId, amount, xp = 0, tool = null, after = undefined) {
  const request = { player, itemId, amount, stored: 0, skill: Skill.FISHING, xp, tool, after };
  pluginApi?.emitCustomEvent("storage:gather", request);
  const stored = Math.max(0, Math.min(amount, request.stored));
  const bonusAmount = request.bonusAmount ?? 0;
  if (amount === stored) {
    logCatch(player, itemId, stored + bonusAmount);
    return { credited: stored, bonusAmount };
  }
  const inventory = player.getInventory();
  const item = new Item(itemId, amount - stored);
  const accepted = inventory.getAddableAmount?.(item) ?? item.getAmount();
  inventory.addItem(item);
  logCatch(player, itemId, stored + accepted + bonusAmount);
  return { credited: stored + accepted, bonusAmount };
}

/** Messages and returns null when the player can't fish with this tool, else the variant. */
function hasToolRequirements(player, tool) {
  const level = tool.unboostable ? player.getSkillManager().getMaxLevel(Skill.FISHING) : getFishingLevel(player);
  if (level < tool.level) {
    if (tool.levelStatement) statement(player, tool.levelStatement(tool.level));
    else player.sendMessage(`You need a Fishing level of at least ${tool.level} to do this.`);
    return null;
  }

  for (const [skill, needed] of tool.requires) {
    if (player.getSkillManager().getCurrentLevel(skill) < needed) {
      player.sendMessage(`You need a ${skill.getName()} level of at least ${needed} to do this.`);
      return null;
    }
  }

  if (tool.quest && !questAllows(player, tool.quest)) {
    player.sendMessage(`You need to complete ${tool.quest} to fish here.`);
    return null;
  }

  if (tool.unlock) {
    const request = { player, unlock: tool.unlock, allowed: null };
    pluginApi?.emitCustomEvent("fishing:unlocked", request);
    if (request.allowed !== true) {
      player.sendMessage(tool.unlockMessage);
      return null;
    }
  }

  const variant = findTool(player, tool);
  if (!variant) {
    if (tool.noToolStatement) statement(player, tool.noToolStatement);
    else player.sendMessage(tool.noToolMessage ?? "You don't have the right tool to fish there.");
    return null;
  }

  if (tool.worn.length > 0 && !tool.worn.some((id) => player.getEquipment().contains(id))) {
    player.sendMessage("You need to wear ice gloves to handle these eels.");
    return null;
  }

  if (tool.lantern && !hasLitLantern(player)) {
    player.sendMessage(NO_LIT_LANTERN);
    return null;
  }

  // A stand-in tool may fish without bait (`baitless`, a league relic's bare hands).
  if ((tool.bait.length > 0 && !variant.baitless && findBait(player, tool) === undefined) || (tool.vessel && !tool.vessel.ready(player))) {
    if (tool.noBaitStatement) statement(player, tool.noBaitStatement);
    else player.sendMessage("You do not have the required bait.");
    return null;
  }

  return variant;
}

function stopFishing(activeSessions, player, resetAnimation = true) {
  if (!activeSessions.has(player)) {
    return;
  }
  activeSessions.delete(player);
  if (resetAnimation) {
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  }
}

/**
 * OSRS skilling success: interpolate low (level 1) to high (level 99), out of 256. A tool
 * bonus scales low and high first, rounded down, as the Wiki's dragon/crystal charts do.
 */
function catchChance(level, fish, bonus = 100, roll = 0) {
  const [baseLow, baseHigh] = fish.rolls[roll];
  const low = Math.floor((baseLow * bonus) / 100);
  const high = Math.floor((baseHigh * bonus) / 100);
  const value = Math.floor((low * (99 - level)) / 98 + (high * (level - 1)) / 98 + 0.5);
  return Math.min(1, (1 + value) / 256);
}

/**
 * What a drop table lands (the Wiki's: its pre-rolls first, each its own chance, else one of the
 * weighted items), and any tertiaries on top.
 */
function rollTable(table, random = Math.random) {
  let caught = table.preRoll.find(([, chance]) => random() < chance)?.[0];
  if (!caught) {
    let pick = random() * table.weighted.reduce((sum, [, weight]) => sum + weight, 0);
    caught = (table.weighted.find(([, weight]) => (pick -= weight) < 0) ?? table.weighted.at(-1))[0];
  }
  return [caught, ...table.tertiary.filter(([, chance]) => random() < chance).map(([fish]) => fish)];
}

/** A fish's charts for this player: a diary's better roll once the diary is done. */
function rollsFor(player, fish) {
  const better = fish.diaryRolls;
  if (!better) return fish;
  const request = { player, diary: better.diary, tier: better.tier, complete: false };
  pluginApi?.emitCustomEvent("diary:is-complete", request);
  return request.complete === true ? { ...fish, rolls: better.rolls } : fish;
}

/** One attempt: what it lands, highest fish first. Empty on a miss. */
function rollCatch(player, tool, random = Math.random, bonus = 100) {
  const level = catchLevel(player);
  if (tool.table) return random() < catchChance(level, tool.table, bonus) ? rollTable(tool.table, random) : [];
  const caught = [];
  for (const fish of tool.fish) {
    if (!WorldDefinition.isMembersWorld() && CacheDefinitions.getItem(fish.id)?.isMembers === true) continue;
    if (getFishingLevel(player) < fish.level || !meetsLevels(player, fish.requires)) {
      continue;
    }
    const charted = rollsFor(player, fish);
    for (let roll = 0; roll < charted.rolls.length; roll++) {
      const chanceRequest = { player, toolId: tool.id, itemId: fish.id, chance: catchChance(level, charted, bonus, roll) };
      pluginApi?.emitCustomEvent("fishing:catch-chance", chanceRequest);
      if (random() < Math.max(0, Math.min(1, chanceRequest.chance))) {
        caught.push(fish);
        if (!tool.multi) {
          return caught;
        }
      }
    }
  }
  return caught;
}

/** One more `amount` for tracking_fish_caught. This plugin is its only writer ("fishing:count-fish"). */
function countFish(player, amount = 1) {
  if (!player || !(amount > 0)) return;
  const caught = (Number(player.getAttribute(FISH_CAUGHT_ATTRIBUTE)) || 0) + amount;
  player.setAttribute(FISH_CAUGHT_ATTRIBUTE, caught);
  player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(FISH_CAUGHT_VARP), caught);
}

/** Catches landed outside a fishing spot session (Tempoross, the Gauntlet's ponds) count the same. */
function countCaughtFish({ player, amount = 1 }) {
  countFish(player, amount);
}

/** The counter for whoever shows it ("fishing:fish-caught"). */
function answerFishCaught(query) {
  query.count = Number(query.player?.getAttribute(FISH_CAUGHT_ATTRIBUTE)) || 0;
}

function sendFishCaught({ player }) {
  const caught = Number(player.getAttribute(FISH_CAUGHT_ATTRIBUTE)) || 0;
  if (caught > 0) player.getPacketSender().sendConfig(CacheDefinitions.getVarpId(FISH_CAUGHT_VARP), caught);
}

/** Fishing's chat lines go on the spam channel, as every recorded one does. */
function spam(player, text) {
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, text);
}

/** The message box, reset animation and sound live sends when the catch has nowhere to go. */
function inventoryFull(player) {
  player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  player.getPacketSender().sendSoundEffect(FULL_INVENTORY_SOUND, 1, 0, 1);
  statement(player, FULL_INVENTORY_STATEMENT);
}

/** A message box, through the dialogue manager so "Click here to continue" closes it. */
function statement(player, text) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = pluginApi.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text), new EndDialogue(1)));
}

// These catches are repeatable outside quests and activities. Trophy fish, bait and specialist spots keep their own loot.
function gatheringKey(fish) {
  return `fishing:catch:${fish.id}`;
}

function ordinaryCatch(fish) {
  return !fish.junk && !fish.chance && fish.rolls.length > 0 && fish.fixedAmount && fish.extraXp.length === 0;
}

function collectGatheringRecipes({ recipes }) {
  const seen = new Set();
  for (const fish of Object.values(FISH)) {
    if (!ordinaryCatch(fish) || seen.has(fish.id)) continue;
    const facts = recipeItemFacts(pluginApi, fish.id);
    if (!facts) continue;
    seen.add(fish.id);
    recipes.push({
      ...facts, key: gatheringKey(fish), itemId: fish.id, level: fish.level, skill: "fishing",
      source: "catch", amount: 1, category: "gathering",
    });
  }
}

function eligibleCatch(tool, fish, spotId) {
  return spotId !== NpcIds.FISHING_SPOT_43 && tool !== TOOLS.KARAMBWANJI_NET && ordinaryCatch(fish);
}

function catchOutput(player, tool, fish, spotId) {
  return eligibleCatch(tool, fish, spotId) ? recipeOutput(pluginApi, player, gatheringKey(fish), fish.id, 1) : fish.id;
}

/** Whether the catch has somewhere to go: a free slot, its own stack, or an open fish barrel. */
function hasRoom(player, itemId) {
  const inventory = player.getInventory();
  return inventory.getFreeSlots() > 0 || storageRoom(player, itemId) ||
    (inventory.contains(itemId) && pluginApi.core.ItemDefinition.forId(itemId).isStackable());
}

/** A full inventory only stops fishing when the catch has nowhere to stack. */
function inventoryBlocks(player, tool, spotId) {
  const inventory = player.getInventory();
  return inventory.isFull() && !tool.fish.some((fish) => hasRoom(player, catchOutput(player, tool, fish, spotId)));
}

/**
 * Rada's blessing and spirit flakes: a chance to double a catch, with no experience or bait. They
 * stack (Wiki: Fishing enhancers), so one roll covers both: the flakes' 50% first, then the
 * blessing's chance on top. Credit only the source that landed the
 * extra fish, after it is cooked or stored. An infernal harpoon gives the extra
 * its own chance to be cooked (Wiki: Infernal harpoon), which gives Cooking XP and uses an infernal
 * charge. That the extra uses no crystal harpoon charge is inferred, not Wiki.
 * Wiki (Spirit flakes): non-fish catches and tertiary items are eligible for the flakes' double
 * catch, so big net junk doubles. Rada's blessing stays fish-only except at Stranglewood,
 * whose Wiki page explicitly includes non-fish items.
 */
function landExtra(player, tool, variant, fish, outputId, amount, flaked, after = undefined) {
  const source = RadasBlessing.rollExtraFish(player, flaked ? SpiritFlakes.EXTRA_FISH_CHANCE : 0);
  if (!source || (source === "blessing" && fish.junk && tool !== TOOLS.STRANGLEWOOD_ROD)) return;
  const message = source === "blessing" ? RadasBlessing.EXTRA_FISH_MESSAGE : SpiritFlakes.EXTRA_FISH_MESSAGE;
  if (variant.infernal && InfernalHarpoon.tryCookFish(player, fish.id)) {
    countFish(player, amount);
    spam(player, message);
    return;
  }
  if (!hasRoom(player, outputId)) return;
  const { credited } = giveCatch(player, outputId, amount, 0, tool, after);
  if (credited <= 0) return;
  countFish(player, credited);
  if (message) spam(player, message);
}

function landCatch(player, tool, variant, caught, spotId = null) {
  const xpMultiplier = AnglerOutfit.xpMultiplier(player);
  // Each fish needs a free slot, its own stack or room in an open fish barrel. Holy Lake shrimps
  // are lost to a full inventory that still takes karambwanji (Wiki: Fishing spot (karambwanji)).
  const landed = [];
  // Storage listeners' lines (a relic's "You bank the ..."), after the catch lines and fishing:success's.
  const after = [];
  for (const kind of caught) {
    const fish = bigOrFish(kind);
    const outputId = catchOutput(player, tool, fish, spotId);
    if (!hasRoom(player, outputId)) {
      // Wiki (Loop half of key (moon key)): with a full inventory it falls at the player's feet.
      if (fish === FISH.PARK_LOOP_HALF) {
        player.getInventory().forceAdd(player, new Item(outputId, 1));
        spam(player, fish.message(1));
      }
      break;
    }
    const amount = fish.amount(player);
    const flaked = tool !== TOOLS.PARK_NET && SpiritFlakes.consumeFlake(player);
    const regularCatch = !fish.junk && spotId !== NpcIds.FISHING_SPOT_43;
    const xp = fish.experience * xpMultiplier;
    let credited = 0;
    let bonusAmount = 0;
    if (!variant.infernal || !InfernalHarpoon.tryCookFish(player, fish.id)) {
      ({ credited, bonusAmount } = giveCatch(player, outputId, amount, xp, tool, after));
      if (outputId === fish.id) spam(player, fish.message(amount));
      recipeGranted(pluginApi, player, gatheringKey(fish), fish.id, outputId, credited);
      // Junk (a casket, an old boot) is no fish, so it is its own event: "fishing:junk"
      // { player, itemId, amount }, for a league's "Obtain a Casket from Fishing" or an old boot.
      // `place` names the spot with a table of its own: "stranglewood" or "fortis-park".
      if (fish.junk) pluginApi.emitCustomEvent("fishing:junk", { player, itemId: fish.id, amount, place: tool === TOOLS.STRANGLEWOOD_ROD ? "stranglewood" : tool === TOOLS.PARK_NET ? "fortis-park" : undefined });
    }
    // Ours: a catch the infernal harpoon cooks away still counts (see FISH_CAUGHT_VARP).
    countFish(player, amount);
    landed.push({ fish, kind, outputId, amount, flaked, credited, bonusAmount, regularCatch });
    if (variant.crystal) {
      CrystalHarpoon.tryUseCharge(player);
    }
    player.getSkillManager().addExperiences(Skill.FISHING, regularCatch
      ? actionExperience(pluginApi, player, "FISHING", fish.id, xp) : xp);
    for (const [skill, xp] of fish.extraXp) {
      player.getSkillManager().addExperiences(skill, xp);
    }
  }
  // Rada's blessing and the flakes roll once for each fish, after the whole catch has its slots.
  for (const { fish, outputId, amount, flaked } of landed) {
    // The extra's storage lines queue behind the catch's, so a banked total only goes up.
    landExtra(player, tool, variant, fish, outputId, amount, flaked, after);
  }
  // One bottle roll set per natural catch batch; Rada's extra is not another action.
  // The tutorial pond is outside the supported scope; no retail exclusion is inferred.
  // The park uses its own base even though its successful catches are labelled junk.
  if (spotId !== NpcIds.FISHING_SPOT_43) {
    const clueFish = landed.find(({ kind }) => CLUE_BOTTLE_FISH.has(kind))?.kind;
    const clueBase = landed.length ? tool.clueBase ?? (tool === TOOLS.PARK_NET ? PARK_CLUE_BASE : clueFish?.petBase) : null;
    if (clueBase > 0) ClueBottles.rollClueBottles(player, clueBase);
  }

  // Wiki (Heron): a big net catch rolls the pet once per kind of fish in it.
  // A listener may take over the session (the tutorial stops after one catch).
  let stop = false;
  const catches = new Map();
  for (const { fish, amount, bonusAmount } of landed) {
    if (!fish.junk) catches.set(fish, (catches.get(fish) ?? 0) + amount + bonusAmount);
  }
  for (const [fish, amount] of catches) {
    const event = { player, skill: Skill.FISHING, itemId: fish.id, amount, petBase: fish.petBase, barehand: variant.barehand === true, stop: false };
    pluginApi.emitCustomEvent("fishing:success", event);
    if (event.stop) stop = true;
  }
  Storage.sendAfter(after);

  // Bait and feathers are only used up by a catch, one per cast.
  const bait = variant.baitless ? undefined : findBait(player, tool);
  if (bait !== undefined) {
    useBait(player, bait, landed.some(({ regularCatch }) => regularCatch));
  }
  for (const { fish, kind, outputId, amount, credited, regularCatch } of landed) {
    if (regularCatch && fish === kind && amount === 1 && credited === 1
        && CacheDefinitions.getItem(fish.id)?.isTradable && giveBonusItem(pluginApi, player, "FISHING", outputId)) {
      spam(player, "You catch an extra fish.");
    }
  }
  for (const { fish, outputId, credited } of landed) {
    if (credited > 0 && outputId === fish.id && eligibleCatch(tool, fish, spotId)) {
      giveRecipeBonus(pluginApi, player, gatheringKey(fish), fish.id, credited);
    }
  }
  return stop;
}

function startFishing(player, npc, tool, activeSessions) {
  const refusal = boatRefusal(player, npc.getId(), tool);
  if (refusal) {
    player.sendMessage(refusal);
    return true;
  }
  const variant = hasToolRequirements(player, tool);
  if (!variant) {
    return true;
  }

  if (inventoryBlocks(player, tool, npc.getId())) {
    inventoryFull(player);
    return true;
  }

  stopFishing(activeSessions, player, false);

  activeSessions.set(player, {
    npcIndex: npc.getIndex(),
    npcId: npc.getId(),
    // Remember the spot tile so relocation can end or restart this method.
    spotX: npc.getLocation().getX(),
    spotY: npc.getLocation().getY(),
    tool,
    nextAnimationTick: fishingTick + FISHING_ANIMATION_INTERVAL_TICKS,
    nextCatchTick: firstCatchTick(player, tool),
    followMessageTick: tool.followMessage ? fishingTick + 1 : null,
  });
  tool.spot?.onStart(player, npc);
  tool.vessel?.onStart(player);

  spam(player, tool.startMessage);
  if (tool.startSound !== null) player.getPacketSender().sendSoundEffect(tool.startSound, 1, 0, 1);

  player.performAnimation(new Animation(variant.animationId ?? tool.animationId));
  return true;
}

/** Whether the player is fishing this spot with this tool, stood still, and has caught nothing since the line was cast. */
function attemptGoesOn(player, npc, tool, activeSessions) {
  const session = activeSessions.get(player);
  return session !== undefined && !session.landed && session.tool === tool && session.npcIndex === npc.getIndex()
    && session.spotX === npc.getLocation().getX() && session.spotY === npc.getLocation().getY() && nearSpot(player, npc)
    && player.getForceMovement() == null && !player.isTeleportingReturn();
}

/**
 * The tick of a new session's first roll. The skilling timer the last roll left is kept while it runs, on this spot
 * or another: the roll comes when it runs out, even a tick after the start line (rsprox recording 105518 t9367: a fly
 * rod clicked again 4 ticks after a catch caught the tick after, on the old 5-tick beat). Never on the click's own
 * tick: a spot must be interacted with for two consecutive ticks to roll (Wiki Tick_manipulation, 2-tick fishing), so
 * a timer running out on the click rolls the tick after. Once it has run out the first roll is the tool's `firstRoll`
 * after the start line, as recorded with the timer clear. `now` is the caller's own tick, for a rod at a deep sea shoal.
 */
function firstCatchTick(player, tool, now = fishingTick) {
  const ready = SkillingTimer.readyAt(player, now);
  if (ready !== undefined && ready >= now) return Math.max(ready, now + 1);
  return now + catchInterval(player, tool, tool.firstRoll ?? Infinity);
}

/**
 * The tick a player's spot moves, the player lets go of it and turns to the tile it left: live sends one
 * face-angle update toward that tile and no animation reset, so the player stays in the fishing pose
 * looking at the water (rsprox captures: local 1001517 t9180, t9658, t12014, t15037 and 13 more moves,
 * local 1001502 t16665, t16732, t16987: 20 of 20 moves beside the player). Without it the client keeps
 * facing the spot NPC and turns the player to its new tile, as if still fishing it.
 */
function faceLeftSpot(player, npc, session) {
  if (player.getInteractingMobile() === npc) player.setMobileInteraction(null);
  // After the clear: it turns the player toward the spot NPC, which already stands on its new tile.
  player.forcePositionToFace(new pluginApi.core.Location(session.spotX, session.spotY, npc.getLocation().getZ()));
}

/** Content may keep fishing when its spot would normally end the session. */
function continuesFishing(player) {
  const request = { player, handled: false };
  pluginApi.emitCustomEvent("fishing:continue", request);
  return request.handled;
}

class FishingTask extends Task {
  constructor(activeSessions) {
    super(1);
    this.activeSessions = activeSessions;
    /** Players whose catch had nowhere to go last tick: [npc, session]. */
    this.lettingGo = new Map();
    this.cycle = 0;
  }

  execute() {
    this.cycle++;
    fishingTick = this.cycle;
    SkillingTimer.step("fishing");

    // The tick after the full pack's box the player lets go of the spot, still looking at its tile (rsprox 241/911491 t74-75,
    // 241/911502 t9276-9277 and t10053-10054). One who has clicked something else since, or this spot again, is left alone.
    for (const [player, [npc, session]] of this.lettingGo) {
      if (!this.activeSessions.has(player) && player.isRegistered() && player.getInteractingMobile() === npc && player.getMovementQueue().size() === 0) {
        faceLeftSpot(player, npc, session);
      }
    }
    this.lettingGo.clear();

    // A session restarted this tick is re-added to the map, which the loop would visit again.
    const restarted = new Set();
    for (const [player, session] of this.activeSessions) {
      if (restarted.has(player)) continue;
      if (!player || !player.isRegistered() || player.getHitpoints() <= 0) {
        this.activeSessions.delete(player);
        continue;
      }

      // Global tasks precede player turns; the last step may have drained the route.
      const movement = player.getMovementQueue();
      if (movement.size() > 0 || movement.isMovings?.() || player.getForceMovement() != null ||
          player.getCombat?.().getTarget() != null) {
        stopFishing(this.activeSessions, player);
        continue;
      }
      const pause = modalPause(session, player);
      if (pause === "paused") continue;

      const npc = World.getNpcs().get(session.npcIndex);
      if (!npc || npc.getId() !== session.npcId) {
        stopFishing(this.activeSessions, player);
        continue;
      }
      if (npc.getLocation().getX() !== session.spotX || npc.getLocation().getY() !== session.spotY) {
        // rsprox captures: the player's animation isn't reset when their spot moves (Relocation.Fishing).
        // The minnow platform's own rotation isn't captured, so it keeps the reset.
        stopFishing(this.activeSessions, player, Boolean(session.tool.spot));
        faceLeftSpot(player, npc, session);
        // A spot module that moves its own spots (the minnow platform) is never followed: the Wiki's
        // Endless Harvest notes, "You will not chase minnows, and will stop harvesting when they move."
        if (!session.tool.spot && continuesFishing(player) && player.getLocation().getZ() === npc.getLocation().getZ() &&
            player.getLocation().isWithinDistance(npc.getLocation(), 24)) {
          // The normal interaction route cancels on a manual click and validates the target.
          movement.walkToEntity(npc, () => {
            if (!player.isRegistered() || player.getHitpoints() <= 0 ||
                World.getNpcs().get(session.npcIndex) !== npc || npc.getId() !== session.npcId ||
                player.getLocation().getZ() !== npc.getLocation().getZ() ||
                !player.getLocation().isWithinDistance(npc.getLocation(), 2) || !continuesFishing(player)) return;
            player.setPositionToFace(npc.getLocation());
            startFishing(player, npc, session.tool, this.activeSessions);
          });
        }
        continue;
      }

      if (!nearSpot(player, npc)) {
        stopFishing(this.activeSessions, player);
        continue;
      }

      session.tool = anglerfishRod(session.tool, player);
      const variant = hasToolRequirements(player, session.tool);
      if (!variant) {
        stopFishing(this.activeSessions, player);
        continue;
      }

      if (inventoryBlocks(player, session.tool, session.npcId)) {
        stopFishing(this.activeSessions, player, false);
        inventoryFull(player);
        this.lettingGo.set(player, [npc, session]);
        continue;
      }

      if (pause === "restart") {
        // After a busy modal, with the spot still there, in reach and the tools held: start over
        // as a click on the spot does (SkillActions.modalPause).
        restarted.add(player);
        startFishing(player, npc, session.tool, this.activeSessions);
        continue;
      }

      if (this.cycle === session.followMessageTick) {
        spam(player, session.tool.followMessage);
        player.performAnimation(new Animation(variant.animationId ?? session.tool.animationId));
      }

      // rsprox captures: the animation restarts on every roll, caught or not.
      const { animateOnRoll, barehand } = session.tool;
      const loopAnimationId = variant.loopAnimationId ?? session.tool.loopAnimationId;
      if (barehand) {
        if (this.cycle < session.nextCatchTick) player.performAnimation(new Animation(loopAnimationId));
      } else if (!animateOnRoll && this.cycle >= session.nextAnimationTick) {
        player.performAnimation(new Animation(loopAnimationId));
        session.nextAnimationTick = this.cycle + FISHING_ANIMATION_INTERVAL_TICKS;
      }

      if (this.cycle < session.nextCatchTick) {
        continue;
      }
      session.nextCatchTick = this.cycle + catchInterval(player, session.tool);
      SkillingTimer.roll(player, session.nextCatchTick, this.cycle);
      if (animateOnRoll && !barehand) player.performAnimation(new Animation(loopAnimationId));

      let caught = rollCatch(player, session.tool, Math.random, variant.bonus);
      // Content may turn a miss into a catch ("fishing:attempt", a league relic's second chance): any fish the player can land, evenly.
      const attempt = { player, success: caught.length > 0 };
      pluginApi.emitCustomEvent("fishing:attempt", attempt);
      if (caught.length === 0 && attempt.success) caught = rescuedCatch(player, session.tool);
      // A vessel's bait goes with every attempt, caught or not (Wiki: Raw karambwan).
      session.tool.vessel?.useBait(player);
      if (caught.length === 0) {
        if (barehand) player.performAnimation(new Animation(pluginApi.core.CacheDefinitions.getSeqId(BAREHAND_MISS_SEQ)));
        if (session.tool.missMessage) spam(player, session.tool.missMessage);
        continue;
      }
      const catchAnimation = caught[0].catchAnimation ?? session.tool.catchAnimationId;
      if (catchAnimation !== null) {
        player.performAnimation(new Animation(catchAnimation));
      }
      if (session.tool.spot?.takesCatch(player, npc)) {
        continue;
      }
      const catchRequest = { player, npcId: session.npcId, caught };
      pluginApi.emitCustomEvent("fishing:catch", catchRequest);
      session.landed = true;
      const stopAfterCatch = landCatch(player, session.tool, variant, catchRequest.caught, session.npcId);
      // A catch uses up a diabolic worm, and the next roll may come a tick sooner (`haste`).
      if (session.tool.haste > 0 && Math.random() < session.tool.haste) {
        session.nextCatchTick = Math.max(this.cycle + 1, session.nextCatchTick - 1);
        SkillingTimer.roll(player, session.nextCatchTick, this.cycle);
      }
      // That catch may have used the last diabolic worm: carry on with sandworms (anglerfishRod).
      session.tool = anglerfishRod(session.tool, player);

      // ponytail: spots on no captured site (Relocation.Fishing) still stop at random instead of
      // moving; boat spots never move (BOAT_SPOTS). A full inventory waits for the next tick's check, which says so.
      if (stopAfterCatch || !hasToolRequirements(player, session.tool) ||
          (!session.tool.spot && !session.tool.stationary && !BOAT_SPOTS.has(session.npcId) && !Relocation.isRelocating(npc) &&
            Misc.getRandom(90) === 0 && !continuesFishing(player))) {
        stopFishing(this.activeSessions, player);
      }
    }
  }
}

let TaskManager;
let World;
let pluginApi;
let activeSessionsRef = null;

function isFishingActive(player) {
  return activeSessionsRef?.has(player) === true;
}

/**
 * An inventory item action (eat, drink, drop...) clears the interaction and ends fishing; worn
 * items' actions don't (osrs-docs: Entity Interactions - Interruptions). The new action's
 * animation is kept.
 */
function interruptFishingForInteraction({ player }) {
  stopFishing(activeSessionsRef, player, false);
}

/** The long home teleport can't be cast while fishing, and the fishing goes on (HomeTeleportSequence). */
function refuseHomeTeleport(cast) {
  if (isFishingActive(cast.player)) cast.refused = true;
}

/** An accepted emote replaces fishing while keeping the emote's animation. */
function interruptFishingForEmote({ player }) {
  stopFishing(activeSessionsRef, player, false);
}

function pauseFishing(event) {
  pauseForLevelUp(event, activeSessionsRef, (player) => stopFishing(activeSessionsRef, player, false));
}

function endFishingSession({ player }) {
  stopFishing(activeSessionsRef, player, false);
  SkillingTimer.clear(player);
}

module.exports = {
  name: "Fishing",
  config: {
    "Fishing:tickRateMultiplier": require("./SkillActions").tickRateConfig("catch attempts"),
  },
  SPOT_TOOLS_BY_OPTIONS,
  SPOT_TOOLS_BY_NPC,
  BOAT_SPOTS,
  TOOL_NAMES,
  LIT_LANTERNS,
  description: "Fishing at all spot types: nets, cages, harpoons, rods and karambwan vessels, with tool animations, rolls, catches and the fish-caught tracker.",
  register(api) {
    pluginApi = api;
    api.persistAttribute(FISH_CAUGHT_ATTRIBUTE, 0);
    api.onPlayerLogin(sendFishCaught);
    api.onCustomEvent("fishing:count-fish", countCaughtFish);
    api.onCustomEvent("fishing:fish-caught", answerFishCaught);
    TaskManager = api.getTaskManager();
    World = api.getWorld();
    const activeSessions = new Map();
    activeSessionsRef = activeSessions;
    // Spots move first in a tick, so a session on one that moved ends, and its player turns, on the move tick itself
    // (rsprox captures: the face update and the spot's telejump share a tick, Relocation.Fishing).
    Relocation.attach(api, { spotTools: npcSpotTools, names: FISHING_SPOT_NAMES });
    TaskManager.submit(new FishingTask(activeSessions));
    InfernalHarpoon.attach(api);
    RadasBlessing.attach(api);
    SpiritFlakes.attach(api);
    CrystalHarpoon.attach(api);
    Guild.attach(api);
    AnglerOutfit.attach(api);
    MinnowPlatform.attach(api);
    KarambwanVessel.attach(api);
    ClueBottles.attach(api);

    api.onPlayerDisconnect(endFishingSession);
    api.onCustomEvent("skills:delay", SkillingTimer.delay);
    api.onCustomEvent("level-up:popup-opened", pauseFishing);
    api.onCustomEvent("player:interaction-cleared", interruptFishingForInteraction);
    api.onCustomEvent("home-teleport:cast", refuseHomeTeleport);
    api.onCustomEvent("player:emote", interruptFishingForEmote);
    api.onCustomEvent("skilling:recipe-catalog", collectGatheringRecipes);

    // Returning false leaves spots this plugin doesn't fish (aerial...) to others.
    function startFishingInteraction(event) {
      const tool = getSpotTool(event.npcId, event.definition, event.clickType, event.player);
      if (tool?.keepsAttempt && attemptGoesOn(event.player, event.npc, tool, activeSessions)) return true;
      return tool ? startFishing(event.player, event.npc, tool, activeSessions) : false;
    }
    const actions = Object.fromEntries(FISHING_SPOT_OPTIONS.map((option) => [option, startFishingInteraction]));
    for (const name of FISHING_SPOT_NAMES) {
      api.onNpcInteraction(name, actions);
    }

    api.log("registered", {
      spotTypes: SPOT_TOOLS_BY_OPTIONS.size + SPOT_TOOLS_BY_NPC.size,
      tools: Object.keys(TOOLS).length,
    });
  },
  TOOLS,
  FISH,
  catchChance,
  catchLevel,
  rollInterval,
  pikeInterval,
  rollCatch,
  rescuedCatch,
  rollTable,
  findTool,
  catchInterval,
  firstCatchTick,
  giveCatch,
  getSpotTool,
  hasHarpoon,
  spotTools,
  isFishingActive,
  FISHING_SPOT_NAMES,
  hasToolRequirements,
  landCatch,
  anglerXpMultiplier: (player) => AnglerOutfit.xpMultiplier(player),
};
