/**
 * Generic household chests: "Open" swaps a closed chest for its open loc, "Shut"/"Close" swaps
 * it back, and searching an open one finds nothing. The cache's generic chest family is paired by
 * gameval name (chestclosed -> chestopen, chestclosed_khazard -> chestopen_khazard) and the other
 * household chests are named one by one (MORE_PAIRS), so special Barrows, raid and key chests never
 * match. General and quest "Chest" handlers load first. Key and raid chest ids are not paired, so
 * those members-only plugins are not load dependencies.
 *
 * rsprox captures (`chestclosed`/`chestopen`, Lumbridge and elsewhere: local 1001331 tick 474,
 * local 1001332 ticks 724-740, local 1001397, local 1002612 ticks 26-35, rsprox.net 3231 ticks
 * 4565-5000; revisions 232-243). The Wiki quotes no chest messages.
 * - Open: the client BUSY varbit, human_openchest (536) and chest_open (52), after live's arrive
 *   delay (one tick more when the player walked up); the open loc replaces the closed one on the
 *   NEXT tick, with BUSY cleared. No chat line.
 * - Shut: human_closechest (535) and synth 51, the closed loc back on the next tick.
 * - Search on the open chest: "You search the chest but find nothing." on the handler tick.
 * - Open and Shut each change the chest for 299 ticks, then the map's chest is back (LocRevert).
 * The Varrock pair does the same: rsprox 3220 ticks 1134-1139 and 3219 ticks 2090-2102 (revision 232).
 * So does the Burgh de Rott pair, but for its Search: rsprox 3056 ticks 2952-2971 and 365 ticks
 * 15178-15185 (revision 231).
 */
const { afterArrival, ignoreInputWhenDue } = require("./ArriveDelay");
const { isHeldOpen } = require("./HeldOpen");
const LocRevert = require("./LocRevert");

const GENERIC_CLOSED = /^chestclosed(?:_|$)/;
/** Closed and open locs of household chests outside the chestclosed family (cache gamevals). */
const MORE_PAIRS = [
  ["fai_varrock_chest_closed", "fai_varrock_chest_open"], // 5108, 5109
  ["chestclosedgold", "chestopengold"], // 376, 379; issue 8022 (chestclosedgold_noop 34942 stays inert)
  ["burgh_chest_closed", "burgh_chest_open"], // 12768, 12769; Burgh.InAidOfTheMyreque.js answers its Search
  ["shutcandlechest", "opencandlechest"], // 2632, 2633: Scarface Pete's treasure room; HeroesQuest.Quest.js answers its Search
  // The Observatory dungeon's, Chests.ObservatoryQuest.js answers their Search
  ["qip_obs_keep_chest_closed", "qip_obs_keep_chest_open"], // 25391, 25392
  ["shutdungeonchest", "opendungeonchest"], // 2191, 2194
  // 5162, 5163: the mausoleum's (rsprox.net 370 ticks 3934-3939); Graves.CreatureOfFenkenstrain.js answers its Search
  ["fenk_chest_closed", "fenk_chest_open"],
  ["sote_trinket_chest", "sote_trinket_chest_open"], // 35835, 35836: Lletya; MourningsEndPartII.Quest.js answers its Search
];
/**
 * What the Observatory dungeon's chests say and play besides: the lid (chest_kicked_open, chest_closes) and a message, as its
 * three key chests of the same models do (rsprox.com 6fda120df59944eb819955286a075c63 t735, revision 243).
 */
const DUNGEON_CHEST = { open: { message: "You open the chest.", lid: 6851 }, shut: { message: "You close the chest.", lid: 6850 } };
const EXTRAS = { qip_obs_keep_chest_closed: DUNGEON_CHEST, shutdungeonchest: DUNGEON_CHEST };

const SEARCH_NOTHING = "You search the chest but find nothing.";
/** The client's BUSY varbit while the opening animation plays (captures: set and cleared a tick apart). */
const BUSY_VARBIT = 12393;
const OPEN_SOUND = 52; // chest_open
const CLOSE_SOUND = 51; // captures: synth 51 on every Shut
const OPEN_ANIMATION = 536; // human_openchest
const CLOSE_ANIMATION = 535; // human_closechest
/** Chests mid-swap, so a second click (by anyone) on the same tick queues no second swap. */
const SWAPPING = new WeakSet();

let core;
let openByClosed = null;
let closedByOpen = null;
/** Closed and open loc id -> what its Open or Shut adds (EXTRAS). */
let extras = null;

function addPair(closedId, openId) {
  if (closedId == null || openId == null) return;
  openByClosed.set(closedId, openId);
  if (!closedByOpen.has(openId)) closedByOpen.set(openId, closedId);
}

function buildPairs() {
  openByClosed = new Map();
  closedByOpen = new Map();
  for (const [id, name] of core.CacheDefinitions.getLocNames()) {
    if (!GENERIC_CLOSED.test(name)) continue;
    addPair(id, core.CacheDefinitions.getLocId(name.replace("chestclosed", "chestopen")));
  }
  extras = new Map();
  for (const pair of MORE_PAIRS) {
    const [closedId, openId] = pair.map((name) => core.CacheDefinitions.getLocId(name));
    addPair(closedId, openId);
    const extra = EXTRAS[pair[0]];
    if (extra) extras.set(closedId, extra.open).set(openId, extra.shut);
  }
}

function pairs() {
  if (!openByClosed) buildPairs();
  return { openByClosed, closedByOpen };
}

/** True while this exact loc still stands where it was clicked (nobody else has swapped it). */
function stillStands(object) {
  const current = core.MapObjects.get(object.getId(), object.getLocation(), object.getPrivateArea?.() ?? null);
  return current != null && current.getId() === object.getId()
    && current.getType() === object.getType() && current.getFace() === object.getFace();
}

function replace(object, id) {
  const next = new core.GameObject(id, object.getLocation().clone(), object.getType(), object.getFace(),
    object.getPrivateArea?.() ?? null);
  core.ObjectManager.replaceInPlace(object, next);
  LocRevert.swapped(core, object, next);
}

/** The animation and sound now, the loc swap a tick later (captures). */
function swap({ player, object, objectId }, map, { animation, sound, busy }) {
  const nextId = map.get(objectId);
  if (nextId == null) return false;
  // Mid-swap, or already swapped by someone else (e.g. during this player's arrive delay): nothing to do.
  if (SWAPPING.has(object) || !stillStands(object)) return true;
  SWAPPING.add(object);
  const sender = player.getPacketSender();
  if (busy) sender.sendVarbit(BUSY_VARBIT, 1);
  player.performAnimation(new core.Animation(animation));
  sender.sendSoundEffect(sound, 1, 0);
  const extra = extras.get(objectId);
  if (extra) {
    player.sendMessage(extra.message);
    sender.sendObjectAnimation(object, new core.Animation(extra.lid));
  }
  core.TaskManager.submit(new core.CountdownTask(null, 1, () => {
    SWAPPING.delete(object);
    if (busy) player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    if (stillStands(object)) replace(object, nextId);
  }));
  return true;
}

/**
 * Open waits live's arrive delay (ArriveDelay): every walked-up Open in the captures acts a tick
 * after the face tick (local 1001331 t474-477, 1001332 t724-730, 1002612 t26-29 and t31-35).
 */
function openChest(event) {
  if (pairs().openByClosed.get(event.objectId) == null) return false;
  afterArrival(core, event.player, () => swap(event, pairs().openByClosed,
    { animation: OPEN_ANIMATION, sound: OPEN_SOUND, busy: true }));
  return true;
}
/**
 * Shut was only recorded without a walk (1001332 t736-738): it acts on the handler tick. A key chest
 * showing one of these open locs closes itself (HeldOpen), so Shut does nothing to it.
 */
function shutChest(event) {
  if (isHeldOpen(event.object)) return true;
  return swap(event, pairs().closedByOpen, { animation: CLOSE_ANIMATION, sound: CLOSE_SOUND, busy: false });
}

function searchChest(event) {
  if (!pairs().closedByOpen.has(event.objectId)) return false;
  event.player.sendMessage(SEARCH_NOTHING);
  return true;
}

module.exports = {
  name: "Chests",
  description: "Generic household chests: Open and Shut play the captured animation and sound and swap the loc a tick later; searching an open one finds nothing.",
  _test: { SEARCH_NOTHING, OPEN_ANIMATION, CLOSE_ANIMATION, OPEN_SOUND, CLOSE_SOUND },
  dependsOn: ["Quests", "Clans", "RandomEvents", "GiantLairs"],
  register(api) {
    core = api.core;
    ignoreInputWhenDue(api);
    // Handlers go by the exact name: Lletya's chest is a "Closed Chest" and an "Open Chest".
    for (const name of ["Closed chest", "Closed Chest"]) api.onObjectInteraction(name, { Open: openChest });
    api.onObjectInteraction("Chest", { Open: openChest, Search: searchChest, Shut: shutChest, Close: shutChest });
    for (const name of ["Open chest", "Open Chest"]) api.onObjectInteraction(name, { Search: searchChest, Shut: shutChest, Close: shutChest });
  },
};
