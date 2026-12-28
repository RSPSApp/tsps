/**
 * Lock-picking doors that nothing answered (issue #5744). Each is a cache loc named "Door" with Open and Pick-lock,
 * so a click did nothing at all. Wiki pages: https://oldschool.runescape.wiki/w/Door_(Magic_axe_hut),
 * /w/Door_(Pirates%27_Hideout), /w/Door_(East_Ardougne) and /w/Door_(Chaos_Druid_Tower).
 *
 * | Door | Loc | Thieving | XP | Lockpick |
 * | --- | --- | --- | --- | --- |
 * | Magic axe hut (3190,3957 and 3191,3963) | 11726 | 32 | 22.5 | yes |
 * | Pirates' Hideout (3038,3956, 3041,3959, 3044,3956) | 11727 | 39 | 35 | yes |
 * | East Ardougne house, north wall (2674,3305) | 11719 | 1 | 3.8 | no |
 * | East Ardougne house, south wall (2674,3304) | 11720 | 16 | 15 | no |
 * | Chaos Druid Tower (2565,3356) | 11723 | 46 | 37.5 | no |
 * | Ardougne Sewers gate (2655,9714 and 2655,9715), from the west | 11722, 11721 | 31 | 25 | no |
 *
 * The cache also places the East Ardougne pair at 3378,5929 and 3378,5928, with the same rotations; they are kept alike.
 *
 * Every page: a failed pick is retried by clicking again, and a door needs no picking from the inside. The East
 * Ardougne page says a door opened from the inside "will just open if attempted, displaying the message The door
 * is already unlocked." (taken for every door here but the H.A.M. storerooms', below). The Chaos Druid Tower door
 * rolls twice: a trap first, which deals 6% of maximum Hitpoints when it goes off, then the lock.
 *
 * The chances are the pages' charts, each as a roll out of 256 at two levels and linear between them: axe hut 25
 * at level 1 and 176 at 99, Pirates' Hideout 13 and 88, East Ardougne south 33 and 251 (the page gives no chart for the
 * north door; Ours: the same one), Chaos Druid Tower lock 9 and 76, its trap disarm 221 at level 1 rising to every
 * roll at 58. No rsprox capture touches these doors (a search of every local recording for OpLoc on these ids finds none).
 *
 * Ours, for the doors no recording touches: every message below except the inside one, the pick animation (the one
 * Pyramid Plunder's and the Forthos door's Pick-lock use), the unlock resolving on the click, the level being the
 * current (boostable) one, and Open from outside answering "The door is locked." (Yanille's door says the same).
 *
 * The Ardougne Sewers gate (https://oldschool.runescape.wiki/w/Gate_(Ardougne_Sewers), "Gate" with Open and
 * Pick-lock; chart 16 at level 1 and 100 at 99) is locked going east, towards the Rat Pits. rsprox capture 1625
 * (rev 226) has it: Open from the west plays synth 2402 with "The door is locked." (tick 1999); Pick-lock plays 2402,
 * "You attempt to pick the lock." (spam) and "You manage to pick the lock." with 25 XP in the same tick and no
 * animation, then the gate lets the player through (tick 2003); Open from the east says "You go through the door."
 * (spam) as it opens (tick 2512). The gate's swap and crossing are objects/Doors.plugin.js's pass-through gates.
 * Ours: the failure line and the inside Pick-lock reply are the doors' ones, and a failed pick plays 2402 too
 * (only a success is captured).
 *
 * The H.A.M. storerooms' doors (https://oldschool.runescape.wiki/w/Door_(H.A.M._Storerooms), loc 15759 at 2567,5192,
 * 2567,5198, 2576,5192 and 2576,5198, the rooms behind them inside): level 23, 3.8 XP and 0.5 XP on a failure; chart 10
 * at level 1 and 254 at 99, or 60 and 300 with a lockpick, which is not needed. Videos (YouTube, 2021
 * https://www.youtube.com/watch?v=HTsAXRUkAhU, 2023 https://www.youtube.com/watch?v=m8FpSbzquxo and 2026
 * https://www.youtube.com/watch?v=DV69LjVXl60): from the room Open walks out with "The door opens easily from this
 * side." (YouTube, 2026, 27:29); from outside Open says "The door is locked." (YouTube, 2021, 10:30); a pick resolves
 * about five ticks after the player arrives, with "You attempt to pick the lock on the door." and "You pick the lock on
 * the door." together, both game messages, then the door swings open, the player walks through and it shuts about two
 * ticks later (YouTube, 2023, 2:41-2:47, the chat's Game filter on "Filtered" at 2:42); in combat a pick is refused
 * with "You can't pick the lock during combat." (YouTube, 2021, 1:54). The cache has no open loc for them:
 * objects/Doors.plugin.js swings each one open as a pass-through gate, and while it stands open its leaf on the
 * corridor tile answers as the door (`LEAVES`). Ours: a pick on the leaf, made from beside the corridor tile, steps the
 * player onto that tile when it succeeds and through the doorway a tick later (a tick after the step lands, if the door
 * swinging open again holds it up), since a door is crossed straight through its doorway, never across the wall's
 * corner. Ours: Pick-lock from the room walks out with the same line as Open, since the videos only show Open there.
 * Ours: a click or a step during the five ticks drops the pick, as it ends any of the player's keyed actions. Ours: the
 * combat check runs again when the pick comes due, since a pick refused in a fight at the click should not go through
 * in one begun during the five ticks. Ours: the failure line and the animation on the click are the other doors', since
 * no recording of a failed pick or of the animation is known. A try from outside (Open or Pick-lock) is told to content
 * as "thieving:locked-door" { player, object, option } on the click: a patrolling storeroom guard who sees it warns the
 * player and attacks (DeathToTheDorgeshuun's storeroom). A pick refused in combat is no try and tells nobody.
 *
 * Not done: Ross' House (40178) and the Monkey Madness II door (28783). The wiki pages give their charts but not
 * which side is "inside", and the last has no page. The H.A.M. Hideout jail door (5501) is HamHideout.Thieving.js's.
 */
const LOCKPICK_ITEM = "LOCKPICK";
const PICK_ANIMATION = "human_pickuptable";
const MESSAGE = Object.freeze({
  LEVEL: (level) => `You need a Thieving level of ${level} to pick this lock.`,
  LOCKPICK: "You need a lockpick to pick this lock.",
  FAIL: "You fail to pick the lock.",
  PICKED: "You manage to pick the lock.",
  LOCKED: "The door is locked.",
  UNLOCKED: "The door is already unlocked.",
  TRAP: "You trigger a trap and take damage.",
});

/** A door's chart: a roll out of 256 at two levels, linear between and flat outside. */
const chart = (lowLevel, lowRoll, highLevel, highRoll) => Object.freeze({ lowLevel, lowRoll, highLevel, highRoll });
const HUT = Object.freeze({ level: 32, xp: 22.5, lockpick: true, chance: chart(1, 25, 99, 176) });
const HIDEOUT = Object.freeze({ level: 39, xp: 35, lockpick: true, chance: chart(1, 13, 99, 88) });
const ARDOUGNE_NORTH = Object.freeze({ level: 1, xp: 3.8, lockpick: false, chance: chart(1, 33, 99, 251) });
const ARDOUGNE_SOUTH = Object.freeze({ level: 16, xp: 15, lockpick: false, chance: chart(1, 33, 99, 251) });
/** Wiki: the trap rolls first (no level needed, every roll from level 58) and deals 6% of maximum Hitpoints. */
const DRUID_TOWER = Object.freeze({
  level: 46, xp: 37.5, lockpick: false, chance: chart(1, 9, 99, 76),
  trap: Object.freeze({ disarm: chart(1, 221, 58, 256), damage: 0.06 }),
});
/** Wiki level, XP and chart; rsprox 1625: the lock sound, the attempt and inside lines, no pick animation. */
const SEWER_GATE = Object.freeze({
  level: 31, xp: 25, lockpick: false, chance: chart(1, 16, 99, 100),
  sound: 2402, animation: false, attempt: "You attempt to pick the lock.", through: "You go through the door.",
});
/**
 * Wiki: a lockpick raises the chance without being needed, and a failure pays 0.5 XP. The videos: the lines, the
 * attempt line as a game message (`channel`), the five-tick pick (`delay`) and the refusal in combat.
 */
const STOREROOM = Object.freeze({
  level: 23, xp: 3.8, failXp: 0.5, lockpick: false, chance: chart(1, 10, 99, 254),
  lockpickChance: chart(1, 60, 99, 300), delay: 5, attempt: "You attempt to pick the lock on the door.",
  channel: "game", picked: "You pick the lock on the door.", inside: "The door opens easily from this side.",
  combat: "You can't pick the lock during combat.",
});

/**
 * One row a placement ("id,x,y,z"): the Wiki door, and the two tiles either side of its wall. A player closer to
 * `inside` than to `outside` is inside and needs no lock-picking.
 */
const DOORS = new Map([
  ["11726,3190,3957,0", { door: HUT, inside: [3190, 3958], outside: [3190, 3957] }],
  ["11726,3191,3963,0", { door: HUT, inside: [3191, 3962], outside: [3191, 3963] }],
  ["11727,3038,3956,0", { door: HIDEOUT, inside: [3038, 3956], outside: [3037, 3956] }],
  ["11727,3041,3959,0", { door: HIDEOUT, inside: [3041, 3959], outside: [3041, 3960] }],
  ["11727,3044,3956,0", { door: HIDEOUT, inside: [3044, 3956], outside: [3045, 3956] }],
  ["11719,2674,3305,0", { door: ARDOUGNE_NORTH, inside: [2674, 3305], outside: [2674, 3306] }],
  ["11720,2674,3304,0", { door: ARDOUGNE_SOUTH, inside: [2674, 3304], outside: [2674, 3303] }],
  ["11719,3378,5929,0", { door: ARDOUGNE_NORTH, inside: [3378, 5929], outside: [3378, 5930] }],
  ["11720,3378,5928,0", { door: ARDOUGNE_SOUTH, inside: [3378, 5928], outside: [3378, 5927] }],
  ["11723,2565,3356,0", { door: DRUID_TOWER, inside: [2565, 3356], outside: [2564, 3356] }],
  ["11722,2655,9714,0", { door: SEWER_GATE, inside: [2656, 9714], outside: [2655, 9714] }],
  ["11721,2655,9715,0", { door: SEWER_GATE, inside: [2656, 9715], outside: [2655, 9715] }],
  ["15759,2567,5192,0", { door: STOREROOM, inside: [2567, 5192], outside: [2566, 5192] }],
  ["15759,2567,5198,0", { door: STOREROOM, inside: [2567, 5198], outside: [2566, 5198] }],
  ["15759,2576,5192,0", { door: STOREROOM, inside: [2576, 5192], outside: [2577, 5192] }],
  ["15759,2576,5198,0", { door: STOREROOM, inside: [2576, 5198], outside: [2577, 5198] }],
]);
/**
 * The storeroom doors' leaves while they stand swung open (objects/Doors.plugin.js): the door's own loc on the corridor
 * tile, which answers as the door, so a try on it from the corridor meets the lock.
 */
const LEAVES = new Map([...DOORS].filter(([, placement]) => placement.door === STOREROOM).map(([key, placement]) => {
  const [id, x, y, z] = key.split(",");
  return [[id, placement.outside[0], y, z].join(","), placement];
}));

let api;
let core;
/** Players whose unlock is opening the door: the "door:toggle" check below must let that Open through. */
const OPENERS = new WeakSet();
/** The unit's rolls; tests replace it. */
let random = Math.random;

const keyOf = (object) => {
  const at = object.getLocation();
  return `${object.getId()},${at.getX()},${at.getY()},${at.getZ()}`;
};

const placementOf = (object) => object && (DOORS.get(keyOf(object)) ?? LEAVES.get(keyOf(object)));

const distance = (from, tile) => Math.abs(from.getX() - tile[0]) + Math.abs(from.getY() - tile[1]);

function isInside(player, placement) {
  const at = player.getLocation();
  return distance(at, placement.inside) < distance(at, placement.outside);
}

/** A chart's roll out of 256 at a level: linear between its two levels, flat outside them. */
function rollAt(level, { lowLevel, lowRoll, highLevel, highRoll }) {
  const along = (Math.max(lowLevel, Math.min(highLevel, level)) - lowLevel) / (highLevel - lowLevel);
  return lowRoll + (highRoll - lowRoll) * along;
}

function spam(player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

function lockSound(player, door) {
  if (door.sound != null) core.Sounds.sendSound(player, new core.Sound(door.sound, 1, 0, 0));
}

function successChance(door, level, lockpick = false) {
  const chance = lockpick && door.lockpickChance ? door.lockpickChance : door.chance;
  return Math.max(0, Math.min(256, rollAt(level, chance))) / 256;
}

/** "thieving:locked-door" { player, object, option }: a try at the door from outside. */
function tried(player, object, option) {
  api.emitCustomEvent("thieving:locked-door", { player, object, option });
}

function open(player, object) {
  const request = { player, object, objectId: object.getId(), location: object.getLocation(), handled: false };
  OPENERS.add(player);
  try {
    api.emitCustomEvent("door:open", request);
  } finally {
    OPENERS.delete(player);
  }
  return request.handled;
}

/** The Chaos Druid Tower's trap: it goes off when the disarm roll fails. */
function springTrap(player, door, level) {
  if (!door.trap) return;
  const disarmed = { player, success: random() * 256 < rollAt(level, door.trap.disarm) };
  api.emitCustomEvent("thieving:roll", disarmed);
  if (disarmed.success) return;
  const skills = player.getSkillManager();
  const damage = Math.floor(skills.getMaxLevel(core.Skill.HITPOINTS) * door.trap.damage);
  player.sendMessage(MESSAGE.TRAP);
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED)]);
}

/**
 * Through the door. A pick on a storeroom door's swung leaf is made from beside its corridor tile: the player steps
 * onto that tile first and goes through a tick later, so the walk goes straight through the doorway. A step held up
 * (the door swung open across it again) keeps the crossing waiting while the player stands where they picked.
 */
function goThrough(player, object, placement) {
  const [x, y] = placement.outside;
  const at = player.getLocation();
  if (!LEAVES.has(keyOf(object)) || (at.getX() === x && at.getY() === y)) {
    open(player, object);
    return;
  }
  const queue = player.getMovementQueue();
  queue.reset();
  queue.addSteps(new core.Location(x, y, at.getZ()));
  const cross = () => {
    if (!player.isRegistered()) return;
    const now = player.getLocation();
    if (now.getX() === x && now.getY() === y) open(player, object);
    else if (now.getX() === at.getX() && now.getY() === at.getY() && queue.size() > 0) {
      core.TaskManager.submit(new core.CountdownTask(player.getIndex(), 1, cross));
    }
  };
  core.TaskManager.submit(new core.CountdownTask(player.getIndex(), 1, cross));
}

/** The pick's outcome: the attempt line, any trap and the roll with its line and XP; on a success, through the door. */
function resolvePick(player, door, through) {
  const level = player.getSkillManager().getCurrentLevel(core.Skill.THIEVING);
  if (door.attempt) {
    if (door.channel === "game") player.sendMessage(door.attempt);
    else spam(player, door.attempt);
  }
  springTrap(player, door, level);
  const lockpick = player.getInventory().contains(core.ItemIdentifiers[LOCKPICK_ITEM]);
  const picked = { player, success: random() < successChance(door, level, lockpick) };
  api.emitCustomEvent("thieving:roll", picked);
  if (!picked.success) {
    player.sendMessage(MESSAGE.FAIL);
    if (door.failXp) player.getSkillManager().addExperiences(core.Skill.THIEVING, door.failXp);
    return;
  }
  player.sendMessage(door.picked ?? MESSAGE.PICKED);
  player.getSkillManager().addExperiences(core.Skill.THIEVING, door.xp);
  through();
}

/** A door that `combat` names refuses a pick while the player is in combat, with that line. */
function refusedInCombat(player, door) {
  if (!door.combat || !core.CombatFactory.inCombat(player)) return false;
  player.sendMessage(door.combat);
  return true;
}

function pickLock({ player, object }) {
  const placement = placementOf(object);
  if (!placement) return false;
  player.setPositionToFace(object.getLocation());
  const { door } = placement;
  if (isInside(player, placement)) {
    if (!open(player, object)) return true;
    player.sendMessage(door.inside ?? MESSAGE.UNLOCKED);
    return true;
  }
  // A pick refused in combat is no try at the door: no guard answers it.
  if (refusedInCombat(player, door)) return true;
  tried(player, object, "Pick-lock");
  return tryLock(player, door, () => goThrough(player, object, placement));
}

/** A pick from outside: the level, the lockpick, the animation and, after the door's delay, the roll; `through` crosses it. */
function tryLock(player, door, through) {
  if (player.getSkillManager().getCurrentLevel(core.Skill.THIEVING) < door.level) {
    player.sendMessage(MESSAGE.LEVEL(door.level));
    return true;
  }
  if (door.lockpick && !player.getInventory().contains(core.ItemIdentifiers[LOCKPICK_ITEM])) {
    player.sendMessage(MESSAGE.LOCKPICK);
    return true;
  }
  lockSound(player, door);
  const sequence = door.animation === false ? null : core.CacheDefinitions.getSeqId(PICK_ANIMATION);
  if (sequence != null) player.performAnimation(new core.Animation(sequence));
  if (!door.delay) {
    resolvePick(player, door, through);
    return true;
  }
  // Keyed to the player, so their next click drops it; a step drops it too. A fight begun meanwhile refuses it when it
  // comes due, or, with auto-retaliate on, the player's own attack back drops it first, as any attack ends the
  // player's actions.
  const origin = player.getLocation().clone();
  core.TaskManager.submit(new core.CountdownTask(player.getIndex(), door.delay, () => {
    if (!player.isRegistered() || player.getHitpoints() <= 0 || !player.getLocation().equals(origin)) return;
    if (refusedInCombat(player, door)) return;
    resolvePick(player, door, through);
  }));
  return true;
}

/** Open from inside swings the door as any door does; from outside it is locked. */
function openLocked(event) {
  const { player, object } = event;
  const placement = placementOf(object);
  if (!placement || event.handled || OPENERS.has(player)) return;
  const option = event.definition?.getInteractions?.()?.[event.clickType - 1]?.toLowerCase();
  if (option !== "open") return;
  if (isInside(player, placement)) {
    if (placement.door.through) spam(player, placement.door.through);
    if (placement.door.inside) player.sendMessage(placement.door.inside);
    return;
  }
  event.handled = true;
  tried(player, object, "Open");
  player.setPositionToFace(object.getLocation());
  lockSound(player, placement.door);
  player.sendMessage(MESSAGE.LOCKED);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.onObjectInteraction("Door", { "Pick-lock": pickLock });
  pluginApi.onObjectInteraction("Gate", { "Pick-lock": pickLock });
  pluginApi.onCustomEvent("door:toggle", openLocked);
};

/**
 * The H.A.M. storerooms' doors in Death to the Dorgeshuun's copy of them, whose tiles are not `DOORS`': `through` takes
 * the player across, at once from the inside.
 */
module.exports.storeroomDoor = function storeroomDoor(player, inside, option, through) {
  if (inside) {
    player.sendMessage(STOREROOM.inside);
    through();
  } else if (/pick/i.test(option ?? "")) tryLock(player, STOREROOM, through);
  else player.sendMessage(MESSAGE.LOCKED);
};

module.exports._test = {
  DOORS, LEAVES, HUT, HIDEOUT, ARDOUGNE_NORTH, ARDOUGNE_SOUTH, DRUID_TOWER, SEWER_GATE, STOREROOM, MESSAGE, successChance, rollAt, pickLock, openLocked,
  isInside, setRandom(fn) { random = fn ?? Math.random; },
};
