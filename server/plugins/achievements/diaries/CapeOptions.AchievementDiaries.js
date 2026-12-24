/**
 * The Achievement diary cape's own options (Wiki: https://oldschool.runescape.wiki/w/Achievement_diary_cape,
 * revision 15432057). No rsprox capture shows the cape's menu, a teleport with it, or Trim and Untrim
 * (searched: obj 13069 in no recording; obj 19476 bought from Twiggy and worn in 836, worn in 3431,
 * nothing else; no diary master's name in a menu).
 *
 * - Teleport: the inventory or worn option opens the menu interface, listing the diary masters in
 *   the Wiki's order (the client numbers them 1-9, then A-G, the Wiki's keyboard shortcuts). A
 *   submenu entry, inventory or worn, labelled by region in the cache, goes straight there.
 * - Every teleport is the standard cast, refused deeper than level 20 Wilderness, as other item
 *   teleports are. It lands on a random free tile of the 3x3 around the Wiki's tile: the Wiki maps
 *   each landing area as that 3x3, and where its area is irregular (Two-pints, Jarr, Pirate Jackie
 *   the Fruit, Kaleb Paramaya, Toby) the missing tiles are exactly the 3x3's blocked ones.
 * - Using it needs every diary complete, as the Quest point cape's teleport needs every quest.
 *   Trim needs every quest ("quest-cape:can-use"), as Twiggy's sale of the trimmed cape does;
 *   Untrim needs nothing.
 * - A cape mounted in a house teleports through the same menu (the cape hanger's "skillcape:operate").
 */
const SkillCapeTeleports = require("../../items/skillcapes/Teleports.SkillCapes");

/** The cache's submenu entry, the diary master the Wiki's menu lists, and the tile the Wiki centres its landing area on. */
const DESTINATIONS = [
  { region: "Ardougne", name: "Two-pints", tile: [2574, 3324, 0] },
  { region: "Desert", name: "Jarr", tile: [3300, 3121, 0] },
  { region: "Falador", name: "Sir Rebral", tile: [2977, 3345, 0] },
  { region: "Fremennik", name: "Thorodin", tile: [2659, 3627, 0] },
  // The Wiki: the flax keeper, south-west of The 'Wedge', in his place.
  { region: "Kandarin", name: "Flax keeper", tile: [2744, 3444, 0] },
  { region: "Karamja", name: "Pirate Jackie the Fruit", tile: [2810, 3191, 0] },
  { region: "Karamja (Shilo)", name: "Kaleb Paramaya", tile: [2861, 2995, 1] },
  { region: "Karamja (Jungle)", name: "Jungle forester", tile: [2795, 2945, 0] },
  { region: "Karamja (Mor Ul Rek)", name: "TzHaar-Mej", tile: [2455, 5133, 0] },
  { region: "Kourend & Kebos", name: "Elise", tile: [1647, 3666, 0] },
  // The Wiki: Mikasi is listed, but the cape lands nearer the Lumbridge Guide.
  { region: "Lumbridge & Draynor", name: "Mikasi", tile: [3239, 3220, 0] },
  { region: "Morytania", name: "Le-sabrè", tile: [3465, 3477, 0] },
  { region: "Varrock", name: "Toby", tile: [3224, 3414, 0] },
  { region: "Wilderness", name: "Lesser Fanatic", tile: [3122, 3516, 0] },
  { region: "Western Provinces", name: "Elder Gnome child", tile: [2467, 3459, 0] },
  { region: "Twiggy O'Korn", name: "Twiggy O'Korn", tile: [3097, 3226, 0] },
];
const BY_REGION = new Map(DESTINATIONS.map((place) => [place.region, place]));
const BY_NAME = new Map(DESTINATIONS.map((place) => [place.name, place]));
const MENU_NAMES = DESTINATIONS.map((place) => place.name);
// No capture shows this menu's title: the max cape's captured teleport menu's.
const MENU_TITLE = "Select a destination";
const WILDERNESS_LEVEL = 20;
const LANDING_RADIUS = 1;
// Server-written: no capture or Wiki text gives these refusals.
const NEEDS_DIARIES = "You need to complete every Achievement Diary before using your Achievement diary cape.";
const NEEDS_QUESTS = "You need to complete every quest before trimming your Achievement diary cape.";

let api;
let core;

function capeIds() {
  const items = core.ItemIdentifiers;
  return [items.ACHIEVEMENT_DIARY_CAPE, items.ACHIEVEMENT_DIARY_CAPE_T_];
}

function allDiariesComplete(player) {
  const request = { player, complete: false };
  api.emitCustomEvent("diary:all-complete", request);
  return request.complete === true;
}

function allQuestsComplete(player) {
  const request = { player, canUse: false };
  api.emitCustomEvent("quest-cape:can-use", request);
  return request.canUse === true;
}

/** A random free tile of the 3x3 around `tile`, or `tile` itself if all are blocked. */
function landingTile([x, y, z]) {
  const { Location, Misc, RegionManager } = core;
  const free = [];
  for (let dx = -LANDING_RADIUS; dx <= LANDING_RADIUS; dx++) {
    for (let dy = -LANDING_RADIUS; dy <= LANDING_RADIUS; dy++) {
      const tile = new Location(x + dx, y + dy, z);
      if (!RegionManager.blocked(tile, null)) free.push(tile);
    }
  }
  return free.length > 0 ? Misc.randomElement(free) : new Location(x, y, z);
}

function teleportTo(player, place) {
  if (!place) return;
  if (!allDiariesComplete(player)) {
    player.sendMessage(NEEDS_DIARIES);
    return;
  }
  const { TeleportHandler, TeleportType } = core;
  const target = landingTile(place.tile);
  if (!TeleportHandler.checkReqs(player, target, WILDERNESS_LEVEL)) return;
  TeleportHandler.confirm(player, target, () => TeleportHandler.teleport(player, target, TeleportType.NORMAL, false), WILDERNESS_LEVEL);
}

function openTeleportMenu(player) {
  if (!allDiariesComplete(player)) {
    player.sendMessage(NEEDS_DIARIES);
    return;
  }
  SkillCapeTeleports.openMenu(player, MENU_TITLE, MENU_NAMES, (name) => teleportTo(player, BY_NAME.get(name)));
}

/** Teleport, inventory or worn: a submenu entry goes there, the option itself opens the menu. */
function teleport(event) {
  const { player, subOption } = event;
  if (subOption == null) {
    openTeleportMenu(player);
    return true;
  }
  const place = BY_REGION.get(subOption);
  if (!place) return false;
  teleportTo(player, place);
  return true;
}

function swapCape(player, item, itemId) {
  item.setId(itemId);
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

function trim({ player, item }) {
  if (!allQuestsComplete(player)) {
    player.sendMessage(NEEDS_QUESTS);
    return true;
  }
  swapCape(player, item, core.ItemIdentifiers.ACHIEVEMENT_DIARY_CAPE_T_);
  return true;
}

function untrim({ player, item }) {
  swapCape(player, item, core.ItemIdentifiers.ACHIEVEMENT_DIARY_CAPE);
  return true;
}

/** The cape hanger's mounted cape: { player, itemId, option }. */
function operateMounted(request) {
  if (request.handled || request.option !== "Teleport" || !capeIds().includes(request.itemId)) return;
  request.handled = true;
  openTeleportMenu(request.player);
}

function describeTeleports({ list }) {
  for (const place of DESTINATIONS) {
    const key = place.region.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
    list.push({ path: ["Skillcapes", "Achievement diary cape"], key, name: `${place.name} (${place.region})`, tile: [...place.tile] });
  }
}

module.exports = function attachCapeOptions(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.onItemAction("Achievement diary cape", { Teleport: teleport, Trim: trim });
  api.onItemAction("Achievement diary cape (t)", { Teleport: teleport, Untrim: untrim });
  api.onCustomEvent("skillcape:operate", operateMounted);
  api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
};

module.exports._test = {
  DESTINATIONS, MENU_TITLE, WILDERNESS_LEVEL, NEEDS_DIARIES, NEEDS_QUESTS,
  landingTile, teleport, trim, untrim, operateMounted, describeTeleports,
};
