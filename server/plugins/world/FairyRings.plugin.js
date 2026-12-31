/**
 * Fairy rings (https://oldschool.runescape.wiki/w/Fairy_ring), as in an OSRS capture
 * (docs/fairy-rings.md). Everything about the 64 dial combinations comes from the cache's
 * fairy ring table (db table 89): the code, the destination, the values OSRS sends for the last
 * destination, and the travel log's components and text.
 *
 * - The dials (interface 398) are varbits 3985/3986/3987; each value 0-3 is a letter in the
 *   dial's anticlockwise order (A D C B, I L K J, P S R Q). The rotate buttons turn them.
 * - The travel log (interface 381, beside the dials) shows the codes the player has used, the
 *   Fairy Queen's Hideout and up to 10 favourites.
 * - Confirm, "Last-destination" and "Zanaris" play the fairy teleport. AJQ (Dorgesh-Kaan
 *   cave) first warns a player without a light source (interface 578).
 * - DIQ goes to the fairy ring in the player's own house (Construction's "construction:fairy-ring").
 * - Zanaris' two one-way exit rings ("Use") play the same teleport with no staff or quest
 *   check (Wiki: Fairy ring (Zanaris)): the one by the shed's arrival tile to the Lumbridge
 *   Swamp shed, the market's to behind Al Kharid bank.
 *
 * Quest-owned permission and special routes use custom queries; with quests disabled,
 * the network remains available to staff-wielding players.
 */
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { Direction } = require("../../src/main/typescript/elvarg/game/model/Direction");
const { CacheDefinitions } = require("../../src/main/typescript/elvarg/game/cache/CacheDefinitions");
const Darkness = require("./Darkness.plugin");

const DIALS_INTERFACE = 398;
const LOG_INTERFACE = 381;
const SIDE_MODAL = (161 << 16) | 74;
/** toplevel_mainmodal_background: the dim backdrop over the whole game view, as captured. */
const MODAL_BACKGROUND_SCRIPT = 917;
const MODAL_BACKGROUND = [4212288, 50];
/** toplevel_mainmodal_open, sent (as captured) before the warning replaces the dials. */
/** meslayer_close: closes the chatbox input if it is in mode 28, the travel log's search. */
const MESLAYER_CLOSE_SCRIPT = 101;
const SEARCH_MESLAYER = 28;
const FAIRY_RING_TABLE = 89;

const DIAL_VARBITS = [3985, 3986, 3987];
/** Each dial's letters by varbit value: the dials count anticlockwise. */
const DIAL_LETTERS = [["A", "D", "C", "B"], ["I", "L", "K", "J"], ["P", "S", "R", "Q"]];
/** Rotate buttons: component -> [dial, step]. */
const DIAL_BUTTONS = new Map([[19, [0, 1]], [20, [0, -1]], [21, [1, 1]], [22, [1, -1]], [23, [2, 1]], [24, [2, -1]]]);
const CONFIRM_CHILD_ID = 26;
const CLOSE_CHILD_ID = 27;

const BUSY_VARBIT = 12393;
const DESTINATION_VARP = 817;
const LAST_LOCATION_VARBIT = 5374;
const LAST_LOCATION_OP_VARBIT = 20251;
const LAST_LOCATION_OP_VISIBLE = 64;

/** cws_warning_15 (578), shown by WarningScreens: AJQ leads to a dark area. */
const DARK_WARNING = 15;
const DARK_WARNING_CODE = "AJQ";

/** The code of the ring in the player's own house: a placeholder destination in the cache. */
const HOUSE_CODE = "DIQ";
const NO_HOUSE_RING = "No suitable ring could be found at the destination.";
const HIDEOUT_COMPONENT = 140;
const HIDEOUT_CODES = ["AIR", "DLR", "DJQ", "AJS"];
const FAVOURITE_TEXT = 141;
const FAVOURITE_CODE_TEXT = 151;
/** The favourites' remove stars; component 166 is not one. */
const FAVOURITE_STARS = [161, 162, 163, 164, 165, 167, 168, 169, 170, 171];
const MAX_FAVOURITES = 10;
const LOG_FAVOURITE_OP = 2;
/**
 * fairyring_fave_1..10: each favourite slot is 64 + the code's index (its dial letters and a set
 * flag), 0 when empty. fairyrings_favourite_opvis has one bit per filled slot.
 */
const FAVOURITE_VARBITS = Array.from({ length: MAX_FAVOURITES }, (_, slot) => 20240 + slot);
const FAVOURITE_SET = 64;
const FAVOURITE_OPVIS_VARBIT = 20239;
/** The dials turning to a code picked from the travel log. */
const USE_CODE_SOUND = 2871;

const FLOWERS_GRAPHIC = 569;
const VANISH_ANIMATION = 3265;
const VANISH_DELAY = 30;
const APPEAR_ANIMATION = 3266;
const TELEPORT_SOUND = 1098;

/**
 * Stowaway creatures (Wiki: Fairy ring, citing Mod Ash): teleporting away from one of these
 * rings has a 1/6 chance to bring its creature through on the tick after landing, including
 * for the same destination and an invalid code. The two recorded creatures are badger 2126
 * from DLR (rsprox.com d53c688b t3651, t3701; e4097f31 t4259) and penguin 2063 from AJS
 * (d53c688b t3732). The others are the Wiki's listed creatures, with their cache ids.
 */
const STOWAWAY_CHANCE = 1 / 6;
const STOWAWAY_WALK_TICKS = 3;
const STOWAWAY_FACE_RESET_TICK = 7;
const STOWAWAY_DESPAWN_TICK = 10;
const STOWAWAY_CREATURES = new Map([
  ["AJS", 2063], // penguin
  ["AKQ", 2910], // grey chinchompa (Chinchompa)
  ["BIQ", 4185], // jackal
  ["DLQ", 4185], // jackal
  ["DIP", 5917], // unattackable Abyssal Sire spawn
  ["CLR", 1462], // unattackable small ninja monkey
  ["DLR", 2126], // badger
]);
/** POH servants: only the player's hired one comes through (no recording, and no default when none is hired). */
const SERVANT_IDS = new Set([221, 223, 225, 227, 229]);
/** Marks a spawned stowaway so Servants treats its copy as scenery, not a guild servant to hire or talk to. */
const STOWAWAY_FLAG = "fairy-rings:stowaway";

const LAST_CODE_ATTRIBUTE = "fairy-rings:last";
const USED_CODES_ATTRIBUTE = "fairy-rings:used";
const FAVOURITES_ATTRIBUTE = "fairy-rings:favourites";

/**
 * Zanaris' one-way exit rings by loc id. Lumbridge Swamp: rsprox capture 3173 (rev 232), the
 * fairy teleport to (3201,3169). Al Kharid: no capture; the landing tile is RuneLite's
 * transport data (plugins/agent/data/transports.json).
 */
let exitRings = new Map();
function loadExitRings(ids) {
  return new Map([
    [ids.FAIRY_RING_3, { code: null, destination: new Location(3201, 3169, 0) }], // fairy_mushroom_ring
    [ids.FAIRY_RING_2, { code: null, destination: new Location(3260, 3171, 0) }], // fairy_mushroom_ring3
  ]);
}

let core = null;
let pluginApi;
/** Players whose dials or warning close because they are going: busy stays set (as captured). */
const going = new WeakSet();
/**
 * The ring each player configured, as { tile, at, privateArea }: its tile, which Confirm steps onto, and where the
 * player stood. Kept only while the dials are open.
 */
const configuredRing = new WeakMap();
/** code -> { code, destination, destinationId, index, logText, logComponent, starComponent } */
let rings = new Map();
let ringsByComponent = new Map();
const pendingTeleports = new WeakMap();

function unpackCoord(packed) {
  return { x: (packed >> 14) & 0x3fff, y: packed & 0x3fff, z: packed >>> 28 };
}

/** The fairy ring table; a combination with no destination has a placeholder coordinate. */
function loadRings() {
  const byCode = new Map();
  for (const row of CacheDefinitions.getDbTableRows(FAIRY_RING_TABLE)) {
    const column = (n) => row.columns.get(n)?.[0];
    const code = String(column(3) ?? "").replace(/\s+/g, "");
    const { x, y, z } = unpackCoord(column(2) ?? 0);
    const reachable = x > 100 && y > 100;
    byCode.set(code, {
      code,
      destination: reachable ? new Location(x, y, z) : null,
      destinationId: column(0),
      index: column(1),
      logText: column(8) ?? "",
      logComponent: (column(4) ?? -1) & 0xffff,
      starComponent: (column(5) ?? -1) & 0xffff,
    });
  }
  return byCode;
}

/** "fairy-rings:destinations" { list }: every combination with a destination, as { code, name, location } (a league relic's fairy mushroom). */
function destinationsEvent(request) {
  if (!Array.isArray(request?.list)) return;
  for (const ring of rings.values()) {
    if (!ring.destination) continue;
    const name = String(ring.logText).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    request.list.push({ code: ring.code, name, location: ring.destination });
  }
}

function codeList(player, attribute) {
  return String(player.getAttribute(attribute) ?? "").split(",").filter((code) => rings.has(code));
}

/** Wiki (Fairy ring): "If the elite Lumbridge & Draynor Diary is completed, no staff of either kind is needed." */
function eliteLumbridgeDiary(player) {
  const request = { player, diary: "lumbridge", tier: "elite", complete: false };
  pluginApi.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

function wieldsFairyMagic(player) {
  const weapon = player.getEquipment().get(core.Equipment.WEAPON_SLOT)?.getId?.() ?? -1;
  return weapon === core.ItemIdentifiers.DRAMEN_STAFF || weapon === core.ItemIdentifiers.LUNAR_STAFF || eliteLumbridgeDiary(player);
}

function questAllows(player) {
  const request = { player, allowed: true };
  pluginApi.emitCustomEvent("fairy-rings:access", request);
  return request.allowed === true;
}

/**
 * Codes whose destination needs a quest done (Wiki, Fairy ring: AJQ "Completion of Death to the Dorgeshuun is
 * required", BJS "Requires completion of the Regicide quest", CIP "...The Fremennik Trials quest", CLR "...the Monkey
 * Madness I quest", DLS "...the In Search of the Myreque quest"). The message is TSPS wording: the Wiki quotes none.
 */
const CODE_QUESTS = new Map([
  ["AJQ", { key: "death_to_the_dorgeshuun", name: "Death to the Dorgeshuun" }],
  ["BJS", { key: "regicide", name: "Regicide" }],
  ["CIP", { key: "fremennik_trials", name: "The Fremennik Trials" }],
  ["CLR", { key: "monkey_madness_i", name: "Monkey Madness I" }],
  ["DLS", { key: "in_search_of_the_myreque", name: "In Search of the Myreque" }],
]);

/** Set by the first quetzal flight to Civitas illa Fortis (plugins/world/quetzals/Primio.Quetzals.js). */
const VARLAMORE_VISITED_VARBIT = "varlamore_visited";
/** rsprox_transcripts/226/01695.txt:8854 (AJP before the first flight). */
const VARLAMORE_REFUSAL = "You can't use the fairy ring to go there until you have visited Varlamore.";

/**
 * Every locked code: a quest done, a quest stage reached, or Varlamore visited. Wiki (Fairy ring): AIS, AJP and CKQ
 * "Requires having travelled to Civitas illa Fortis via Regulus Cento"; AKP is "Unlocked by entering the Necropolis
 * in the beginning of Beneath Cursed Sands"; BJR and BLQ need "partial completion" of Holy Grail and Land of the
 * Goblins. The stages are TSPS choices (the Wiki names none): Beneath Cursed Sands' entry to the Necropolis (14), Land
 * of the Goblins' arrival in Yu'biusk (52) and Holy Grail from speaking to the crone (4), when the Fisher Realm opens.
 * Their messages are TSPS wording in the recorded Varlamore line's style.
 */
const CODE_LOCKS = new Map([
  ...[...CODE_QUESTS].map(([code, quest]) => [code, {
    complete: quest.key, message: `You need to complete ${quest.name} to travel there.`,
  }]),
  ...["AIS", "AJP", "CKQ"].map((code) => [code, { varbit: VARLAMORE_VISITED_VARBIT, message: VARLAMORE_REFUSAL }]),
  ["AKP", { stage: { key: "beneath_cursed_sands", min: 14 },
    message: "You can't use the fairy ring to go there until you have visited the Necropolis." }],
  ["BLQ", { stage: { key: "land_of_the_goblins", min: 52 },
    message: "You can't use the fairy ring to go there until you have visited Yu'biusk." }],
  ["BJR", { stage: { key: "holy_grail", min: 4 },
    message: "You can't use the fairy ring to go there until you have visited the Fisher King's realm." }],
]);

/** The player's own house, as Construction describes it. */
function ownHouse(player) {
  const request = { player, owns: false, location: null, region: null, built: false, exit: null, landing: null };
  pluginApi.emitCustomEvent("construction:fairy-ring", request);
  return request;
}

/**
 * DIQ, the ring in the player's own house. Outside it, `destination` is the house's portal (what the teleport
 * checks are asked about) and `house` has the trip load the house; in it, the ring is one like any other. A player
 * with no house, or no ring in it, gets `noRing`: the line, back on the ring they stand at.
 */
function houseRing(player, ring) {
  const house = ownHouse(player);
  if (!house.built) return { ...ring, destination: house.exit ?? locationSnapshot(player), noRing: true };
  return house.landing ? { ...ring, destination: house.landing, exit: house.exit, own: true } : { ...ring, destination: house.exit, house: true };
}

/** A code's line in the travel log; DIQ's names the town of the player's house (docs/fairy-rings.md). */
function logTextOf(player, ring) {
  if (ring.code !== HOUSE_CODE) return ring.logText;
  const { owns, region, location } = ownHouse(player);
  return owns ? `<br>${region}: ${location} house portal` : "<br>Unknown POH portal";
}

/** Where the teleport checks are asked about: the house's portal for DIQ, also from inside the house. */
const checkedTile = (ring) => ring.exit ?? ring.destination;

/** The refusal for a code the player hasn't unlocked (or DIQ without a ring in their house), or null. */
function codeLockRefusal(player, ring) {
  if (ring.noRing) return NO_HOUSE_RING;
  const lock = CODE_LOCKS.get(ring.code);
  if (!lock) return null;
  if (lock.complete) {
    const query = { player, key: lock.complete, complete: false };
    pluginApi.emitCustomEvent("quest:is-complete", query);
    return query.complete === true ? null : lock.message;
  }
  if (lock.stage) {
    const query = { player, key: lock.stage.key, stage: undefined };
    pluginApi.emitCustomEvent("quest:get-stage", query);
    return Number(query.stage) >= lock.stage.min ? null : lock.message;
  }
  const id = core.CacheDefinitions.getVarbitId(lock.varbit);
  return id != null && player.getPacketSender().getVarbit(id) > 0 ? null : lock.message;
}

/** Content can resolve a code differently without changing the cache's ordinary destination. */
function resolveRing(player, ring, origin) {
  if (!ring) return null;
  if (ring.code === HOUSE_CODE) return houseRing(player, ring);
  const request = { player, code: ring.code, destination: ring.destination, origin };
  pluginApi.emitCustomEvent("fairy-rings:destination", request);
  return request.destination ? { ...ring, destination: request.destination } : null;
}

/** Permission comes before the staff: rsprox.com 328523c1 at 23280 and 8c1771c6 at 6663 (rev 243), players with neither. */
function canUse(player) {
  if (!questAllows(player)) {
    player.sendMessage("You don't have permission to use that fairy ring.");
    return false;
  }
  if (!wieldsFairyMagic(player)) {
    player.sendMessage("The fairy ring only works for those who wield fairy magic.");
    return false;
  }
  return true;
}

function codeFromDials(player) {
  const sender = player.getPacketSender();
  return DIAL_VARBITS.map((varbit, dial) => DIAL_LETTERS[dial][sender.getVarbit(varbit) & 3]).join("");
}

function setDials(player, code) {
  const sender = player.getPacketSender();
  DIAL_VARBITS.forEach((varbit, dial) => {
    const value = DIAL_LETTERS[dial].indexOf(code?.[dial] ?? "");
    sender.sendVarbit(varbit, value >= 0 ? value : 0);
  });
}

/**
 * The 10 favourite slots, in order, "" where empty. A removed favourite leaves its slot empty and
 * the next one added fills the first empty slot.
 */
function favouriteSlots(player) {
  const saved = String(player.getAttribute(FAVOURITES_ATTRIBUTE) ?? "").split(",");
  const slots = Array.from({ length: MAX_FAVOURITES }, (_, slot) => (rings.has(saved[slot]) ? saved[slot] : ""));
  return slots.map((code, slot) => (code && slots.indexOf(code) === slot ? code : ""));
}

function saveFavourites(player, slots) {
  player.setAttribute(FAVOURITES_ATTRIBUTE, slots.join(",").replace(/,+$/, ""));
}

/** A code as the travel log and its messages write it: "A K R". */
function spacedCode(code) {
  return code.split("").join(" ");
}

function sendFavouriteVarbits(player, slots = favouriteSlots(player)) {
  const sender = player.getPacketSender();
  let filled = 0;
  slots.forEach((code, slot) => {
    const ring = rings.get(code);
    sender.sendVarbit(FAVOURITE_VARBITS[slot], ring ? FAVOURITE_SET + ring.index : 0);
    if (ring) filled |= 1 << slot;
  });
  sender.sendVarbit(FAVOURITE_OPVIS_VARBIT, filled);
}

function sendFavourites(player, slots) {
  const sender = player.getPacketSender();
  slots.forEach((code, slot) => {
    const ring = rings.get(code);
    sender.sendString(ring ? logTextOf(player, ring) : "", (LOG_INTERFACE << 16) | (FAVOURITE_TEXT + slot));
    sender.sendString(ring ? spacedCode(ring.code) : "", (LOG_INTERFACE << 16) | (FAVOURITE_CODE_TEXT + slot));
  });
}

/** Read the quest owner's next leg; opening or presetting the log never advances it. */
function hideoutCode(player) {
  const request = { player, code: HIDEOUT_CODES[0] };
  pluginApi.emitCustomEvent("fairy-rings:hideout-code", request);
  return HIDEOUT_CODES.includes(request.code) ? request.code : HIDEOUT_CODES[0];
}

/** The used codes, less the favourites (shown in their own slots instead), the hideout and the favourites. */
function sendTravelLog(player) {
  const sender = player.getPacketSender();
  const slots = favouriteSlots(player);
  const used = new Set(codeList(player, USED_CODES_ATTRIBUTE));
  for (const ring of rings.values()) {
    if (ring.logComponent <= 0) continue;
    const shown = used.has(ring.code) && !slots.includes(ring.code);
    sender.sendString(shown ? logTextOf(player, ring) : "", (LOG_INTERFACE << 16) | ring.logComponent);
  }
  const nextCode = hideoutCode(player);
  const sequence = HIDEOUT_CODES.map(code => code === nextCode ? `<col=ffffff>${code}</col>` : code).join(" ");
  sender.sendString(`${sequence}<br><col=ff981f>Fairy Queen's Hideout</col>`, (LOG_INTERFACE << 16) | HIDEOUT_COMPONENT);
  sendFavourites(player, slots);
}

/** The modal background, the dials on the main modal and the travel log beside them. */
function openDialInterfaces(player) {
  player.getPacketSender()
    .sendClientScript(MODAL_BACKGROUND_SCRIPT, ...MODAL_BACKGROUND)
    .sendInterface(DIALS_INTERFACE)
    .sendSubInterface(SIDE_MODAL, LOG_INTERFACE, 3);
}

/**
 * After a favourite is added or removed: the log's text again, both interfaces reopened (the log
 * lays its rows out as it opens) and its search box closed.
 */
function refreshTravelLog(player) {
  sendTravelLog(player);
  openDialInterfaces(player);
  player.getPacketSender().sendClientScript(MESLAYER_CLOSE_SCRIPT, SEARCH_MESLAYER);
}

/** "Use code": the dials turn to the code. */
function useCode(player, code) {
  player.getPacketSender().sendSoundEffect(USE_CODE_SOUND, 1, 0, 1);
  setDials(player, code);
}

function ringTile(location) {
  return location ? new Location(location.x, location.y, location.z) : null;
}

function locationSnapshot(player) {
  const location = player.getLocation?.();
  if (!location) return null;
  return new Location(location.getX(), location.getY(), location.getZ());
}

function sameTile(left, right) {
  return left && right && left.getX() === right.getX() && left.getY() === right.getY() && left.getZ() === right.getZ();
}

/**
 * Whether the player is still at the ring they configured: moving them (moveTo) doesn't close the dials or AJQ's
 * warning. A house's ring covers 2x2 tiles, so the tile they opened the dials from counts as well as those beside
 * `tile`. The relic's dials have no ring.
 */
function stillAtRing(player, configured) {
  if (!configured?.tile) return true;
  if ((player.getPrivateArea?.() ?? null) !== configured.privateArea) return false;
  const here = locationSnapshot(player);
  return sameTile(here, configured.at) || configured.tile.getDistance(here) <= 1;
}

/**
 * The fairy teleport holds the player on the ring: walk clicks do nothing until the busy varbit clears. The hold is
 * taken only when nothing else holds the player, and given back only while it is still the fairy teleport's own.
 */
function holdMovement(player, pending) {
  // A fairy teleport started on the tick busy cleared takes over the last one's hold.
  const lingering = lingeringHolds.get(player);
  if (lingering) releaseMovement(player, lingering);
  const queue = player.getMovementQueue();
  if (queue.isMovementBlocked()) return;
  queue.setBlockMovement(true);
  pending.hold = queue.getBlockMovementGeneration();
  queue.reset();
}

/** A finished fairy teleport's hold, given back at the start of the next tick. */
const lingeringHolds = new WeakMap();

function releaseMovement(player, pending) {
  if (lingeringHolds.get(player) === pending) lingeringHolds.delete(player);
  if (pending.hold === undefined) return;
  const queue = player.getMovementQueue();
  if (queue.getBlockMovementGeneration() === pending.hold) queue.setBlockMovement(false);
  pending.hold = undefined;
}

function cancelPendingTeleport(player, pending = pendingTeleports.get(player)) {
  if (!pending) return false;
  releaseMovement(player, pending);
  pending.cancelled = true;
  if (pendingTeleports.get(player) !== pending) return false;
  pendingTeleports.delete(player);
  return true;
}

/**
 * The dials opened by a league relic's fairy mushroom ("fairy-rings:configure" with `relic`): no staff
 * or quest is asked, and its Confirm keeps the relic's rules: `refuse(destination)` (a message, or
 * null to go: its league area locks), `wildernessLevel` (as far as it reaches) and `chosen(ring)`
 * (its last destination), and while `active()` says the relic is still held. The grant lasts only while
 * these dials are open: Confirm or their closing ends it. Live opens these same dials from the mushroom
 * (rsprox 234/3275).
 */
const relicDials = new WeakMap();

/** OSRS sets busy the tick after the dials open (not on a dial click). */
function openDial({ player, location, relic = null }) {
  if (!player || (!relic && !canUse(player))) return;
  if (relic) relicDials.set(player, relic);
  else relicDials.delete(player);
  configuredRing.set(player, {
    tile: ringTile(location), at: locationSnapshot(player), privateArea: player.getPrivateArea?.() ?? null,
  });
  setDials(player, "");
  sendTravelLog(player);
  openDialInterfaces(player);
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, player, false);
    }

    execute() {
      this.stop();
      if (player.getInterfaceId?.() === DIALS_INTERFACE) player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    }
  })());
}

function closeDials(player, teleporting = false) {
  if (teleporting) going.add(player);
  player.getPacketSender().closeSubInterface(SIDE_MODAL);
  player.getPacketSender().sendInterfaceRemoval();
  going.delete(player);
}

/** The last destination, as OSRS sends it: the ring's "Last-destination" goes there. */
function sendLastDestination(player, ring) {
  player.getPacketSender()
    .sendConfig(DESTINATION_VARP, ring.destinationId)
    .sendVarbit(LAST_LOCATION_VARBIT, ring.index)
    .sendVarbit(LAST_LOCATION_OP_VARBIT, LAST_LOCATION_OP_VISIBLE + ring.index);
}

function rememberUse(player, ring) {
  if (!ring.code) return;
  const used = codeList(player, USED_CODES_ATTRIBUTE);
  if (!used.includes(ring.code)) player.setAttribute(USED_CODES_ATTRIBUTE, [...used, ring.code].join(","));
}

/**
 * A walk step onto the ring's tile. The ring is solid to the movement queue, but OSRS walks the
 * player onto it, so the step bypasses collision (as agility's forced walks do).
 */
function stepOntoRing(player, ring) {
  const at = player.getLocation();
  const dx = Math.sign(ring.getX() - at.getX());
  const dy = Math.sign(ring.getY() - at.getY());
  player.getMovementQueue().reset();
  player.setLocation(new Location(at.getX() + dx, at.getY() + dy, at.getZ()));
  player.setWalkingDirection(Direction.fromDeltas(dx, dy));
  player.getMovementQueue().handleRegionChange();
}

/**
 * The fairy teleport, from the ring at `from`. A player not on the ring's tile steps onto it
 * first, and the flowers appear a tick later. On it, a ring's own option shows them at once and
 * Confirm (`fromClick`) a tick later, as from beside the ring. The player arrives 3 ticks after
 * the flowers and is free a tick after that.
 */
/**
 * Wiki (Fairy ring): a code "that has no corresponding fairy ring or is a fairy ring the player is already located
 * in" teleports nowhere, the player "exclaiming 'Wow, fairy magic sure is useful, I hardly moved at all!'". Recorded
 * (rsprox_transcripts/227/00075.txt:76640-76680, 227/00555.txt:57192): the teleport onto the ring's arrival tile with
 * the appear animation, then on the next tick that line as the player's chathead (chatneu1, 588).
 */
const HARDLY_MOVED = "Wow, fairy magic sure is useful, I hardly moved at all!";
const HARDLY_MOVED_EXPRESSION = 588;

/**
 * The special ring a teleport leaves from: its world destination tile maps to one ring code,
 * and a ring in the player's own house (DIQ) is recognised by the house's ring landing.
 */
function sourceRing(player, from) {
  if (!from) return null;
  const worldRing = ringAt(from);
  if (worldRing) return { code: worldRing.code };
  const house = ownHouse(player);
  if (house.built && house.landing && from.getDistance(house.landing) <= 2) return { code: HOUSE_CODE, house };
  return null;
}

function stowawayIdFor(player, source) {
  if (!source) return null;
  if (source.code === HOUSE_CODE) {
    const house = source.house ?? ownHouse(player);
    return SERVANT_IDS.has(house.servant) ? house.servant : null;
  }
  return STOWAWAY_CREATURES.get(source.code) ?? null;
}

/** One tile away from the player, preferring the diagonal, then the vertical, then horizontal half. */
function stepAway(npc, player) {
  const at = npc.getLocation();
  const target = player.getLocation();
  const stepX = target.getX() >= at.getX() ? -1 : 1;
  const stepY = target.getY() >= at.getY() ? -1 : 1;
  const queue = npc.getMovementQueue();
  for (const [dx, dy] of [[stepX, stepY], [0, stepY], [stepX, 0]]) {
    const next = at.transform(dx, dy);
    if (!queue.canWalkTo(next, at)) continue;
    queue.reset();
    queue.addCheckpoint(next);
    return;
  }
  queue.reset();
}

/**
 * Spawns the source ring's stowaway on the landing tile, one tick after the arrival tick:
 * facing south, it walks three tiles away over the next three ticks while facing the player,
 * stops facing the player on tick 7 and is removed on tick 10 (rsprox.com d53c688b t3651-3661
 * and t3701-3711, t3732-3742; e4097f31 t4259-4269).
 */
function spawnStowaway(player, id, tile, privateArea) {
  if (!Number.isInteger(id) || !tile) return;
  const npc = pluginApi.spawnNpc({
    id, x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 3,
    face: core.Direction.SOUTH.getId(),
  });
  if (!npc) return;
  npc.__skipDefaultRespawn = true;
  npc.setFlag?.(STOWAWAY_FLAG, true);
  if (privateArea?.enter) privateArea.enter(npc);
  npc.setScriptedMovement?.(true);
  const KEEP_FACING_FLAG = "interaction:keep";
  let elapsed = 0;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, npc, false);
    }

    stop() {
      super.stop();
      privateArea?.detach?.(npc);
    }

    execute() {
      if (!npc.isRegistered?.()) {
        this.stop();
        return;
      }
      elapsed++;
      if (elapsed <= STOWAWAY_WALK_TICKS) {
        if (elapsed === 1) {
          npc.setFlag?.(KEEP_FACING_FLAG, true);
          npc.setMobileInteraction?.(player);
        }
        stepAway(npc, player);
      } else if (elapsed === STOWAWAY_FACE_RESET_TICK) {
        npc.setMobileInteraction?.(null);
        npc.setFlag?.(KEEP_FACING_FLAG, false);
      } else if (elapsed === STOWAWAY_FACE_RESET_TICK + 1) {
        // Afterwards it is an ordinary wanderer: the first recorded badger's step east at t3659.
        npc.setScriptedMovement?.(false);
      } else if (elapsed >= STOWAWAY_DESPAWN_TICK) {
        this.stop();
        if (npc.isRegistered?.()) pluginApi.removeNpc(npc);
      }
    }
  })());
}

/** Roll the 1/6 chance at arrival and spawn on the following tick, while the player is still alive. */
function scheduleStowaway(player, source, tile) {
  const id = stowawayIdFor(player, source);
  if (id === null || !tile) return;
  if (!(Math.random() < STOWAWAY_CHANCE)) return;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, player, false);
    }

    execute() {
      this.stop();
      if (!player.isRegistered?.() || (player.getHitpoints?.() ?? 1) <= 0) return;
      // The area the player actually landed in, after the landing tick's area update: null on the world.
      spawnStowaway(player, id, tile, player.getPrivateArea?.() ?? null);
    }
  })());
}

function fairyTeleport(player, ring, from, fromClick) {
  const sender = player.getPacketSender();
  const source = sourceRing(player, from ?? locationSnapshot(player));
  const onRing = !from || from.equals(player.getLocation());
  const origin = locationSnapshot(player);
  const privateArea = player.getPrivateArea?.() ?? null;
  const teleportSerial = player.getTeleportSerial?.();
  if (!onRing) stepOntoRing(player, from);
  const expectedTile = locationSnapshot(player);
  const delay = onRing && !fromClick ? 0 : 1;
  const sameRing = ring.own && from ? true : ring.destination.getDistance(from ?? player.getLocation()) <= 1;
  // "fairy-rings:departing" { player, code }: a trip that will leave, as the dials' Confirm goes through.
  if (!ring.refusal && !ring.invalid && !sameRing) pluginApi.emitCustomEvent("fairy-rings:departing", { player, code: ring.code });
  const vanish = () => {
    sender.sendVarbit(BUSY_VARBIT, 1);
    player.performGraphic(new core.Graphic(FLOWERS_GRAPHIC));
    player.performAnimation(new core.Animation(VANISH_ANIMATION, VANISH_DELAY));
    sender.sendSoundEffect(TELEPORT_SOUND, 1, 0, 1);
  };
  // Options and interface clicks run on the player's turn, after this tick's tasks: the first run is tick 1.
  let tick = 0;
  const pending = { cancelled: false };
  cancelPendingTeleport(player);
  pendingTeleports.set(player, pending);
  // Set when busy clears; the hold goes on the next tick.
  let released = null;
  const stillValid = () => !pending.cancelled && pendingTeleports.get(player) === pending &&
    (pending.landed || (player.isRegistered() && player.getHitpoints?.() > 0 && !player.isDyingReturn?.() &&
      player.getTeleportSerial?.() === teleportSerial &&
      (player.getPrivateArea?.() ?? null) === privateArea && sameTile(locationSnapshot(player), expectedTile)));
  const task = new (class extends core.Task {
    constructor() {
      super(1, player, false);
    }

    /** Also stopped from outside (a player-wide cancelTasks): the hold and busy go with it. */
    stop() {
      super.stop();
      if (released) {
        releaseMovement(player, released);
      } else if (cancelPendingTeleport(player, pending) && player.isRegistered()) {
        sender.sendVarbit(BUSY_VARBIT, 0);
      }
    }

    /** An error ends the teleport, with the player free (the task manager logs it). */
    execute() {
      try {
        this.play();
      } catch (error) {
        this.stop();
        throw error;
      }
    }

    play() {
      tick++;
      if (released) {
        // Tasks run before the player's input: a walk click on the tick busy clears still does nothing.
        releaseMovement(player, released);
        this.stop();
        return;
      }
      if (!stillValid()) {
        const ownsPending = cancelPendingTeleport(player, pending);
        if (ownsPending && player.isRegistered()) sender.sendVarbit(BUSY_VARBIT, 0);
        this.stop();
        return;
      }
      if (tick === delay) vanish();
      if (tick === delay + 3 && ring.house) {
        // The house's loading holds the player still and sets busy from here on.
        cancelPendingTeleport(player, pending);
        const arrived = enterOwnHouse(player, ring, { from: origin, privateArea });
        if (arrived) scheduleStowaway(player, source, locationSnapshot(player));
        this.stop();
        return;
      }
      if (tick === delay + 3) {
        if (sameRing) {
          if (!sameTile(locationSnapshot(player), ring.destination)) player.moveTo(ring.destination);
          pending.landed = true;
          if (!ring.invalid && (!ring.refusal || ring.noRing)) rememberUse(player, ring);
        } else {
          const teleportFrom = locationSnapshot(player);
          const fromInstance = privateArea != null;
          player.moveTo(ring.destination);
          const landed = player.getLocation?.();
          const arrived = landed && landed.getX() === ring.destination.getX() &&
            landed.getY() === ring.destination.getY() && landed.getZ() === ring.destination.getZ() &&
            teleportFrom && !sameTile(landed, teleportFrom) &&
            player.getTeleportSerial?.() === (teleportSerial === undefined ? undefined : teleportSerial + 1) &&
            (player.getPrivateArea?.() ?? null) === privateArea && player.getHitpoints?.() > 0 &&
            !player.isDyingReturn?.() && player.isRegistered();
          if (!arrived) {
            const ownsPending = cancelPendingTeleport(player, pending);
            if (ownsPending && player.isRegistered()) sender.sendVarbit(BUSY_VARBIT, 0);
            this.stop();
            return;
          }
          pending.landed = true;
          // Emit arrival only after the player reaches the requested tile.
          core.PluginManager?.emitCustomEvent?.("teleport:landed", {
            player, from: origin, fromInstance, to: landed, source: "fairy-ring", code: ring.code,
          });
          rememberUse(player, ring);
        }
        if (pending.landed) {
          scheduleStowaway(player, source, locationSnapshot(player));
        }
        if (!ring.refusal) {
          pluginApi.emitCustomEvent("fairy-rings:travelled", { player, code: ring.code, destination: player.getLocation() });
        }
        player.performAnimation(new core.Animation(APPEAR_ANIMATION));
      }
      if (tick === delay + 4) {
        sender.sendVarbit(BUSY_VARBIT, 0);
        player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
        released = { hold: pending.hold };
        lingeringHolds.set(player, released);
        pending.hold = undefined;
        cancelPendingTeleport(player, pending);
        if (ring.refusal) {
          refusalBox(player, ring.refusal);
        } else if (sameRing) {
          player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
            .add(new core.PlayerDialogue(0, HARDLY_MOVED, HARDLY_MOVED_EXPRESSION)));
        }
      }
    }
  })();
  core.TaskManager.submit(task);
  // After the task that lets go of them. A start that fails ends the teleport.
  try {
    if (delay === 0) vanish();
    holdMovement(player, pending);
  } catch (error) {
    task.stop();
    throw error;
  }
}

/**
 * DIQ's arrival (rsprox 230/02879 ticks 6485-6487): the house loads as a house teleport's does, with no appear
 * animation, and the player stands beside its ring.
 */
function enterOwnHouse(player, ring, { from, privateArea }) {
  player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
  pluginApi.emitCustomEvent("construction:fairy-ring-travel", { player });
  const area = player.getPrivateArea?.() ?? null;
  if (!area || area === privateArea) {
    // Construction kept them out and said why (guests in a house that opens in building mode).
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    return false;
  }
  const to = locationSnapshot(player);
  core.PluginManager?.emitCustomEvent?.("teleport:landed", {
    player, from, fromInstance: privateArea != null, to, source: "fairy-ring", code: ring.code,
  });
  rememberUse(player, ring);
  pluginApi.emitCustomEvent("fairy-rings:travelled", { player, code: ring.code, destination: to });
  return true;
}

/** The refusal's mesbox, logged as a mesbox chat line too (as recorded). */
function refusalBox(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

/** The ring at a configured tile: the one whose arrival tile is on or beside it. */
function ringAt(from) {
  return from ? [...rings.values()].find((candidate) => candidate.destination?.getDistance(from) <= 1) ?? null : null;
}

/**
 * A locked code (rsprox_transcripts/226/01695.txt:8805-8865, AJP before the first visit to Varlamore): the code
 * becomes the last destination, the fairy teleport plays back onto the player's own ring and, on arrival, a mesbox
 * says why. Nothing goes in the travel log. DIQ without a ring in the player's house does the same (237/01098 ticks
 * 16204-16210), but stays in the log (234/03275 shows it there for a player with no house). A ring with no arrival tile of its own in the cache (the withered Fisher
 * Realm's) lands on the ring's tile. Returns false when the teleport checks stop it.
 */
function refuseLockedCode(player, ring, from, fromClick, message) {
  const back = ringAt(from)?.destination ?? from ?? null;
  if (!core.TeleportHandler.checkReqs(player, back ?? locationSnapshot(player), 20)) return false;
  sendLastDestination(player, ring);
  player.setAttribute(LAST_CODE_ATTRIBUTE, ring.code);
  if (ring.noRing) pluginApi.emitCustomEvent("fairy-rings:invalid", { player, code: ring.code });
  if (!back) {
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    refusalBox(player, message);
    return true;
  }
  fairyTeleport(player, { ...ring, destination: back, refusal: message }, from, fromClick);
  return true;
}

function playerDied({ player }) {
  if (!player) return;
  const pending = pendingTeleports.get(player);
  if (cancelPendingTeleport(player, pending) && player.isRegistered()) {
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
  }
}

/** A relic given up since (relics reset, a re-pick) grants nothing: the ring's own rules apply. */
function heldRelic(granted) {
  return granted && granted.active?.() !== false ? granted : null;
}

/** The checks on a trip once the dials (or AJQ's warning) are closed; a refusal answers the player and clears busy. */
function tripAllowed(player, ring, from, relic) {
  const sender = player.getPacketSender();
  const locked = codeLockRefusal(player, ring);
  if (locked) {
    if (!refuseLockedCode(player, ring, from, true, locked)) sender.sendVarbit(BUSY_VARBIT, 0);
    return false;
  }
  const refused = relic?.refuse?.(checkedTile(ring)) ?? null;
  if (refused) player.sendMessage(refused);
  if (refused || !core.TeleportHandler.checkReqs(player, checkedTile(ring), relic?.wildernessLevel ?? 20)) {
    sender.sendVarbit(BUSY_VARBIT, 0);
    return false;
  }
  return true;
}

/** AJQ's warning answered Yes: the player may have moved, or stopped qualifying, while it was open. */
function proceedIntoDark(player, ring, configured, granted) {
  const relic = heldRelic(granted);
  if (!stillAtRing(player, configured) || (!relic && !canUse(player))) {
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    return;
  }
  const from = configured?.tile;
  if (tripAllowed(player, ring, from, relic)) fairyTeleport(player, ring, from, true);
}

function confirmDial(player) {
  // Closing the dials, below, forgets the ring.
  const configured = configuredRing.get(player);
  if (!stillAtRing(player, configured)) {
    closeDials(player);
    return;
  }
  const from = configured?.tile;
  const granted = relicDials.get(player) ?? null;
  relicDials.delete(player);
  const relic = heldRelic(granted);
  if (!relic && !canUse(player)) return;
  const ring = resolveRing(player, rings.get(codeFromDials(player)), from);
  if (!ring?.destination) {
    pluginApi.emitCustomEvent("fairy-rings:invalid", { player, code: codeFromDials(player) });
    // The ring being used, as its own destination: the same "hardly moved" outcome (Wiki).
    const here = ringAt(from);
    if (!here) {
      player.sendMessage("The fairy ring combination is not a valid destination.");
      return;
    }
    closeDials(player, true);
    if (!core.TeleportHandler.checkReqs(player, here.destination, 20)) {
      player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
      return;
    }
    fairyTeleport(player, { ...here, invalid: true }, from, true);
    return;
  }
  // The open dials count as busy for the teleport checks, so they close first.
  closeDials(player, true);
  if (!tripAllowed(player, ring, from, relic)) return;
  const sender = player.getPacketSender();
  relic?.chosen?.({ ...ring, destination: checkedTile(ring) });
  sendLastDestination(player, ring);
  player.setAttribute(LAST_CODE_ATTRIBUTE, ring.code);
  if (ring.code === DARK_WARNING_CODE && !Darkness.hasLightSource(player)) {
    sender.sendVarbit(BUSY_VARBIT, 1);
    const warning = {
      player,
      warning: DARK_WARNING,
      proceed: () => proceedIntoDark(player, ring, configured, granted),
      stayOut: () => sender.sendVarbit(BUSY_VARBIT, 0),
    };
    pluginApi.emitCustomEvent("warning-screen:show", warning);
    if (warning.handled) return;
  }
  fairyTeleport(player, ring, from, true);
}

/**
 * Travel log clicks: use a code, add or remove a favourite. The text rows have op1 "Use code" and
 * op2 "Add Favourite"/"Remove Favourite" (rev 241 fairyrings_log); the stars have only the favourite
 * op. Decided from the op: IF_BUTTON packets carry no menu text.
 */
function logAction(player, childId, op) {
  const slots = favouriteSlots(player);
  const favouriteSlot = childId >= FAVOURITE_TEXT && childId < FAVOURITE_TEXT + MAX_FAVOURITES
    ? childId - FAVOURITE_TEXT
    : FAVOURITE_STARS.indexOf(childId);
  if (favouriteSlot >= 0) {
    if (!slots[favouriteSlot]) return;
    if (op === LOG_FAVOURITE_OP || FAVOURITE_STARS.includes(childId)) {
      slots[favouriteSlot] = "";
      saveFavourites(player, slots);
      sendFavouriteVarbits(player, slots);
      refreshTravelLog(player);
    } else {
      useCode(player, slots[favouriteSlot]);
    }
    return;
  }
  if (childId === HIDEOUT_COMPONENT) {
    useCode(player, hideoutCode(player));
    return;
  }
  const ring = ringsByComponent.get(childId);
  if (!ring) return;
  const adding = op === LOG_FAVOURITE_OP || childId === ring.starComponent;
  if (!adding) {
    useCode(player, ring.code);
    return;
  }
  if (slots.includes(ring.code)) return;
  const free = slots.indexOf("");
  if (free < 0) {
    // Ours: the line when all 10 slots are full.
    player.sendMessage("You can't have more than 10 favourite fairy ring codes.");
    return;
  }
  slots[free] = ring.code;
  saveFavourites(player, slots);
  player.sendMessage(`Added ${spacedCode(ring.code)} to your favourites.`);
  sendFavouriteVarbits(player, slots);
  refreshTravelLog(player);
}

function interfaceAction(event) {
  const { player, groupId, childId } = event;
  if (groupId !== DIALS_INTERFACE && groupId !== LOG_INTERFACE) return;
  event.handled = true;
  // A click can arrive after the dials closed: a walk click handled first in the same tick closes them.
  if (player.getInterfaceId() !== DIALS_INTERFACE) return;
  const sender = player.getPacketSender();
  if (groupId === DIALS_INTERFACE) {
    const button = DIAL_BUTTONS.get(childId);
    if (button) {
      const [dial, step] = button;
      sender.sendVarbit(DIAL_VARBITS[dial], (sender.getVarbit(DIAL_VARBITS[dial]) + step) & 3);
    } else if (childId === CONFIRM_CHILD_ID) {
      confirmDial(player);
    } else if (childId === CLOSE_CHILD_ID) {
      closeDials(player);
    }
  } else {
    logAction(player, childId, event.action ?? event.opId);
  }
}

/**
 * Closing the dials, by any route, closes the travel log and its search box in the chatbox (as
 * OSRS does on Confirm). Closing them without going clears busy (the warning's own stay-out does).
 */
function interfaceClosed({ player, interfaceId }) {
  if (interfaceId !== DIALS_INTERFACE) return;
  // A relic's grant ends with its dials (a later Confirm is a ring's own).
  relicDials.delete(player);
  configuredRing.delete(player);
  const sender = player.getPacketSender();
  sender.closeSubInterface(SIDE_MODAL);
  sender.sendClientScript(MESLAYER_CLOSE_SCRIPT, SEARCH_MESLAYER);
  if (!going.has(player)) sender.sendVarbit(BUSY_VARBIT, 0);
}

function lastDestination({ player, location }) {
  if (!player || !canUse(player)) return;
  const ring = resolveRing(player, rings.get(String(player.getAttribute(LAST_CODE_ATTRIBUTE) ?? "")), ringTile(location));
  if (!ring?.destination) {
    player.sendMessage("You haven't used the fairy ring teleportation system yet.");
    return;
  }
  const locked = codeLockRefusal(player, ring);
  if (locked) {
    refuseLockedCode(player, ring, ringTile(location), false, locked);
    return;
  }
  if (!core.TeleportHandler.checkReqs(player, checkedTile(ring), 20)) return;
  fairyTeleport(player, ring, ringTile(location), false);
}

function zanaris({ player, location }) {
  if (!player || !canUse(player)) return;
  const ring = rings.get("BKS");
  if (!core.TeleportHandler.checkReqs(player, ring.destination, 20)) return;
  fairyTeleport(player, ring, ringTile(location), false);
}

/** "Use" on a Zanaris exit ring: the fairy teleport out, needing neither staff nor quest. */
function useExitRing({ player, objectId, location }) {
  const ring = exitRings.get(objectId);
  if (!player || !ring) return;
  if (!core.TeleportHandler.checkReqs(player, ring.destination, 20)) return;
  fairyTeleport(player, ring, ringTile(location), false);
}

/**
 * The ring's "Favourites" picks a favourite from its sub-menu (sub-ops 1-10, one per saved slot)
 * and teleports there at once; chosen without one (the option itself), it only says so.
 */
function favouritesOption({ player, location, subOpId }) {
  if (!player || !canUse(player)) return;
  const slot = Number(subOpId) - 1;
  const slots = favouriteSlots(player);
  const code = Number.isInteger(slot) && slot >= 0 && slot < MAX_FAVOURITES ? slots[slot] : "";
  if (!code) {
    player.sendMessage("You will need to select a favourite from the sub-menu.");
    return;
  }
  const ring = resolveRing(player, rings.get(code), ringTile(location));
  if (!ring?.destination) return;
  const locked = codeLockRefusal(player, ring);
  if (locked) {
    refuseLockedCode(player, ring, ringTile(location), false, locked);
    return;
  }
  if (!core.TeleportHandler.checkReqs(player, checkedTile(ring), 20)) return;
  fairyTeleport(player, ring, ringTile(location), false);
}

/** At login: the last destination and the favourite slots. */
function sendLastOnLogin({ player }) {
  const ring = rings.get(String(player.getAttribute(LAST_CODE_ATTRIBUTE) ?? ""));
  if (ring) sendLastDestination(player, ring);
  const slots = favouriteSlots(player);
  if (slots.some(Boolean)) sendFavouriteVarbits(player, slots);
}

function attach(api) {
  core = api.core;
  pluginApi = api;
  rings = loadRings();
  exitRings = loadExitRings(core.ObjectIdentifiers);
  ringsByComponent = new Map();
  for (const ring of rings.values()) {
    if (ring.logComponent > 0) ringsByComponent.set(ring.logComponent, ring);
    if (ring.starComponent > 0) ringsByComponent.set(ring.starComponent, ring);
  }
}

/** Monsters cannot attack a player standing in the centre of a fairy ring (Wiki: Fairy ring). */
function protectRingCentre(event) {
  const { attacker, target } = event ?? {};
  if (!attacker?.isNpc?.() || !target?.isPlayer?.()) return;
  const location = target.getLocation?.();
  if (!location) return;
  if ([...rings.values()].some((ring) => ring.destination?.equals?.(location))) event.allow = false;
}

/** The rings' options, as the cache names them (op 3 is a plain "Last-destination", not a multiloc). */
function ringOptions() {
  return {
    Zanaris: zanaris, Configure: openDial, "Last-destination": lastDestination, Favourites: favouritesOption, Use: useExitRing,
  };
}

module.exports = {
  name: "FairyRings",
  description: "Fairy rings: the three-dial interface for all 64 codes, travel log with favourites, last-destination, quest-gated rings and the Zanaris exit rings.",
  members: true,
  _test: {
    loadRings,
    codeFromDials,
    setDials,
    canUse,
    openDial,
    confirmDial,
    lastDestination,
    useExitRing,
    interfaceAction,
    interfaceClosed,
    playerDied,
    ringOptions,
    sendLastOnLogin,
    rings: () => rings,
    FAVOURITE_VARBITS,
    FAVOURITE_OPVIS_VARBIT,
    USE_CODE_SOUND,
    DIAL_VARBITS,
    DIAL_LETTERS,
    LAST_CODE_ATTRIBUTE,
    USED_CODES_ATTRIBUTE,
    FAVOURITES_ATTRIBUTE,
    sourceRing,
    stowawayIdFor,
    STOWAWAY_CREATURES,
  },
  register(api) {
    attach(api);
    api.persistAttribute(LAST_CODE_ATTRIBUTE);
    api.persistAttribute(USED_CODES_ATTRIBUTE);
    api.persistAttribute(FAVOURITES_ATTRIBUTE);
    api.onCanAttack(protectRingCentre);
    api.onObjectInteraction("Fairy ring", ringOptions());
    api.onInterfaceActionClick(interfaceAction);
    api.onCustomEvent("interface:closed", interfaceClosed);
    api.onPlayerDeath?.(playerDied);
    api.onCustomEvent("fairy-rings:configure", openDial);
    api.onCustomEvent("fairy-rings:zanaris", zanaris);
    api.onCustomEvent("fairy-rings:last-destination", lastDestination);
    api.onCustomEvent("fairy-rings:favourites", favouritesOption);
    api.onCustomEvent("fairy-rings:destinations", destinationsEvent);
    api.onPlayerLogin(sendLastOnLogin);
    api.log("registered", { rings: rings.size });
  },
};
