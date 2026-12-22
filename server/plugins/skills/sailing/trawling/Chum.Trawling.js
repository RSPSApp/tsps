// The chum stations: Operate spreads an offcut into the shoal nearby, which then gives the player who
// did it more fish until it next stops (Wiki, Deep sea trawling 15435465: one offcut a stop, each
// player for themselves since 15 July 2026).
const common = require("./Common.Trawling");
const shoals = require("./Shoals.Trawling");
const cargo = require("../Cargo.Sailing");
const { facilityAt, facilityRequirements } = require("../BoatFacilities.Sailing");
const { outwardFrom } = require("../Salvaging.Sailing");

const FIRST_STATION = 59743;
/** Four locs to a kind, by size and side (cache). */
const LOCS_A_KIND = 4;
/**
 * The chum station, the advanced one and the spreader (Wiki 15369742, 15369270 and 15404297): the
 * offcuts it spreads, how many fish it cuts a tick (ChumCut.Trawling.js) and the Fishing level it takes.
 */
const KINDS = Object.freeze([
  { spreads: ["plain"], cuts: 2, fishing: 64 },
  { spreads: ["plain", "fine"], cuts: 3, fishing: 68 },
  { spreads: ["plain", "fine"], cuts: 4, fishing: 1 },
]);
/** Spreading (rsprox 907 tick 1505: Oarswoman Olga at a sloop's station). */
const SEQ_SPREAD = 13436;
const SOUND_SPREAD = 2444;
const SOUND_SPREAD_DELAY = 15;
const SOUND_SPREAD_RANGE = 5;
/** Within this many tiles it is at full volume. */
const SOUND_SPREAD_SIZE = 2;

const NAMES = Object.freeze({ plain: "fish offcuts", fine: "fine fish offcuts" });
const STATION_NAMES = ["Chum station", "Advanced chum station", "Chum spreader"];

/** Video BGE2sEDJqII, 214 s. */
const NO_SHOALS = "There are no nearby shoals to bait.";
/** Ours, both. */
const ALREADY_BAITED = "You have already baited that shoal.";
const noOffcuts = (names) => (names.length ? `You need some ${names.map((name) => NAMES[name]).join(" or ")} to bait that shoal.`
  : "This chum station can't spread the fine fish offcuts that shoal wants.");

/** A chum station loc's kind, or undefined for any other loc. */
function kindOf(locId) {
  return KINDS[Math.floor((locId - FIRST_STATION) / LOCS_A_KIND)];
}

/** The chum station on a boat, or undefined: { hotspot, loc, kind }. */
function stationOn(boat) {
  const loc = (common.core().BoatManager.getSpec(boat)?.locs ?? []).find((one) => one.hotspot !== undefined && kindOf(one.id));
  return loc && { hotspot: loc.hotspot, loc, kind: kindOf(loc.id) };
}

/** The kinds of offcut a station can spread for a shoal, the cheaper first; it goes by the shoal's own species. */
function baitsFor({ kind }, shoal) {
  return kind.spreads.filter((name) => shoal.own.bait.includes(name));
}

/** The first of these offcuts with one to take, through `take(itemId)`; its name, or undefined. */
function takeOffcut(names, take) {
  return names.find((name) => take(common.OFFCUTS[name]));
}

/** Takes one of an item from the boat's hold. */
function takeFromHold(captain, owned, itemId) {
  const slot = owned.cargo.findIndex((entry) => entry?.id === itemId);
  if (slot < 0 || cargo.take(owned, slot, itemId, 1) === 0) return false;
  common.core().PluginManager.emitCustomEvent("sailing:cargo-changed", { player: captain, boat: owned });
  return true;
}

/** Whoever spreads an offcut: their sequence and the station's sound, for everyone aboard. */
function spread(worker, boat, station) {
  const { Animation, BoatManager } = common.core();
  worker.performAnimation(new Animation(SEQ_SPREAD));
  const { x, y, level } = station.loc;
  for (const aboard of BoatManager.getDeck(boat)?.getPlayers() ?? []) {
    aboard.getPacketSender().sendAreaSound(SOUND_SPREAD, boat.deckBaseX + x, boat.deckBaseY + y, level, 1,
      SOUND_SPREAD_DELAY, SOUND_SPREAD_RANGE, SOUND_SPREAD_SIZE);
  }
}

/** The station a player clicked on the boat they are on, with its saved record. */
function clickedStation(event) {
  const { BoatManager, Sailing } = common.core();
  const boat = kindOf(event.objectId) && BoatManager.getBoatAboard(event.player);
  const owned = boat && Sailing.ownedOf(boat);
  const station = owned && stationOn(boat);
  return station && { boat, owned, station };
}

/** Why the player cannot use the station, or undefined. An active facility: its Sailing level counts each time. */
function refusal(player, owned, { hotspot, kind }) {
  const { Skill } = common.core();
  const skills = player.getSkillManager();
  const { sailing } = facilityRequirements(facilityAt(owned, hotspot));
  if (skills.getCurrentLevel(Skill.SAILING) < sailing) return `You need a Sailing level of ${sailing} to operate this chum station.`;
  if (skills.getCurrentLevel(Skill.FISHING) < kind.fishing) return `You need a Fishing level of ${kind.fishing} to operate this chum station.`;
  return undefined;
}

/**
 * Operate: one offcut into the nearest shoal, from the player's inventory or, for the captain, the
 * boat's hold.
 */
function operate(event) {
  const clicked = clickedStation(event);
  if (!clicked) return false;
  const { player } = event;
  const { boat, owned, station } = clicked;
  const { PluginManager, Sailing } = common.core();
  const captain = Sailing.ownerOf(boat);
  const refused = refusal(player, owned, station);
  if (refused) {
    player.sendMessage(refused);
    return true;
  }
  // The click comes before this tick's boats move.
  const shoal = shoals.inReach(boat, station.loc, true);
  if (!shoal) {
    player.sendMessage(NO_SHOALS);
    return true;
  }
  if (shoal.baited.has(player)) {
    player.sendMessage(ALREADY_BAITED);
    return true;
  }
  const inventory = player.getInventory();
  const taken = takeOffcut(baitsFor(station, shoal), (itemId) => {
    if (inventory.contains(itemId)) {
      inventory.deleteNumber(itemId, 1);
      return true;
    }
    return captain === player && takeFromHold(captain, owned, itemId);
  });
  if (!taken) {
    player.sendMessage(noOffcuts(baitsFor(station, shoal)));
    return true;
  }
  // About the player alone: a crewmate at the station stays, and so does the player's own cutting there.
  PluginManager.emitCustomEvent("sailing:hands-taken", { player, hotspot: station.hotspot });
  player.setPositionToFace(outwardFrom(boat, station.loc, owned, station.hotspot));
  spread(player, boat, station);
  shoal.baited.add(player);
  player.sendMessage(`You bait a nearby ${shoal.kind.name} shoal with some ${NAMES[taken]}.`);
  return true;
}

function attach(api) {
  for (const name of STATION_NAMES) api.onObjectInteraction(name, { Operate: operate });
}

module.exports = { attach, clickedStation, stationOn, baitsFor, takeOffcut, takeFromHold, spread, refusal, NAMES };
