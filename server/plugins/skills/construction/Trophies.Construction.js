"use strict";

const { api, Animation, CacheDefinitions, CountdownTask, DialogueChainBuilder, ItemStatementDialogue, ActionDialogue, StatementDialogue, Skill, TaskManager } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const House = require("./House.Construction");
const TrophyTalk = require("./TrophyTalk.Construction");
const Menu = require("./Menu.Construction");

// Skill hall trophies (rsprox captures, cache scripts 7847-7855): the head and fishing spaces take
// a blank display in one of three woods, whose Trophies op opens poh_trophy_menu (912) with
// poh_trophy_side (911). The menu lists each trophy (TROPHIES below)
// under Basic, Superior or Elite by level and reads varps 261 (the display's wood, 1-3), 262 (the
// trophy shown), 263 (2 for heads, 4 for fish) and 264 (a bit per trophy the owner has mounted).
// A stuffed item clicked in the side panel is mounted for good (reach_forward_high, its
// experience, the display shows it); Display shows a mounted one again ("You'd need a mahogany
// mount to display that head."), Examine gives "<name>: Requires level # Construction.". Boss
// heads offer their combat experience first. rsprox.net 2626 (Kalphite Queen head, ticks
// 7870-7966 and 8553-8597): item box "You can get 200 XP in Defence, Attack, Strength,<br>Ranged
// and Magic for installing that head." with object 8266, then "Accept the combat XP?" with
// "Accept XP.|Decline XP|Cancel.". Accept grants the combat experience and mounts; Decline
// mounts for Construction only; Cancel reopens the menu and keeps the head. Experience per
// trophy is the Wiki's (the basilisk's Slayer 341 is captured).
const WOODS = { head: ["teak", "mahogany", "gilded"], fish: ["oak", "teak", "mahogany"] };
// The trophy menu's trophies (cache enum 5215: menu index -> furniture row; heads are enum 5213's,
// fish 5214's): the stuffed item the row uses, its level, menu icon and the loc it shows in each
// display wood (poh_trophy_<name>_<wood>). Experience for mounting is the Wiki's, by row name.
const EXPERIENCE = require("./data/trophy-experience.json");
const PLANKS = new Set(["plank_oak", "plank_teak", "plank_mahogany", "gold_leaf", "any_nails"].map(Ids.obj));
const FURNITURE_TABLE = CacheDefinitions.getDbTableId("furniture");
const furnitureColumn = (name) => CacheDefinitions.getDbColumn(FURNITURE_TABLE, name);
const FISH = new Set([...CacheDefinitions.getEnumValues(5214).values()].map(Number));
const TROPHIES = [...CacheDefinitions.getEnumValues(5215)].sort(([a], [b]) => a - b).map(([key, value]) => {
  const row = CacheDefinitions.getDbRow(Number(value));
  const rowName = CacheDefinitions.getDbRowName(Number(value)) ?? "";
  const display = FISH.has(Number(key)) ? "fish" : "head";
  const base = rowName.replace(/^poh_trophy_/, "").replace(/_head$/, "");
  const locs = {};
  WOODS[display].forEach((wood, tier) => {
    const id = CacheDefinitions.getLocId(`poh_trophy_${base}_${wood}`);
    if (id != null) locs[tier + 1] = id;
  });
  const materials = row?.column(furnitureColumn("material_cost")) ?? [];
  let item = -1;
  for (let i = 0; i + 1 < materials.length; i += 2) if (!PLANKS.has(materials[i])) item = materials[i];
  return {
    key: Number(key), row: Number(value), name: String(row?.column(furnitureColumn("name"))[0] ?? base), display, item,
    menuItem: Number(row?.column(furnitureColumn("model_obj"))[0] ?? -1), level: Number(row?.column(furnitureColumn("level_requirement"))[1] ?? 1),
    locs, experience: EXPERIENCE[rowName] ?? {},
  };
});
const MENU = Ids.iface("poh_trophy_menu");
const SIDE = Ids.iface("poh_trophy_side");
const TIER_COMPONENTS = new Set([4, 5, 6]);
const SIDE_ITEMS_CHILD = 0;
const SIDE_ITEMS = Ids.component("poh_trophy_side:items");
const MAIN_MODAL_UID = Ids.component("toplevel_osrs_stretch:mainmodal");
const SIDE_MODAL_UID = Ids.component("toplevel_osrs_stretch:sidemodal");
const SIDE_MODAL_TYPE = 3;
// CS2 7854 names Mount (op 1) and Examine (op 10) on each inventory copy, and 7850 names Display
// (op 1) and Examine (op 10) on each menu row. Those scripts do not set transmit flags, so the
// client shows the ops and still withholds the click until the server enables them (as costume
// storage does for Store on poh_costumes_side:items). Inventory 93 has 28 slots; a trophy tier
// draws a header plus its rows (enum 5213 has 9 heads, 5214 10 fish).
const OP1 = 1 << 1, OP10 = 1 << 10;
const INVENTORY_SLOTS = 28;
// rsprox.net 4065 (later than 2626's end 14) enables Display and Examine through slot 20.
const MENU_SLOTS = 21;
const VARP_TIER = Ids.varp("if1");
const VARP_SHOWN = Ids.varp("if2");
const VARP_TYPE = Ids.varp("if3");
const VARP_MOUNTED = Ids.varp("if4");
const TYPE_IDS = { head: 2, fish: 4 };
const REACH = Ids.seq("reach_forward_high");
const MOUNT_SOUND = 942;
const DISPLAYS = {
  HEAD_DISPLAY_TEAK: { type: "head", tier: 1 }, HEAD_DISPLAY_MAHOGANY: { type: "head", tier: 2 }, HEAD_DISPLAY_GILDED: { type: "head", tier: 3 },
  FISH_DISPLAY_OAK: { type: "fish", tier: 1 }, FISH_DISPLAY_TEAK: { type: "fish", tier: 2 }, FISH_DISPLAY_MAHOGANY: { type: "fish", tier: 3 },
};
const MOUNTED_ATTRIBUTE = "construction:trophies";
// Furniture of the old trophy system (one piece per trophy), by the trophy it showed.
const OLD_TROPHIES = {
  CRAWLING_HAND: 0, COCKATRICE_HEAD: 1, BASILISK_HEAD: 2, KURASK_HEAD: 3, ABYSSAL_DEMON_HEAD: 4, KBD_HEADS: 5,
  KALPHITE_QUEEN_HEAD: 6, VORKATH_HEAD: 7, MOUNTED_BASS: 9, MOUNTED_SWORDFISH: 10, MOUNTED_SHARK: 11,
};
const DISPLAY_FOR_TIER = { head: ["HEAD_DISPLAY_TEAK", "HEAD_DISPLAY_MAHOGANY", "HEAD_DISPLAY_GILDED"], fish: ["FISH_DISPLAY_OAK", "FISH_DISPLAY_TEAK", "FISH_DISPLAY_MAHOGANY"] };

/** player -> the display their open trophy menu is for */
const openFor = new WeakMap();

const byKey = new Map(TROPHIES.map(trophy => [trophy.key, trophy]));
const byItem = new Map(TROPHIES.map(trophy => [trophy.item, trophy]));
/** Unstuffed heads keep the stuffed id in cache param 234 (crawling hand 7975 -> 7982, hydra heads 23077 -> 23079). */
function unstuffedTrophy(itemId) {
  const stuffed = CacheDefinitions.getItem(itemId)?.params?.get?.(234);
  return stuffed != null && byItem.has(stuffed) && stuffed !== itemId;
}
const lowestTier = (trophy) => Math.min(...Object.keys(trophy.locs).map(Number));

function mounted(player) {
  return new Set(player.getAttribute(MOUNTED_ATTRIBUTE) ?? []);
}

/** Instance.rebuild, before furniture is drawn: each display shows its trophy in its own wood. */
function refreshDisplays(house) {
  for (const entry of house.furnitureEntries()) {
    const furniture = entry.furniture;
    const old = OLD_TROPHIES[furniture.buildableKey];
    if (old !== undefined) migrate(house, furniture, old);
    const display = DISPLAYS[furniture.buildableKey];
    if (!display) continue;
    const loc = byKey.get(furniture.trophy)?.locs[display.tier];
    if (loc) furniture.displayObjectId = loc;
    else delete furniture.displayObjectId;
  }
}

/** An old-system trophy becomes a display of its first wood that shows it, and it counts as mounted. */
function migrate(house, furniture, key) {
  const trophy = byKey.get(key);
  furniture.buildableKey = DISPLAY_FOR_TIER[trophy.display][lowestTier(trophy) - 1];
  furniture.trophy = key;
  for (const room of house.save.rooms.flat(2)) {
    if (!room?.furniture) continue;
    for (const [hotspot, value] of Object.entries(room.furniture)) if (OLD_TROPHIES[value] === key) room.furniture[hotspot] = furniture.buildableKey;
  }
  if (house.owner) house.owner.setAttribute(MOUNTED_ATTRIBUTE, [...mounted(house.owner).add(key)]);
}

function displayAt(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  const display = furniture && DISPLAYS[furniture.buildableKey];
  return display ? { house, furniture, display } : null;
}

function trophiesOption(event) {
  const found = displayAt(event);
  if (!found) return false;
  const player = event.player;
  if (found.house.owner !== player) return player.sendMessage("Only the owner of the house can change the trophies."), true;
  const trophy = found.furniture.trophy;
  const unlocked = mounted(player);
  if (byKey.has(trophy) && !unlocked.has(trophy)) {
    player.setAttribute(MOUNTED_ATTRIBUTE, [...unlocked, trophy]);
  }
  openMenu(player, found);
  return true;
}

function openMenu(player, found) {
  const { furniture, display } = found;
  openFor.set(player, found);
  const bits = [...mounted(player)].reduce((value, key) => value | (1 << key), 0);
  const sender = player.getPacketSender();
  sender.sendConfig(VARP_TIER, display.tier);
  sender.sendConfig(VARP_SHOWN, furniture.trophy ?? -1);
  sender.sendConfig(VARP_TYPE, TYPE_IDS[display.type]);
  sender.sendConfig(VARP_MOUNTED, bits);
  sender.sendInterface(MENU);
  sender.sendSubInterface(SIDE_MODAL_UID, SIDE, SIDE_MODAL_TYPE);
  sender.sendInterfaceFlagsRange(SIDE_ITEMS, 0, INVENTORY_SLOTS - 1, OP1 | OP10);
  for (const child of TIER_COMPONENTS) sender.sendInterfaceFlagsRange((MENU << 16) | child, 0, MENU_SLOTS - 1, OP1 | OP10);
  player.getInventory().refreshItems();
}

function closeMenu(player) {
  openFor.delete(player);
  player.getPacketSender().closeSubInterface(MAIN_MODAL_UID);
  player.getPacketSender().closeSubInterface(SIDE_MODAL_UID);
}

/** The menu's tiers (Display/Examine) and the side panel's stuffed items (mount). */
function interfaceClick(event) {
  const menu = event.groupId === MENU && TIER_COMPONENTS.has(event.childId);
  const side = event.groupId === SIDE && event.childId === SIDE_ITEMS_CHILD;
  if (!menu && !side) return;
  event.handled = true;
  const player = event.player;
  const found = openFor.get(player);
  if (!found || House.houseFor(player) !== found.house) return closeMenu(player);
  if (side) {
    // The click names the inventory slot the side panel copied (CS2 7851 from inv 93).
    const inventory = player.getInventory(), slot = event.slot ?? -1, held = inventory.getItems()[slot];
    const itemId = held?.getId?.() ?? -1;
    if (itemId <= 0 || (event.itemId > 0 && event.itemId !== itemId)) return player.sendMessage("You can't mount that here.");
    if ((event.opId ?? event.action ?? 1) === 10) {
      const definition = CacheDefinitions.getItem(itemId);
      return player.sendMessage(definition?.examine || definition?.name || "");
    }
    const trophy = byItem.get(itemId);
    if (trophy) mount(player, found, trophy);
    else if (unstuffedTrophy(itemId)) player.sendMessage("You'll need to get that stuffed by a professional taxidermist before you can mount it.");
    else player.sendMessage("You can't mount that.");
    return;
  }
  const trophy = TROPHIES.find(entry => entry.menuItem === event.itemId);
  if (!trophy) return;
  // rsprox.net 2626: "Crawling hand", "Kurask head", "Vorkath's head". The cache name is
  // "Vorkath's Head"; Examine lowercases that trailing Head.
  if ((event.opId ?? event.action ?? 1) > 1) return player.sendMessage(`${trophy.name.replace(/ Head$/, " head")}: Requires level ${trophy.level} Construction.`);
  if (!mounted(player).has(trophy.key)) return player.sendMessage(`You haven't mounted ${trophy.name.toLowerCase()} yet.`);
  show(player, found, trophy);
}

function needWood(player, display, trophy) {
  const wood = WOODS[display.type][lowestTier(trophy) - 1];
  player.sendMessage(`You'd need a ${wood} mount to display that ${display.type === "head" ? "head" : "fish"}.`);
}

function show(player, found, trophy) {
  const { house, furniture, display } = found;
  if (trophy.display !== display.type) return player.sendMessage("That doesn't go on this display.");
  if (!trophy.locs[display.tier]) return needWood(player, display, trophy);
  closeMenu(player);
  player.performAnimation(new Animation(REACH));
  furniture.trophy = trophy.key;
  furniture.displayObjectId = trophy.locs[display.tier];
  house.redrawFurniture();
  House.saveHouse(house);
}

function mount(player, found, trophy) {
  const { display } = found;
  if (trophy.display !== display.type) return player.sendMessage("That doesn't go on this display.");
  if (mountLevel(player) < trophy.level) {
    return player.sendMessage(`You need a Construction level of ${trophy.level} to mount that.`);
  }
  if (!trophy.locs[display.tier]) return needWood(player, display, trophy);
  if (!trophy.experience.combat) return install(player, found, trophy, true);
  combatOffer(player, trophy, found);
}

/**
 * The level a trophy mounts at: the furniture build level, with the crystal saw's +3 ("construction:level-boost").
 * The trophy rows are furniture costing planks and nails (cache material_cost), a saw-and-hammer build (Wiki,
 * Crystal saw). Decision approved 2026-11-15.
 */
function mountLevel(player) {
  return House.furnitureLevel(player, null);
}

function combatOffer(player, trophy, found) {
  closeMenu(player);
  // 2626 shows the menu icon (8266), not the stuffed head the click named (7988).
  const icon = trophy.menuItem > 0 ? trophy.menuItem : trophy.item;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, icon, `You can get ${trophy.experience.combat.ATTACK} XP in Defence, Attack, Strength,<br>Ranged and Magic for installing that head.`),
    new ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(player, "Accept the combat XP?",
      "Accept XP.", () => install(player, found, trophy, true),
      "Decline XP", () => install(player, found, trophy, false),
      "Cancel.", () => openMenu(player, found)) }),
  ));
}

function install(player, found, trophy, withCombat) {
  const { house } = found;
  if (House.houseFor(player) !== house || !player.getInventory().contains(trophy.item)) return;
  // The combat prompt waits on the player: the saw may have been dropped meanwhile.
  if (mountLevel(player) < trophy.level) return player.sendMessage(`You need a Construction level of ${trophy.level} to mount that.`);
  player.getInventory().delete(trophy.item, 1);
  // Wiki (Crystal saw): a charge goes only on a piece the boost was needed for.
  if (House.constructionLevel(player) < trophy.level) api.emitCustomEvent("construction:level-boost-used", { player, buildable: null });
  for (const [skill, amount] of Object.entries(trophy.experience)) {
    if (skill === "combat") {
      if (withCombat) for (const [name, xp] of Object.entries(amount)) player.getSkillManager().addExperiences(Skill[name], xp);
    } else {
      player.getSkillManager().addExperiences(Skill[skill], amount);
    }
  }
  player.setAttribute(MOUNTED_ATTRIBUTE, [...mounted(player).add(trophy.key)]);
  const at = found.house.furnitureObjects.find(object => found.house.getFurnitureAt(
    object.getLocation(), object.getId(), object.getType()) === found.furniture)?.getLocation()
    ?? player.getLocation();
  for (const occupant of found.house.getPlayers()) {
    occupant.getPacketSender().sendAreaSound(MOUNT_SOUND, at.getX(), at.getY(), at.getZ(), 1, 10, 4);
  }
  show(player, found, trophy);
  TaskManager.submit(new CountdownTask(player, 2, () => {
    if (House.houseFor(player) === house) openMenu(player, found);
  }));
}

function talkTo(event) {
  const found = displayAt(event);
  const trophy = byKey.get(found?.furniture.trophy);
  if (!trophy || trophy.display !== "head") return false;
  return TrophyTalk.talk(event.player, found, trophy);
}

// Remove on a display (owner, building mode; rsprox 2622 ticks 14-61, 1758-1764, 4548-4550
// and 2626 tick 593): a mesbox pointing at the Trophies menu (and at the upgrade, for a
// display that has one — the top tier's locs have no Upgrade op), then a menu:
// Remove the display starts a second mesbox and a Proceed|Cancel menu, and Proceed takes
// the display out through the usual furniture path (the mounted trophies stay collected).
// Outside building mode, or for a guest, the generic furniture path answers as on main.
const REMOVE_TOP_TIER = "Rather than removing the display, you could view the Trophies menu<br>to browse your mounted trophies, and to mount more items.";
const REMOVE_UPGRADABLE = "You could upgrade that display rather than removing it.<br>Alternatively, view the Trophies menu to browse your mounted<br>trophies, and to mount more items.";
const REMOVE_CONFIRM = "Your trophy collection will remain safe when you remove the display,<br>but you won't be able to see it again until you build another display.";

function removeDisplay(event) {
  if (event.definition?.getInteractions?.()?.[event.clickType - 1]?.toLowerCase() !== "remove") return;
  const found = displayAt(event);
  if (!found) return;
  const { player } = event;
  if (found.house.owner !== player || !House.isBuildingMode(player)) return;
  const type = event.object?.getType?.() ?? 10;
  const problem = found.house.canRemoveFurniture(event.location, event.objectId, type);
  if (problem) {
    Menu.refuse(player, problem);
    event.handled = true;
    return;
  }
  event.handled = true;
  const upgradable = found.display.tier < 3;
  const sayThen = (text, next) => player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, text),
    new ActionDialogue(1, { execute: next }),
  ));
  const proceedMenu = () => api.sendMultiChatboxPrompt(player, "Select an option",
    "Proceed", () => {
      if (House.houseFor(player) !== found.house || !House.isBuildingMode(player)) return;
      House.removeFurnitureNow(player, found.house, event.location, event.objectId, type);
    },
    "Cancel", () => {});
  const removalMenu = () => {
    const options = ["Remove the display"];
    if (upgradable) options.push("Upgrade the display");
    options.push("View trophies", "Cancel");
    const callbacks = {
      "Remove the display": () => sayThen(REMOVE_CONFIRM, proceedMenu),
      "Upgrade the display": () => {
        const saved = found.house.getFurnitureAt(event.location, event.objectId, type);
        const position = found.house.getRoomPositionAt(event.location);
        if (saved && position) House.chooseFurniture(player, found.house, { ...saved, position });
      },
      "View trophies": () => openMenu(player, found),
      "Cancel": () => {},
    };
    api.sendMultiChatboxPrompt(player, "Select an option", ...options.flatMap((label) => [label, callbacks[label]]));
  };
  sayThen(upgradable ? REMOVE_UPGRADABLE : REMOVE_TOP_TIER, removalMenu);
}

function talkToKqHead(player, house) {
  TrophyTalk.talkToKqHead(player, house);
}

function attachTrophies(api) {
  api.persistAttribute(MOUNTED_ATTRIBUTE, []);
  // The mounted locs' own names ("Vorkath head"), which differ from the menu's ("Vorkath's Head").
  const mountedNames = TROPHIES.flatMap(trophy => Object.values(trophy.locs)).map(id => CacheDefinitions.getObject(id)?.name).filter(Boolean);
  const names = new Set(["Teak display", "Mahogany display", "Gilded display", "Oak display", ...mountedNames]);
  for (const name of names) api.onObjectInteraction(name, { Trophies: trophiesOption, "Talk-to": talkTo });
  api.onBeforeObjectInteraction(removeDisplay);
  api.onInterfaceActionClick(interfaceClick);
  api.onCustomEvent("interface:close", ({ player }) => openFor.delete(player));
}

Object.assign(module.exports, { attachTrophies, refreshDisplays, MOUNTED_ATTRIBUTE, _test: { talkTo, talkToKqHead, byKey, mount, install } });
