/**
 * The Myths' Guild's own interactions; the two barriers into the guild are
 * MythsGuildBarrier.plugin.js.
 *
 * - **The Mythic Statue** on the ground floor: its one action, Enter, takes the player down into
 *   the guild's basement (Wiki: Myths' Guild, "Beneath the Mythic Statue on the ground floor lies
 *   the basement of the Myths' Guild", the western part of the Corsair Cove Dungeon). The way
 *   back up is the basement's own ladder (ds2_guild_dungeon_ladder, 1937,9009), whose Climb-up
 *   lands beside the statue at 2457,2849, so the two are one doorway in both directions. Ours: no
 *   capture of the statue's Enter was available, so the move is immediate, as the ladder's is,
 *   and it lands at the foot of that ladder.
 * - **The guild dog** (8041): Pet, added by Jagex on 28 April 2021 — the player kneels
 *   (`human_pickupfloor`), says "Who's a good doggy!" over their head and a message answers
 *   "She gives you a look of appreciation." (Wiki: Dog (Myths' Guild)). No capture of this dog's
 *   own Pet exists; the animation and the line are what every recorded dog Pet shows
 *   (226/01663, 227/01723, 231/00365) and what StrayDogs.plugin.js plays for the same dogs.
 * - **The top floor** (level 2) is a cross of walkway with a ring at each end. Its map leaves the
 *   void around it floorless but unclipped, so the server let players walk off the walkway into
 *   the air. A live capture (2026-11-21) walking every reachable tile there stood only on
 *   TOP_FLOOR's `#` tiles; every other tile of that box, one tile wider all round, is clipped.
 * - **The three portals** on the top floor: Enter on the Portals of Heroes, Champions and Legends
 *   takes the player to that guild. A live capture (revision 242, 2026-11-21) of each: two ticks
 *   after the player reaches the portal, "You step through the portal..." (a spam-filtered game
 *   message), the move and synth sound 200 all land on the same tick, with no animation.
 * - **Primula** (7953) teaches super antifire, which "must first be learned by speaking to" her, and so
 *   must the extended one (Wiki: Super antifire potion 15364835, Extended super antifire 15434122).
 *   rsprox 3279 (a Grid Master world, tick 5635): varbit super_antifire_unlocked is set on the tick
 *   that the message box opens. Her two greetings and the option that goes away are the Wiki transcript's (14862232).
 */

const { died } = require("../world/Landing");

const BASEMENT = { x: 1937, y: 9008, z: 1 };
const DOG_LINE = "Who's a good doggy!";
const DOG_ANSWER = "She gives you a look of appreciation.";
const PET_ANIMATION = "human_pickupfloor";

// The top floor's walkable tiles, west to east from TOP_FLOOR_WEST, north to south from TOP_FLOOR_NORTH.
const TOP_FLOOR_WEST = 2448;
const TOP_FLOOR_NORTH = 2855;
const TOP_FLOOR = [
  "........###........",
  "........###........",
  "........###........",
  "........###........",
  ".........#.........",
  ".........#.........",
  ".####....#.....###.",
  "##..##...#....##.##",
  "#...###########...#",
  "######...#....#####",
  ".........#.........",
  ".........#.........",
  ".........#.........",
  ".........##........",
  "........###........",
  "........###........",
];
const TOP_FLOOR_LEVEL = 2;
const TOP_FLOOR_REGION = ((TOP_FLOOR_WEST >> 6) << 8) | (TOP_FLOOR_NORTH >> 6);

// Each portal's landing tile, from the capture.
const PORTALS = {
  "Portal of Heroes": { x: 2904, y: 3511, z: 0 },
  "Portal of Champions": { x: 3191, y: 3365, z: 0 },
  "Portal of Legends": { x: 2728, y: 3367, z: 0 },
};
const PORTAL_DELAY_TICKS = 2;
const PORTAL_MESSAGE = "You step through the portal...";
const PORTAL_SOUND = 200;

const PRIMULA_PAGE = "Primula";
/** Her transcript's message step that teaches the potion. */
const TEACHES_STEP = "uBkQU3";
const SUPER_ANTIFIRE_UNLOCK = "super_antifire";
const SUPER_ANTIFIRE_TAUGHT_ATTRIBUTE = "myths-guild:super-antifire-taught";
const SUPER_ANTIFIRE_VARBIT = "super_antifire_unlocked";

let api = null;
let core = null;

/** The Mythic Statue's Enter: down into the basement, at the foot of the ladder back up. */
function enterBasement({ player }) {
  player.moveTo(new core.Location(BASEMENT.x, BASEMENT.y, BASEMENT.z));
}

/**
 * The guild's dog. `Pet` is registered for the name, and another Dog (TheFinalDawn's guard dogs)
 * has its own handler, so anything that is not this one declines and leaves the answer to them.
 */
function petDog({ player, npc }) {
  if (npc?.getId?.() !== core.NpcIdentifiers.DOG_3) return false;
  const sequence = core.CacheDefinitions.getSeqId(PET_ANIMATION);
  if (sequence != null) player.performAnimation(new core.Animation(sequence));
  player.forceChat(DOG_LINE);
  player.sendMessage(DOG_ANSWER);
  return true;
}

/** Whether a level-2 tile is part of the top floor's walkway. */
function isTopFloor(x, y) {
  return TOP_FLOOR[TOP_FLOOR_NORTH - y]?.[x - TOP_FLOOR_WEST] === "#";
}

/** Clips the void around the top floor, the walkway's box and a one-tile border. */
function clipTopFloorVoid() {
  const { RegionManager } = core;
  for (let x = TOP_FLOOR_WEST - 1; x <= TOP_FLOOR_WEST + TOP_FLOOR[0].length; x++) {
    for (let y = TOP_FLOOR_NORTH - TOP_FLOOR.length; y <= TOP_FLOOR_NORTH + 1; y++) {
      if (!isTopFloor(x, y)) RegionManager.addClipping(x, y, TOP_FLOOR_LEVEL, RegionManager.BLOCKED_TILE, null);
    }
  }
}

/** A portal's Enter: two ticks on, the message, the move and the sound together. */
function enterPortal(player, destination) {
  player.getMovementQueue().reset();
  core.TaskManager.submit(new core.CountdownTask(player, PORTAL_DELAY_TICKS, () => {
    if (died(player)) return;
    player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, PORTAL_MESSAGE);
    player.moveTo(new core.Location(destination.x, destination.y, destination.z));
    player.getPacketSender().sendSound(PORTAL_SOUND, 1, 0);
  }));
}

/** A region load re-clips the top floor when it is the guild's region (the startup clip covers the first load). */
function clipTopFloorRegion({ regionId }) {
  if (regionId === TOP_FLOOR_REGION) clipTopFloorVoid();
}

function enterHeroesPortal({ player }) {
  enterPortal(player, PORTALS["Portal of Heroes"]);
}

function enterChampionsPortal({ player }) {
  enterPortal(player, PORTALS["Portal of Champions"]);
}

function enterLegendsPortal({ player }) {
  enterPortal(player, PORTALS["Portal of Legends"]);
}

const knowsSuperAntifire = (player) => player.getAttribute(SUPER_ANTIFIRE_TAUGHT_ATTRIBUTE) === true;

function sendSuperAntifireVarbit({ player }) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(SUPER_ANTIFIRE_VARBIT), knowsSuperAntifire(player) ? 1 : 0);
}

/** "herblore:unlocked": whether Primula has taught the player super antifire. */
function answerHerbloreUnlock(request) {
  if (request?.player && request.unlock === SUPER_ANTIFIRE_UNLOCK) request.allowed = knowsSuperAntifire(request.player);
}

function answerPrimulaCondition({ player, definition, text }) {
  if (definition?.getName?.() !== PRIMULA_PAGE) return null;
  switch (text) {
    case "If the player hasn't learned how to make super antifire potions:":
    case "If the player hasn't learned how to make super antifire potions yet:": return !knowsSuperAntifire(player);
    case "If the player has learned how to make super antifire potions:": return knowsSuperAntifire(player);
    default: return null;
  }
}

function teachSuperAntifire(event) {
  if (event.handled || event.stepId !== TEACHES_STEP) return;
  event.handled = true;
  event.box = { statement: true };
  event.player.setAttribute(SUPER_ANTIFIRE_TAUGHT_ATTRIBUTE, true);
  sendSuperAntifireVarbit(event);
}

module.exports = {
  name: "MythsGuild",
  description: "The Myths' Guild's statue down to its basement, the guild dog's Pet, its top floor's edges, its three guild portals and Primula's super antifire lesson.",
  members: true,
  _test: { enterBasement, petDog, BASEMENT, DOG_LINE, DOG_ANSWER, PET_ANIMATION, isTopFloor, clipTopFloorVoid, PORTALS, PORTAL_DELAY_TICKS, PORTAL_MESSAGE, PORTAL_SOUND, enterPortal },
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    api.persistAttribute(SUPER_ANTIFIRE_TAUGHT_ATTRIBUTE, false);
    api.onPlayerLogin(sendSuperAntifireVarbit);
    api.onCustomEvent("herblore:unlocked", answerHerbloreUnlock);
    api.onNpcDialogueCondition(answerPrimulaCondition);
    api.onCustomEvent("npc-dialogue:action", teachSuperAntifire);
    api.onObjectInteraction("Mythic Statue", { Enter: enterBasement });
    api.onNpcInteraction("Dog", { Pet: petDog });
    api.onServerStartup(clipTopFloorVoid);
    api.onRegionLoaded(clipTopFloorRegion);
    api.onObjectInteraction("Portal of Heroes", { Enter: enterHeroesPortal });
    api.onObjectInteraction("Portal of Champions", { Enter: enterChampionsPortal });
    api.onObjectInteraction("Portal of Legends", { Enter: enterLegendsPortal });
  },
};
