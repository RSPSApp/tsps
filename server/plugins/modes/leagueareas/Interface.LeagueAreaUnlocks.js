/**
 * The area interface (trailblazer_areas, 512), as captured: the side panel's View Areas opens it
 * as the main modal (busy and script 2524 first, rev 237) with the click events on its menu frame; a shield, a name or the name header
 * records the area viewed (varbit league_area_last_viewed) and runs the client's details script
 * with the area's state; the details' button teleports to an unlocked area; confirm unlocks the
 * viewed one. Clicks count only after View Areas opened the interface, until it closes.
 */
const Common = require("./Common.LeagueAreaUnlocks");
const Unlock = require("./Unlock.LeagueAreaUnlocks");
const Teleport = require("./Teleport.LeagueAreaUnlocks");
const WorldMapLocate = require("../../interface/WorldMapLocate");

/** if_setevents OP1 (as SideJournalDefaults sends it). */
const FLAGS_OP1 = 1 << 1;

/** Players who opened the interface through View Areas, and the area they last viewed (-1 none). */
const viewing = new WeakMap();

function ui() {
  return Common.data.interface;
}

function open({ player, areaId }) {
  const type = Common.leagueOf(player);
  if (type === null) {
    const query = { player, league: null };
    Common.api.emitCustomEvent("league:profile", query);
    if (query.league !== 1) return false;
    player.sendMessage("Twisted League takes place in Great Kourend and the Kebos Lowlands. There are no extra regions to unlock.");
    return true;
  }
  const { group, menuFrame, menuFrameSlots } = ui();
  Common.api.emitCustomEvent("league:send-content", { player });
  Common.api.emitCustomEvent("league:modal-opening", { player, group });
  const sender = player.getPacketSender();
  sender.sendInterfaceScript(ui().modalSize[0], ui().modalSize[1]);
  sender.sendInterface(group);
  sender.sendInterfaceFlagsRange(Common.uid(group, menuFrame), menuFrameSlots[0], menuFrameSlots[1], FLAGS_OP1);
  viewing.set(player, -1);
  const area = Common.area(areaId);
  return area ? view(player, type, area) : true;
}

/** Shows an area's details: the varbit and script 3668 with its state (and, for an area outside the league, why). */
function view(player, type, area) {
  const { group, viewScript, viewScriptComponentsBefore, viewScriptComponentsAfter, states } = ui();
  const state = Unlock.state(player, type, area.id);
  const text = state === states.message ? Common.message(Unlock.refusal(player, type, area.id) ?? "notInLeague") : "";
  const sender = player.getPacketSender();
  viewing.set(player, area.id);
  sender.sendVarbit(Common.data.varbits.lastViewed, area.id);
  sender.sendInterfaceScript(viewScript, [
    area.id,
    ...viewScriptComponentsBefore.map((child) => Common.uid(group, child)),
    state,
    ...viewScriptComponentsAfter.map((child) => Common.uid(group, child)),
    text,
  ]);
  return true;
}

/** Every area's shield and name components (the cache table's), the buttons a view click can hit. */
function areaButtons() {
  return [...Common.areas.values()].flatMap((area) => [area.shield, area.nameComponent]);
}

/** The area whose shield or name the click hit. */
function areaOfButton(buttonId) {
  for (const area of Common.areas.values()) {
    if (area.shield === buttonId || area.nameComponent === buttonId) return area;
  }
  return null;
}

function shieldClicked({ player, buttonId }) {
  const type = Common.leagueOf(player);
  const area = areaOfButton(buttonId);
  if (type === null || !area || !viewing.has(player)) return false;
  return view(player, type, area);
}

/** The name header shows the last viewed area again (captured). */
function headerClicked({ player }) {
  const type = Common.leagueOf(player);
  const area = Common.area(viewing.get(player) ?? -1);
  if (type === null || !area) return false;
  return view(player, type, area);
}

function teleportClicked({ player }) {
  const type = Common.leagueOf(player);
  const area = Common.area(viewing.get(player) ?? -1);
  if (type === null || !area) return false;
  if (!Common.unlocked(player).includes(area.id)) return false;
  return Teleport.cast(player, type, area);
}

/** The packed coord of the Echo boss whose `leagues_echo_bosses` row has this area as its region, or null. */
function echoBossCoord(area) {
  const { CacheDefinitions } = Common.api.core;
  const { table, regionColumn, structColumn, coordParam } = Common.data.echoBoss;
  const tableId = CacheDefinitions.getDbTableId(table);
  const region = tableId === null ? null : CacheDefinitions.getDbColumn(tableId, regionColumn);
  const column = tableId === null ? null : CacheDefinitions.getDbColumn(tableId, structColumn);
  if (region === null || column === null) return null;
  const row = CacheDefinitions.getDbTableRows(tableId).find((candidate) => candidate.int(region, -1) === area);
  const struct = row?.int(column, -1) ?? -1;
  if (struct < 0) return null;
  const coord = Number(CacheDefinitions.getStructParams(struct).get(coordParam));
  return Number.isFinite(coord) ? coord : null;
}

/** The Echo boss tab's Locate: the world map, centred on the boss of the area being viewed. */
function echoBossLocateClicked({ player }) {
  if (Common.leagueOf(player) === null || !viewing.has(player)) return false;
  const coord = echoBossCoord(viewing.get(player));
  return coord !== null && WorldMapLocate.locate(player, coord);
}

function confirmClicked({ player }) {
  if (!viewing.has(player)) return false;
  const area = viewing.get(player);
  if (area < 0) {
    player.sendMessage(Common.message("selectFirst"));
    return true;
  }
  Unlock.unlock(player, area);
  return true;
}

/**
 * Closed by any route (its close button, Teleport, walking away): the panel forgets the viewed area, so its
 * buttons count again only after View Areas reopens it (Leagues VI rev 237/01103: closed at tick 317, reopened
 * at 323 with no area shown until a shield click at 325).
 */
function closed({ player, interfaceId }) {
  if (interfaceId === ui().group) viewing.delete(player);
}

module.exports = function attach(api) {
  const { group, openButton, nameHeader, teleportButton, echoBossButton, confirm } = ui();
  // A locked player (mid-teleport, on an obstacle) is told to finish first, and nothing opens.
  api.refuseWhileBusy(Common.uid(openButton[0], openButton[1]));
  api.onInterfaceActionButton(Common.uid(openButton[0], openButton[1]), open);
  api.onInterfaceActionButton(areaButtons(), shieldClicked);
  api.onInterfaceActionButton(Common.uid(group, nameHeader), headerClicked);
  api.onInterfaceActionButton(Common.uid(group, teleportButton), teleportClicked);
  api.onInterfaceActionButton(Common.uid(group, confirm), confirmClicked);
  api.onInterfaceActionButton(Common.uid(group, echoBossButton), echoBossLocateClicked);
  api.onCustomEvent("league:teleport-cast", Teleport.answerTeleportCast);
  api.onCustomEvent("interface:closed", closed);
};

Object.assign(module.exports, { open });
