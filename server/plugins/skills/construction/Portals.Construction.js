"use strict";

const { api, Animation, CountdownTask, TaskManager, Skill, TeleportHandler, TeleportType, Wilderness, SpellTeleports, LunarSpells, ArceuusSpells, SpellbookLocks, MagicSpellbook, ObjectIdentifiers, ItemIdentifiers, ItemDefinition } = require("./Core.Construction");
const Data = require("./Data.Construction");
const Instance = require("./Instance.Construction");
const Menu = require("./Menu.Construction");
const Ids = require("./Ids.Construction");
const aliases = { moonclan: "LUNAR_ISLE", "ape atoll": "MARIM", "kourend castle": "KOUREND", "fenkenstrain's castle": "FENKENSTRAINS_CASTLE", waterbirth: "WATERBIRTH_ISLAND", watchtower: "YANILLE_WATCHTOWER", barbarian: "BARBARIAN_OUTPOST", khazard: "PORT_KHAZARD" };

// Direct-portal on the teleportation focus, as rsprox 230/2852 (world 367) records it: the rune notice (ticks 42 and
// 397), "Redirect which portal?" (44, 399), the destination menu (46, 401), the current destination refused (52) and a
// redirect straight from the pick (410-412, 4138, 4390). 230/2853 and 236/3952 add the hotspots without a frame.
const DIRECT_PORTAL_NOTICE = "To direct a portal you need enough runes for <col=800000>100<col=000000> castings of that<br><col=000000>teleport spell.<br>(Combination runes, pouches and staffs cannot be used.)";
const PORTAL_ALREADY_THERE = "That portal already leads there.";
/** The rune refusal for a portal frame (2852 ticks 2387 and 4116, 2853 tick 5671), broken into lines as live's box is. */
const NOT_ENOUGH_RUNES = "You do not have enough runes. To create a portal you need enough<br>runes for <col=800000>100<col=000000> castings of that teleport spell.<br>(Combination runes, pouches and staffs cannot be used.)";
/** A struck row of "Redirect which portal?" (2853 ticks 7091 and 7426, 3952 ticks 143 and 147). */
const NO_PORTAL_FRAME = "<str>No portal frame</str>";
const BUILD_A_FRAME_FIRST = "You should build a portal frame first.";
/** The chamber's portal hotspots, numbered as "Redirect which portal?" numbers them. */
const PORTAL_HOTSPOTS = ["PORTAL_1", "PORTAL_2", "PORTAL_3"];
/**
 * The menu's rows in live's order (rsprox 236/3952 tick 225, with the destinations added on 25 February 2026 after
 * Civitas illa Fortis), each with its spell. Ours: Troll Stronghold (paid with stony basalt), Weiss and Boat are left
 * out, as houseDestinations has no teleport to send a portal to for them.
 */
const PORTAL_MENU = [["Varrock", "varrock teleport"], ["Lumbridge", "lumbridge teleport"], ["Falador", "falador teleport"],
  ["Camelot", "camelot teleport"], ["Ardougne", "ardougne teleport"], ["Yanille", "watchtower teleport"], ["Kharyrll", "kharyrll teleport"],
  ["Lunar Isle", "moonclan teleport"], ["Senntisten", "senntisten teleport"], ["Annakarl", "annakarl teleport"],
  ["Waterbirth Island", "waterbirth teleport"], ["Fishing Guild", "fishing guild teleport"], ["Marim", "ape atoll teleport"],
  ["Kourend Castle", "kourend castle teleport"], ["Catherby", "catherby teleport"],
  ["Ghorrock", "ghorrock teleport"], ["Carrallanger", "carrallanger teleport"], ["Arceuus Library", "arceuus library teleport"],
  ["Draynor Manor", "draynor manor teleport"], ["Battlefront", "battlefront teleport"], ["Mind Altar", "mind altar teleport"],
  ["Salve Graveyard", "salve graveyard teleport"], ["Fenkenstrain's Castle", "fenkenstrain's castle teleport"],
  ["West Ardougne", "west ardougne teleport"], ["Harmony Island", "harmony island teleport"], ["Cemetery", "cemetery teleport"],
  ["Barrows", "barrows teleport"], ["Ape Atoll Dungeon", "ape atoll dungeon teleport"], ["Civitas illa Fortis", "civitas illa fortis teleport"],
  ["Trollheim", "trollheim teleport"], ["Paddewwa", "paddewwa teleport"], ["Lassar", "lassar teleport"], ["Dareeyak", "dareeyak teleport"],
  ["Ourania", "ourania teleport"], ["Barbarian Outpost", "barbarian teleport"], ["Port Khazard", "khazard teleport"],
  ["Ice Plateau", "ice plateau teleport"], ["Respawn", "respawn teleport"]];
/**
 * The portals of the destinations added on 25 February 2026 are numbered from their Raging Echoes look
 * (poh_portal_league_5_<x>), so their teak, mahogany and marble portals are taken by name.
 */
const FEBRUARY_2026 = new Set(["trollheim", "paddewwa", "lassar", "dareeyak", "ourania", "barbarian", "khazard", "ice plateau", "respawn"]);
/** human_use_scrying_pool as the portal is directed; synth 967 as a directed one shrinks, synth 968 as the new one stands. */
const REDIRECT_ANIMATION = 3645, PORTAL_SHRINK_ANIMATION = 3642, SHRINK_SOUND = 967, REDIRECTED_SOUND = 968, REDIRECT_TICKS = 2;

function houseDestinations() {
  // Reuse the spell system's costs and destinations; home/house spells cannot be directed.
  return [...SpellTeleports.getTeleportDestinations(), ...LunarSpells.getTeleportDestinations().map(data => ({ ...data, spellbook: MagicSpellbook.LUNAR })), ...ArceuusSpells.getTeleportDestinations().map(data => ({ ...data, arceuus: true, name: data.name === "ape atoll teleport" ? "ape atoll dungeon teleport" : data.name }))]
    .filter(data => data.runes.length && data.name !== "teleport to house")
    .map(data => {
      const name = data.name.replace(/ teleport$/, "");
      const key = aliases[name] ?? name.replace(/ /g, "_").toUpperCase();
      const ids = ObjectIdentifiers;
      // Revision 237 names the mahogany Watchtower model "Yanille Portal".
      const portalIds = name === "watchtower"
        ? [ObjectIdentifiers.YANILLE_WATCHTOWER_PORTAL, ObjectIdentifiers.YANILLE_PORTAL_2, ObjectIdentifiers.YANILLE_WATCHTOWER_PORTAL_2]
        : FEBRUARY_2026.has(name) ? ["teak", "mag", "marble"].map(tier => Ids.loc(`poh_portal_${tier}_${name.replace(/ /g, "")}`))
        : [ids[`${key}_PORTAL`], ids[`${key}_PORTAL_2`], ids[`${key}_PORTAL_3`]];
      return { ...data, portalIds };
    });
}

// Wiki (Portal chamber): bank notes are accepted for Marim's 100 bananas, so any mix of noted and unnoted bananas pays
// (`ids`, the notes first); quantities stay unchanged.
function directingCost(destination, nexus) {
  const multiplier = nexus ? 1000 : 100;
  return destination.runes.map(rune => {
    const id = rune.getId();
    const ids = [id];
    if (!nexus && destination.name === "ape atoll teleport" && id === ItemIdentifiers.BANANA) {
      const noteId = ItemDefinition.forId(id).getNoteId();
      if (noteId >= 0) ids.unshift(noteId);
    }
    return { id: ids[0], ids, amount: rune.getAmount() * multiplier };
  });
}

function heldFor(inventory, { ids }) {
  return ids.reduce((sum, id) => sum + inventory.getAmount(id), 0);
}

/** Takes one cost line, from its first id onward (noted bananas before unnoted ones). */
function payCost(inventory, { ids, amount }) {
  let left = amount;
  for (const id of ids) {
    const take = Math.min(left, inventory.getAmount(id));
    if (take > 0) inventory.delete(id, take);
    left -= take;
  }
}

/**
 * Where a portal to the spell `name` lands: like the spell, anywhere in its landing square (SpellTeleports), or its
 * alternate's square with `alternate`; else on `fallback`.
 */
function landingTile(name, fallback, alternate = false) {
  const request = { name, alternate, tile: fallback };
  api.emitCustomEvent("spell:landing-tile", request);
  return request.tile ? request.tile.clone() : request.tile;
}

function current(player, house, furniture) {
  return player.getPrivateArea() === house && house.save.rooms.flat(2).some(room => Object.values(room?.furnitureByLocation ?? {}).includes(furniture));
}

const DIRECT_ACTION = "direct this teleport";

/**
 * Wiki (Portal chamber): directing "requires the same Magic level and quest requirements as casting the spell", and the
 * owner needn't be on that spellbook "provided they have unlocked it". So: the book's own quest (core SpellbookLocks;
 * Desert Treasure I, Lunar Diplomacy), an Arceuus teleport's quest, then the standard spells' list (SpellTeleports).
 */
function questLockRefusal(player, name) {
  const destination = houseDestinations().find(data => data.name === name);
  if (!destination) return null;
  const book = destination.spellbook === undefined ? null : SpellbookLocks.lockingQuest(player, destination.spellbook);
  if (book) return `You need to complete ${book.name} to ${DIRECT_ACTION}.`;
  if (destination.quest) {
    const query = { player, key: destination.quest.key, complete: false };
    api.emitCustomEvent("quest:is-complete", query);
    if (!query.complete) return `You need to complete ${destination.quest.name} to ${DIRECT_ACTION}.`;
  }
  const lock = { player, name, action: DIRECT_ACTION, refusal: null };
  api.emitCustomEvent("magic:teleport-quest-lock", lock);
  return lock.refusal;
}

/** "barrows teleport" as the refusal names it: "Barrows". */
function destinationTitle(name) {
  return name.replace(/ teleport$/, "").replace(/(^| )([a-z])/g, (match, space, letter) => space + letter.toUpperCase());
}

/**
 * An Arceuus destination before speaking to Tyss (core SpellbookLocks): recorded as two game messages,
 * rsprox_transcripts/227/910262.txt tick 12262 ("to get to get to" as live has it), then the Tyss line.
 */
function arceuusPortalRefused(player, name) {
  const destination = houseDestinations().find(data => data.name === name);
  if (!destination?.arceuus || !SpellbookLocks.arceuusLocked(player, MagicSpellbook.ARCEUUS)) return false;
  player.sendMessage(`You can't create this portal to get to get to ${destinationTitle(name)}`);
  player.sendMessage(SpellbookLocks.ARCEUUS_LOCKED_MESSAGE);
  return true;
}

// The ordinary Ape Atoll destination requires its RFD rescue, including on older completed saves.
function mayConfigureHouseDestination(player, name) {
  if (arceuusPortalRefused(player, name)) return false;
  const refusal = questLockRefusal(player, name);
  if (refusal) { player.sendMessage(refusal); return false; }
  if (name !== "ape atoll teleport") return true;
  const rescue = { player, rescue: "king-awowogei", complete: false };
  api.emitCustomEvent("recipe-for-disaster:rescue-status", rescue);
  if (rescue.complete) return true;
  const quest = { player, key: "recipe_for_disaster", complete: false };
  api.emitCustomEvent("quest:is-complete", quest);
  if (quest.complete) return true;
  // TSPS fallback: the retail refusal text has not been established.
  player.sendMessage("You must free King Awowogei before configuring this teleport.");
  return false;
}

function configureHouseDestination(player, house, furniture, name) {
  if (house.owner !== player || !current(player, house, furniture)) return false;
  const nexus = furniture.hotspotKey === "PORTAL_NEXUS";
  if (!nexus && !furniture.buildableKey.endsWith("_PORTAL_FRAME")) return false;
  if (!nexus) {
    const room = house.save.rooms.flat(2).find(room => Object.values(room?.furnitureByLocation ?? {}).includes(furniture));
    if (!Object.values(room?.furnitureByLocation ?? {}).some(value => value.hotspotKey === "TELEPORT_FOCUS")) {
      player.sendMessage("Build a teleportation focus in this room first.");
      return false;
    }
  }
  const destination = houseDestinations().find(data => data.name === name);
  if (!destination || (!nexus && !destination.portalIds.every(Number.isInteger))) return false;
  const level = nexus ? player.getSkillManager().getMaxLevel(Skill.MAGIC) : player.getSkillManager().getCurrentLevel(Skill.MAGIC);
  if (level < destination.level) { player.sendMessage(`You need Magic level ${destination.level} to direct this teleport.`); return false; }
  const known = furniture.destinations ?? [];
  if (known.includes(name)) {
    if (nexus) player.sendMessage("That destination is already configured.");
    else Menu.refuse(player, Menu.messageBox(PORTAL_ALREADY_THERE));
    return false;
  }
  const limit = furniture.buildableKey === "MARBLE_PORTAL_NEXUS" ? 4 : furniture.buildableKey === "GILDED_PORTAL_NEXUS" ? 8 : Infinity;
  if (nexus && known.length >= limit) { player.sendMessage("Upgrade your nexus or remove a destination first."); return false; }
  if (!mayConfigureHouseDestination(player, destination.name)) return false;
  const cost = directingCost(destination, nexus);
  const inventory = player.getInventory();
  if (cost.some(entry => heldFor(inventory, entry) < entry.amount)) {
    if (nexus) player.sendMessage("You do not have all the required runes in your inventory.");
    else Menu.refuse(player, Menu.messageBox(NOT_ENOUGH_RUNES));
    return false;
  }
  for (const entry of cost) payCost(inventory, entry);
  furniture.destinations = nexus ? [...known, name] : [name];
  house.owner.setAttribute(Data.HOUSE_ATTRIBUTE, house.save);
  if (nexus) {
    for (const occupant of house.getPlayers()) house.rebuild(occupant, house.buildingMode);
    player.sendMessage(`Added ${name}.`);
    return true;
  }
  const tier = furniture.buildableKey.startsWith("TEAK") ? 0 : furniture.buildableKey.startsWith("MAHOGANY") ? 1 : 2;
  furniture.displayObjectId = destination.portalIds[tier];
  player.getSkillManager().addExperiences(Skill.MAGIC, destination.experience * 5);
  redirectAnimations(player, house, furniture, known.length > 0);
  return true;
}

/**
 * The owner plays human_use_scrying_pool as the portal is directed. An empty frame takes its portal at once, with synth
 * 968 (rsprox 230/2852 ticks 4138 and 4390, 230/2853 tick 8574). A directed portal shrinks first, with synth 967, and
 * stands redirected two ticks later with the animation again and 968 (2852 ticks 410-412). That redraw is the house's
 * task, so a walk click, which cancels the player's tasks, does not leave the old portal standing.
 */
function redirectAnimations(player, house, furniture, directed) {
  player.performAnimation(new Animation(REDIRECT_ANIMATION));
  if (!directed) {
    standRedirected(player, house);
    return;
  }
  const drawn = house.furnitureObjects.find(object => house.getFurnitureAt(
    { x: object.getLocation().getX(), y: object.getLocation().getY(), z: object.getLocation().getZ() }, object.getId(), object.getType()) === furniture);
  if (drawn) for (const occupant of house.getPlayers()) occupant.getPacketSender().sendObjectAnimation(drawn, new Animation(PORTAL_SHRINK_ANIMATION));
  player.getPacketSender().sendSound(SHRINK_SOUND, 1, 0);
  TaskManager.submit(new CountdownTask(house, REDIRECT_TICKS, () => {
    if (house.isDestroyed()) return;
    if (player.getPrivateArea() === house) player.performAnimation(new Animation(REDIRECT_ANIMATION));
    standRedirected(player, house);
  }));
}

/** Redraws the house for everyone in it, and the owner, if still there, hears synth 968. */
function standRedirected(player, house) {
  for (const occupant of house.getPlayers()) house.rebuild(occupant, house.buildingMode);
  if (player.getPrivateArea() === house) player.getPacketSender().sendSound(REDIRECTED_SOUND, 1, 0);
}

/** Takes the player from a portal frame directed to `directed` to `tile`; `name` is that place, or its diary alternate. */
function travelThroughPortal(player, house, furniture, directed, name, tile, landing = landingTile(name, tile)) {
  if (!current(player, house, furniture) || !furniture.destinations?.includes(directed) || !TeleportHandler.checkReqs(player, tile)) return;
  TeleportHandler.teleport(player, landing, TeleportType.NORMAL, false);
  api.emitCustomEvent("construction:portal", { player, destination: name });
}

/** Enter on a directed portal frame: its destination, in pages of four. */
function chooseDestination(player, house, furniture, page = 0) {
  if (!current(player, house, furniture)) return;
  const destinations = houseDestinations().filter(data => furniture.destinations?.includes(data.name));
  if (!destinations.length) { player.sendMessage("There are no destinations to select."); return; }
  const options = [];
  for (const destination of destinations.slice(page * 4, page * 4 + 4)) options.push(destination.name, () => {
    if (!current(player, house, furniture)) return;
    const travel = () => travelThroughPortal(player, house, furniture, destination.name, destination.name, destination.destination);
    if (Wilderness.isInLocation(destination.destination)) api.sendMultiChatboxPrompt(player, "This destination is in the Wilderness. Continue?", "Yes", travel, "No", () => {});
    else travel();
  });
  if ((page + 1) * 4 < destinations.length) options.push("More destinations", () => chooseDestination(player, house, furniture, page + 1));
  api.sendMultiChatboxPrompt(player, "Choose a destination", ...options);
}

/** A portal as "Redirect which portal?" names it: its menu row, or "Nowhere" while undirected. */
function portalLabel(portal) {
  const name = portal.destinations?.[0];
  if (!name) return "Nowhere";
  return PORTAL_MENU.find(([, spell]) => spell === name)?.[0] ?? destinationTitle(name);
}

/** The destination menu (187) for one portal; a pick directs it at once, with no rune list or question. */
function redirectPortal(player, house, portal) {
  if (!current(player, house, portal)) return;
  Menu.openMenu(player, "Select a destination", [...PORTAL_MENU.map(([label]) => label), "Cancel"], index => {
    const name = PORTAL_MENU[index]?.[1];
    if (name && house.owner === player) configureHouseDestination(player, house, portal, name);
  });
}

function useHousePortal(event) {
  const house = event.player.getPrivateArea();
  if (!(house instanceof Instance.PlayerHouseInstance)) return false;
  const furniture = house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  if (!furniture) return false;
  const action = event.definition?.getInteractions()?.[event.clickType - 1]?.toLowerCase();
  // The nexus has its own interfaces (Nexus).
  if (furniture.hotspotKey === "PORTAL_NEXUS" && ["teleport", "teleport menu", "configuration"].includes(action ?? "")) {
    return require("./Nexus.Construction").nexusOption(event, action);
  }
  if (furniture.buildableKey.endsWith("_PORTAL_FRAME") && action === "enter") {
    chooseDestination(event.player, house, furniture);
    return true;
  }
  // The Varrock, Camelot and Watchtower portals have no Enter: their ops name the town and its diary alternate.
  if (furniture.buildableKey.endsWith("_PORTAL_FRAME") && action !== "direct-portal") {
    return require("./Nexus.Construction").framePortalOption(event, furniture, action);
  }
  if (action !== "direct-portal") return false;
  const { player } = event;
  if (house.owner !== player) { player.sendMessage("Only the owner can direct portals."); return true; }
  const position = house.getRoomPositionAt(event.location);
  const portals = Object.values(house.getRoom(position).furnitureByLocation ?? {}).filter(value => value.buildableKey.endsWith("_PORTAL_FRAME"));
  if (!portals.length) { player.sendMessage("Build a portal frame in this room first."); return true; }
  Menu.warn(player, DIRECT_PORTAL_NOTICE, () => {
    if (player.getPrivateArea() !== house) return;
    // Every hotspot has its row, numbered as the hotspot is; one without a frame is struck (2853 tick 7091).
    const furniture = Object.values(house.getRoom(position)?.furnitureByLocation ?? {});
    const options = PORTAL_HOTSPOTS.flatMap((hotspot, i) => {
      const portal = furniture.find(value => value.hotspotKey === hotspot && value.buildableKey.endsWith("_PORTAL_FRAME"));
      return portal ? [`${i + 1}: ${portalLabel(portal)}`, () => redirectPortal(player, house, portal)]
        : [`${i + 1}: ${NO_PORTAL_FRAME}`, () => Menu.refuse(player, Menu.messageBox(BUILD_A_FRAME_FIRST))];
    });
    api.sendMultiChatboxPrompt(player, "Redirect which portal?", ...options, "Cancel", () => {});
  });
  return true;
}

Object.assign(module.exports, { houseDestinations, configureHouseDestination, mayConfigureHouseDestination, current, landingTile, travelThroughPortal, useHousePortal });
