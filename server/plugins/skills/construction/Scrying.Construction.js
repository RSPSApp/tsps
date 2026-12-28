"use strict";

const { api, CountdownTask, DialogueChainBuilder, StatementDialogue, ActionDialogue, Location, TaskManager, Wilderness, World } = require("./Core.Construction");
const { closeSideTabs, reopenSideTabs } = require("../../quests/QuestScenes");
const { lockViews } = require("../../world/ViewLock");
const Ids = require("./Ids.Construction");
const Estate = require("./Estate.Construction");
const House = require("./House.Construction");
const Portals = require("./Portals.Construction");

// The scrying pool (rsprox captures): Scry asks "Observe which location?" with the room's directed
// portals and "Entrance portal" ("You cannot use the scrying pool while in building mode."), then
// moves the player's view there: the player is placed at the destination with the poh_scrying_pool
// overlay and "You view <place>..." ("You view the Yanille portal..." for the entrance) until they
// continue, when "You see N adventurers in the area." ("You see no adventurers in the area.") and
// they come back to the pool. A Raging Echoes scrying pool returns them to the house entrance
// portal instead (Wiki: Scrying pool). The portal nexus's Scry Mode views the same way (Nexus).
// Direct-portal is the portal chamber's (Portals). Live hides the scrying player and, on the view
// tick, transforms them into NPC 716 (rsprox 2901 tick 552, 2899 ticks 1036/1056/1251/1315/1328;
// continue keeps hidden and clears the transform, return unhides: 2901 ticks 555 and 557).
// The same tick closes the side tabs (2901 tick 552).
const OVERLAY = Ids.iface("poh_scrying_pool");
const OVERLAY_ATMOSPHERE_UID = Ids.component("toplevel_osrs_stretch:overlay_atmosphere");
const LOOK_TICKS = 50;
/** Live view-tick transform (rsprox 2901, 2899): NPC 716, cache name "null". */
const SCRY_NPC = 716;
/** Ours: how far from the viewed tile other players count as "in the area" (the view distance). */
const AREA_DISTANCE = 15;
/** Where a view looks from, when it isn't the teleport's landing (captured views). */
const VIEW_TILES = new Map([
  ["lumbridge", [3219, 3217, 0]], ["falador", [2960, 3385, 0]], ["the grand exchange", [3161, 3479, 0]],
  ["seers' village", [2724, 3487, 0]], ["arceuus library", [1637, 3844, 0]],
]);

/** player -> where to put them back */
const scrying = new Map();

/** Live: hidden for the whole view; NPC 716 only on the tick the view starts. */
function hideViewer(player) {
  player.setAppearanceHidden(true);
  player.setNpcTransformationId(SCRY_NPC);
  TaskManager.submit(new CountdownTask(player, 1, () => {
    if (!scrying.has(player) || !player.isRegistered()) return;
    player.setNpcTransformationId(-1);
  }));
}

function poolAt(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  return furniture?.buildableKey === "SCRYING_POOL" ? { house, furniture } : null;
}

/** Wiki: a Raging Echoes scrying pool returns the player to the house entrance portal. */
function decoratedPool(furniture) {
  return !!furniture?.ornament || furniture?.displayObjectId === Ids.loc("poh_league05_scrying_pool");
}

function title(name) {
  return name.replace(/ teleport$/, "").replace(/\b\w/g, letter => letter.toUpperCase());
}

/** The place's name in "You view ...": the Grand Exchange takes "the" (captured). */
function viewName(name) {
  return name === "Grand Exchange" ? `the ${name}` : name;
}

/** The tile a view of `name` looks from: the captured one, else `fallback` (the teleport's landing). */
function viewTile(name, fallback) {
  const tile = VIEW_TILES.get(name.toLowerCase());
  return tile ? new Location(...tile) : fallback;
}

/** "You see N adventurers in the area.", counting the other players near `tile`. */
function adventurers(player, tile) {
  let count = 0;
  for (const other of World.getPlayers()) {
    if (other && other !== player && other.getLocation().isWithinDistance(tile, AREA_DISTANCE)) count++;
  }
  // Ours: the wording for one player.
  const seen = count === 0 ? "no adventurers" : count === 1 ? "1 adventurer" : `${count} adventurers`;
  return `You see ${seen} in the area.`;
}

function entranceName(house) {
  return `the ${Estate.houseLocation(house.save).name} portal`;
}

function scry(event) {
  const found = poolAt(event);
  if (!found) return false;
  const { house, furniture } = found;
  const player = event.player;
  if (house.buildingMode) return player.sendMessage("You cannot use the scrying pool while in building mode."), true;
  const position = house.getRoomPositionAt(event.location);
  const portals = Object.values(house.getRoom(position)?.furnitureByLocation ?? {})
    .filter(value => value.buildableKey.endsWith("_PORTAL_FRAME") && value.destinations?.[0]);
  const known = Portals.houseDestinations();
  const choices = portals.map(portal => known.find(data => data.name === portal.destinations[0]))
    .filter(Boolean).slice(0, 4).map(data => [title(data.name), viewName(title(data.name)), data.destination]);
  choices.push(["Entrance portal", entranceName(house), Estate.houseExit(house.save)]);
  const entrance = decoratedPool(furniture);
  api.sendMultiChatboxPrompt(player, "Observe which location?", ...choices.flatMap(([label, name, destination]) =>
    [label, () => look(player, house, name, viewTile(name, destination), entrance)]));
  return true;
}

/**
 * Views `destination` as `name` ("You view <name>..."), then brings the player back. For the view the side tabs close
 * (rsprox 230/02901 tick 552), the server takes nothing but Continue, talking and logging out, and nobody can target the
 * player. A destination in the Wilderness only says how many players are there (Wiki: Scrying pool, Portal nexus).
 */
function look(player, house, name, destination, entrance = false) {
  if (House.houseFor(player) !== house || house.buildingMode) return;
  // A teleport or a death holds the player already, and lets go of them during the view.
  if (player.isTeleportingReturn() || player.getHitpoints() <= 0) return;
  if (Wilderness.isInLocation(destination)) return player.sendMessage(adventurers(player, destination));
  const at = player.getLocation();
  const position = house.getRoomPositionAt({ x: at.getX(), y: at.getY(), z: at.getZ() });
  const corner = house.roomCorner(position);
  const tile = destination.clone ? destination.clone() : new Location(destination.getX(), destination.getY(), destination.getZ());
  const back = { external:house.saveConstruction?house:null, owner: house.owner?.getUsername()??house.ownerUsername, own: house.owner === player, position, dx: at.getX() - corner.getX(), dy: at.getY() - corner.getY(), exit: house.getExitLocation?.()??Estate.houseExit(house.save), houseLocation: Estate.houseLocation(house.save).id, tile, entrance: !!entrance,
    hidden: player.isAppearanceHidden(), transform: player.getNpcTransformationId() };
  scrying.set(player, back);
  house.exitHouse(player, tile.clone());
  hideViewer(player);
  player.getMovementQueue().setBlockMovement(true).reset();
  player.setUntargetable(true);
  closeSideTabs(player);
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, OVERLAY, 1);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, `You view ${name}...`),
    new ActionDialogue(1, { execute: () => comeBack(player, true) }),
  ));
  TaskManager.submit(new CountdownTask(player, LOOK_TICKS, () => {
    if (scrying.get(player) === back) comeBack(player);
  }));
}

/** The view is over, wherever the player goes from it: nothing of it stays on them. */
function letGo(player, back) {
  player.setNpcTransformationId(back.transform);
  player.setAppearanceHidden(back.hidden);
  player.getMovementQueue().setBlockMovement(false);
  player.setUntargetable(false);
  player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
  player.getPacketSender().sendInterfaceRemoval();
  reopenSideTabs(player);
}

/**
 * Back to the pool: the owner's own house loads again; a guest visits the owner again if they can. One moved from the
 * viewed tile by something else stays where they were put.
 * Continuing the view first says how many players are there.
 */
function comeBack(player, continued = false) {
  const back = scrying.get(player);
  if (!back || !player.isRegistered()) return;
  scrying.delete(player);
  if (!player.getLocation().equals(back.tile)) return letGo(player, back);
  if (continued) player.sendMessage(adventurers(player, back.tile));
  letGo(player, back);
  if(back.external&&!back.external.isDestroyed())back.external.enter(player);
  else if (back.own) House.enterHouse(player, false);
  else House.visitHouse(player, back.owner, back.houseLocation);
  const house = House.houseFor(player);
  if (!house) return player.moveTo(back.exit);
  TaskManager.submit(new CountdownTask(player, 1, () => {
    const now = player.getLocation();
    if (House.houseFor(player) !== house || !house.getRoomPositionAt({ x: now.getX(), y: now.getY(), z: now.getZ() })) return;
    if (back.entrance) return player.moveTo(house.getEntryLocation());
    if (!house.getRoom(back.position)) return;
    const corner = house.roomCorner(back.position);
    player.moveTo(new Location(corner.getX() + back.dx, corner.getY() + back.dy, corner.getZ()));
  }));
}

/** A logout, a lost connection or a server stop mid-scry: they are at the house's entrance. */
function loggedOut({ player }) {
  const back = scrying.get(player);
  if (!back) return;
  scrying.delete(player);
  player.moveTo(back.exit);
  letGo(player, back);
}

/**
 * Poison can kill mid-scry: they die in the house they look from (or at its portal), by its rules, and are shown
 * afterwards whatever hid them before the view.
 */
function dying({ player }) {
  const back = scrying.get(player);
  if (back) Object.assign(back, { hidden: false, transform: -1 });
  comeBack(player);
}

/** Moved from the viewed tile by something else (staff): the view ends and they stay where they were put. */
function processView({ player }) {
  const back = scrying.get(player);
  if (!back || player.getLocation().equals(back.tile)) return;
  scrying.delete(player);
  letGo(player, back);
}

function shutdown() {
  for (const player of [...scrying.keys()]) loggedOut({ player });
}

function attachScrying(api) {
  api.onObjectInteraction("Scrying pool", { Scry: scry });
  api.onPlayerLogout(loggedOut);
  api.onPlayerDisconnect(loggedOut);
  api.onPlayerBeforeDeath(dying);
  api.onPlayerProcess(processView);
  api.onServerShutdown(shutdown);
  lockViews(api, (player) => scrying.has(player));
}

Object.assign(module.exports, { attachScrying, look, viewName, viewTile, adventurers, entranceName });
