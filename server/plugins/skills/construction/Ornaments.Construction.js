"use strict";

const { api, CacheDefinitions, Item, ItemDefinition } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");

/**
 * League reward ornament kits for POH furniture (Wiki, each scroll's page): a scroll used on its
 * piece in building mode is consumed and redecorates it; taking the decoration off ("Revert" on the
 * fiery pool, "Remove" on the others) gives the scroll back and leaves the furniture standing.
 * The piece's save carries `ornament` (and `ornamentPlain`, the look under it).
 *
 * Objects are the cache's gamevals. The pool's lines are the Wiki's transcript; the other kits' have
 * none, so theirs follow it. Not from a capture.
 */

const INSTALL_BUILDING_MODE = "You must be in building mode to try installing furniture.";
const REMOVE_BUILDING_MODE = "You can only remove this kit in building mode.";
const NO_SPACE = "You don't have enough inventory space.";
const POOL_VARBIT = Ids.varbit("poh_decor_leagues_4_pool");

/** The marble portals' gameval endings: poh_portal_marble_<x> has a poh_portal_league_5_<x>. */
const PORTALS = ("empty varrock varrock_varrock1st varrock_ge1st lumbridge falador camelot camelot_camelot1st "
  + "camelot_seers1st ardougne yanille yanille_watchtower1st yanille_yanille1st kharyrll lunarisle senntisten "
  + "annakarl waterbirth fishingguild marim kourend fortis stronghold catherby ghorrock carrallangar weiss "
  + "arceuus_library draynor_manor battlefront mind_altar salve_graveyard fenkenstrain west_ardougne "
  + "harmony_island cemetery barrows ape_atoll trollheim paddewwa lassar dareeyak ourania barbarian khazard "
  + "iceplateau respawn boat").split(" ");
let portals;
let leagueLooks;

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

/** Gives each ornamented piece its kit's look; a portal directed elsewhere takes that destination's. */
function applySaved(house) {
  if (!house?.save) return;
  for (const { furniture } of house.furnitureEntries()) {
    const kit = furniture.ornament && kitOf(furniture);
    if (!kit) continue;
    leagueLooks ??= new Set(PORTALS.map((x) => Ids.loc(`poh_portal_league_5_${x}`)));
    let plain = furniture.displayObjectId;
    if (furniture.buildableKey === "MARBLE_PORTAL_FRAME") {
      if (leagueLooks.has(plain)) continue;
      if (plain != null) furniture.ornamentPlain = plain;
    }
    const look = kit.look(plain);
    if (look != null) furniture.displayObjectId = look;
  }
}

function syncVarbits(house) {
  if (!house?.owner?.getPacketSender) return;
  const fiery = house.furnitureEntries().some(({ furniture }) => furniture.ornament && furniture.buildableKey === "ORNATE_REJUVENATION_POOL");
  house.owner.getPacketSender().sendVarbit(POOL_VARBIT, fiery ? 1 : 0);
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
  if (furniture.ornament || !player.getInventory().contains(event.itemId)) return true;
  const name = nameOf(event.objectId);
  const scroll = ItemDefinition.forId(event.itemId).getName();
  player.getInventory().deleteNumber(event.itemId, 1);
  furniture.ornament = true;
  applySaved(house);
  player.sendMessage(`You decorate the ${name} using your ${scroll}.`);
  redraw(player, house);
  return true;
}

/** "Revert" or "Remove" on an ornamented piece: the kit comes off and the scroll comes back. */
function takeOff(event) {
  const found = furnitureAt(event);
  if (!found?.furniture.ornament || !kitOf(found.furniture)) return false;
  const { player } = event;
  const { house, furniture } = found;
  if (house.owner !== player) return true;
  if (!House.isBuildingMode(player)) {
    player.sendMessage(REMOVE_BUILDING_MODE);
    return true;
  }
  const name = nameOf(event.objectId);
  api.sendMultiChatboxPrompt(player, "Remove decorations?", "Yes - remove it.", () => {
    if (House.houseFor(player) !== house || !House.isBuildingMode(player) || !furniture.ornament) return;
    const scroll = Ids.obj(kitOf(furniture).scroll);
    if (player.getInventory().getFreeSlots() < 1) return player.sendMessage(NO_SPACE);
    player.getInventory().adds(scroll, 1);
    if (furniture.buildableKey === "MARBLE_PORTAL_FRAME" && furniture.ornamentPlain != null) {
      furniture.displayObjectId = furniture.ornamentPlain;
    } else delete furniture.displayObjectId;
    delete furniture.ornament;
    delete furniture.ornamentPlain;
    player.sendMessage(`You carefully remove the decorations from the ${name}.`);
    redraw(player, house);
  }, "No - leave it.", () => {});
  return true;
}

/** A deleted room takes its furniture with it: the scrolls on it go back to the owner. */
function roomRemoved({ player, room }) {
  for (const furniture of Object.values(room?.furnitureByLocation ?? {})) {
    const kit = furniture.ornament && kitOf(furniture);
    // ponytail: forceAdd, as a flatpack is returned; no live case to copy for a full inventory.
    if (kit) player.getInventory().forceAdd(player, new Item(Ids.obj(kit.scroll), 1));
  }
}

function attach(api) {
  api.onCustomEvent("construction:room-removed", roomRemoved);
}

module.exports = { attach, useScroll, takeOff, applySaved, syncVarbits, KITS };
