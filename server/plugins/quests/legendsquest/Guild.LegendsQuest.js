/**
 * Legends' Quest: the Legends' Guild itself (everything there that is not a conversation).
 *
 * Every message, kind, loc change, sound and tick gap below is the user's capture "Legends' Quest"
 * (rev 243) unless marked Wiki or Ours; the tick numbers are that recording's.
 *
 * - The gate 2391/2392 at (2728-2729, 3349). Both leaves are walls on the north edge of their tile.
 *   A swing shows both tiles as inviswall 38848 with the open leaves 1573 (rotation 0) and 1574
 *   (rotation 2) one tile north, plays iron_door_open 71, walks the player one tile across at walk
 *   speed and puts the leaves back 2 ticks later (t148-150, t152-154, t175-177, t368-370, t8280-8282,
 *   t8764-8766). Everyone nearby sees the swing; the walls never stop blocking anyone else.
 *   - Before the quest, from outside (t158): no swing; the guards' conversation starts (the Talk unit's
 *     `gateGuards`). From inside (t152): the gate swings, the player steps out and the same conversation
 *     starts on that tick.
 *   - `openGate` is the end of that conversation, on the "Good Luck!" continue: on a gate tile the swing
 *     and the step in at once (t175); from further off the player is walked to (2728, 3349) and goes
 *     through the tick after arriving, the busy varbit held until the swing (t144-148).
 *   - During the quest (t368 going out, t8279-8280 going in): spam "A guard nods at you as you walk
 *     past." and a guard's overhead "Hope the quest is going well, sir!" on the click's tick, then the
 *     swing. A click from beside the leaf's tile walks the player onto it first, so the swing is one
 *     tick after the message (t8279-8280); on the tile it is the same tick (t368).
 *   - After the quest (t8763-8764): spam "The guards salute you as you walk past." and "! ! ! Attention
 *     ! ! !", one tick later "Legends Guild Member Approaching!" with the swing.
 * - The main doors 2896/2897 at (2728-2729, 3373): below stage 50 the messagebox refusal (t343); from
 *   stage 50 (t8313, t8778) spam "You push the huge Legends' Guild doors open.", bigdoor_open 46, open
 *   leaves 2898/2899, the same swing. A click on the other leaf walks the player onto its tile first
 *   (t8312), and the doors open the tick after.
 * - The guild's totem pole 2638 (t8316): a messagebox. Recharging jewellery on it is Recharge.Jewellery's.
 * - The start requirements (Wiki: Legends' Quest), for the guards' conversation and the quest entry.
 */
const QuestRuntime = require("../QuestRuntime");

const PLANE = 0;
/** The tiles of the two leaves, west then east; the same columns for the gate and the doors. */
const LEAF_XS = Object.freeze([2728, 2729]);
/** iron_door_open and bigdoor_open. */
const SOUND = Object.freeze({ GATE: 71, DOORS: 46 });
/** Both leaves, closed and shown open, are straight walls (shape 0); closed they face north (rotation 1). */
const WALL_SHAPE = 0;
const CLOSED_ROTATION = 1;
const OPEN_ROTATIONS = Object.freeze([0, 2]);
const SWING_TICKS = 2;
/** Where `openGate` walks a player who is not at the gate (t144-147). */
const GATE_APPROACH_TILE = Object.freeze([2728, 3349]);
/** Ours: `openGate` leaves a player further from the gate than this where they are (the capture's walk was 3 tiles). */
const GATE_APPROACH_RANGE = 12;
const GUARD_RANGE = 6;

const TEXT = Object.freeze({
  NOD: "A guard nods at you as you walk past.",
  SALUTE: "The guards salute you as you walk past.",
  ATTENTION: "! ! ! Attention ! ! !",
  MEMBER: "Legends Guild Member Approaching!",
  DOORS_OPEN: "You push the huge Legends' Guild doors open.",
  DOORS_REFUSED: "You need to complete the Legends' quest before you can enter the Legends' Guild.",
  TOTEM: "This totem pole is truly awe inspiring. It depicts powerful Karamjan animals. It is very well carved and brings a sense of power and spiritual fulfillment to anyone who looks at it.",
  // The capture's account is male ("sir"). Wiki: Transcript of Legends' Quest gives "[well, sir!/well, madam!/well!]".
  GOING_WELL: Object.freeze(["Hope the quest is going well, sir!", "Hope the quest is going well, madam!", "Hope the quest is going well!"]),
});

/**
 * Wiki: Legends' Quest. The quest points and the quests are what the guards check before sending anyone
 * to Radimus (Wiki transcript: "you need to complete more quests ... gain [#] more quest points"); the
 * skills are each needed at their own step of the quest, not to start it.
 */
const REQUIREMENTS = Object.freeze({
  questPoints: 107,
  quests: Object.freeze([
    Object.freeze({ key: "heroes_quest", name: "Heroes' Quest" }),
    Object.freeze({ key: "family_crest", name: "Family Crest" }),
    Object.freeze({ key: "shilo_village", name: "Shilo Village" }),
    Object.freeze({ key: "underground_pass", name: "Underground Pass" }),
    Object.freeze({ key: "waterfall_quest", name: "Waterfall Quest" }),
  ]),
  skills: Object.freeze([
    Object.freeze({ skill: "AGILITY", level: 50 }),
    Object.freeze({ skill: "CRAFTING", level: 50 }),
    Object.freeze({ skill: "HERBLORE", level: 45 }),
    Object.freeze({ skill: "MAGIC", level: 56 }),
    Object.freeze({ skill: "MINING", level: 52 }),
    Object.freeze({ skill: "PRAYER", level: 42 }),
    Object.freeze({ skill: "SMITHING", level: 50 }),
    Object.freeze({ skill: "STRENGTH", level: 50 }),
    Object.freeze({ skill: "THIEVING", level: 50 }),
    Object.freeze({ skill: "WOODCUTTING", level: 50 }),
  ]),
});

let api = null;
let common = null;
let entrances = [];

// ---- requirements ------------------------------------------------------------------------------------

const questPoints = (player) => Number(player.getAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE)) || 0;

/** What a player still lacks to start: `{ questPoints, quests: [{ key, name }], skills: [{ skill, level }] }`. */
function missingRequirements(player) {
  const skills = player.getSkillManager();
  return {
    questPoints: Math.max(0, REQUIREMENTS.questPoints - questPoints(player)),
    quests: REQUIREMENTS.quests.filter((quest) => !common.questComplete(player, quest.key)),
    skills: REQUIREMENTS.skills.filter(({ skill, level }) => skills.getMaxLevel(api.core.Skill[skill]) < level),
  };
}

/** The guards' check: the quest points and the five quests. */
function meetsRequirements(player) {
  const missing = missingRequirements(player);
  return missing.questPoints === 0 && missing.quests.length === 0;
}

// ---- the swing ---------------------------------------------------------------------------------------

function leafObjects(entrance, opening, firstLeaf) {
  const { GameObject, Location } = api.core;
  const order = firstLeaf === 1 ? [1, 0] : [0, 1];
  return order.flatMap((leaf) => {
    const at = new Location(LEAF_XS[leaf], entrance.y, PLANE);
    if (!opening) return [new GameObject(entrance.closed[leaf], at, WALL_SHAPE, CLOSED_ROTATION, null)];
    return [
      new GameObject(common.LOC.INVISWALL, at, WALL_SHAPE, CLOSED_ROTATION, null),
      new GameObject(entrance.open[leaf], new Location(LEAF_XS[leaf], entrance.y + 1, PLANE), WALL_SHAPE, OPEN_ROTATIONS[leaf], null),
    ];
  });
}

/** Shows the entrance open or shut to everyone who has it in their scene; the server's walls stay as they are. */
function showEntrance(entrance, opening, firstLeaf) {
  const from = leafObjects(entrance, !opening, firstLeaf);
  const to = leafObjects(entrance, opening, firstLeaf);
  api.core.World.forEachNetworkPlayer((viewer) => {
    if (!viewer.getSession().isTileInScene(LEAF_XS[0], entrance.y, PLANE)) return;
    const sender = viewer.getPacketSender();
    for (const object of from) sender.sendObjectRemoval(object);
    for (const object of to) sender.sendObject(object);
  });
}

/** Opens the entrance for `SWING_TICKS` ticks; the closing runs on the world's clock, whoever opened it. */
function swing(player, entrance, firstLeaf) {
  player.getPacketSender().sendSound(entrance.sound, 1, 0);
  const turn = ++entrance.turn;
  if (!entrance.isOpen) showEntrance(entrance, true, firstLeaf);
  entrance.isOpen = true;
  common.worldLater(SWING_TICKS, () => {
    // A later opener's swing keeps the leaves open for its own two ticks.
    if (entrance.turn !== turn) return;
    entrance.isOpen = false;
    showEntrance(entrance, false, firstLeaf);
  });
}

/** The tile on the player's side of the entrance in a leaf's column, and the tile across from it. */
function sides(player, entrance, leaf) {
  const inside = player.getLocation().getY() > entrance.y;
  const x = LEAF_XS[leaf];
  return { inside, from: [x, inside ? entrance.y + 1 : entrance.y], to: [x, inside ? entrance.y : entrance.y + 1] };
}

function distanceTo(player, [x, y]) {
  const at = player.getLocation();
  if (at.getZ() !== PLANE) return Infinity;
  return Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y));
}

/**
 * Walks the player through in the clicked leaf's column: `before` on this tick, a step onto the leaf's
 * tile if they are beside it (t8312 at the doors, t8279 and t8763 at the gate),
 * then `atSwing` with the swing and the step across. `pause` holds one tick before the swing when no
 * step was needed.
 */
function cross(player, entrance, leaf, { before, atSwing, pause = false } = {}) {
  if (common.isBusy(player)) return false;
  const { from, to } = sides(player, entrance, leaf);
  const gap = distanceTo(player, from);
  if (gap > 1) return false;
  common.run(player, [
    before && { run: () => before(player) },
    gap === 1 ? { walk: [from], traversalType: 1 } : pause ? { wait: 1 } : null,
    { run: () => { atSwing?.(player); swing(player, entrance, entrance.clickedFirst ? leaf : 0); } },
    // Live sends the step at walk speed with run on.
    { walk: [to], traversalType: 1 },
  ], { busyVarbit: false });
  return true;
}

// ---- the guards --------------------------------------------------------------------------------------

/** Ours: either guard near the gate, evenly (the capture has guard 1 twice and guard 2 once, neither the nearer one each time). */
function pickGuard(player) {
  const { NPC } = common;
  const guards = api.core.World.getNpcsNear(player.getLocation(), GUARD_RANGE)
    .filter((npc) => npc.getId() === NPC.GUARD_1 || npc.getId() === NPC.GUARD_2);
  return guards[Math.floor(Math.random() * guards.length)] ?? null;
}

/** 0 he, 1 she, 2 they (Appearance.getPronouns). */
function pronouns(player) {
  const appearance = player.getAppearance?.();
  return appearance?.getPronouns?.() ?? (appearance?.isMale?.() === false ? 1 : 0);
}

const goingWell = (player) => TEXT.GOING_WELL[pronouns(player)] ?? TEXT.GOING_WELL[2];

// ---- the gate ----------------------------------------------------------------------------------------

function clickGate(player, entrance, clickedLeaf, object) {
  const { STAGE } = common;
  const stage = common.stage(player);
  if (stage <= STAGE.NOT_STARTED) {
    if (common.isBusy(player)) return;
    // From inside the gate lets the player out and the guards stop them all the same (t152).
    if (sides(player, entrance, clickedLeaf).inside) cross(player, entrance, clickedLeaf);
    common.units.talk?.gateGuards?.(player, object);
    return;
  }
  if (!common.complete(player)) {
    cross(player, entrance, clickedLeaf, {
      before: () => {
        common.spam(player, TEXT.NOD);
        pickGuard(player)?.forceChat(goingWell(player));
      },
    });
    return;
  }
  let guard = null;
  cross(player, entrance, clickedLeaf, {
    before: () => {
      common.spam(player, TEXT.SALUTE);
      guard = pickGuard(player);
      guard?.forceChat(TEXT.ATTENTION);
    },
    // Ours: the second shout is a tick after the first on a leaf's tile too (the capture's one member
    // crossing stepped onto the tile in between).
    pause: true,
    atSwing: () => guard?.forceChat(TEXT.MEMBER),
  });
}

/**
 * The guard lets the player in: the Talk unit calls this on the "Good Luck!" continue. On a gate tile
 * the gate swings at once (t175); from elsewhere outside the player is walked to the west leaf and goes
 * through the tick after arriving, busy until then (t144-148).
 */
function openGate(player) {
  const gate = entrances[0];
  if (!gate || common.isBusy(player)) return false;
  const at = player.getLocation();
  if (at.getZ() !== PLANE || at.getY() > gate.y) return false;
  if (at.getY() === gate.y && LEAF_XS.includes(at.getX())) {
    common.busy(player, false);
    return cross(player, gate, LEAF_XS.indexOf(at.getX()));
  }
  if (distanceTo(player, GATE_APPROACH_TILE) > GATE_APPROACH_RANGE) return false;
  common.run(player, [{ walk: [GATE_APPROACH_TILE], traversalType: 1 }], {
    busyVarbit: true,
    onFinish: (completed) => {
      if (completed !== false && distanceTo(player, GATE_APPROACH_TILE) === 0) cross(player, gate, 0);
    },
  });
  return true;
}

// ---- the doors ---------------------------------------------------------------------------------------

function clickDoors(player, entrance, clickedLeaf) {
  if (common.stage(player) < common.STAGE.RETURNED) {
    common.mesbox(player, TEXT.DOORS_REFUSED);
    return;
  }
  // Ours: leaving is the entry played the other way (the capture only walks in).
  cross(player, entrance, clickedLeaf, { atSwing: () => common.spam(player, TEXT.DOORS_OPEN) });
}

// ---- hooks -------------------------------------------------------------------------------------------

function entranceAt(objectId, location) {
  const x = Number(location?.getX?.() ?? location?.x);
  const y = Number(location?.getY?.() ?? location?.y);
  const z = Number(location?.getZ?.() ?? location?.z ?? PLANE);
  const leaf = LEAF_XS.indexOf(x);
  // 2391/2392 are gate ids other places use: only the guild's own tiles count.
  if (leaf < 0 || z !== PLANE) return null;
  const entrance = entrances.find((entry) => entry.y === y && entry.closed[leaf] === objectId);
  return entrance ? { entrance, leaf } : null;
}

/** The gate and the doors, from Doors' "door:toggle" (which reaches them first) and from a plain click. */
function clickEntrance(event) {
  const { player, objectId, location } = event;
  if (!player || event.handled) return false;
  const found = entranceAt(objectId, location ?? event.object?.getLocation?.());
  if (!found) return false;
  event.handled = true;
  found.entrance.click(player, found.entrance, found.leaf, event.object);
  return true;
}

function lookAtTotem(player) {
  // The pole is a multiloc that stands only for those who handed theirs in.
  if (common.stage(player) < common.STAGE.RETURNED) return;
  common.mesbox(player, TEXT.TOTEM);
}

function clickObject(event) {
  const { player, objectId } = event;
  if (!player || event.handled) return;
  if (objectId === common.LOC.GUILD_TOTEM) {
    if ((event.clickType ?? 1) !== 1) return;
    event.handled = true;
    lookAtTotem(player);
    return;
  }
  clickEntrance(event);
}

function register(pluginApi, shared) {
  // One registration: the entry file's. A second call (a test's own) only republishes.
  if (api) {
    shared.units.guild = common.units.guild;
    return;
  }
  api = pluginApi;
  common = shared;
  const { LOC } = common;
  entrances = [
    // The doors show the clicked leaf first (t8313, t8778); every captured gate click was on the west leaf.
    { closed: [LOC.GUILD_GATE_L, LOC.GUILD_GATE_R], open: [LOC.GUILD_GATE_OPEN_L, LOC.GUILD_GATE_OPEN_R], y: 3349,
      sound: SOUND.GATE, click: clickGate, clickedFirst: false, turn: 0, isOpen: false },
    { closed: [LOC.GUILD_DOOR_L, LOC.GUILD_DOOR_R], open: [LOC.GUILD_DOOR_OPEN_L, LOC.GUILD_DOOR_OPEN_R], y: 3373,
      sound: SOUND.DOORS, click: clickDoors, clickedFirst: true, turn: 0, isOpen: false },
  ];
  common.units.guild = { openGate, meetsRequirements, missingRequirements, REQUIREMENTS };

  api.onCustomEvent("door:toggle", clickEntrance);
  api.onObjectInteraction(clickObject);
}

module.exports = {
  register, openGate, meetsRequirements, missingRequirements, REQUIREMENTS, TEXT, SOUND, LEAF_XS, GATE_APPROACH_TILE,
};
