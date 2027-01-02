const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { Task } = require("../../src/main/typescript/elvarg/game/task/Task");
const { RegionManager } = require("../../src/main/typescript/elvarg/game/collision/RegionManager");
const { MapObjects } = require("../../src/main/typescript/elvarg/game/entity/impl/object/MapObjects");
const { ObjectDefinition } = require("../../src/main/typescript/elvarg/game/definition/ObjectDefinition");
const ClimbLinks = require("./ClimbLinks");

const CLIMB_UP = new Animation(828);
const CLIMB_DOWN = new Animation(827);
/**
 * Objects climbed with the generic handlers below, exact names as the cache spells them (from a
 * survey of every placed object with a climb option). Where the map has nothing at the other
 * end, a click still does nothing, as before.
 */
const CLIMBABLE_NAMES = [
  "Ladder", "ladder", "Staircase", "Stairs", "Steps", "Trapdoor", "Manhole", "Spiral staircase",
  "Vine ladder", "Ship's ladder", "Bamboo Ladder", "Metal ladder", "Iron ladder", "Rope ladder", "Stone ladder",
  "Stone Ladder", "Copper Ladder", "Tower ladder", "Boney ladder", "Kings' ladder", "Troll ladder", "Ladder top",
  "Rope", "Climbing rope", "Escape rope", "Anchor rope", "Rope anchor",
  // Witchaven's mine: "Old ruin entrance" (Climb-down) on the surface, "Exit"
  // (Climb-up) underground; ClimbLinks pairs them through the 6400-tile offset.
  "Old ruin entrance", "Exit",
  "Stairs up", "Stairs down", "Wooden Stair", "Stone Staircase", "Crystal Staircase", "Crypt staircase",
  "Broken stairs", "Cellar stairs", "Stairwell",
];
/** Option spellings for each direction, as the cache has them. */
const UP_OPTIONS = ["Climb-up", "Climb up", "Climb Up", "Walk-up", "Walk-Up", "Ascend"];
const DOWN_OPTIONS = ["Climb-down", "Climb down", "Climb Down", "Walk-down", "Walk-Down", "Descend"];
/**
 * Straight to the far end of the shaft. The cache spells these two ways: Lumbridge's staircases
 * say "Top-floor", the Grand Tree's ladder column (2466,3495) says "Top-Floor".
 */
const TOP_FLOOR_OPTIONS = ["Top-floor", "Top-Floor"];
const BOTTOM_FLOOR_OPTIONS = ["Bottom-floor", "Bottom-Floor"];
/** What a plain "Climb" asks where both ways are open, as recorded (docs/climbing.md, "A plain Climb"): by kind of loc, then the locs with words of their own. */
const STAIRS_QUESTION = { title: "Climb up or down the stairs?", up: "Climb up the stairs.", down: "Climb down the stairs." };
const LADDER_QUESTION = { title: "Climb up or down the ladder?", up: "Climb Up.", down: "Climb Down." };
/** Ours: no recording asks at a loc that is neither (a rope). */
const OTHER_QUESTION = { title: "Which way would you like to climb?", up: "Climb up", down: "Climb down" };
const SHORT_QUESTION = { title: "Select an option", up: "Climb up", down: "Climb down" };
const OWN_QUESTIONS = new Map([
  [4569, { title: "Select an option", up: "Climb up.", down: "Climb down." }], // horror_lighthouse_spiralstairs_middle
  [11889, SHORT_QUESTION], // fai_darkwiztower_spiralstairs_middle
  [12537, { title: "Which way do you want to go?", up: "Up", down: "Down" }], // fai_wiztower_spiralstairs_middle
  [14736, SHORT_QUESTION], // wild6_spiralstairs_middle
  [14747, SHORT_QUESTION], // wild_ladder_middle
  [52631, { title: "Climb up or down the stairs?", up: "Climb up.", down: "Climb down." }], // fortis_wooden_spiralstairs_middle
  [56233, { ...LADDER_QUESTION, top: "Climb all the way up." }], // grandtree_laddermiddle_bottom
]);
let pluginApi;
let TaskManager;

/**
 * True when an object named `name` sits on the plane `delta` away (within the
 * 3x3 tiles around `location`). A ladder/staircase only climbs if the matching
 * object exists on the destination floor; dungeons have no upper floor, and the
 * old fallback teleported the player a level up into thin air. Area plugins wire
 * those one-way shafts explicitly through the ladders:climbUp custom event.
 */
function hasObjectOnFloor(location, name, delta) {
  if (!location || !name) return false;
  const z = (location.z ?? 0) + delta;
  if (z < 0 || z > 3) return false;
  RegionManager.loadMapFiles(location.x, location.y);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const hash = MapObjects.getHash(location.x + dx, location.y + dy, z);
      const objects = MapObjects.mapObjects.get(hash) ?? [];
      if (objects.some((object) => ObjectDefinition.forId(object.getId())?.getName() === name)) {
        return true;
      }
    }
  }
  return false;
}

function hasObjectAbove(location, name) {
  return hasObjectOnFloor(location, name, 1);
}

function hasObjectBelow(location, name) {
  return hasObjectOnFloor(location, name, -1);
}

/** Name of the interacted object, so a climb requires the same object on the
 * destination floor (Ladder above/below a Ladder, Staircase above/below one). */
function interactObjectName(event) {
  return event.definition?.getName?.()
    ?? event.object?.getDefinition?.()?.getName?.()
    ?? null;
}

/**
 * Staircases are walked, not climbed: live sends no animation for any of them, only the
 * teleport, on the tick a ladder would start its climb animation (rsprox captures: Varrock,
 * Falador, Civitas, Keldagrim, Paterdomus and Dark Wizards' Tower staircases, e.g. local
 * 1001607, 1001580, 1002048, 1002089). Steps are walked too (rsprox 3013, 3250 and 331, and 75
 * from a Leagues V world). Ladders, trapdoors and ropes keep the climb.
 */
function isStaircase(name) {
  return typeof name === "string" && /stair|^steps$/i.test(name);
}

/** The climb animation for this op: none when the caller or the loc's own timing says so, or the object is a staircase. */
function climbAnimation(event, animation) {
  if (event.animate === false) return null;
  if (Number.isInteger(event.animation)) return new Animation(event.animation);
  if (event.animate === true) return animation;
  const own = ClimbLinks.timing(climbedId(event)).animation;
  if (own === false) return null;
  if (own !== undefined) return new Animation(own);
  return isStaircase(interactObjectName(event)) ? null : animation;
}

/**
 * Moves the player a cycle after the op (after `animation`, when there is one), with the loc's
 * `message` on the same tick when it has one and the caller's captured `sound` after the move
 * (`soundDelay` in client cycles). `onArrival`, when given, runs right after the move; a refused
 * or cancelled climb never calls it. `onStart` runs as the animation starts, for a loc whose message
 * live sends then; a climb without an animation never calls it. `arriveDelay: false` is for a loc
 * without live's arrive delay (Port Piscarilius' manhole): a player who walked up starts a cycle sooner.
 * `landAfter` is the cycles from the animation to the move.
 */
function climb({ player, destination, onArrival, onStart, arriveDelay, landAfter = 1, message, sound, soundDelay }, animation) {
  const movement = player.getMovementQueue();
  if (movement.isMovementBlocked()) return false;
  const start = player.getLocation().clone();
  const target = destination.clone();
  const privateArea = player.getPrivateArea();
  let animated = false, wait = landAfter;
  movement.setBlockMovement(true).reset();
  TaskManager.submit(new (class extends Task {
    // An op that moves the player waits a cycle after arriving; the climb itself
    // changes plane `landAfter` cycles after starting the animation, before it finishes.
    constructor() { super(1, player, arriveDelay === false || !movement.didMovePreviousCycle()); }
    execute() {
      if (player.getLocation().equals(start) && player.getHitpoints() > 0 && player.getPrivateArea() === privateArea) {
        if (animation && !animated) {
          onStart?.();
          player.performAnimation(animation);
          animated = true;
          return;
        }
        if (animated && --wait > 0) return;
        if (message) say(player, message);
        player.moveTo(target);
        if (sound != null) player.getPacketSender().sendSoundEffect(sound, 1, soundDelay ?? 0);
        onArrival?.();
      }
      this.stop();
    }
    stop() {
      movement.setBlockMovement(false);
      super.stop();
    }
  })());
}

/** The id of the loc being climbed, or null for a caller that only names a destination. */
function climbedId(event) {
  const id = event.object?.getId?.() ?? event.objectId;
  return Number.isInteger(id) ? id : null;
}

/** The climbed loc's own message (ClimbLinks `messages` and `spamMessages`), sent as the player lands. */
function climbMessage(event, direction) {
  const id = climbedId(event);
  return id === null ? null : ClimbLinks.message(id, direction);
}

/** When the climb starts and lands: the caller's `arriveDelay`, else the loc's own (ClimbLinks `timings`). */
function climbTiming(event) {
  const own = ClimbLinks.timing(climbedId(event));
  return { arriveDelay: event.arriveDelay ?? own.arriveDelay, landAfter: own.landAfter };
}

/** A caller's `message` is plain text, for the game channel; the loc's own says which channel it goes on. */
function say(player, message) {
  if (typeof message === "string") player.sendMessage(message);
  else if (message.spam) player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, message.text);
  else player.sendMessage(message.text);
}

/**
 * Callers may pass an explicit `destination` (ladders:climbUp custom event), an `onArrival`
 * callback, run once the climb has landed, `animate: false` (or `true`) to override the
 * default animation (none for staircases, the climb for everything else), an `animation` id where
 * live plays another one, an `onStart` callback,
 * run as the climb animation starts (so never for a climb without one), and `arriveDelay: false`
 * for a loc live climbs a tick sooner after a walk up to it, or
 * an object interaction event carrying the ladder's `location` and the tile the
 * player operated from (`sourceLocation`).
 *
 * Without one, the map decides (ClimbLinks): the object at the other end and a tile it can be
 * used from. The last resort is the player's own tile one plane up/down, when an object of the
 * same name is right above/below. A climb never lands on the ladder's own (blocked) tile.
 */
function mapDestination(event, delta, toEnd = false) {
  if (!event.object) return null;
  const from = event.player.getLocation();
  return ClimbLinks.destination(event.object, delta > 0 ? ClimbLinks.UP : ClimbLinks.DOWN, from,
    event.player.getPrivateArea?.() ?? null, toEnd);
}

function resolveDestination(event, delta) {
  if (event.destination) return event.destination;
  const base = event.sourceLocation ?? event.location;
  if (!base) return null;
  const z = (base.z | 0) + delta;
  if (z < 0 || z > 3) return null;
  return new Location(base.x, base.y, z);
}

function climbUp(event, toEnd = false) {
  // Explicit destinations (ladders:climbUp custom event) are trusted; then the map's other end;
  // then the same object straight above.
  const mapped = event.destination ? null : mapDestination(event, 1, toEnd);
  const animation = climbAnimation(event, CLIMB_UP);
  const message = event.message ?? climbMessage(event, ClimbLinks.UP);
  if (mapped) return climb({ player: event.player, destination: mapped, onArrival: event.onArrival, onStart: event.onStart, ...climbTiming(event), message,
    sound: event.sound, soundDelay: event.soundDelay }, animation);
  const destination = resolveDestination(event, 1);
  if (!destination) return false;
  if (!event.destination && !hasObjectAbove(event.location, interactObjectName(event))) return false;
  return climb({ player: event.player, destination, onArrival: event.onArrival, onStart: event.onStart, ...climbTiming(event), message,
    sound: event.sound, soundDelay: event.soundDelay }, animation);
}

function climbDown(event, toEnd = false) {
  // Mirror of climbUp.
  const mapped = event.destination ? null : mapDestination(event, -1, toEnd);
  const animation = climbAnimation(event, CLIMB_DOWN);
  const message = event.message ?? climbMessage(event, ClimbLinks.DOWN);
  if (mapped) return climb({ player: event.player, destination: mapped, onArrival: event.onArrival, onStart: event.onStart, ...climbTiming(event), message,
    sound: event.sound, soundDelay: event.soundDelay }, animation);
  const destination = resolveDestination(event, -1);
  if (!destination) return false;
  if (!event.destination && !hasObjectBelow(event.location, interactObjectName(event))) return false;
  return climb({ player: event.player, destination, onArrival: event.onArrival, onStart: event.onStart, ...climbTiming(event), message,
    sound: event.sound, soundDelay: event.soundDelay }, animation);
}

function climbQuestion(event) {
  const own = OWN_QUESTIONS.get(event.objectId);
  if (own) return own;
  const name = interactObjectName(event) ?? "";
  if (isStaircase(name)) return STAIRS_QUESTION;
  return /ladder/i.test(name) ? LADDER_QUESTION : OTHER_QUESTION;
}

/**
 * Ambiguous "Climb" option (the mill's first-floor ladder offers it as the
 * left-click). Ask which way instead of guessing, then hand off to the normal
 * named handlers; the options only fire if the player hasn't moved.
 */
function promptClimb(event) {
  const { player } = event;
  const start = player.getLocation().clone();
  const sourceLocation = { x: start.getX(), y: start.getY(), z: start.getZ() };
  const going = (climbWay, toEnd) => () => {
    if (player.getLocation().equals(start)) climbWay({ ...event, destination: undefined, sourceLocation }, toEnd);
  };
  const { title, up, down, top } = climbQuestion(event);
  const options = [up, going(climbUp), down, going(climbDown)];
  if (top) options.push(top, going(climbUp, true));
  return pluginApi.sendMultiChatboxPrompt(player, title, ...options);
}

/**
 * Content that owns a ladder or staircase (Castle Wars) claims the click before the
 * generic fallback below guesses a direction.
 */
function claimedElsewhere(event) {
  const request = { player: event.player, object: event.object, objectId: event.objectId, clickType: event.clickType, handled: false };
  pluginApi.emitCustomEvent("ladders:climb", request);
  return request.handled;
}

/**
 * The one way a plain "Climb" leads, or null. Live asks "Climb up or down the stairs?" only at the
 * middle of a flight, a loc that has Climb-up and Climb-down too (16672 and 12965, rsprox.com
 * 3fb34705@3556 and 4055). One whose only option is "Climb" just goes (rsprox 1049, 1702, 2320, 3013).
 */
function onlyWay(object, loadMaps = true) {
  if (!object || !ClimbLinks.climbsUnnamed(object.getId())) return null;
  const ways = ClimbLinks.directions(object, loadMaps);
  return ways.length === 1 ? ways[0] : null;
}

function climbOption(event) {
  if (claimedElsewhere(event)) return true;
  const way = onlyWay(event.object);
  if (way === null) return promptClimb(event);
  return way === ClimbLinks.UP ? climbUp(event) : climbDown(event);
}

function climbUpOption(event) {
  return claimedElsewhere(event) || climbUp(event);
}

function climbDownOption(event) {
  return claimedElsewhere(event) || climbDown(event);
}

/**
 * The Adventurous's gangplanks answer on landing (rsprox 378, rev 231): boarding from the
 * Mos Le'Harmless dock (11211) or the Braindeath dock (11209) says "You board the
 * Adventurous."; stepping ashore at Mos Le'Harmless (11212) says "You cross the plank onto
 * the dock." Her Braindeath exit plank (11210) is not recorded, and other gangplanks are
 * silent, so only these three locs carry a line.
 */
const FEVER_GANGPLANK_MESSAGES = new Map([
  [11209, "You board the Adventurous."],
  [11211, "You board the Adventurous."],
  [11212, "You cross the plank onto the dock."],
]);

/** Gangplank "Cross": between a dock and the ship's deck beside it, without a climb animation. */
function crossOption(event) {
  if (claimedElsewhere(event)) return true;
  const destination = ClimbLinks.crossDestination(event.object, event.player.getPrivateArea?.() ?? null);
  const message = FEVER_GANGPLANK_MESSAGES.get(event.objectId ?? event.object?.getId?.()) ?? null;
  return destination ? climb({ player: event.player, destination, message }, null) : false;
}

/** Top-floor / Bottom-floor (Lumbridge castle's staircases): straight to the last floor. */
function topFloorOption(event) {
  return claimedElsewhere(event) || climbUp(event, true);
}

function bottomFloorOption(event) {
  return claimedElsewhere(event) || climbDown(event, true);
}

/** Read-only editor inspection, using the same map resolver as the climb handlers. */
function travelDestinations(object, action) {
  const name = ObjectDefinition.forId(object.getId())?.getName();
  const label = action.toLowerCase();
  if (name === "Gangplank" && label === "cross") {
    const at = ClimbLinks.crossDestination(object, null, false);
    return at ? [{ label: action, to: [at.getX(), at.getY(), at.getZ()] }] : [];
  }
  if (!CLIMBABLE_NAMES.includes(name)) return [];
  const directions = label === "climb" ? [onlyWay(object, false) ?? [1, -1]].flat()
    : [...UP_OPTIONS, ...TOP_FLOOR_OPTIONS].some(option => option.toLowerCase() === label) ? [1]
    : [...DOWN_OPTIONS, ...BOTTOM_FLOOR_OPTIONS].some(option => option.toLowerCase() === label) ? [-1] : [];
  return directions.flatMap(direction => {
    const toEnd = [...TOP_FLOOR_OPTIONS, ...BOTTOM_FLOOR_OPTIONS].some(option => option.toLowerCase() === label);
    const at = ClimbLinks.destination(object, direction, object.getLocation(), null, toEnd, false);
    return at ? [{ label: direction > 0 ? "Climb up" : "Climb down", to: [at.getX(), at.getY(), at.getZ()] }] : [];
  });
}

module.exports = {
  name: "Ladders",
  travelDestinations,
  description: "Climbing for ladders, staircases, trapdoors, ropes and similar scenery, moving the player a level up or down: ladders with the climb animation, staircases walked with none.",
  register(api) {
    pluginApi = api;
    TaskManager = api.getTaskManager();
    api.onCustomEvent("ladders:climbUp", climbUp);
    api.onCustomEvent("ladders:climbDown", climbDown);
    const options = { "Climb": climbOption };
    for (const option of TOP_FLOOR_OPTIONS) options[option] = topFloorOption;
    for (const option of BOTTOM_FLOOR_OPTIONS) options[option] = bottomFloorOption;
    for (const option of UP_OPTIONS) options[option] = climbUpOption;
    for (const option of DOWN_OPTIONS) options[option] = climbDownOption;
    for (const name of CLIMBABLE_NAMES) api.onObjectInteraction(name, options);
    api.onObjectInteraction("Gangplank", { Cross: crossOption });
  },
};
