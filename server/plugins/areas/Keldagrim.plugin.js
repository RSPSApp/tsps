/**
 * Keldagrim access: the entrance cave's way back out to Rellekka, the passage between the cave
 * and the city, the city's house stairs, and the ferrymen across the river (2 coins, through
 * their Wiki transcript or the Travel option). The way in from Rellekka is in Rellekka.plugin.js
 * and the Blast Furnace stairs are in minigames/BlastFurnace.plugin.js. The Keldagrim tasks are
 * in keldagrim/Tasks.Keldagrim.js, and the boatman who ships gold ore in keldagrim/OreBoatman.Keldagrim.js.
 *
 * Tiles are Offline_Scape's (RSPS); the locs are the cache's. The cave entrance leads to the
 * Dwarven Boatman on the river's near bank; talking to him starts The Giant Dwarf and the boat
 * ride is what takes you into the city, so the cave entrance itself cannot be quest-gated.
 */

const { loadTranscripts } = require("../quests/QuestRuntime");
const { talkMaySetOff } = require("../world/LastClick");
const OreBoatman = require("./keldagrim/OreBoatman.Keldagrim");

/** Loc id -> where it takes you. */
let PASSAGES = new Map();
/** The city's house stairs: each has its pair on the floor above or below. */
let HOUSE_STAIRS = new Set();

/**
 * Ferryman npc -> his transcript variant and the tiles he lands you on. Live lands the player on
 * one of two adjacent tiles on the far bank (rsprox captures: local 1000187, 1000363, 1002261;
 * south bank 2837,10143 x6 and 2836,10143 x2, north bank 2863,10134 x4 and 2863,10133 x2, whatever
 * tile the player set off from). Ours: which of the two is picked at random.
 */
let FERRYMEN = new Map();
const FERRY_FARE = 2;
const FERRY_MESSAGE = "The dwarf ferries you across the river.";
/** The south ferryman's first talk: the page files it as historical, but rsprox 930021 (rev 242) still has it. */
const SOUTH_FIRST_TALK = "historical-dialogue-south-ferryman-standard-dialogue";
const NO_FARE_CONDITION = "If the player doesn't have 2 coins:";
/** The transcript's [Charm] crossings, which are free. */
const CHARM_CROSSINGS = new Set(["d9TbkS", "PJ6RxL"]);
/** The city's music regions (Tale of Keldagrim, Land of the Dwarves); the entrance mine and the
 * boatman's dock south of the river are "Time to Mine", not the city. */
const CITY_ZONE_EAST = { minX: 2880, maxX: 2943, minY: 10112, maxY: 10239, levels: [0] };
const CITY_ZONE_WEST = { minX: 2816, maxX: 2879, minY: 10177, maxY: 10239, levels: [0] };

let core;
let pluginApi;

function init(api) {
  pluginApi = api;
  core = api.core;
  const Objects = core.ObjectIdentifiers;
  PASSAGES = new Map([
    [Objects.TUNNEL_10, [2730, 3713]], // entrance cave > Rellekka
    [Objects.CAVE_ENTRANCE_29, [2838, 10124]], // entrance cave > city
    [Objects.ENTRANCE_8, [2778, 10161]], // city > entrance cave (local rsprox 227/910250 t12645, 242/900278 t501)
  ]);
  const Npcs = core.NpcIdentifiers;
  FERRYMEN = new Map([
    [Npcs.DWARVEN_FERRYMAN, { variant: "standard-dialogue-south-ferryman", to: [[2837, 10143], [2836, 10143]], crossed: "keldagrim:crossed-from-south" }],
    [Npcs.DWARVEN_FERRYMAN_2, { variant: "standard-dialogue-north-ferryman", to: [[2863, 10134], [2863, 10133]], crossed: "keldagrim:crossed-from-north" }],
  ]);
  HOUSE_STAIRS = new Set([Objects.STAIRS_32, Objects.STAIRS_33, Objects.STAIRS_34, Objects.STAIRS_35, Objects.STAIRS_36]);
}

function goThrough(event) {
  const to = PASSAGES.get(event.objectId);
  if (!to) return false;
  // Both ways between the cave and the boatman: in (https://rsprox.com/recordings/34775a8adc6b410e81677eeb1086bce5/?from=2025&to=2027#t2026)
  // and out (local rsprox 227/910250 t12645, 242/900278 t501).
  if (event.objectId === core.ObjectIdentifiers.CAVE_ENTRANCE_29 || event.objectId === core.ObjectIdentifiers.ENTRANCE_8) {
    event.player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, "You're just about able to squeeze through.");
  }
  event.player.moveTo(new core.Location(to[0], to[1], 0));
}

function markKeldagrimVisited({ player }) {
  pluginApi.emitCustomEvent("keldagrim:entered-city", { player });
}

/** Hands the stairs to the generic ladder climb, which needs their pair on the next floor. */
function climbStairsUp(event) {
  if (!HOUSE_STAIRS.has(event.objectId)) return false;
  pluginApi.emitCustomEvent("ladders:climbUp", event);
}

function climbStairsDown(event) {
  if (!HOUSE_STAIRS.has(event.objectId)) return false;
  pluginApi.emitCustomEvent("ladders:climbDown", event);
}

// --- The ferrymen.

function coins(player) {
  return player.getInventory().getAmount(core.ItemIdentifiers.COINS);
}

function ferrymanVariant({ npcId }) {
  return FERRYMEN.get(npcId)?.variant ?? null;
}

/** The player has crossed with this ferryman, by his talk or by Travel. */
function hasCrossed(player, npcId) {
  return player.getAttribute(FERRYMEN.get(npcId).crossed) === true;
}

/**
 * The south ferryman's longer talk, until the player has crossed with him: rsprox 930021 t99-t145 plays it three times
 * with today's "Yes please. | No thanks.", then "Want to cross the river?" at t1479.
 */
function firstTalk({ player, npc, npcId }) {
  if (npcId !== core.NpcIdentifiers.DWARVEN_FERRYMAN || hasCrossed(player, npcId)) return false;
  const beforeMenu = (steps) => steps.findIndex((step) => step.type === "choice");
  const first = loadTranscripts(pluginApi)?.["Dwarven Ferryman"]?.variants?.[SOUTH_FIRST_TALK] ?? [];
  const request = {
    player, npc, npcId, variant: FERRYMEN.get(npcId).variant, exact: true, handled: false,
    select: (steps) => [...first.slice(0, beforeMenu(first)), ...steps.slice(beforeMenu(steps))],
  };
  pluginApi.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

function ferrymanCondition({ player, npcId, text }) {
  if (!FERRYMEN.has(npcId)) return null;
  const answers = {
    "Until the player has crossed with him once:": !hasCrossed(player, npcId),
    "Otherwise:": hasCrossed(player, npcId),
    "If the player has 2 coins:": coins(player) >= FERRY_FARE,
    "If the player doesn't have 2 coins:": coins(player) < FERRY_FARE,
    "If the player has exactly 1 coin:": coins(player) === 1,
    "If the player has the Ring of Charos equipped:":
      player.getEquipment().getItems()[core.Equipment.RING_SLOT]?.getId?.() === core.ItemIdentifiers.RING_OF_CHAROS_A_,
  };
  return Object.hasOwn(answers, text) ? answers[text] : null;
}

/** Takes the fare, or whatever is short of it ("I suppose I could make an exception"), and crosses. */
function ferry(player, npcId, fare = Math.min(FERRY_FARE, coins(player))) {
  const landings = FERRYMEN.get(npcId).to;
  const [x, y] = landings[Math.floor(Math.random() * landings.length)];
  player.setAttribute(FERRYMEN.get(npcId).crossed, true);
  if (fare > 0) player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, fare);
  player.moveTo(new core.Location(x, y, 0));
}

/** The transcript's "The dwarf ferries you across the river." step is the crossing. */
function ferrymanCrosses(event) {
  const { player, npcId, text, stepId, kind } = event;
  if (kind !== "message" || text !== FERRY_MESSAGE || !FERRYMEN.has(npcId) || !talkMaySetOff(event)) return;
  ferry(player, npcId, CHARM_CROSSINGS.has(stepId) ? 0 : undefined);
}

/** The transcript's refusal when the player hasn't got a coin ("You don't even have 2 gold coins..."). */
function refuseFare(player, npc, npcId) {
  const request = {
    player, npc, npcId, variant: FERRYMEN.get(npcId).variant, exact: true, handled: false,
    select: (steps) => steps.flatMap(function find(step) {
      if (step?.type === "condition" && step.text === NO_FARE_CONDITION) return [step];
      return [...(step?.steps ?? []), ...(step?.options ?? []).flatMap((option) => option.steps ?? [])].flatMap(find);
    })[0]?.steps ?? [],
  };
  pluginApi.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

/** Travel: the fare, one coin as the transcript's exception, or with none the ferryman's refusal. */
function travel({ player, npc, npcId }) {
  if (!FERRYMEN.has(npcId)) return false;
  if (coins(player) < 1) {
    refuseFare(player, npc, npcId);
    return true;
  }
  ferry(player, npcId);
  player.sendMessage(FERRY_MESSAGE);
}

module.exports = {
  name: "Keldagrim",
  description: "Keldagrim: the cave exit to Rellekka, the cave-to-city passage, the house stairs, the ferrymen across the river and the Keldagrim tasks.",
  members: true,
  _test: { init, goThrough, travel },
  register(api) {
    init(api);
    api.onObjectInteraction("Tunnel", { Enter: goThrough });
    api.onObjectInteraction("Cave entrance", { "Go-through": goThrough });
    api.onObjectInteraction("Entrance", { "Go-through": goThrough });
    api.onZoneEnter(CITY_ZONE_EAST, markKeldagrimVisited);
    api.onZoneEnter(CITY_ZONE_WEST, markKeldagrimVisited);
    api.onObjectInteraction("Stairs", { "Climb-up": climbStairsUp, "Climb-down": climbStairsDown });
    api.onNpcInteraction("Dwarven Ferryman", { "Talk-to": firstTalk, Travel: travel });
    for (const { crossed } of FERRYMEN.values()) api.persistAttribute(crossed);
    api.onNpcDialogueVariant(ferrymanVariant);
    api.onNpcDialogueCondition(ferrymanCondition);
    api.onCustomEvent("npc-dialogue:action", ferrymanCrosses);
    OreBoatman.attach(api);
  },
  // Deferred to the next pass, after the quests, so that a quest's own variant for Santiri, Saro or the rowdy
  // dwarf answers before the tasks' (first answer wins); the rest of Keldagrim keeps its place and needs no quest.
  registerDeferred(api) {
    require("./keldagrim/Tasks.Keldagrim").attach(api);
  },
};
