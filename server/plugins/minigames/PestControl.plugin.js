const { Area } = require("../../src/main/typescript/elvarg/game/model/areas/Area");
const Entering = require("../combat/EnteringInCombat");
const { holdsHammer, holdsImcandoHammer } = require("../items/Hammers");
const { PrivateArea } = require("../../src/main/typescript/elvarg/game/model/areas/impl/PrivateArea");
const { Boundary } = require("../../src/main/typescript/elvarg/game/model/Boundary");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Graphic } = require("../../src/main/typescript/elvarg/game/model/Graphic");
const { Projectile } = require("../../src/main/typescript/elvarg/game/model/Projectile");
const { GameObject } = require("../../src/main/typescript/elvarg/game/entity/impl/object/GameObject");
const { MapObjects } = require("../../src/main/typescript/elvarg/game/entity/impl/object/MapObjects");
const { OperationType } = require("../../src/main/typescript/elvarg/game/entity/impl/object/ObjectManager");
const { NPC } = require("../../src/main/typescript/elvarg/game/entity/impl/npc/NPC");
const { CombatMethod } = require("../../src/main/typescript/elvarg/game/content/combat/method/CombatMethod");
const { CombatType } = require("../../src/main/typescript/elvarg/game/content/combat/CombatType");
const { PendingHit } = require("../../src/main/typescript/elvarg/game/content/combat/hit/PendingHit");
const { HitDamage } = require("../../src/main/typescript/elvarg/game/content/combat/hit/HitDamage");
const { HitMask } = require("../../src/main/typescript/elvarg/game/content/combat/hit/HitMask");
const { LocModelType } = require("../../src/main/typescript/elvarg/game/cache/codec/rs/config/loctype/LocModelType");
const { PathFinder } = require("../../src/main/typescript/elvarg/game/model/movement/path/PathFinder");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const { NpcIdentifiers } = require("../../src/main/typescript/elvarg/util/NpcIdentifiers");
const { ObjectIdentifiers } = require("../../src/main/typescript/elvarg/util/ObjectIdentifiers");
const Rewards = require("./pestcontrol/Rewards.PestControl");
const VoidSeal = require("./pestcontrol/VoidSeal.PestControl");
const DodgySquire = require("./pestcontrol/DodgySquire.PestControl");
const Scores = require("./pestcontrol/Scores.PestControl");
const HiddenPets = require("../npcs/pets/Hidden.Pets");

const { getPoints, setPoints } = Rewards;

/** rsprox 237/04031 tick 53, 238/04155 tick 71: dropping a pet on the lander. */
const FOLLOWER_LINE = "Your follower hides in your pack, this is too violent an area for it.";

const OVERLAY_HUD_UID = (161 << 16) | 8;
const LANDER_OVERLAY = 407;
// Live sends if_setanim (6874, pest_skill_banner_billowing) and if_setmodel_v2 to 407:7
// (pest_lander_overlay:banner, a type=0 layer above 407:8 banner_model) in both rev 241
// (09750be9 t141, 4f31d74a t303) and rev 243 (de2c5eae t21, 9855a47e t24).
const LANDER_BANNER_ANIMATION = 6874;
const GAME_OVERLAY = 408;
/** The overlay's first portal health line; the other portals' follow. */
const PORTAL_HEALTH_LINE = 21;
const ACTIVITY_VARBIT = 5662;
// 15-bit RGB555 colours on 408:6 (Void Knight HP) and 408:21-24 (portal HP): live sends 992
// (green) at 65+ and 31744 (red) at 64 and below (rev 241 0ced99ab t3338: Knight 65 green;
// rev 243 de2c5eae t185/188: Knight 66 green / 64 red; rev 241 09750be9 t397/403: portal
// 68 green / 64 red, t406/409: Knight 70 green / 62 red; 4cd67af4 t2341: Knight 64 red).
const HP_COLOUR_GREEN = 992;
const HP_COLOUR_RED = 31744;
const LOW_HP_THRESHOLD = 65;
// Live rev 241 captures (4f31d74a t87/286/289/295/711/712/1602/1605, 09750be9 t148/464/467/1631).
const START_DIALOGUE_EXPRESSION = 617; // chatang4
const WIN_DIALOGUE_EXPRESSION = 569; // chathap3
const LOSS_DIALOGUE_EXPRESSION = 611; // DialogueExpression.VERY_SAD
const WIN_JINGLE = 145;
const LOSS_JINGLE = 144;
const START_DIALOGUE_TEXT = "You must defend the Void Knight while the portals are unsummoned. The ritual takes twenty minutes though, so you can help out by destroying them yourselves! Now GO GO GO!";
const KNIGHT_KILLED_TEXT = "The Void Knight was killed, another of our Order has fallen and that Island is lost.";
const LACK_OF_ZEAL_TEXT = "The knights noticed your lack of zeal in that battle and have not presented you with any points.";
const SHIELD_SHOUT_DELAY_TICKS = 2; // Void Knight overhead shout lands 2 ticks after the chat line (4f31d74a t114->116, t534->536).
const OUTPOST = new Boundary(2626, 2682, 2632, 2681, 0);
const GAME_BOUNDS = new Boundary(2616, 2691, 2556, 2624, 0);
/**
 * Where a player off the island stands when no boat is known (a login inside the game bounds).
 * Everyone else goes back to their own boat's `returnLocation`: the jetty tile by its gangplank,
 * where the lander ladder, the Squire's Leave and the end of a game all put them (rsprox
 * captures: docs/pest-control.md).
 */
const OUTPOST_RETURN = new Location(2657, 2639, 0);
/** The in-game Squire's conversation (generated npc-dialogues.json page and variant). */
const MATCH_SQUIRE_DIALOGUE = { page: "Squire (Void Knights)", variant: "minigame-dialogue-standard-dialogue" };
/** That conversation's "I want to leave." action step ("The player is taken back to the Void Knights' Outpost."). */
const MATCH_SQUIRE_LEAVE_STEP = "nMpuCa";
const LEAVE_LANDER_MESSAGE = "You leave the lander.";
const GAME_START = new Location(2657, 2611, 0);
const KNIGHT_LOCATION = new Location(2656, 2592, 0);
const GAME_SQUIRE_LOCATION = new Location(2655, 2607, 0);
const MIN_PLAYERS = 5;
const MAX_PLAYERS = 25;
const LANDER_WAIT_TICKS = 500; // Five minutes at 600 ms per game tick.
const GAME_TICKS = 2000; // Twenty minutes.
// Live rev 241 captures (4f31d74a t87->114, t507->534, t902->929, t1412->1439; 09750be9 t148->175;
// 4cd67af4 t115->142): the first shield drops 27 ticks after arrival, then every 50 ticks.
const FIRST_SHIELD_TICK = 27;
const SHIELD_INTERVAL_TICKS = 50;
const PEST_SPAWN_INTERVAL_TICKS = 10;
const MAX_PESTS = 100;
const MIN_REWARD_ACTIVITY = 1;
const INITIAL_ACTIVITY = 25;
const MAX_ACTIVITY = 50;
const FIRST_ACTIVITY_DECAY_TICK = 27;
const ACTIVITY_DECAY_INTERVAL_TICKS = 3;
// Live captures 4033 (rev 237) and 105512 (rev 241) show the counter starting at 25,
// reaching 50, then first falling at tick 27 and once every 3 ticks after that.
// Repair, from rsprox captures 4014/4020/4023/4025 (rev 237): each click takes one log, plays
// pest_repair with synth 1728, lifts the barricade or gate one stage and adds 8 to
// pest_activity_counter; the refusals and a destroyed gate's Open/Close answer with these lines.
const REPAIR_ANIMATION = 3931;
// pest_repair_imcando_hammer: rsprox.com 09750be93252494da2f9a660229b5d61 tick 209, another player's repair.
const IMCANDO_REPAIR_ANIMATION = 8918;
const REPAIR_SOUND = 1728;
/** A gate leaf opening (rsprox-4025 t760: synth 67) or closing (t752/t758/t764: synth 66), on the swap tick. */
const GATE_OPEN_SOUND = 67;
const GATE_CLOSE_SOUND = 66;
/** Boarding a lander over its gangplank (rsprox-4006-rev237 tick 20: synth 3120, 5 loops, on the boarding tick). */
const BOARD_SOUND = 3120;
const REPAIR_ACTIVITY = 8;
const NO_HAMMER_MESSAGE = "You'll need a hammer to make any repairs!";
const NO_LOGS_MESSAGE = "You'll need some logs to make any repairs!";
const DESTROYED_GATE_MESSAGE = "It's been totally destroyed!";
const DAMAGED_GATE_MESSAGE = "It's too damaged to be moved!";
/** This minigame's name to the Grouping plugin ("grouping:activity", "grouping:members"). */
const GROUPING_ACTIVITY = "Pest Control";

const BOATS = [
  {
    key: "novice",
    name: "Novice",
    level: 40,
    points: 3,
    gangplankId: ObjectIdentifiers.GANGPLANK_27,
    exitId: ObjectIdentifiers.LADDER_175,
    waitingLocation: new Location(2661, 2639, 0),
    returnLocation: new Location(2657, 2639, 0),
    waitingBounds: new Boundary(2660, 2663, 2638, 2643, 0),
    squireId: NpcIdentifiers.SQUIRE_NOVICE_,
    portalHp: 200,
    unshieldedIds: [
      NpcIdentifiers.PORTAL_9,
      NpcIdentifiers.PORTAL_10,
      NpcIdentifiers.PORTAL_11,
      NpcIdentifiers.PORTAL_12,
    ],
    shieldedIds: [
      NpcIdentifiers.PORTAL_13,
      NpcIdentifiers.PORTAL_14,
      NpcIdentifiers.PORTAL_15,
      NpcIdentifiers.PORTAL_16,
    ],
    pestTier: 0,
  },
  {
    key: "intermediate",
    name: "Intermediate",
    level: 70,
    points: 4,
    gangplankId: ObjectIdentifiers.GANGPLANK_48,
    exitId: ObjectIdentifiers.LADDER_326,
    waitingLocation: new Location(2640, 2644, 0),
    returnLocation: new Location(2644, 2644, 0),
    waitingBounds: new Boundary(2638, 2641, 2642, 2647, 0),
    squireId: NpcIdentifiers.SQUIRE_INTERMEDIATE_,
    portalHp: 250,
    unshieldedIds: [
      NpcIdentifiers.PORTAL,
      NpcIdentifiers.PORTAL_2,
      NpcIdentifiers.PORTAL_3,
      NpcIdentifiers.PORTAL_4,
    ],
    shieldedIds: [
      NpcIdentifiers.PORTAL_5,
      NpcIdentifiers.PORTAL_6,
      NpcIdentifiers.PORTAL_7,
      NpcIdentifiers.PORTAL_8,
    ],
    pestTier: 1,
  },
  {
    key: "veteran",
    name: "Veteran",
    level: 100,
    points: 5,
    gangplankId: ObjectIdentifiers.GANGPLANK_49,
    exitId: ObjectIdentifiers.LADDER_327,
    waitingLocation: new Location(2634, 2653, 0),
    returnLocation: new Location(2638, 2653, 0),
    waitingBounds: new Boundary(2632, 2635, 2651, 2656, 0),
    squireId: NpcIdentifiers.SQUIRE_VETERAN_,
    portalHp: 250,
    unshieldedIds: [
      NpcIdentifiers.PORTAL,
      NpcIdentifiers.PORTAL_2,
      NpcIdentifiers.PORTAL_3,
      NpcIdentifiers.PORTAL_4,
    ],
    shieldedIds: [
      NpcIdentifiers.PORTAL_5,
      NpcIdentifiers.PORTAL_6,
      NpcIdentifiers.PORTAL_7,
      NpcIdentifiers.PORTAL_8,
    ],
    pestTier: 2,
  },
];

const PORTALS = [
  { key: "purple", name: "purple, western", x: 2628, y: 2591, spawnX: 2631, spawnY: 2592 },
  { key: "blue", name: "blue, eastern", x: 2680, y: 2588, spawnX: 2679, spawnY: 2589 },
  { key: "yellow", name: "yellow, south-eastern", x: 2669, y: 2570, spawnX: 2670, spawnY: 2573 },
  { key: "red", name: "red, south-western", x: 2645, y: 2569, spawnX: 2646, spawnY: 2572 },
];

const PORTAL_ORDERS = [
  ["blue", "red", "yellow", "purple"],
  ["blue", "purple", "red", "yellow"],
  ["purple", "blue", "yellow", "red"],
  ["purple", "yellow", "blue", "red"],
  ["yellow", "red", "purple", "blue"],
  ["yellow", "purple", "red", "blue"],
];

const PEST_IDS = {
  splatter: [
    [NpcIdentifiers.SPLATTER, NpcIdentifiers.SPLATTER_2, NpcIdentifiers.SPLATTER_3],
    [NpcIdentifiers.SPLATTER_2, NpcIdentifiers.SPLATTER_3, NpcIdentifiers.SPLATTER_4],
    [NpcIdentifiers.SPLATTER_3, NpcIdentifiers.SPLATTER_4, NpcIdentifiers.SPLATTER_5],
  ],
  shifter: [
    [NpcIdentifiers.SHIFTER, NpcIdentifiers.SHIFTER_3, NpcIdentifiers.SHIFTER_5],
    [NpcIdentifiers.SHIFTER_3, NpcIdentifiers.SHIFTER_5, NpcIdentifiers.SHIFTER_7],
    [NpcIdentifiers.SHIFTER_5, NpcIdentifiers.SHIFTER_7, NpcIdentifiers.SHIFTER_9],
  ],
  ravager: [
    [NpcIdentifiers.RAVAGER, NpcIdentifiers.RAVAGER_2, NpcIdentifiers.RAVAGER_3],
    [NpcIdentifiers.RAVAGER_2, NpcIdentifiers.RAVAGER_3, NpcIdentifiers.RAVAGER_4],
    [NpcIdentifiers.RAVAGER_3, NpcIdentifiers.RAVAGER_4, NpcIdentifiers.RAVAGER_5],
  ],
  spinner: [
    [NpcIdentifiers.SPINNER, NpcIdentifiers.SPINNER_2, NpcIdentifiers.SPINNER_3],
    [NpcIdentifiers.SPINNER_2, NpcIdentifiers.SPINNER_3, NpcIdentifiers.SPINNER_5],
    [NpcIdentifiers.SPINNER_3, NpcIdentifiers.SPINNER_5, NpcIdentifiers.SPINNER_4],
  ],
  torcher: [
    [NpcIdentifiers.TORCHER, NpcIdentifiers.TORCHER_3, NpcIdentifiers.TORCHER_5],
    [NpcIdentifiers.TORCHER_3, NpcIdentifiers.TORCHER_5, NpcIdentifiers.TORCHER_7],
    [NpcIdentifiers.TORCHER_5, NpcIdentifiers.TORCHER_7, NpcIdentifiers.TORCHER_9, NpcIdentifiers.TORCHER_10],
  ],
  defiler: [
    [NpcIdentifiers.DEFILER, NpcIdentifiers.DEFILER_3, NpcIdentifiers.DEFILER_5],
    [NpcIdentifiers.DEFILER_3, NpcIdentifiers.DEFILER_5, NpcIdentifiers.DEFILER_7],
    [NpcIdentifiers.DEFILER_5, NpcIdentifiers.DEFILER_7, NpcIdentifiers.DEFILER_9],
  ],
  brawler: [
    [NpcIdentifiers.BRAWLER, NpcIdentifiers.BRAWLER_2, NpcIdentifiers.BRAWLER_3],
    [NpcIdentifiers.BRAWLER_2, NpcIdentifiers.BRAWLER_3, NpcIdentifiers.BRAWLER_4],
    [NpcIdentifiers.BRAWLER_3, NpcIdentifiers.BRAWLER_4],
  ],
};

// OSRS waves are weighted toward the common melee pests; special pests remain
// present without making every wave a uniform lottery.
const SPAWN_WEIGHTS = [
  ["shifter", 3], ["splatter", 3], ["ravager", 2], ["spinner", 2],
  ["defiler", 1], ["torcher", 1], ["brawler", 1],
];
const PEST_COMBAT_LEVELS = {
  splatter: [22, 33, 44], shifter: [38, 57, 76], ravager: [36, 53, 71],
  spinner: [36, 55, 74], torcher: [33, 49, 66], defiler: [33, 50, 66], brawler: [51, 76, 101],
};
// The Wiki's hit points for each pest at those levels. Set outright: a floor of twice the level gave
// Novice pests two to three times theirs, and it read the shared definition a Veteran game had raised.
const PEST_HITPOINTS = {
  splatter: [13, 23, 33], shifter: [23, 38, 53], ravager: [23, 38, 53],
  spinner: [33, 53, 73], torcher: [18, 30, 45], defiler: [27, 45, 62], brawler: [53, 83, 113],
};
const SPINNER_IDS = new Set(PEST_IDS.spinner.flat());
const TORCHER_IDS = PEST_IDS.torcher.flat();
const DEFILER_IDS = PEST_IDS.defiler.flat();
const STRUCTURE_MIN_ID = ObjectIdentifiers.BARRICADE_6;
const STRUCTURE_MAX_ID = ObjectIdentifiers.GATE_135;

function formatTicks(ticks) {
  const seconds = Math.max(0, Math.ceil(ticks * 0.6));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** 408:5 shows whole minutes remaining ("20 min" through ticks 0-99, "19 min" from tick 100). */
function formatMatchTime(remainingTicks) {
  return `${Math.max(1, Math.ceil(Math.max(0, remainingTicks) / 100))} min`;
}

function hpColour(hitpoints) {
  return hitpoints < LOW_HP_THRESHOLD ? HP_COLOUR_RED : HP_COLOUR_GREEN;
}

function startSquireDialogue(player, npcId, expression, text, followUpStatement = null) {
  const manager = player.getDialogueManager?.();
  const core = pluginApi?.core;
  if (!manager || !core) return;
  const { DialogueChainBuilder, NpcDialogue, StatementDialogue } = core;
  const builder = new DialogueChainBuilder().add(new NpcDialogue(0, npcId, text, "Squire", expression));
  if (followUpStatement) builder.add(new StatementDialogue(1, followUpStatement));
  manager.startDialogues(builder);
}

function startStatementDialogue(player, text) {
  const manager = player.getDialogueManager?.();
  const core = pluginApi?.core;
  if (!manager || !core) return;
  const { DialogueChainBuilder, StatementDialogue } = core;
  manager.startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

function randomOf(values) {
  return values[Math.floor(Math.random() * values.length)];
}

function randomPestType() {
  const total = SPAWN_WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = Math.floor(Math.random() * total);
  for (const [type, weight] of SPAWN_WEIGHTS) {
    roll -= weight;
    if (roll < 0) return type;
  }
  return "shifter";
}

function applyPortalCombatStats(npc, key) {
  const stats = npc.getDefinition().getStats();
  stats[2] = 120;
  for (let index = 10; index <= 14; index++) stats[index] = 100;
  const weakBonus = { purple: 14, blue: 13, yellow: 11, red: 12 }[key];
  if (weakBonus !== undefined) stats[weakBonus] = 0;
}

function applyPestStats(npc, type, tier) {
  const definition = npc.getDefinition();
  const level = PEST_COMBAT_LEVELS[type]?.[tier] ?? 1;
  definition.combatLevel = level;
  const stats = definition.getStats();
  stats[0] = level;
  stats[1] = level;
  stats[2] = level;
  definition.setMaxHitpoints(PEST_HITPOINTS[type]?.[tier] ?? Math.max(definition.getHitpoints(), level * 2));
  npc.setHitpoints(definition.getHitpoints());
}

function routePest(npc, x, y) {
  const movement = npc.getMovementQueue();
  if (movement.lastDestX === x && movement.lastDestY === y && (movement.size() > 0 || movement.isMovings())) {
    return;
  }
  PathFinder.calculateWalkRoute(npc, x, y);
}

function choosePortalOrder(random = Math.random) {
  return [...PORTAL_ORDERS[Math.floor(random() * PORTAL_ORDERS.length)]];
}

function clampActivity(value) {
  return Math.max(0, Math.min(MAX_ACTIVITY, value | 0));
}

// Shots land 5 cycles after launch plus 5 a tile (Defiler) or 10 (Torcher), and hit as they land:
// a flat 62 -> 80 crossed the whole range at once and hit a tick before the launch.
const PEST_PROJECTILE_DELAY = 62;
const defilerEnd = (character, target) => Projectile.arrivalCycles(character, target, PEST_PROJECTILE_DELAY + 5, 5);
const torcherEnd = (character, target) => Projectile.arrivalCycles(character, target, PEST_PROJECTILE_DELAY + 5, 10);

class DefilerCombatMethod extends CombatMethod {
  type() { return CombatType.RANGED; }
  attackDistance() { return 6; }
  hits(character, target) { return [new PendingHit(character, target, this, Projectile.ticksToLand(defilerEnd(character, target)))]; }
  start(character, target) {
    const animation = character.getAttackAnim?.();
    if (animation >= 0) character.performAnimation(new Animation(animation));
    Projectile.createProjectile(character, target, 656, PEST_PROJECTILE_DELAY, defilerEnd(character, target), 35, 43).sendProjectile();
  }
}

/** The furthest any pest attacks the knight from. */
const TORCHER_REACH = 10;

class TorcherCombatMethod extends CombatMethod {
  type() { return CombatType.MAGIC; }
  attackDistance() { return TORCHER_REACH; }
  hits(character, target) { return [new PendingHit(character, target, this, Projectile.ticksToLand(torcherEnd(character, target)))]; }
  start(character, target) {
    const animation = character.getAttackAnim?.();
    if (animation >= 0) character.performAnimation(new Animation(animation));
    Projectile.createProjectile(character, target, 647, PEST_PROJECTILE_DELAY, torcherEnd(character, target), 50, 43).sendProjectile();
  }
}

let AreaManager;
let ObjectManager;
let RegionManager;
let World;
let pluginApi;

/**
 * Wiki, Combat Achievements: 1, 2 or 3 extra commendation points a game with the Easy, Medium or
 * Hard rewards claimed (Ghommal's transcript: "an extra commendation point from each Pest Control
 * game", then "two extra", "three extra"). A claimed tier must still meet its point threshold.
 */
const COMBAT_ACHIEVEMENT_BONUS = [["Hard", 3], ["Medium", 2], ["Easy", 1]];

function combatAchievementBonus(player) {
  for (const [tier, bonus] of COMBAT_ACHIEVEMENT_BONUS) {
    const request = { player, tier, claimed: false, currentThresholdMet: false };
    pluginApi.emitCustomEvent("combat-achievements:tier", request);
    if (request.claimed === true && request.currentThresholdMet === true) return bonus;
  }
  return 0;
}

/**
 * The commendations a game awards, after "minigame:points" (a league's tier passive multiplies
 * them), plus the Combat Achievement extra points, as the Warriors' Guild adds its token bonus
 * after that event.
 */
function commendationsFor(player, points) {
  const award = { player, minigame: "pest-control", points };
  pluginApi.emitCustomEvent("minigame:points", award);
  return award.points + combatAchievementBonus(player);
}

function moveBetweenAreas(player, area, location) {
  const current = player.getArea?.();
  if (current && current !== area) {
    current.leave(player, false);
    if (player.getArea?.() === current) player.setArea(null);
  }
  if (player.getArea?.() !== area) {
    area.enter(player);
    if (player.getArea?.() !== area) player.setArea(area);
  }
  player.moveTo(location);
}

function closeOverlay(player) {
  player.getPacketSender().closeSubInterface(OVERLAY_HUD_UID);
}

function restorePlayer(player) {
  player.getCombat().reset();
  player.resetAttributes();
  player.setSpecialPercentage(100);
  player.getPacketSender().updateSpecialAttackOrb();
}

/** Tells the Grouping plugin how many players a lander takes. */
function announceToGrouping() {
  pluginApi.emitCustomEvent("grouping:activity", { name: GROUPING_ACTIVITY, maxSize: MAX_PLAYERS });
}

/** The player's group (from the Grouping plugin), or 0 for none or for a group too big for a lander. */
function boardingGroupOf(player) {
  const request = { player, activity: GROUPING_ACTIVITY, maxSize: MAX_PLAYERS };
  pluginApi.emitCustomEvent("grouping:members", request);
  return request.groupId && request.fits !== false ? request.groupId : 0;
}

/**
 * Who leaves on a departing lander, in waiting order. With room for everyone, everyone. Otherwise
 * the first MAX_PLAYERS, except that a group's waiting members board or wait together, at the place
 * of the first of them to board: a group that doesn't fit in the seats left waits for the next
 * lander, and later players who fit take those seats. Should that leave too few to play, the
 * lander takes the first MAX_PLAYERS as it would without groups.
 */
function boardingParty(queue) {
  if (queue.length <= MAX_PLAYERS) return queue.slice();
  const groupIds = new Map(queue.map((player) => [player, boardingGroupOf(player)]));
  const boarding = new Set();
  const decided = new Set();
  for (const player of queue) {
    const groupId = groupIds.get(player);
    if (decided.has(groupId)) continue;
    if (groupId) decided.add(groupId);
    const together = groupId ? queue.filter((other) => groupIds.get(other) === groupId) : [player];
    if (boarding.size + together.length <= MAX_PLAYERS) together.forEach((member) => boarding.add(member));
  }
  if (boarding.size < MIN_PLAYERS) return queue.slice(0, MAX_PLAYERS);
  return queue.filter((player) => boarding.has(player));
}

function gateGroupKey(location) {
  if (location.getX() === 2643) return "west";
  if (location.getX() === 2670) return "east";
  if (location.getY() === 2585) return "south";
  return null;
}

function releaseMatchPlayer(player, area, boat) {
  area.leave(player, false);
  player.moveTo(boat.returnLocation.clone());
}

function cleanupMatchNpcs(npcs, world) {
  const addQueue = world.getAddNPCQueue();
  const removeQueue = world.getRemoveNPCQueue();
  for (const npc of npcs) {
    npc.getCombat?.().reset?.();
    npc.getMovementQueue?.().reset?.();
    npc.setVisible?.(false);
    for (let index = addQueue.indexOf(npc); index !== -1; index = addQueue.indexOf(npc)) addQueue.splice(index, 1);
    if (npc.isRegistered?.() && !removeQueue.includes(npc)) removeQueue.push(npc);
  }
  npcs.clear();
}

function resetStructures(structures, replace) {
  for (const state of structures.values()) {
    if (state.damage === 0 && !state.open) continue;
    state.damage = 0;
    state.open = false;
    replace(state);
  }
}

/** Players whose death began inside a match (onPlayerBeforeDeath), until the death completes. */
const dyingInMatch = new WeakSet();

class PestControlMatchArea extends PrivateArea {
  /** Whatever opened it (a chat option runs as no plugin): the Hardcore and Ring of Life lists match it. */
  pluginName = "PestControl";

  constructor(match) {
    super([GAME_BOUNDS]);
    this.match = match;
  }

  getName() { return `Pest Control (${this.match.boat.name})`; }
  hidesFollowers() { return true; }
  followerRefusal = FOLLOWER_LINE;
  followerRefusalBox = true;

  postEnter(mobile) {
    super.postEnter(mobile);
    if (!mobile.isPlayer?.()) return;
    const player = mobile.getAsPlayer();
    this.match.onPlayerEnter(player);
  }

  postLeave(mobile, logout) {
    if (mobile.isPlayer?.()) this.match.onPlayerLeave(mobile.getAsPlayer(), logout);
    super.postLeave(mobile, logout);
  }

  npcAggression(player, npc) {
    // A splatter, or a ravager with a gate or barricade still to break, doesn't hunt players.
    if (npc.__pcType === "splatter" || (npc.__pcType === "ravager" && npc.__pcStructure)) return false;
    return undefined;
  }

  process(mobile) {
    this.match.processOnce();
    if (mobile.isNpc?.()) {
      const npc = mobile.getAsNpc();
      if (npc !== this.match.knight) npc.getCombat().getLastAttack().reset();
      this.match.processPest(npc);
    }
    if (mobile.isPlayer?.()) this.match.updatePlayerOverlay(mobile.getAsPlayer());
  }
}

class PestControlMatch {
  constructor(boat, players, onFinished) {
    this.boat = boat;
    this.onFinished = onFinished;
    this.area = new PestControlMatchArea(this);
    this.players = new Map();
    this.npcs = new Set();
    this.portalByNpc = new Map();
    this.portals = new Map();
    this.structures = new Map();
    this.elapsedTicks = 0;
    this.lastCycle = World.getProcessCycle(); // Match starts on the launch cycle; do not count remaining players processed later on the same tick.
    this.ended = false;
    /** [won, reason] from the tick the game is decided until `finish` a tick later. */
    this.ending = null;
    this.shieldOrder = choosePortalOrder();
    this.shieldsDropped = 0;
    this.pendingShieldShouts = [];

    this.initializeStructures();
    this.knight = this.spawnNpc(randomOf([
      NpcIdentifiers.VOID_KNIGHT_5,
      NpcIdentifiers.VOID_KNIGHT_6,
      NpcIdentifiers.VOID_KNIGHT_7,
      NpcIdentifiers.VOID_KNIGHT_8,
    ]), KNIGHT_LOCATION);
    this.knight.__pcKind = "knight";
    this.knight.getMovementQueue().setBlockMovement(true).reset();
    this.squire = this.spawnNpc(NpcIdentifiers.SQUIRE_12, GAME_SQUIRE_LOCATION);
    this.squire.__pcKind = "squire";

    PORTALS.forEach((data, index) => {
      const npc = this.spawnNpc(boat.shieldedIds[index], new Location(data.x, data.y, 0));
      npc.setHitpoints(boat.portalHp);
      applyPortalCombatStats(npc, data.key);
      npc.__pcKind = "portal";
      npc.setFlag("combat:no-retaliate");
      const state = { ...data, index, npc, shielded: true, dead: false, hp: boat.portalHp };
      this.portals.set(data.key, state);
      this.portalByNpc.set(npc, state);
    });

    for (const player of players) {
      this.players.set(player, {
        activity: INITIAL_ACTIVITY,
        damage: 0,
        rewardEligible: true,
        sent: new Map()
      });
      moveBetweenAreas(player, this.area, GAME_START.clone());
    }
  }

  knightLocation() {
    return [KNIGHT_LOCATION.getX(), KNIGHT_LOCATION.getY()];
  }

  spawnNpc(id, location) {
    const npc = NPC.create(id, location.clone());
    npc.__skipDefaultRespawn = true;
    this.area.enter(npc);
    this.npcs.add(npc);
    World.getAddNPCQueue().push(npc);
    return npc;
  }

  initializeStructures() {
    RegionManager.loadMapFiles(2656, 2592);
    // By id, the order the map lists them in: closestStandingStructure takes the first of two that are equally near.
    const bases = MapObjects.mapObjects.inArea(GAME_BOUNDS.getX(), GAME_BOUNDS.getY(), GAME_BOUNDS.getX2(), GAME_BOUNDS.getY2(),
      GAME_BOUNDS.height).sort((a, b) => a.getId() - b.getId());
    for (const base of bases) {
      const id = base.getId();
      if (id < STRUCTURE_MIN_ID || id > STRUCTURE_MAX_ID) continue;
      if (id >= ObjectIdentifiers.BARRICADE_6 && id <= ObjectIdentifiers.BARRICADE_14) {
        const shape = (id - ObjectIdentifiers.BARRICADE_6) % 3;
        this.addStructure("barricade", ObjectIdentifiers.BARRICADE_6 + shape, base);
      } else if (id >= ObjectIdentifiers.GATE_120 && id <= ObjectIdentifiers.GATE_123) {
        const closedId = id % 2 === 0 ? id - 1 : id;
        this.addStructure("gate", closedId, base, gateGroupKey(base.getLocation()));
      }
    }
  }

  addStructure(kind, fullId, base, group = null) {
    const object = new GameObject(fullId, base.getLocation().clone(), base.getType(), base.getFace(), this.area);
    ObjectManager.register(object, false);
    this.structures.set(this.structureKey(object), {
      kind,
      object,
      fullId,
      damage: 0,
      maxDamage: kind === "gate" ? 3 : 2,
      open: false,
      baseFace: base.getFace(),
      baseType: base.getType(),
      baseLocation: base.getLocation().clone(),
      group,
    });
  }

  structureKey(object) {
    const location = object.getLocation();
    return `${location.getX()},${location.getY()},${object.getType()}`;
  }

  replaceStructure(state) {
    const old = state.object;
    const damageOffset = state.kind === "gate" ? state.damage * 4 : state.damage * 3;
    const openOffset = state.kind === "gate" && state.open ? 1 : 0;
    const face = state.kind === "gate" && state.open
      ? (state.baseFace + (state.fullId === ObjectIdentifiers.GATE_120 ? 1 : 3)) & 3
      : state.baseFace;
    const location = state.baseLocation.clone();
    if (state.kind === "gate" && state.open) {
      if (location.getX() === 2643) location.addX(-1);
      else if (location.getX() === 2670) location.addX(1);
      else if (location.getY() === 2585) location.addY(-1);
    }
    const replacement = new GameObject(
      state.fullId + damageOffset + openOffset,
      location,
      state.damage >= state.maxDamage ? LocModelType.FLOOR_DECORATION : state.baseType,
      face,
      this.area
    );
    ObjectManager.deregister(old, true);
    this.area.detach(old);
    state.object = replacement;
    ObjectManager.register(replacement, true);
  }

  resetStructures() {
    resetStructures(this.structures, (state) => this.replaceStructure(state));
  }

  cleanupStructures() {
    const objects = [...this.structures.values()].map((state) => state.object);
    for (const object of [...World.getObjects()]) {
      if (object.getPrivateArea?.() === this.area && !objects.includes(object)) objects.push(object);
    }
    for (const state of this.structures.values()) {
      ObjectManager.deregister(state.object, false);
      this.area.detach(state.object);
    }
    // Replacements are registered globally but are not re-added to area.entities;
    // remove any leaked match-owned objects as well (notably offset open gates).
    for (const object of [...World.getObjects()]) {
      if (object.getPrivateArea?.() === this.area) ObjectManager.deregister(object, false);
    }
    for (const object of objects) ObjectManager.perform(object, OperationType.DESPAWN);
    this.structures.clear();
  }

  onPlayerEnter(player) {
    const state = this.players.get(player);
    if (!state || this.ended) return;
    player.setAttribute("pest-control:match", this);
    player.getPacketSender().sendSubInterface(OVERLAY_HUD_UID, GAME_OVERLAY, 1);
    this.updatePlayerOverlay(player, true);
    startSquireDialogue(player, NpcIdentifiers.SQUIRE_12, START_DIALOGUE_EXPRESSION, START_DIALOGUE_TEXT);
  }

  onPlayerLeave(player, logout) {
    closeOverlay(player);
    player.setAttribute("pest-control:match", null);
    if (!this.players.has(player)) return;
    this.players.delete(player);
    if (logout) player.setLocation(this.boat.returnLocation.clone());
    if (!this.ended && this.players.size === 0) this.finish(false, "All players left the island.");
  }

  processOnce() {
    if (this.ended) return;
    const cycle = World.getProcessCycle();
    if (cycle === this.lastCycle) return;
    this.lastCycle = cycle;
    if (this.ending) {
      this.finish(...this.ending);
      return;
    }
    this.elapsedTicks++;
    this.knightLowest = Math.min(this.knightLowest ?? Infinity, this.knight.getHitpoints());

    if (this.knight.getHitpoints() <= 0) {
      this.end(false, KNIGHT_KILLED_TEXT);
      return;
    }
    if ([...this.portals.values()].every((portal) => portal.dead)) {
      this.end(true, "All four portals have been destroyed!");
      return;
    }
    if (this.elapsedTicks >= GAME_TICKS) {
      this.end(true, "The Void Knight completed the ritual!");
      return;
    }

    const nextShieldTick = FIRST_SHIELD_TICK + this.shieldsDropped * SHIELD_INTERVAL_TICKS;
    if (this.shieldsDropped < 4 && this.elapsedTicks >= nextShieldTick) this.dropNextShield();
    if (this.pendingShieldShouts.length > 0) {
      const remaining = [];
      for (const shout of this.pendingShieldShouts) {
        if (this.elapsedTicks >= shout.tick) this.knight.forceChat(shout.text);
        else remaining.push(shout);
      }
      this.pendingShieldShouts = remaining;
    }
    if (this.elapsedTicks % PEST_SPAWN_INTERVAL_TICKS === 0) this.spawnWave();
    if (this.elapsedTicks >= FIRST_ACTIVITY_DECAY_TICK
      && (this.elapsedTicks - FIRST_ACTIVITY_DECAY_TICK) % ACTIVITY_DECAY_INTERVAL_TICKS === 0) {
      for (const state of this.players.values()) {
        state.activity = clampActivity(state.activity - 1);
        if (state.activity === 0) state.rewardEligible = false;
      }
    }
  }

  dropNextShield() {
    const portal = this.portals.get(this.shieldOrder[this.shieldsDropped++]);
    if (!portal || portal.dead || !portal.shielded) return;
    portal.shielded = false;
    portal.npc.setNpcTransformationId(this.boat.unshieldedIds[portal.index]);
    applyPortalCombatStats(portal.npc, portal.key);
    for (const player of this.players.keys()) {
      player.sendMessage(`The ${portal.name} portal shield has dropped!`);
    }
    this.pendingShieldShouts.push({
      tick: this.elapsedTicks + SHIELD_SHOUT_DELAY_TICKS,
      text: `The ${portal.name} portal shield is down!`,
    });
  }

  spawnWave() {
    const live = [...this.portals.values()].filter((portal) => !portal.dead);
    const pests = [...this.npcs].filter((npc) => npc.__pcType && npc.getHitpoints() > 0);
    if (live.length === 0 || pests.length >= MAX_PESTS) return;
    for (let i = 0; i < live.length && pests.length + i < MAX_PESTS; i++) {
      const portal = live[i];
      const type = randomPestType();
      const ids = PEST_IDS[type][this.boat.pestTier];
      const npc = this.spawnNpc(randomOf(ids), new Location(portal.spawnX, portal.spawnY, 0));
      npc.__pcType = type;
      npc.__pcPortal = portal.key;
      npc.__pcNextAction = this.elapsedTicks;
      // Pests move as a horde: other mobiles must not make their static route stall.
      npc.setFlag("movement:walk-through-entities");
      // These pests have a fixed objective. Radius zero disables the generic
      // random-wander coordinator without disabling their explicit routes.
      npc.getMovementCoordinator().setRadius(
        type === "ravager" || type === "splatter" || type === "spinner" ? 0 : 64
      );
      applyPestStats(npc, type, this.boat.pestTier);
    }
  }

  processPest(npc) {
    if (this.ended || !npc.__pcType || npc.getHitpoints() <= 0) return;
    const type = npc.__pcType;
    if (type === "spinner") return this.processSpinner(npc);
    if (type === "splatter" || type === "ravager") return this.processStructurePest(npc, type);

    const target = this.knight;
    if (!target || target.getHitpoints() <= 0) return;

    if (type === "shifter" && this.elapsedTicks >= (npc.__pcNextTeleport || 0)
      && npc.getLocation().getDistance(target.getLocation()) > 1) {
      npc.performGraphic(new Graphic(654));
      npc.moveTo(target.getLocation().clone().add(Math.random() < 0.5 ? 1 : -1, 0));
      npc.performGraphic(new Graphic(654));
      npc.__pcNextTeleport = this.elapsedTicks + 15;
    }
    if (npc.getCombat().getTarget?.() !== target) npc.getCombat().attack(target);
  }

  processSpinner(npc) {
    npc.getCombat().reset();
    const portal = this.portals.get(npc.__pcPortal);
    if (!portal || portal.dead) return;
    const distance = npc.getLocation().getDistance(portal.npc.getLocation());
    if (distance > 3) {
      routePest(npc, portal.x, portal.y);
      return;
    }
    if (this.elapsedTicks < npc.__pcNextAction || portal.npc.getHitpoints() >= this.boat.portalHp) return;
    npc.__pcNextAction = this.elapsedTicks + 4;
    npc.setMobileInteraction(portal.npc);
    npc.performGraphic(new Graphic(658));
    npc.performAnimation(new Animation(3911));
    portal.npc.heal(10 + Math.floor(Math.random() * 11));
  }

  processStructurePest(npc, type) {
    let structure = npc.__pcStructure;
    if (!structure || structure.damage >= structure.maxDamage) {
      structure = this.closestStandingStructure(npc);
      npc.__pcStructure = structure;
    }
    // Wiki (Ravager): attacked, it keeps tearing at a nearby gate or barricade before it fights back.
    // While one stands it neither retaliates nor hunts (npcAggression below), so only this route moves
    // it: a hit re-arming its target walked it one step toward the attacker every other tick.
    const fightsBack = type === "ravager" && !structure;
    npc.setFlag("combat:no-retaliate", !fightsBack);
    if (fightsBack) return;
    npc.getCombat().reset();
    if (!structure) return;
    const distance = npc.getLocation().getDistance(structure.object.getLocation());
    if (distance > 1) {
      const at = structure.object.getLocation();
      routePest(npc, at.getX(), at.getY());
      return;
    }
    if (type === "splatter") {
      this.explodeSplatter(npc);
      npc.setHitpoints(0);
      return;
    }
    if (this.elapsedTicks >= npc.__pcNextAction) {
      npc.__pcNextAction = this.elapsedTicks + 6;
      const animation = npc.getAttackAnim?.();
      if (animation >= 0) npc.performAnimation(new Animation(animation));
      structure.damage = Math.min(structure.maxDamage, structure.damage + 1);
      this.replaceStructure(structure);
    }
  }

  closestPlayer(npc) {
    let closest = null;
    let distance = Infinity;
    for (const player of this.players.keys()) {
      const current = npc.getLocation().getDistance(player.getLocation());
      if (player.getHitpoints() > 0 && current < distance) {
        closest = player;
        distance = current;
      }
    }
    return closest;
  }

  closestStandingStructure(npc) {
    let closest = null;
    let distance = Infinity;
    for (const state of this.structures.values()) {
      if (state.damage >= state.maxDamage) continue;
      const current = npc.getLocation().getDistance(state.object.getLocation());
      if (current < distance) {
        closest = state;
        distance = current;
      }
    }
    return closest;
  }

  handleDamage(player, target, damage) {
    const state = this.players.get(player);
    if (!state || damage <= 0 || target.getPrivateArea?.() !== this.area) return;
    state.damage += damage;
    if (!state.rewardEligible) return;
    const priority = this.portalByNpc.has(target) || SPINNER_IDS.has(target.getId?.());
    state.activity = clampActivity(state.activity + damage * (priority ? 2 : 1));
  }

  handleNpcDeath(npc) {
    if (!this.npcs.has(npc)) return;
    npc.__skipDefaultRespawn = true;
    const portal = this.portalByNpc.get(npc);
    if (portal && !portal.dead) {
      portal.dead = true;
      portal.shielded = false;
      // The heal must not hide a dip below the sampled lowest (a league's "without letting the Void Knight fall below 150").
      this.knightLowest = Math.min(this.knightLowest ?? Infinity, this.knight.getHitpoints());
      this.knight.heal(50);
      this.burstSpinners(portal.key);
      return;
    }
    if (npc.__pcType === "splatter") this.explodeSplatter(npc);
  }

  explodeSplatter(npc) {
    if (npc.__pcExploded) return;
    npc.__pcExploded = true;
    npc.performGraphic(new Graphic(650));
    for (const structure of this.structures.values()) {
      if (structure.damage >= structure.maxDamage
        || structure.object.getLocation().getDistance(npc.getLocation()) > 1) continue;
      structure.damage = Math.min(structure.maxDamage, structure.damage + 1);
      this.replaceStructure(structure);
    }
    for (const player of this.players.keys()) {
      if (player.getLocation().getDistance(npc.getLocation()) <= 1) {
        player.getCombat().getHitQueue().addPendingDamage([
          new HitDamage(5 + Math.floor(Math.random() * 20), HitMask.RED).markAttack(),
        ]);
      }
    }
    for (const other of this.npcs) {
      if (other === npc || other === this.knight || other === this.squire || other.getHitpoints() <= 0) continue;
      if (this.portalByNpc.get(other)?.shielded) continue;
      if (other.getLocation().getDistance(npc.getLocation()) <= 1) {
        other.getCombat().getHitQueue().addPendingDamage([
          new HitDamage(5 + Math.floor(Math.random() * 20), HitMask.RED),
        ]);
      }
    }
  }

  burstSpinners(portalKey) {
    for (const npc of [...this.npcs]) {
      if (npc.__pcType !== "spinner" || npc.__pcPortal !== portalKey || npc.getHitpoints() <= 0) continue;
      npc.performAnimation(new Animation(3911));
      for (const player of this.players.keys()) {
        if (player.getLocation().getDistance(npc.getLocation()) <= 3) {
          player.getCombat().getHitQueue().addPendingDamage([new HitDamage(5, HitMask.GREEN)]);
          player.setPoisonDamage(1);
        }
      }
      npc.setHitpoints(0);
    }
  }

  handleObject(player, object, clickType) {
    const id = object.getId();
    if (id === ObjectIdentifiers.LADDER_174) {
      const at = object.getLocation();
      const face = object.getFace();
      const px = player.getLocation().getX();
      const py = player.getLocation().getY();
      const down = (face === 1 && px < at.getX()) || (face === 3 && px > at.getX()) || (face === 0 && py < at.getY());
      player.climb(down, down
        ? new Location(face === 0 ? at.getX() : face === 1 ? at.getX() + 1 : at.getX() - 1, face === 0 ? at.getY() + 1 : at.getY(), 0)
        : new Location(face === 1 ? at.getX() - 1 : face === 3 ? at.getX() + 1 : at.getX(), face === 0 ? at.getY() - 1 : at.getY(), 0));
      return true;
    }

    const state = [...this.structures.values()].find((entry) => entry.object.getId() === id
      && entry.object.getLocation().equals(object.getLocation()));
    if (!state) return false;

    if (state.kind === "gate" && clickType === 1 && state.damage >= state.maxDamage) {
      player.sendMessage(DESTROYED_GATE_MESSAGE);
      return true;
    }
    // rsprox-4025 t264 (gate at damaged_2): only a gate at damage 0 or 1 can still be moved.
    if (state.kind === "gate" && clickType === 1 && state.damage >= state.maxDamage - 1) {
      player.sendMessage(DAMAGED_GATE_MESSAGE);
      return true;
    }
    if (state.kind === "gate" && clickType === 1) {
      const open = !state.open;
      for (const part of this.structures.values()) {
        if (part.kind !== "gate" || part.group !== state.group) continue;
        // Live moves only the leaf that can move (rsprox-4025 ticks 752-754): a damaged_2
        // or destroyed partner stays as it is when the healthier leaf is clicked.
        if (part.damage >= part.maxDamage - 1) continue;
        part.open = open;
        this.replaceStructure(part);
      }
      player.getPacketSender().sendSoundEffect(open ? GATE_OPEN_SOUND : GATE_CLOSE_SOUND, 1, 0);
      return true;
    }
    if (clickType === 3 && state.damage > 0) {
      const inventory = player.getInventory();
      if (!holdsHammer(pluginApi.core, player)) {
        player.sendMessage(NO_HAMMER_MESSAGE);
        return true;
      }
      if (!inventory.contains(ItemIdentifiers.LOGS)) {
        player.sendMessage(NO_LOGS_MESSAGE);
        return true;
      }
      inventory.delete(ItemIdentifiers.LOGS, 1);
      player.performAnimation(new Animation(holdsImcandoHammer(pluginApi.core, player) ? IMCANDO_REPAIR_ANIMATION : REPAIR_ANIMATION));
      player.getPacketSender().sendSoundEffect(REPAIR_SOUND, 1, 0);
      state.damage--;
      this.replaceStructure(state);
      player.getSkillManager().addExperiences(Skill.CRAFTING, 5);
      const activity = this.players.get(player);
      if (activity?.rewardEligible) activity.activity = clampActivity(activity.activity + REPAIR_ACTIVITY);
      return true;
    }
    return false;
  }

  updatePlayerOverlay(player, force = false) {
    const state = this.players.get(player);
    if (!state) return;
    const sender = player.getPacketSender();
    const send = (key, value, action) => {
      if (!force && state.sent.get(key) === value) return;
      state.sent.set(key, value);
      action();
    };
    const timeText = formatMatchTime(GAME_TICKS - this.elapsedTicks);
    const knightHp = Math.max(0, this.knight.getHitpoints());
    send("time", timeText, () => sender.sendString(timeText, (GAME_OVERLAY << 16) | 5));
    send("knight", knightHp, () => sender.sendString(String(knightHp), (GAME_OVERLAY << 16) | 6));
    if (knightHp > 0) {
      const colour = hpColour(knightHp);
      send("knight-colour", colour, () => sender.sendInterfaceColour((GAME_OVERLAY << 16) | 6, colour));
    }
    send("damage", state.damage, () => sender.sendString(String(state.damage), (GAME_OVERLAY << 16) | 7));
    send("activity", state.activity, () => sender.sendVarbit(ACTIVITY_VARBIT, state.activity));
    for (const portal of this.portals.values()) {
      if (!portal.shielded) {
        send(`portal-shield-${portal.index}`, true, () => sender.sendInterfaceDisplayState((GAME_OVERLAY << 16) | (26 + portal.index * 2), true));
      }
      const hp = portal.dead ? 0 : Math.max(0, portal.npc.getHitpoints());
      send(`portal-hp-${portal.index}`, hp, () => sender.sendString(String(hp), (GAME_OVERLAY << 16) | (PORTAL_HEALTH_LINE + portal.index)));
      if (hp > 0) {
        const colour = hpColour(hp);
        send(`portal-colour-${portal.index}`, colour, () => sender.sendInterfaceColour((GAME_OVERLAY << 16) | (PORTAL_HEALTH_LINE + portal.index), colour));
      } else if (portal.dead) {
        // Live unhides pest_status_port1..4 (408:13-16) on portal death and never writes 408:17-20.
        send(`portal-dead-${portal.index}`, true, () => sender.sendInterfaceDisplayState((GAME_OVERLAY << 16) | (13 + portal.index), false));
      }
    }
  }

  /**
   * The game is decided: the jingle plays now, and again as everyone is moved to the jetty a tick later (won: rsprox
   * 241/911525 t286-287 and t711-712, 237/4006 t284-285; lost: 237/4040 t491-492).
   */
  end(won, reason) {
    this.ending = [won, reason];
    for (const player of this.players.keys()) player.getPacketSender().sendJingle(won ? WIN_JINGLE : LOSS_JINGLE);
  }

  finish(won, reason) {
    if (this.ended) return;
    this.ended = true;
    this.resetStructures();
    const players = [...this.players.keys()];
    for (const player of players) {
      const state = this.players.get(player);
      const rewarded = won && state.rewardEligible && state.activity >= MIN_REWARD_ACTIVITY;
      let commendations = 0;
      let totalPoints = 0;
      if (rewarded) {
        commendations = commendationsFor(player, this.boat.points);
        // "pest-control:won" { player, boat }: a game won and rewarded (a league's "Complete a game of Novice Pest Control"; `knightLowest`, the Void Knight's lowest hitpoints in it, for "without letting the Void Knight fall below 150").
        pluginApi.emitCustomEvent("pest-control:won", { player, boat: this.boat.key, knightLowest: this.knightLowest ?? Infinity });
        setPoints(player, getPoints(player) + commendations);
        totalPoints = getPoints(player);
      }
      restorePlayer(player);
      closeOverlay(player);
      player.setAttribute("pest-control:match", null);
      this.players.delete(player);
      releaseMatchPlayer(player, this.area, this.boat);
      if (rewarded) {
        // Given on the jetty: with a full pack they fall at the player's feet, which must not be in the closing match.
        const coins = player.getSkillManager().getCombatLevel() * 10;
        player.getInventory().forceAdd(player, new Item(ItemIdentifiers.COINS, coins));
      }
      if (won) {
        player.getPacketSender().sendJingle(WIN_JINGLE);
        if (rewarded) {
          startSquireDialogue(
            player,
            this.boat.squireId,
            WIN_DIALOGUE_EXPRESSION,
            `Congratulations! You managed to destroy all the portals! We've awarded you ${commendations} Void Knight Commendation points. Please also accept these coins as a reward.`,
            `<col=000080>You now have <col=800000>${totalPoints}<col=000080> Void Knight Commendation points! You can speak to a Void Knight to exchange your points for rewards.`
          );
        } else {
          startStatementDialogue(player, LACK_OF_ZEAL_TEXT);
        }
      } else {
        player.getPacketSender().sendJingle(LOSS_JINGLE);
        startSquireDialogue(player, NpcIdentifiers.SQUIRE_12, LOSS_DIALOGUE_EXPRESSION, reason || KNIGHT_KILLED_TEXT);
      }
    }
    this.cleanupStructures();
    this.area.destroy();
    this.cleanupNpcs();
    this.onFinished(this);
  }

  cleanupNpcs() {
    cleanupMatchNpcs(this.npcs, World);
  }
}

class PestControlWaitingArea extends Area {
  constructor(state) {
    super([state.boat.waitingBounds]);
    this.state = state;
  }

  getName() { return `${this.state.boat.name} Pest Control lander`; }
  hidesFollowers() { return true; }
  followerRefusal = FOLLOWER_LINE;
  followerRefusalBox = true;

  postEnter(mobile) {
    if (!mobile.isPlayer?.()) return;
    const player = mobile.getAsPlayer();
    if (!this.state.queue.includes(player)) this.state.queue.push(player);
    const sender = player.getPacketSender();
    sender.sendSubInterface(OVERLAY_HUD_UID, LANDER_OVERLAY, 1);
    sender.sendInterfaceAnimation((LANDER_OVERLAY << 16) | 7, LANDER_BANNER_ANIMATION);
    sender.sendString(this.state.boat.name, (LANDER_OVERLAY << 16) | 20);
    this.updateOverlay(player);
  }

  postLeave(mobile) {
    if (!mobile.isPlayer?.()) return;
    const player = mobile.getAsPlayer();
    const index = this.state.queue.indexOf(player);
    if (index !== -1) this.state.queue.splice(index, 1);
    closeOverlay(player);
    if (this.state.queue.length < MIN_PLAYERS) Object.assign(this.state, { countdown: LANDER_WAIT_TICKS, countedAt: null });
  }

  process(mobile) {
    if (!mobile.isPlayer?.()) return;
    this.state.processOnce();
    if (mobile.getArea?.() === this) this.updateOverlay(mobile.getAsPlayer());
  }

  updateOverlay(player) {
    const count = this.state.queue.length;
    const sender = player.getPacketSender();
    sender.sendString(count >= MIN_PLAYERS ? `Next Departure: ${formatTicks(this.state.countdown)}` : "Next Departure: --", (LANDER_OVERLAY << 16) | 3);
    sender.sendString(`Players Ready: ${count}`, (LANDER_OVERLAY << 16) | 4);
    sender.sendString(`Pest Points: ${getPoints(player)}`, (LANDER_OVERLAY << 16) | 5);
  }
}

class PestControlOutpostArea extends Area {
  constructor() { super([OUTPOST]); }
  getName() { return "Void Knights' Outpost"; }
}

function createPestControl(api) {
  const matches = new Set();
  const stateByBoat = new Map();
  const boatByGangplank = new Map(BOATS.map((boat) => [boat.gangplankId, boat]));
  const boatByExit = new Map(BOATS.map((boat) => [boat.exitId, boat]));

  for (const boat of BOATS) {
    const state = {
      boat,
      queue: [],
      countdown: LANDER_WAIT_TICKS,
      lastCycle: -1,
      countedAt: null,
      processOnce() {
        const cycle = World.getProcessCycle();
        if (cycle === this.lastCycle) return;
        this.lastCycle = cycle;
        this.queue = this.queue.filter((player) => player?.isRegistered?.() !== false && player.getArea?.() === this.area);
        if (this.queue.length >= MAX_PLAYERS) return this.launch();
        if (this.queue.length < MIN_PLAYERS) {
          this.countedAt = null;
          return;
        }
        // Not one a look: players the server leaves idle (bots nobody watches) are not processed every tick.
        this.countdown -= this.countedAt === null ? 1 : cycle - this.countedAt;
        this.countedAt = cycle;
        if (this.countdown <= 0) this.launch();
      },
      launch() {
        if (this.queue.length < MIN_PLAYERS) return;
        const players = boardingParty(this.queue);
        const boarding = new Set(players);
        this.queue = this.queue.filter((player) => !boarding.has(player));
        Object.assign(this, { countdown: LANDER_WAIT_TICKS, countedAt: null });
        const match = new PestControlMatch(boat, players, (finished) => matches.delete(finished));
        matches.add(match);
      },
    };
    state.area = new PestControlWaitingArea(state);
    stateByBoat.set(boat.key, state);
  }

  const outpostArea = new PestControlOutpostArea();
  AreaManager.areas.push(...[...stateByBoat.values()].map((state) => state.area), outpostArea);

  function joinBoat(player, boat) {
    const combatLevel = player.getSkillManager().getCombatLevel();
    if (combatLevel < boat.level) {
      startStatementDialogue(player, `You need a combat level of ${boat.level} to use this lander.`);
      return;
    }
    // Wiki (Pest Control): "the squire will not let you board a boat while in possession of 4,000 points". Points won
    // past that would be lost. The words are ours; no transcript or recording has his.
    if (getPoints(player) >= Rewards.MAX_COMMENDATIONS) {
      startStatementDialogue(player, "You can't board the lander while you have 4,000 commendation points.");
      return;
    }
    if (HiddenPets.refuses(api, player)) {
      startStatementDialogue(player, "You cannot enter the lander with a follower."); // rsprox 237/04031 tick 101
      return;
    }
    if (Entering.refused(player)) return;
    player.getPacketSender().sendSoundEffect(BOARD_SOUND, 5, 0);
    const state = stateByBoat.get(boat.key);
    moveBetweenAreas(player, state.area, boat.waitingLocation.clone());
  }

  api.onPlayerLogin(({ player }) => {
    if (GAME_BOUNDS.inside(player.getLocation())) player.moveTo(OUTPOST_RETURN.clone());
  });

  api.onObjectInteraction((event) => {
    const boat = boatByGangplank.get(event.objectId);
    if (boat) {
      joinBoat(event.player, boat);
      event.handled = true;
      return;
    }
    const exitBoat = boatByExit.get(event.objectId);
    if (exitBoat && event.player.getArea?.() === stateByBoat.get(exitBoat.key).area) {
      event.player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, LEAVE_LANDER_MESSAGE);
      event.player.moveTo(exitBoat.returnLocation.clone());
      event.handled = true;
      return;
    }
    const match = event.player.getAttribute?.("pest-control:match");
    if (match instanceof PestControlMatch && match.handleObject(event.player, event.object, event.clickType)) event.handled = true;
  });

  api.onNpcInteraction("Void Knight", { Exchange: exchangeRewards });
  api.onInterfaceActionButton(Rewards.CONFIRM_UID, Rewards.confirmReward);
  api.onNpcInteraction("Squire", { "Talk-to": talkToMatchSquire, Leave: leaveMatch });
  api.onCustomEvent("escape-crystal:escape", escapeCrystal);
  api.onCustomEvent("npc-dialogue:action", squireDialogueLeave);

  api.onCanAttack((event) => {
    const player = event.attacker?.getAsPlayer?.();
    const match = player?.getAttribute?.("pest-control:match");
    if (!(match instanceof PestControlMatch)) return;
    const target = event.target?.getAsNpc?.();
    if (!target || target.getPrivateArea?.() !== match.area) return;
    if (target === match.knight || target === match.squire) {
      event.allow = false;
      event.message = "You cannot attack the Void Knights.";
      return;
    }
    const portal = match.portalByNpc.get(target);
    if (portal?.shielded) {
      event.allow = false;
      event.message = "The portal is protected by a magical shield.";
    }
  });

  api.onPlayerDealtDamage(({ player, target, hit }) => {
    const match = player.getAttribute?.("pest-control:match");
    if (match instanceof PestControlMatch) match.handleDamage(player, target, hit.getTotalDamage());
  });

  api.onNpcDeath(({ npc }) => {
    const area = npc.getPrivateArea?.();
    if (area instanceof PestControlMatchArea) area.match.handleNpcDeath(npc);
  });

  // Players whose death began in a match. A game that ends during the death animation moves them to the outpost and
  // clears the match, and the death then dropped their items there: Pest Control is a safe minigame (as LMS guards).
  // Every death starts here, so one begun outside a match drops a mark an earlier death left (a death another hook
  // handled first, or one that never finished): only the death that began in the game is safe.
  api.onPlayerBeforeDeath((event) => {
    if (event.player.getAttribute?.("pest-control:match") instanceof PestControlMatch) dyingInMatch.add(event.player);
    else dyingInMatch.delete(event.player);
  });

  api.onPlayerDeath((event) => {
    const match = event.player.getAttribute?.("pest-control:match");
    const diedInMatch = dyingInMatch.delete(event.player);
    if (!(match instanceof PestControlMatch)) {
      // The game ended while they were dying: they are at the outpost already, and stay there.
      if (diedInMatch) {
        restorePlayer(event.player);
        event.handled = true;
      }
      return;
    }
    restorePlayer(event.player);
    event.player.moveTo(GAME_START.clone());
    event.handled = true;
  });

  // A relic may have called off the death that left the mark, so a preview goes by the match alone.
  api.onShouldDropItemsOnDeath((event) => {
    if (event.player.getAttribute?.("pest-control:match") instanceof PestControlMatch || !event.preview && dyingInMatch.has(event.player)) {
      event.shouldDrop = false;
    }
  });

  api.onCanTeleport((event) => {
    if (!(event.player.getAttribute?.("pest-control:match") instanceof PestControlMatch)) return;
    // rsprox 4031: a teleport attempt in a match is refused with this message box (229:3 text, 229:4 Continue).
    startStatementDialogue(event.player, "The Void Knight's magic seems to block your teleport!");
    event.allow = false;
  });

  api.onSpellDisabled((event) => {
    if (!(event.player.getAttribute?.("pest-control:match") instanceof PestControlMatch)) return;
    if (event.spellId === 1162 || event.spellId === 1178) {
      // rsprox 4031: refused with this message, no cast.
      event.player.sendMessage("There are more pressing matters at hand than alchemy!");
      event.disabled = true;
    }
  });
}

function exchangeRewards({ player }) {
  if (!OUTPOST.inside(player.getLocation())) return false;
  Rewards.openRewards(player);
}

function talkToMatchSquire({ player, npc }) {
  const match = player.getAttribute?.("pest-control:match");
  if (!(match instanceof PestControlMatch) || npc !== match.squire) return false;
  pluginApi.emitCustomEvent("npc-dialogue:start", { player, npc, npcId: npc.getId(), variant: MATCH_SQUIRE_DIALOGUE });
}

/** The Squire's Leave option: two ticks after the op reaches him (rsprox_transcripts/237/04031.txt
 * 611 to 613, 04040.txt 563 to 565, each from the tick the player steps next to him). */
const LEAVE_OPTION_TICKS = 2;
/** "I want to leave.": the tick after the last line closes (rsprox_transcripts/237/04030.txt 69 to 70). */
const LEAVE_DIALOGUE_TICKS = 1;

/** Off the island to the player's own boat's jetty, `ticks` after the order (neither way sends a message). */
function leaveIslandAfter(player, match, ticks) {
  pluginApi.core.TaskManager.submit(new pluginApi.core.CountdownTask(player, ticks, () => {
    if (player.getAttribute?.("pest-control:match") !== match || !match.players.has(player)) return;
    match.area.leave(player, false);
    player.moveTo(match.boat.returnLocation.clone());
  }));
}

function leaveMatch({ player, npc }) {
  const match = player.getAttribute?.("pest-control:match");
  if (!(match instanceof PestControlMatch) || npc !== match.squire) return false;
  leaveIslandAfter(player, match, LEAVE_OPTION_TICKS);
}

/** The in-game Squire's "I want to leave." ends with the island left, as his Leave option does. */
function squireDialogueLeave(action) {
  if (action.stepId !== MATCH_SQUIRE_LEAVE_STEP) return;
  const match = action.player?.getAttribute?.("pest-control:match");
  if (!(match instanceof PestControlMatch)) return;
  action.handled = true;
  leaveIslandAfter(action.player, match, LEAVE_DIALOGUE_TICKS);
}

/**
 * The escape crystal in a match (Wiki: Escape crystal, "Where it works"): off the island as the
 * Squire's Leave takes the player, back to the outpost. The shared EscapeCrystal plugin decides
 * when it fires and uses it up (`escape-crystal:escape`).
 */
function escapeCrystal(request) {
  const match = request.handled ? null : request.player.getAttribute?.("pest-control:match");
  if (!(match instanceof PestControlMatch)) return;
  request.handled = true;
  match.area.leave(request.player, false);
  request.player.moveTo(match.boat.returnLocation.clone());
  request.escaped = true;
}

/** Playable encounter IDs, read without starting a run or rolling rewards. */
function describeEncounters({ npcIds }) {
  for (const id of Object.values(PEST_IDS).flat(2)) npcIds.add(id);
  for (const boat of BOATS) for (const id of boat.unshieldedIds) npcIds.add(id);
}

module.exports = {
  name: "PestControl",
  description: "Adds Pest Control: novice, intermediate and veteran boats, portals, void knight defence, commendation points, the Squire's shop, the Dodgy Squire's Void kit buy-back, the outpost's score board of wins per lander and the Void seal's Rub.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    AreaManager = api.getAreaManager();
    ObjectManager = api.getObjectManager();
    RegionManager = api.getRegionManager();
    World = api.getWorld();
    pluginApi = api;
    Rewards.initRewards(api);
    Scores.attachScores(api);
    api.registerNpcCombatMethodProvider(DEFILER_IDS, DefilerCombatMethod);
    api.registerNpcCombatMethodProvider(TORCHER_IDS, TorcherCombatMethod);
    api.onServerStartup(announceToGrouping);
    createPestControl(api);
    VoidSeal(api);
    DodgySquire(api, Rewards);
  },
  /** The game's own places, for its facts (Facts.PestControl). */
  places: () => ({ BOATS, PORTALS, GAME_BOUNDS, KNIGHT_LOCATION, MIN_PLAYERS, GAME_OVERLAY, PORTAL_HEALTH_LINE, TORCHER_REACH }),
  _test: {
    BOATS,
    commendationsFor,
    PEST_IDS,
    applyPestStats,
    PORTAL_ORDERS,
    choosePortalOrder,
    clampActivity,
    boardingParty,
    moveBetweenAreas,
    DefilerCombatMethod,
    TorcherCombatMethod,
    PestControlMatch,
    gateGroupKey,
    escapeCrystal,
    releaseMatchPlayer,
    talkToMatchSquire,
    leaveMatch,
    squireDialogueLeave,
    cleanupMatchNpcs,
    resetStructures,
    constants: {
      LANDER_OVERLAY,
      LANDER_BANNER_ANIMATION,
      GAME_OVERLAY,
      ACTIVITY_VARBIT,
      MIN_PLAYERS,
      MAX_PLAYERS,
      FIRST_SHIELD_TICK,
      SHIELD_INTERVAL_TICKS,
      SHIELD_SHOUT_DELAY_TICKS,
      HP_COLOUR_GREEN,
      HP_COLOUR_RED,
      LOW_HP_THRESHOLD,
      WIN_JINGLE,
      LOSS_JINGLE,
      START_DIALOGUE_EXPRESSION,
      WIN_DIALOGUE_EXPRESSION,
      LOSS_DIALOGUE_EXPRESSION,
    },
    formatMatchTime,
    hpColour,
  },
};
