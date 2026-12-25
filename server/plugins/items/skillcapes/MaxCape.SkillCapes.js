/**
 * The max cape (https://oldschool.runescape.wiki/w/Max_cape; rsprox captures for the menus,
 * combining and disassembling).
 *
 * - Mac sells it with its hood for 2,376,000 coins to a player with every skill at 99, through
 *   his Wiki transcript, and buys any max cape back for 80% ("Sell your max cape and hood
 *   back?"), returning the item a combined cape was made from. He hands out spare hoods.
 * - Its options: Teleports (the menu interface "Select a destination", or a submenu entry),
 *   Spellbook, Features ("Select an option": Search, Ring of Life settings, Commune, Stamina
 *   Boost), and worn Home, Crafting Guild, Guild Teleports, Skilling Areas and POH Portals.
 * - Combining: one of the listed capes used on it, with the max hood carried ("You need your max
 *   cape hood to be able to combine those."), makes the combined cape and hood. A knife takes a
 *   combined cape apart again into the max cape and the original item. Ancient fabric turns an
 *   imbued god max cape and its hood into the ancient pair for good (Wiki: Imbued ancient max
 *   cape); no recording has it, so its line is ours. Preset (untradeable,
 *   unbankable) copies never combine: refused at the prompt, and only unrestricted instances are
 *   consumed at Yes.
 */
const Capes = require("./Common.SkillCapes");
const Teleports = require("./Teleports.SkillCapes");
const Options = require("./Options.SkillCapes");

const MAC = "Mac";
const PRESET_TEXT = "Preset items cannot be used for this.";
const MAC_HAS_CAPE_VARIANT = "standard-dialogue-if-the-player-has-a-max-cape-in-their-inventory";
const MAC_NO_CAPE_VARIANT = "standard-dialogue-if-the-player-does-not-have-a-max-cape-in-their-bank-or-inventory";
const MAC_HOOD_VARIANT = "using-items-on-mac-using-any-max-hood-variant-on-mac";
const WGS = "while_guthix_sleeps";
const DS2 = "dragon_slayer_ii";
const NAVY = "<col=000080>";
const BLACK = "<col=000000>";
const TELEPORTS_TITLE = "Select a destination";
const NOT_MAXED_TEXT = "You need to have level 99 in all of the skills to use this.";
const TELEPORT_CHOICES = [
  "Warrior's Guild", "Fishing Guild", "Crafting Guild", "Farming Guild", "Otto's Grotto",
  "Carnivorous chinchompas (Feldip Hills)", "Black Chinchompas (Wilderness)", "Hunter Guild", "The Pandemonium",
  ...Teleports.HOUSE_CHOICES,
];
const FEATURE_CHOICES = ["Search", "Ring of Life settings", "Commune", "Stamina Boost"];
const SAILING_FEATURES = ["Teleport Boat (Pandemonium)", "Rename Boat"];

let api;

function coins(player) {
  return player.getInventory().getAmount(Capes.core.ItemIdentifiers.COINS);
}

function isAnyMaxCape(id) {
  return Capes.isMaxCape(id) || Capes.COMBINED_BY_CAPE.has(id);
}

function hoodFor(capeId) {
  return Capes.isMaxCape(capeId) ? Capes.MAX.hood : Capes.COMBINED_BY_CAPE.get(capeId)?.hood ?? null;
}

function maxCapeInInventory(player) {
  return player.getInventory().getItems().map((item) => item?.getId?.() ?? -1).find(isAnyMaxCape) ?? null;
}

function questComplete(player, key) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function wearingCatspeak(player) {
  const amulet = player.getEquipment().getItems()[Capes.core.Equipment.AMULET_SLOT];
  return /^catspeak amulet/i.test(Capes.itemName(amulet?.getId?.() ?? -1));
}

// --- Mac ------------------------------------------------------------------------------------

function isMac(event) {
  return (event.definition?.getName?.() ?? Capes.core.CacheDefinitions.getNpc(event.npcId)?.name) === MAC;
}

function macVariant(event) {
  if (!isMac(event)) return null;
  return maxCapeInInventory(event.player) !== null ? MAC_HAS_CAPE_VARIANT : MAC_NO_CAPE_VARIANT;
}

const MAC_CONDITIONS = [
  [/does not have a total level of 2376/i, (player) => !Capes.maxed(player)],
  [/has a total level of 2376/i, (player) => Capes.maxed(player)],
  [/While Guthix Sleeps hasn't been completed/i, (player) => !questComplete(player, WGS)],
  [/While Guthix Sleeps has been completed/i, (player) => questComplete(player, WGS)],
  [/does not have at least two free inventory spaces/i, (player) => player.getInventory().getFreeSlots() < 2],
  [/has at least two free inventory spaces/i, (player) => player.getInventory().getFreeSlots() >= 2],
  [/less than 2,376,000 coins/i, (player) => coins(player) < Capes.MAX.price],
  [/at least 2,376,000 coins/i, (player) => coins(player) >= Capes.MAX.price],
  [/has not completed Dragon Slayer II and does not have a catspeak/i, (player) => !questComplete(player, DS2) && !wearingCatspeak(player)],
  [/has not completed Dragon Slayer II and has a catspeak/i, (player) => !questComplete(player, DS2) && wearingCatspeak(player)],
  [/completed Dragon Slayer II/i, (player) => questComplete(player, DS2)],
  [/only has the cape in their inventory/i, (player) => !hasMatchingHood(player)],
  [/has the matching hood in their inventory/i, (player) => hasMatchingHood(player)],
  [/does not have any free inventory space/i, (player) => player.getInventory().getFreeSlots() === 0],
  [/has at least one free inventory space/i, (player) => player.getInventory().getFreeSlots() > 0],
];

function hasMatchingHood(player) {
  const cape = maxCapeInInventory(player);
  return cape !== null && player.getInventory().contains(hoodFor(cape));
}

function macCondition(event) {
  if (!isMac(event) || typeof event.text !== "string") return null;
  for (const [pattern, answer] of MAC_CONDITIONS) if (pattern.test(event.text)) return answer(event.player);
  return null;
}

/** "How about [amount of coins in inventory] gold?" */
function macLine(request) {
  if (!isMac(request) || typeof request.text !== "string") return;
  request.text = request.text.replace("[amount of coins in inventory]", String(coins(request.player)));
}

function buyMaxCape(player) {
  if (!Capes.maxed(player) || coins(player) < Capes.MAX.price || player.getInventory().getFreeSlots() < 2) return false;
  player.getInventory().deleteNumber(Capes.core.ItemIdentifiers.COINS, Capes.MAX.price);
  player.getInventory().adds(Capes.MAX.cape, 1);
  player.getInventory().adds(Capes.MAX.hood, 1);
  return true;
}

/** Whether the coins and any item inside the cape all fit, once the cape and hood have gone. */
function sellBackFits(inventory, cape) {
  const { Item, ItemIdentifiers } = Capes.core;
  const hasCoins = inventory.contains(ItemIdentifiers.COINS);
  if (hasCoins && inventory.getAddableAmount(new Item(ItemIdentifiers.COINS, Capes.MAX.sellBack)) < Capes.MAX.sellBack) return false;
  const freed = 1 + (inventory.contains(hoodFor(cape)) ? 1 : 0);
  const needed = (Capes.COMBINED_BY_CAPE.has(cape) ? 1 : 0) + (hasCoins ? 0 : 1);
  return inventory.getFreeSlots() + freed >= needed;
}

/** Sells a carried max cape (and its hood, if carried) back for 80%: the first one, unless named. */
function sellBack(player, cape = maxCapeInInventory(player)) {
  if (cape === null) return false;
  const inventory = player.getInventory();
  if (!inventory.contains(cape)) return false;
  if (!sellBackFits(inventory, cape)) {
    player.sendMessage("You don't have enough room for what Mac would give you.");
    return false;
  }
  const hood = hoodFor(cape);
  const combined = Capes.COMBINED_BY_CAPE.get(cape);
  inventory.deleteNumber(cape, 1);
  if (inventory.contains(hood)) inventory.deleteNumber(hood, 1);
  inventory.adds(Capes.core.ItemIdentifiers.COINS, Capes.MAX.sellBack);
  if (combined) inventory.adds(combined.item, 1);
  return true;
}

function ownedMaxCapes(player) {
  const owned = new Set();
  const collect = (container) => {
    for (const item of container.getItems()) {
      const id = item?.getId?.() ?? -1;
      if (isAnyMaxCape(id)) owned.add(id === Capes.MAX.worn ? Capes.MAX.cape : id);
    }
  };
  collect(player.getInventory());
  collect(player.getEquipment());
  for (const bank of player.getBanks()) if (bank) collect(bank);
  return [...owned];
}

/** "Yip. No cost. What cape do you want a hood for?" - one hood per cape the player owns. */
function chooseHood(player) {
  const capes = ownedMaxCapes(player);
  const give = (cape) => {
    if (player.getInventory().getFreeSlots() === 0) return;
    player.getInventory().adds(hoodFor(cape), 1);
    Capes.messageBox(player, "Mac hands you another hood for your cape.");
  };
  if (capes.length === 0) {
    player.sendMessage("You don't have a max cape.");
    return;
  }
  if (capes.length === 1) {
    give(capes[0]);
    return;
  }
  api.sendMultiChatboxPrompt(player, "Select an option",
    ...capes.slice(0, 5).flatMap((cape) => [Capes.itemName(cape), () => give(cape)]));
}

function macAction(event) {
  if (!isMac(event) || typeof event.text !== "string") return;
  const { player, text } = event;
  if (/hands over his cape/i.test(text)) {
    if (!buyMaxCape(player)) {
      player.sendMessage("You don't have enough coins or inventory space.");
      event.handled = true;
      event.end = true;
    }
  } else if (/You sell your cape (?:and hood )?back to Mac/i.test(text)) {
    if (!sellBack(player)) event.end = true;
    event.handled = true;
  } else if (/which max hood variant/i.test(text)) {
    event.handled = true;
    event.end = true;
    chooseHood(player);
  }
}

function sellPrompt(player, cape) {
  const price = Capes.core.Misc.insertCommasToNumber(String(Capes.MAX.sellBack));
  const name = Capes.isMaxCape(cape) ? "max cape" : Capes.itemName(cape);
  api.sendMultiChatboxPrompt(player, `Sell your ${name} and hood back?`,
    `Yes - receive ${price} coins.`, () => {
      const hood = hoodFor(cape);
      const hadHood = player.getInventory().contains(hood);
      if (sellBack(player, cape)) showSale(player, cape, hadHood ? hood : null);
    },
    "No, I've changed my mind.", () => {});
}

/** Live shows the cape and hood sold (RSProx 3146); the box with no hood is ours, in the transcript's words. */
function showSale(player, cape, hood) {
  const { DialogueChainBuilder, DoubleItemStatementDialogue, ItemStatementDialogue } = Capes.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(hood === null
    ? new ItemStatementDialogue(0, cape, "You sell your cape back to Mac.")
    : new DoubleItemStatementDialogue(0, cape, hood, "You sell your cape and hood back to Mac.")));
}

/** The transcript's question keeps a dump placeholder, and live asks the same one both ways (RSProx 3146). */
function askSaleByTalking(notice) {
  if (!isMac(notice) || !/\[max cape variant\]/.test(notice.prompt)) return;
  const cape = maxCapeInInventory(notice.player);
  if (cape === null) return;
  notice.handled = true;
  sellPrompt(notice.player, cape);
}

function itemOnMac(event) {
  if (Capes.core.CacheDefinitions.getNpc(event.npcId)?.name !== MAC) return;
  if (isAnyMaxCape(event.itemId)) {
    event.handled = true;
    sellPrompt(event.player, event.itemId);
  } else if (event.itemId === Capes.MAX.hood || [...Capes.COMBINED_BY_CAPE.values()].some((c) => c.hood === event.itemId)) {
    event.handled = true;
    Capes.playTranscript(event.player, event.target, MAC_HOOD_VARIANT);
  }
}

// --- The cape's options ---------------------------------------------------------------------

function features(player, sub) {
  const choice = sub ?? null;
  const run = (label) => {
    if (label === "Search") Options.searchMenu(player);
    else if (/^Ring of Life/i.test(label)) Options.ringOfLifeMenu(player);
    else if (label === "Commune") Options.commune(player);
    else if (label === "Stamina Boost") Options.staminaBoost(player);
    else if (/Teleport Boat/i.test(label)) Teleports.goTo(player, "Teleport boat to the Pandemonium");
    else if (/Rename Boat/i.test(label)) Teleports.goTo(player, "Rename boat");
    else Teleports.goTo(player, label);
  };
  if (choice) run(choice);
  else api.sendMultiChatboxPrompt(player, "Select an option",
    ...FEATURE_CHOICES.flatMap((label) => [label, () => run(label)]),
    "More...", () => api.sendMultiChatboxPrompt(player, "Select an option",
      ...SAILING_FEATURES.flatMap((label) => [label, () => run(label)]),
      "Cancel", () => {}));
}

function spellbook(player, sub) {
  if (sub === "Check") Options.checkSpellbook(player);
  else if (sub) Options.changeSpellbook(player, sub);
  else Options.spellbookMenu(player);
}

/** A worn option whose submenu wasn't used: its entries as a chat menu (the house portals as the menu interface). */
function submenu(player, event, option) {
  const definition = Capes.core.CacheDefinitions.getItem(event.itemId);
  const op = event.clickType - 2;
  const labels = Capes.wornSubOptions(definition, op);
  if (option === "POH Portals") Teleports.openMenu(player, Teleports.HOUSE_MENU_TITLE, labels.length ? labels : Teleports.HOUSE_CHOICES);
  else Teleports.chooseFrom(player, "Select an option", labels.slice(0, 5));
}

function maxCapeOption(event) {
  if (!Capes.isMaxCape(event.itemId) && !Capes.COMBINED_BY_CAPE.has(event.itemId)) return;
  const { option, sub } = Capes.itemOption(event);
  const player = event.player;
  switch (option) {
    case "Teleports":
      // The teleports need every skill at 99, as wearing the cape does.
      if (!Capes.maxed(player)) Capes.messageBox(player, NOT_MAXED_TEXT);
      else if (sub) Teleports.goTo(player, sub);
      else Teleports.openMenu(player, TELEPORTS_TITLE, TELEPORT_CHOICES);
      break;
    case "Spellbook":
      spellbook(player, sub);
      break;
    case "Features":
      features(player, sub);
      break;
    case "Home":
    case "Crafting Guild":
      Teleports.goTo(player, option);
      break;
    case "Guild Teleports":
    case "Skilling Areas":
    case "POH Portals":
      if (sub) Teleports.goTo(player, sub);
      else submenu(player, event, option);
      break;
    case "Commune":
      Options.commune(player);
      break;
    default:
      return;
  }
  event.handled = true;
}

// --- Combining and disassembling ------------------------------------------------------------

/** Preset (and other untradeable or unbankable) copies keep their restrictions, so they never convert. */
function restricted(item) {
  const { Item } = Capes.core;
  return !!item && (item.isPresetItem?.() === true
    || item.getMetaValue?.(Item.PRESET_META) === true
    || item.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item.getMetaValue?.(Item.UNBANKABLE_META) === true);
}

/** The slot of an unrestricted copy of the item: the instance that is actually consumed. */
function plainSlot(inventory, itemId) {
  return inventory.getItems().findIndex((item) => item && item.getId() === itemId && !restricted(item));
}

function combine(player, combined) {
  const inventory = player.getInventory();
  const slots = [Capes.MAX.cape, Capes.MAX.hood, combined.item].map((id) => plainSlot(inventory, id));
  if (slots.some((slot) => slot < 0)) return;
  for (const slot of slots) inventory.deleteAtSlot(slot, 1);
  inventory.adds(combined.cape, 1);
  inventory.adds(combined.hood, 1);
  const chain = new Capes.core.DialogueChainBuilder();
  chain.add(new Capes.core.ItemStatementDialogue(0, combined.cape, `You combine your ${combined.label} and max cape as one.`));
  player.getDialogueManager().startDialogues(chain);
}

function combineOnUse(event) {
  const { player, usedItem, usedWithItem, usedItemId, usedWithItemId } = event;
  const other = usedItemId === Capes.MAX.cape ? usedWithItemId : usedWithItemId === Capes.MAX.cape ? usedItemId : null;
  if (other === null) return;
  if (other === Capes.objId(Capes.DATA.combinedNotBlessed)) {
    event.handled = true;
    player.sendMessage("You can only combine a Blessed dizana's quiver with a max cape.");
    return;
  }
  const combined = Capes.COMBINED_BY_ITEM.get(other);
  if (!combined) return;
  event.handled = true;
  if (restricted(usedItem) || restricted(usedWithItem)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  if (!player.getInventory().contains(Capes.MAX.hood)) {
    player.sendMessage("You need your max cape hood to be able to combine those.");
    return;
  }
  const name = Capes.itemName(other);
  if (combined.locked) {
    api.sendMultiChatboxPrompt(player, `Combine your ${name} with your max cape?`,
      "Yes - combine this item with your max cape.", () => combine(player, combined),
      "No! I don't want to lose my item.", () => {});
  } else {
    api.sendMultiChatboxPrompt(player, `You will lose your ${combined.label} if you proceed!`,
      "Yes - combine this item with your max cape and lose it.", () => combine(player, combined),
      "No! I don't want to lose my item.", () => {});
  }
}

/** Ancient fabric used on an imbued god max cape: the cape and its hood change where they lie. */
function applyFabric(event) {
  const { player, usedItem, usedWithItem, usedItemId, usedWithItemId } = event;
  const { DATA, COMBINED_BY_CAPE, objId } = Capes;
  const fabricId = objId(DATA.fabric.item);
  if (usedItemId !== fabricId && usedWithItemId !== fabricId) return;
  const [fabric, cape] = usedItemId === fabricId ? [usedItem, usedWithItem] : [usedWithItem, usedItem];
  if (!DATA.fabric.capes.some((name) => objId(name) === cape.getId())) return;
  event.handled = true;
  if (restricted(fabric) || restricted(cape)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  const inventory = player.getInventory();
  const items = inventory.getItems();
  const hood = items[plainSlot(inventory, COMBINED_BY_CAPE.get(cape.getId()).hood)];
  if (!hood) {
    player.sendMessage("You need your max cape hood to be able to combine those.");
    return;
  }
  const fabricSlot = items.indexOf(fabric);
  if (fabricSlot < 0 || !items.includes(cape)) return;
  const ancient = COMBINED_BY_CAPE.get(objId(DATA.fabric.makes));
  inventory.deleteAtSlot(fabricSlot, 1);
  cape.setId(ancient.cape);
  hood.setId(ancient.hood);
  inventory.refreshItems();
  player.sendMessage("You apply the ancient fabric.");
}

function disassemble(player, combined) {
  const inventory = player.getInventory();
  if (!inventory.contains(combined.cape)) return;
  // The max cape takes the combined cape's slot, and the item needs another.
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage("You don't have enough inventory space to disassemble that.");
    return;
  }
  const name = Capes.itemName(combined.cape);
  inventory.deleteNumber(combined.cape, 1);
  inventory.adds(Capes.MAX.cape, 1);
  inventory.adds(combined.item, 1);
  // Not captured (the recorded player's hoods were banked): a carried matching hood turns back
  // into a max hood too, so the pair can be combined again.
  if (inventory.contains(combined.hood)) {
    inventory.deleteNumber(combined.hood, 1);
    inventory.adds(Capes.MAX.hood, 1);
  }
  const chain = new Capes.core.DialogueChainBuilder();
  chain.add(new Capes.core.DoubleItemStatementDialogue(0, Capes.MAX.cape, combined.item,
    `You disassemble your ${NAVY}${name}${BLACK} back into its original form.`));
  player.getDialogueManager().startDialogues(chain);
}

function disassembleOnUse(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const knife = Capes.core.ItemIdentifiers.KNIFE;
  const capeId = usedItemId === knife ? usedWithItemId : usedWithItemId === knife ? usedItemId : null;
  const combined = capeId === null ? null : Capes.COMBINED_BY_CAPE.get(capeId);
  if (!combined) return;
  event.handled = true;
  const name = Capes.itemName(combined.cape);
  Capes.talk(player, [
    { statement: `Are you sure you wish to disassemble your ${name}? You'll receive ${NAVY}1x Max cape${BLACK} and ${NAVY}1x ${Capes.itemName(combined.item)}${BLACK}.` },
    { statement: `If you proceed you'll need both a ${NAVY}Max cape${BLACK} and a ${NAVY}Max hood${BLACK} to make it again.` },
    () => api.sendMultiChatboxPrompt(player, `Disassemble the ${NAVY}${name}${BLACK}?`,
      "Yes, disassemble it.", () => disassemble(player, combined),
      "No, leave it as is.", () => {}),
  ]);
}

function describeTeleports({ player, list }) {
  const destinations = new Map(TELEPORT_CHOICES.map(Teleports.catalogueDestination).filter(Boolean).map(place => [place.key, place]));
  const travel = { player, list: [] };
  api.emitCustomEvent("skillcapes:travel-destinations", travel);
  for (const place of travel.list) if (place.key === "pandemonium") destinations.set(place.key, place);
  const sources = new Set([Capes.MAX.cape, ...Capes.COMBINED_BY_CAPE.keys()].map(id => Capes.core.CacheDefinitions.getItem(id)?.name).filter(Boolean));
  for (const source of sources) for (const place of destinations.values()) {
    list.push({ path: ["Skillcapes", source], ...place, tile: [...place.tile] });
  }
}

module.exports = function attachMaxCape(pluginApi) {
  api = pluginApi;
  api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  api.onNpcDialogueVariant(macVariant);
  api.onNpcDialogueCondition(macCondition);
  api.onCustomEvent("npc-dialogue:line", macLine);
  api.onCustomEvent("npc-dialogue:action", macAction);
  api.onCustomEvent("npc-dialogue:menu", askSaleByTalking);
  api.onItemOnNpc(itemOnMac);
  api.onItemAction(maxCapeOption);
  // A mounted cape (house cape hanger) runs its option as the item would: { player, itemId, option }.
  api.onCustomEvent("skillcape:operate", (request) => { if (!request.handled) maxCapeOption(request); });
  api.onItemOnItem(combineOnUse);
  api.onItemOnItem(applyFabric);
  api.onItemOnItem(disassembleOnUse);
};

module.exports._test = { macVariant, macCondition, macAction, buyMaxCape, sellBack, combineOnUse, applyFabric, combine, disassemble, maxCapeOption, TELEPORT_CHOICES };
