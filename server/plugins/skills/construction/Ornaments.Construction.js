"use strict";

const { api, CacheDefinitions, Item, ItemDefinition } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");

/**
 * League reward ornament kits for POH furniture (Wiki, each scroll's page): a scroll used on its
 * piece in building mode is consumed and redecorates it; taking the decoration off ("Revert" on the
 * fiery pool, "Remove" on the others) gives the scroll back and leaves the furniture standing.
 *
 * The Trailblazer Reloaded pool scroll restyles every ornate rejuvenation pool in the house, the
 * same house-wide save / stamp / inherit / varbit flow as goblin decorations, with the league
 * scroll's consume, return, ornate-only and Revert rules. The choice is the house save's
 * `leagueDecorations.pool`. Spirit trees, scrying pools, marble portals and the crystalline nexus
 * stay one piece per scroll; those pieces carry `ornament` (and `ornamentPlain`, the look under it).
 *
 * Objects are the cache's gamevals. The pool's lines are the Wiki's transcript; the other kits' have
 * none, so theirs follow it. Not from a capture.
 */

const INSTALL_BUILDING_MODE = "You must be in building mode to try installing furniture.";
const REMOVE_BUILDING_MODE = "You can only remove this kit in building mode.";
const NO_SPACE = "You don't have enough inventory space.";
const POOL_VARBIT = Ids.varbit("poh_decor_leagues_4_pool");
const POOL_KEY = "ORNATE_REJUVENATION_POOL";

/** The marble portals' gameval endings: poh_portal_marble_<x> has a poh_portal_league_5_<x>. */
const PORTALS = ("empty varrock varrock_varrock1st varrock_ge1st lumbridge falador camelot camelot_camelot1st "
  + "camelot_seers1st ardougne yanille yanille_watchtower1st yanille_yanille1st kharyrll lunarisle senntisten "
  + "annakarl waterbirth fishingguild marim kourend fortis stronghold catherby ghorrock carrallangar weiss "
  + "arceuus_library draynor_manor battlefront mind_altar salve_graveyard fenkenstrain west_ardougne "
  + "harmony_island cemetery barrows ape_atoll trollheim paddewwa lassar dareeyak ourania barbarian khazard "
  + "iceplateau respawn boat").split(" ");
let portals;
let leagueLooks;
let poolLook;

/** The Raging Echoes look of a marble portal showing `plain` (undirected: the empty frame). */
function portalLook(plain) {
  portals ??= new Map(PORTALS.map((x) => [Ids.loc(`poh_portal_marble_${x}`), Ids.loc(`poh_portal_league_5_${x}`)]));
  return portals.get(plain ?? Ids.loc("poh_portal_marble_empty"));
}

const fixed = (scroll, name) => {
  let loc;
  return { scroll, look: () => (loc ??= Ids.loc(name)) };
};

const KITS = {
  ORNATE_REJUVENATION_POOL: fixed("league_4_rejuvination_pool_scroll", "league_4_poh_pool_rejuvenation"),
  SPIRIT_TREE: fixed("league_5_spirit_tree_scroll", "league_5_poh_spirit_tree"),
  SPIRIT_TREE_AND_FAIRY_RING: fixed("league_5_spirit_tree_scroll", "league_5_poh_spirit_ring"),
  SCRYING_POOL: fixed("league_5_scrying_scroll", "poh_league05_scrying_pool"),
  CRYSTALLINE_PORTAL_NEXUS: fixed("league_5_nexus_scroll", "poh_nexus_portal_league_5"),
  MARBLE_PORTAL_FRAME: { scroll: "league_5_portal_scroll", look: portalLook },
};

function kitOf(furniture) { return KITS[furniture?.buildableKey]; }
const nameOf = (id) => CacheDefinitions.getObject(id)?.name ?? "furniture";
const fieryPool = () => (poolLook ??= Ids.loc("league_4_poh_pool_rejuvenation"));

function flagsOf(house) {
  const flags = house.save?.leagueDecorations;
  return flags && typeof flags === "object" ? flags : {};
}

function writeFlags(house, flags) {
  if (Object.keys(flags).length) house.save.leagueDecorations = flags;
  else delete house.save.leagueDecorations;
}

function setPool(house, on) {
  const flags = { ...flagsOf(house) };
  if (on) flags.pool = true;
  else delete flags.pool;
  writeFlags(house, flags);
}

function poolPieces(house) {
  return house.furnitureEntries()
    .map((row) => row.furniture)
    .filter((furniture) => furniture.buildableKey === POOL_KEY);
}

function wearsPool(furniture) {
  return furniture.buildableKey === POOL_KEY
    && (furniture.ornament || furniture.displayObjectId === fieryPool());
}

function poolOn(house) {
  return !!flagsOf(house).pool || poolPieces(house).some(wearsPool);
}

function stampPool(house) {
  const look = fieryPool();
  for (const furniture of poolPieces(house)) {
    furniture.ornament = true;
    furniture.displayObjectId = look;
  }
}

function clearPool(house) {
  setPool(house, false);
  for (const furniture of poolPieces(house)) {
    delete furniture.ornament;
    delete furniture.ornamentPlain;
    delete furniture.displayObjectId;
  }
}

/**
 * Gives each ornamented piece its kit's look; a portal directed elsewhere takes that destination's.
 * The pool theme is house-wide: a save from before the flag is adopted from any fiery ornate pool.
 */
function applySaved(house) {
  if (!house?.save) return;
  const pieces = poolPieces(house);
  const on = !!flagsOf(house).pool || pieces.some(wearsPool);
  if (on) {
    if (!flagsOf(house).pool) {
      // Main decorated each ornate pool with its own scroll. Adopting that save as one
      // house-wide theme would otherwise keep every extra scroll.
      const paid = pieces.filter((furniture) => furniture.ornament).length;
      setPool(house, true);
      if (paid > 1 && house.owner) {
        const scroll = Ids.obj(KITS[POOL_KEY].scroll);
        for (let i = 1; i < paid; i++) house.owner.getInventory().forceAdd(house.owner, new Item(scroll, 1));
      }
      House.saveHouse(house);
    }
    stampPool(house);
  }
  for (const { furniture } of house.furnitureEntries()) {
    if (furniture.buildableKey === POOL_KEY) continue;
    const kit = furniture.ornament && kitOf(furniture);
    if (!kit) continue;
    leagueLooks ??= new Set(PORTALS.map((x) => Ids.loc(`poh_portal_league_5_${x}`)));
    let plain = furniture.displayObjectId;
    if (furniture.buildableKey === "MARBLE_PORTAL_FRAME") {
      // An undirected portal has no plain loc. Leaving `ornamentPlain` undefined
      // makes the house save fail persistence (`JSON-compatible values`).
      if (furniture.ornamentPlain == null) delete furniture.ornamentPlain;
      if (leagueLooks.has(plain)) continue;
      if (plain != null) furniture.ornamentPlain = plain;
    }
    const look = kit.look(plain);
    if (look != null) furniture.displayObjectId = look;
  }
}

/** A new ornate pool in a house that already has the fiery theme takes that look. */
function inheritDecorations(house, buildableKey) {
  if (buildableKey === POOL_KEY) applySaved(house);
}

function syncVarbits(house) {
  if (!house?.owner?.getPacketSender) return;
  house.owner.getPacketSender().sendVarbit(POOL_VARBIT, poolOn(house) ? 1 : 0);
}

function redraw(player, house) {
  House.saveHouse(house);
  syncVarbits(house);
  House.rebuildRooms(player, house);
}

function furnitureAt(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  return furniture ? { house, furniture } : null;
}

function decorated(house, furniture) {
  if (furniture.buildableKey === POOL_KEY) return poolOn(house) || furniture.ornament;
  return !!furniture.ornament;
}

/** A kit's scroll used on its piece. */
function useScroll(event) {
  const found = furnitureAt(event);
  const kit = found && kitOf(found.furniture);
  if (!kit || event.itemId !== Ids.obj(kit.scroll)) return false;
  const { player } = event;
  const { house, furniture } = found;
  if (house.owner !== player || !House.isBuildingMode(player)) {
    player.sendMessage(INSTALL_BUILDING_MODE);
    return true;
  }
  if (decorated(house, furniture) || !player.getInventory().contains(event.itemId)) return true;
  const name = nameOf(event.objectId);
  const scroll = ItemDefinition.forId(event.itemId).getName();
  player.getInventory().deleteNumber(event.itemId, 1);
  if (furniture.buildableKey === POOL_KEY) {
    setPool(house, true);
    stampPool(house);
  } else {
    furniture.ornament = true;
    applySaved(house);
  }
  player.sendMessage(`You decorate the ${name} using your ${scroll}.`);
  redraw(player, house);
  return true;
}

/** "Revert" or "Remove" on an ornamented piece: the kit comes off and the scroll comes back. */
function takeOff(event) {
  const found = furnitureAt(event);
  if (!found || !kitOf(found.furniture) || !decorated(found.house, found.furniture)) return false;
  const { player } = event;
  const { house, furniture } = found;
  if (house.owner !== player) return true;
  if (!House.isBuildingMode(player)) {
    player.sendMessage(REMOVE_BUILDING_MODE);
    return true;
  }
  const name = nameOf(event.objectId);
  api.sendMultiChatboxPrompt(player, "Remove decorations?", "Yes - remove it.", () => {
    if (House.houseFor(player) !== house || !House.isBuildingMode(player) || !decorated(house, furniture)) return;
    const scroll = Ids.obj(kitOf(furniture).scroll);
    if (player.getInventory().getFreeSlots() < 1) return player.sendMessage(NO_SPACE);
    player.getInventory().adds(scroll, 1);
    if (furniture.buildableKey === POOL_KEY) {
      clearPool(house);
    } else {
      if (furniture.buildableKey === "MARBLE_PORTAL_FRAME" && furniture.ornamentPlain != null) {
        furniture.displayObjectId = furniture.ornamentPlain;
      } else delete furniture.displayObjectId;
      delete furniture.ornament;
      delete furniture.ornamentPlain;
    }
    player.sendMessage(`You carefully remove the decorations from the ${name}.`);
    redraw(player, house);
  }, "No - leave it.", () => {});
  return true;
}

/** A deleted room takes its furniture with it: the scrolls on it go back to the owner. */
function roomRemoved({ player, house, room }) {
  let poolInRoom = false;
  for (const furniture of Object.values(room?.furnitureByLocation ?? {})) {
    if (furniture.buildableKey === POOL_KEY) {
      if (furniture.ornament || flagsOf(house).pool) poolInRoom = true;
      continue;
    }
    const kit = furniture.ornament && kitOf(furniture);
    // ponytail: forceAdd, as a flatpack is returned; no live case to copy for a full inventory.
    if (kit) player.getInventory().forceAdd(player, new Item(Ids.obj(kit.scroll), 1));
  }
  if (!poolInRoom) return;
  if (poolPieces(house).length) return;
  player.getInventory().forceAdd(player, new Item(Ids.obj(KITS[POOL_KEY].scroll), 1));
  setPool(house, false);
}

function attach(api) {
  api.onCustomEvent("construction:room-removed", roomRemoved);
}

module.exports = { attach, useScroll, takeOff, applySaved, inheritDecorations, syncVarbits, KITS };
