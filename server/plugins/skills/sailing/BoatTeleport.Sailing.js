// Teleport to boat tablets (https://oldschool.runescape.wiki/w/Teleport_to_boat): "teleports the
// caster to the mooring point where their player-owned boat is currently located", for a moored
// boat with a greater teleport focus built. The player picks the boat in the boat selection's
// Teleport to Boat mode (8; table 149 `requires_greater_teleport_focus`, which the client checks
// against each boat's `teleport_focus` varbit), and lands at its dock without boarding it.
// ponytail: not captured; the tablet plays the standard teleport tab, and the refusals are ours.
// The interface needs a current dock (varp 5005) or every boat is "Boat Unavailable" (cache script
// 8997); which one live sends here isn't captured: the dock the player is near, else their last
// dock, else the first boat's.
//
// The standard spellbook's Teleport to Boat (https://oldschool.runescape.wiki/w/Teleport_to_Boat):
// level 67, two law, two earth and two water runes, 77 Magic xp, after The Pandemonium. The cast
// opens the selection in the same mode with busy set; choosing a boat uses the runes and casts the
// standard teleport to its dock, and the landing clears busy. Its right-click "Last Boat" goes to
// the boat last teleported to. Ours: "Last Boat" before any teleport picks the boat at the
// player's last dock, as the Sailing cape's does.
// Cast while sailing the boat with the greater focus (Wiki): "they will teleport to the last
// mooring point the boat had docked at, and the boat will be lost". That boat is offered at the
// port it last docked at (its `port` varbit while at sea); landing there is a teleport off the
// deck, so Sailing sinks it, after the "teleport from your boat" warning. Not captured.
const { Sailing } = require("../../../src/main/typescript/elvarg/game/content/sailing/Sailing");
const { content, dockNear, dockById, boatName } = require("./SailingContent.Sailing");
const { teleportFocusOf } = require("./BoatFacilities.Sailing");
const { openBoatSelection, MODE } = require("./BoatSelection.Sailing");
const Cargo = require("./Cargo.Sailing");
const { spellFor, pandemoniumDone, isSpell } = require("./SummonBoat.Sailing");
const { sendBoatVarbits } = require("./BoatVarbits.Sailing");

const NEAR_DOCK_RANGE = 16;
const PANDEMONIUM_DOCK = "the_pandemonium";
const VARBIT_BUSY = 12393;
const LAST_TELEPORTED_ATTRIBUTE = "sailing:last-teleported-boat";
const SPELL_NAME = "Teleport to Boat";
const SPELL_EXPERIENCE = 77;
/** Op 1 casts; op 2 is the spell's right-click "Last Boat". */
const SPELL_OP_LAST_BOAT = 2;
const NO_GREATER_FOCUS = "Your boat needs to have a greater teleport focus on it for you to do that.";
const NO_PANDEMONIUM = "You must have completed Pandemonium to use this spell.";

let core;
let api;

function hasGreaterFocus(boat) {
  return teleportFocusOf(boat) === 2;
}

/** The player's moored boats with a greater teleport focus. */
function reachableBoats(player) {
  return player.getSailing().boats.filter((boat) => boat.location.kind === "docked" && hasGreaterFocus(boat));
}

/**
 * The spell's boats: the moored ones, and the one the player is sailing (with a greater focus
 * and a port it last docked at), whose landing is that port's.
 */
function spellBoats(player) {
  const sailing = Sailing.instanceAboard(player) ? Sailing.activeBoat(player) : undefined;
  const aboard = sailing && sailing.location.kind === "at_sea" && sailing.location.dock && hasGreaterFocus(sailing)
    ? [sailing] : [];
  return [...reachableBoats(player), ...aboard];
}

/** The selection's busy, cleared when a teleport lands or doesn't happen. */
function clearBusy(player) {
  player.getPacketSender().sendVarbit(VARBIT_BUSY, 0);
}

/**
 * The landing of the dock where the boat in `slot` is moored (or, for the spell's `boats`, last
 * docked), or null (with busy cleared) when it can't be chosen.
 */
function landingOf(player, slot, boats = reachableBoats(player)) {
  const boat = boats.find((candidate) => candidate.slot === slot);
  const dock = boat && Sailing.getDock(boat.location.dock);
  if (!dock) {
    if (!boat) player.sendMessage("You can't choose that boat at the moment.");
    clearBusy(player);
    return null;
  }
  return new core.Location(dock.landing.x, dock.landing.y, dock.landing.z);
}

/** Teleports to the dock where the boat in `slot` is moored, using up one tablet. */
function teleportToBoat(player, itemId, slot) {
  const landing = landingOf(player, slot);
  if (!landing) return;
  if (!player.getInventory().contains(itemId) || !core.TeleportHandler.checkReqs(player, landing)) {
    clearBusy(player);
    return;
  }
  const useTablet = () => player.getInventory().deleteNumber(itemId, 1);
  core.TeleportHandler.teleport(player, landing, core.TeleportType.TELE_TAB, false, () => clearBusy(player), useTablet);
}

/** The spell's teleport to the boat in `slot`: runes and xp as it casts, after any teleport warning. */
function teleportBySpell(player, slot) {
  const landing = landingOf(player, slot, spellBoats(player));
  if (!landing) return;
  const spell = spellFor(core, SPELL_NAME, SPELL_EXPERIENCE);
  if (!spell.canCast(player, false) || !core.TeleportHandler.checkReqs(player, landing)) {
    clearBusy(player);
    return;
  }
  core.TeleportHandler.confirm(player, landing, () => {
    // Asked again after any warning: the boat may have moved, or the player be unable to teleport, meanwhile.
    const still = landingOf(player, slot, spellBoats(player));
    if (!still) return;
    if (still.getX() !== landing.getX() || still.getY() !== landing.getY() || !core.TeleportHandler.checkReqs(player, landing)
      || !spell.canCast(player, true)) {
      clearBusy(player);
      return;
    }
    player.getSkillManager().addExperiences(core.Skill.MAGIC, SPELL_EXPERIENCE);
    player.setAttribute(LAST_TELEPORTED_ATTRIBUTE, slot);
    core.TeleportHandler.teleport(player, landing, player.getSpellbook().getTeleportType(), false, () => clearBusy(player));
  }, 20, { refused: () => clearBusy(player) });
}

/** The boat "Last Boat" goes to: the one last teleported to, else the one at the player's last dock, else the first. */
function lastBoatOf(player, boats) {
  const slot = player.getAttribute(LAST_TELEPORTED_ATTRIBUTE);
  return boats.find((boat) => boat.slot === slot)
    ?? boats.find((boat) => boat.location.dock === player.getSailing().lastDock)
    ?? boats[0];
}

function castSpell(event) {
  if (!isSpell(event, SPELL_NAME)) return;
  event.handled = true;
  const { player } = event;
  if (!pandemoniumDone(api, player, SPELL_NAME)) {
    player.sendMessage(NO_PANDEMONIUM);
    return;
  }
  const boats = spellBoats(player);
  if (boats.length === 0) {
    player.sendMessage(NO_GREATER_FOCUS);
    return;
  }
  if (event.opId === SPELL_OP_LAST_BOAT) {
    teleportBySpell(player, lastBoatOf(player, boats).slot);
    return;
  }
  openBoatSelection(player, MODE.TELEPORT_TO_BOAT, currentDock(player, boats), (slot) => teleportBySpell(player, slot));
}

/** The selection's current dock (varp 5005): the dock the player is near, else their last dock, else the first boat's. */
function currentDock(player, boats) {
  return dockNear(player, NEAR_DOCK_RANGE) ?? dockById(player.getSailing().lastDock) ?? dockById(boats[0].location.dock);
}

/**
 * "sailing:cape-teleport" `{ player, target, handled }`: the Sailing and max capes' teleports
 * (Wiki: Sailing cape). `target` is "pandemonium" (its gangplank), "boat" (pick a moored boat
 * with a greater teleport focus), "last-boat" (the one at the player's last dock) or
 * "boat to pandemonium" (move one of their boats there, no focus needed). They cast as a
 * standard teleport and use nothing up. "boat" and "last-boat" are "identical to" the spell
 * (Wiki: Teleport to Boat), so they offer the boat being sailed too, as `spellBoats` does.
 */
function capeTeleport(request) {
  const { player, target } = request;
  if (!player || request.handled) return;
  request.handled = true;
  if (target === "boat to pandemonium") {
    teleportBoatToPandemonium(player);
    return;
  }
  if (target === "pandemonium") {
    const { landing } = Sailing.getDock(PANDEMONIUM_DOCK);
    teleportTo(player, landing);
    return;
  }
  const boats = spellBoats(player);
  if (boats.length === 0) {
    player.sendMessage("You need a moored boat with a greater teleport focus to do that.");
    return;
  }
  if (target === "last-boat") {
    const last = boats.find((boat) => boat.location.dock === player.getSailing().lastDock) ?? boats[0];
    teleportTo(player, Sailing.getDock(last.location.dock)?.landing);
    return;
  }
  openBoatSelection(player, MODE.TELEPORT_TO_BOAT, currentDock(player, boats), (slot) => {
    const landing = landingOf(player, slot, spellBoats(player));
    if (landing) teleportTo(player, { x: landing.getX(), y: landing.getY(), z: landing.getZ() });
  });
}

/**
 * "sailing:nexus-teleport" `{ player, lastBoat, travel, handled }`: a portal nexus's Boat, or its Last Boat. The spell's
 * boats, refusals and "Last Boat", without its runes: the nexus was paid. `travel(landing)` moves the player, who leaves
 * a house as its other destinations do. Not captured.
 */
function nexusTeleport(request) {
  const { player, lastBoat, travel } = request;
  if (!player || request.handled) return;
  request.handled = true;
  const boats = spellBoats(player);
  if (boats.length === 0) {
    player.sendMessage(NO_GREATER_FOCUS);
    return;
  }
  const choose = (slot) => {
    const landing = landingOf(player, slot, spellBoats(player));
    if (!landing) return;
    teleportTo(player, { x: landing.getX(), y: landing.getY(), z: landing.getZ() }, (destination) => {
      if (travel(destination)) player.setAttribute(LAST_TELEPORTED_ATTRIBUTE, slot);
      clearBusy(player);
    });
  };
  if (lastBoat) choose(lastBoatOf(player, boats).slot);
  else openBoatSelection(player, MODE.TELEPORT_TO_BOAT, currentDock(player, boats), choose);
}

/** A cape teleport, or `travel`'s own way there; busy (set by the selection) clears when it lands or doesn't happen. */
function teleportTo(player, landing, travel = null) {
  if (!landing) return;
  const destination = new core.Location(landing.x, landing.y, landing.z);
  if (!core.TeleportHandler.checkReqs(player, destination)) {
    clearBusy(player);
    return;
  }
  core.TeleportHandler.confirm(player, destination,
    () => travel ? travel(destination)
      : core.TeleportHandler.teleport(player, destination, core.TeleportType.NORMAL, false, () => clearBusy(player)),
    20, { refused: () => clearBusy(player) });
}

function breakTablet({ player, itemId }) {
  if (Sailing.instanceAboard(player)) {
    player.sendMessage("You're already on a boat.");
    return true;
  }
  if (reachableBoats(player).length === 0) {
    player.sendMessage("You need a moored boat with a greater teleport focus to use this tablet.");
    return true;
  }
  openBoatSelection(player, MODE.TELEPORT_TO_BOAT, currentDock(player, reachableBoats(player)), (slot) => teleportToBoat(player, itemId, slot));
  return true;
}

/**
 * The Sailing cape's "Teleport boat to the Pandemonium" (Wiki): unlimited and free, no
 * teleport focus needed, but the player must disembark first. Like summoning a boat, the hold
 * loses its port task cargo, bounty items, salvage and fish.
 */
function teleportBoatToPandemonium(player) {
  if (Sailing.instanceAboard(player)) {
    player.sendMessage("You must disembark before teleporting your boat.");
    return;
  }
  const boats = player.getSailing().boats.filter((boat) => boat.location.kind !== "sunk");
  if (boats.length === 0) {
    player.sendMessage("You don't have a boat to teleport.");
    return;
  }
  chooseBoat(player, boats, (boat) => moveBoatToPandemonium(player, boat));
}

function moveBoatToPandemonium(player, boat) {
  const dock = Sailing.getDock(PANDEMONIUM_DOCK);
  if (!dock || boat.location.kind === "sunk") {
    player.sendMessage("You can't choose that boat at the moment.");
    return;
  }
  if (boat.location.kind === "docked" && boat.location.dock === PANDEMONIUM_DOCK) {
    player.sendMessage("That boat is already at the Pandemonium.");
    return;
  }
  boat.location = { kind: "docked", dock: PANDEMONIUM_DOCK };
  Cargo.loseCargo(player, boat);
  sendBoatVarbits(player);
  player.sendMessage(`Your boat has been teleported to ${dock.theName}.`);
}

/** One boat acts directly; with several, the cape asks which one. */
function chooseBoat(player, boats, onChoose) {
  if (boats.length === 1 || !api) {
    onChoose(boats[0]);
    return;
  }
  api.sendMultiChatboxPrompt(player, "Select a boat",
    ...boats.slice(0, 5).flatMap((boat) => [`${boatName(boat)} (slot ${boat.slot + 1})`, () => onChoose(boat)]));
}

/** The Sailing cape's "Rename boat": one descriptor and one noun from the cache's word lists. */
function parseBoatName(text) {
  const { words } = content().names;
  const parts = String(text ?? "").trim().split(/\s+/);
  if (parts.length !== 2) return null;
  const descriptor = words[1]?.findIndex((word) => word.toLowerCase() === parts[0].toLowerCase()) ?? -1;
  const noun = words[2]?.findIndex((word) => word.toLowerCase() === parts[1].toLowerCase()) ?? -1;
  if (descriptor < 0 || noun < 0) return null;
  return [0, descriptor + 1, noun + 1];
}

function promptRename(player, boat) {
  player.setEnteredSyntaxAction({ execute: (value) => {
    const name = parseBoatName(value);
    if (!name) {
      player.sendMessage("Choose one descriptor and one noun from the boat name list.");
      return;
    }
    boat.name = name;
    sendBoatVarbits(player);
    player.sendMessage(`Your boat is now called ${boatName(boat)}.`);
  } });
  // ponytail: one validated text prompt instead of the live two-column name list.
  player.getPacketSender().sendEnterInputPrompt("Choose a boat name (descriptor and noun):");
}

function renameBoat(player) {
  const boats = player.getSailing().boats;
  if (boats.length === 0) {
    player.sendMessage("You don't have a boat to rename.");
    return;
  }
  chooseBoat(player, boats, (boat) => promptRename(player, boat));
}

function capeRenameBoat(request) {
  if (!request?.player || request.handled) return;
  request.handled = true;
  renameBoat(request.player);
}

/** Reads a moored boat's current public landing. Never calls landingOf, which clears busy on failure. */
function catalogueBoatTile(slot, player) {
  const boat = player.getSailing().boats.find(candidate => candidate.slot === slot);
  if (!boat || boat.location.kind !== "docked" || !hasGreaterFocus(boat)) return [];
  const dock = core.Sailing.getDock(boat.location.dock);
  return dock ? [dock.landing.x, dock.landing.y, dock.landing.z] : [];
}

function describeCapeTeleports({ player, list }) {
  const pandemonium = core.Sailing.getDock(PANDEMONIUM_DOCK);
  if (pandemonium) list.push({ key: "pandemonium", name: "The Pandemonium",
    tile: [pandemonium.landing.x, pandemonium.landing.y, pandemonium.landing.z] });
  for (const boat of reachableBoats(player)) {
    const tile = catalogueBoatTile(boat.slot, player);
    if (!tile.length) continue;
    const dock = core.Sailing.getDock(boat.location.dock);
    list.push({ key: `boat:${boat.slot}`, name: `Boat ${boat.slot + 1}: ${dock.name ?? boat.location.dock}`,
      tile, resolve: catalogueBoatTile.bind(null, boat.slot) });
  }
}

function describeTeleports({ player, list }) {
  const request = { player, list: [] };
  describeCapeTeleports(request);
  for (const place of request.list) if (place.key !== "pandemonium") {
    list.push({ path: ["Spellbooks", "Standard spellbook"], ...place, name: `Teleport to boat: ${place.name}` },
      { path: ["Items", "Teleport to boat"], ...place, tile: [...place.tile] });
  }
}

module.exports = {
  SPELL_NAME,
  SPELL_EXPERIENCE,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    Cargo.init(api);
    content();
    api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
    api.onCustomEvent("skillcapes:travel-destinations", describeCapeTeleports);
    api.persistAttribute(LAST_TELEPORTED_ATTRIBUTE);
    api.onItemAction("Teleport to boat", { Break: breakTablet });
    api.onSpellCast(castSpell);
    api.onCustomEvent("sailing:cape-teleport", capeTeleport);
    api.onCustomEvent("sailing:nexus-teleport", nexusTeleport);
    api.onCustomEvent("sailing:cape-rename-boat", capeRenameBoat);
  },
  _test: {
    reachableBoats, spellBoats, hasGreaterFocus, teleportToBoat, teleportBySpell, castSpell, lastBoatOf, capeTeleport, LAST_TELEPORTED_ATTRIBUTE,
    teleportBoatToPandemonium, moveBoatToPandemonium, chooseBoat, parseBoatName, renameBoat,
  },
};
