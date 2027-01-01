/**
 * Ornament kits and cosmetic recolours (https://oldschool.runescape.wiki/w/Ornament_kit).
 *
 * Using a kit on its base item consumes the kit and swaps the item for the cosmetic id from
 * plugins/items/data/ornament-kits.json. Reverting swaps the id back; entries whose Wiki says
 * the kit is returned set `refund: true`. The table also maps graceful colour variants, which
 * keep the graceful set bonus because the cache names every colour "Graceful ...".
 *
 * Barrows gear maps through Barrows.baseItemId, so a kit applies to a degraded piece and an
 * Echo Ahrim's piece reverts to the matching stage of the plain set (keeping its meta).
 *
 * A refund (the Wiki page of the ornamented item: "can be dismantled anytime, returning the
 * tradeable <item> and ornament kit") needs a free slot, and a restricted (preset, untradeable,
 * unbankable) copy is refused, because the kit would come back as a free, unrestricted item.
 * The same refusal guards applying a kit. Echo Ahrim's takes the option "Detach" as well.
 *
 * `applies: false` is a form no kit is used to make: a poisoned dagger (cr) is a dagger (cr) with poison on it, a locked
 * or uncharged one was ornamented first. It only comes apart. `needle: true` (the Masori crafting kit) asks for a needle
 * or costume needle both ways (Wiki: Masori crafting kit; rsprox 227/04308 tick 2475). `hood` is a max cape's: the kit
 * needs the hood in the inventory and turns it into the ornamented cape's (Wiki: Masori assembler max cape).
 */
const fs = require("fs");
const path = require("path");
const { Barrows } = require("../../src/main/typescript/elvarg/game/content/combat/Barrows");

let core = null;
let byKitAndBase = new Map();
let byResult = new Map();
let byBase = new Map();
let gracefulBaseByVariant = new Map();
const GRACEFUL_BASES = new Set([11850, 11852, 11854, 11856, 11858, 11860]);

/** rsprox 227/00560 tick 8554 (Amulet of fury (or)), 227/910484 tick 30682, 227/910572 tick 6596. */
const KIT_REMOVED = "You remove the kit from the item.";
const NEEDLE_TO_ATTACH = "A needle is required to work with this crafting kit.";
const NEEDLE_TO_REMOVE = "A needle is required to remove this crafting kit.";
const PRESET_TEXT = "Preset items cannot be used for this.";
const HOOD_TO_ATTACH = "You need your max cape hood to be able to combine those.";

let pluginApi = null;

/** Preset (and other untradeable or unbankable) copies keep their restrictions; a refunded kit would not. */
function restricted(item) {
  const Item = core.Item;
  return !!item && (item.isPresetItem?.() === true
    || item.getMetaValue?.(Item.PRESET_META) === true
    || item.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item.getMetaValue?.(Item.UNBANKABLE_META) === true);
}

function loadKits() {
  const file = path.join(__dirname, "data", "ornament-kits.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  return (data.kits ?? []).map((entry) => ({
    kit: Number(entry.kit) || 0,
    base: Number(entry.base),
    result: Number(entry.result),
    worn: Number(entry.worn) || 0,
    name: entry.name,
    refund: entry.refund === true,
    cleaningCloth: entry.cleaningCloth === true,
    consumeKit: entry.consumeKit !== false,
    revertable: entry.revertable !== false,
    allowGracefulVariants: entry.allowGracefulVariants === true,
    applies: entry.applies !== false,
    needle: entry.needle === true,
    hood: entry.hood ?? null,
    attached: entry.attached ?? null,
    dismantled: entry.dismantled ?? null,
    confirmRevert: entry.confirmRevert ?? null,
    confirmTitle: entry.confirmTitle ?? null,
    revertMessage: entry.revertMessage ?? null,
    materials: (entry.materials ?? []).map((material) => ({
      id: Number(material.id),
      amount: Number(material.amount),
      name: String(material.name ?? "items"),
    })),
  }));
}

function resolvedBase(itemId) {
  const id = Number(itemId);
  return Barrows.baseItemId(id) ?? gracefulBaseByVariant.get(id) ?? id;
}

function findEntry(usedItemId, usedWithItemId) {
  const findFor = (kitId, baseId) => {
    const entry = byKitAndBase.get(`${kitId}|${resolvedBase(baseId)}`);
    if (entry && gracefulBaseByVariant.has(Number(baseId)) && !entry.allowGracefulVariants) {
      return null;
    }
    return entry;
  };
  const direct = findFor(usedItemId, usedWithItemId);
  if (direct) {
    return { entry: direct, kitOnLeft: true };
  }
  const reverse = findFor(usedWithItemId, usedItemId);
  return reverse ? { entry: reverse, kitOnLeft: false } : null;
}

function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

/** A box in the chat: with one or two items beside the text, or without any. */
function box(player, text, ...itemIds) {
  const { DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue } = core;
  const Box = [StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue][itemIds.length];
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new Box(0, ...itemIds, text)));
}

function lacksNeedle(player, entry) {
  const inventory = player.getInventory();
  const { NEEDLE, COSTUME_NEEDLE } = core.ItemIdentifiers;
  return entry.needle && !inventory.contains(NEEDLE) && !inventory.contains(COSTUME_NEEDLE);
}

/** True when the piece already is this entry's ornamented item (any Barrows stage of it, for Echo Ahrim's). */
function alreadyOrnamented(entry, itemId) {
  if (itemId === entry.result || (entry.worn > 0 && itemId === entry.worn)) {
    return true;
  }
  for (let stage = 0; stage < 5; stage++) {
    if (Barrows.stageItemIdFor(entry.result, stage) === itemId) {
      return true;
    }
  }
  return false;
}

function applyKit(event) {
  const match = findEntry(Number(event.usedItemId), Number(event.usedWithItemId));
  if (!match) {
    return;
  }
  const { player } = event;
  const baseItem = match.kitOnLeft ? event.usedWithItem : event.usedItem;
  if (!baseItem || resolvedBase(baseItem.getId?.()) !== match.entry.base) {
    return;
  }
  const kit = match.kitOnLeft ? event.usedItem : event.usedWithItem;
  const kitSlot = match.kitOnLeft ? event.usedItemSlot : event.usedWithItemSlot;
  const baseSlot = match.kitOnLeft ? event.usedWithItemSlot : event.usedItemSlot;
  const inventory = player.getInventory();
  if (inventory.getItems()[kitSlot] !== kit || inventory.getItems()[baseSlot] !== baseItem ||
    kit.getId() !== match.entry.kit || kit.getAmount() !== 1 || baseItem.getAmount() !== 1) return;
  // Echo Ahrim's resolves to its plain base, so the kit would otherwise be spent on a piece that has it.
  if (alreadyOrnamented(match.entry, baseItem.getId())) {
    return;
  }
  // A restricted kit would make a free, unrestricted ornamented item. A restricted base is refused only
  // where the kit is refundable (it could never come back from a restricted copy); a preset whip still
  // takes a whip mix, which keeps its metadata.
  if (restricted(kit) || (match.entry.refund && restricted(baseItem))) {
    player.sendMessage("You cannot use restricted items to upgrade equipment.");
    event.handled = true;
    return;
  }
  if (lacksNeedle(player, match.entry)) {
    box(player, NEEDLE_TO_ATTACH);
    event.handled = true;
    return;
  }
  // The restrictions of a preset hood would go with it, so only another copy is taken.
  const hood = match.entry.hood && inventory.getItems().find((item) => item?.getId() === match.entry.hood.base && !restricted(item));
  if (match.entry.hood && !hood) {
    player.sendMessage(HOOD_TO_ATTACH);
    event.handled = true;
    return;
  }
  for (const material of match.entry.materials) {
    if (inventory.getAmount(material.id) < material.amount) {
      player.sendMessage(`You need ${material.amount.toLocaleString("en-US")} ${material.name} to use the ${match.entry.name.toLowerCase()}.`);
      event.handled = true;
      return;
    }
  }
  if (match.entry.consumeKit) inventory.deleteAtSlot(kitSlot, 1, false);
  for (const material of match.entry.materials) {
    inventory.deleteNumber(material.id, material.amount);
  }
  // The plain undamaged piece makes the undamaged ornamented one; a used one keeps its stage.
  const stage = Barrows.stageOf(baseItem.getId?.()) ?? 0;
  baseItem.setId(baseItem.getId() === match.entry.base
    ? match.entry.result
    : Barrows.stageItemIdFor(match.entry.result, stage) ?? match.entry.result);
  hood?.setId(match.entry.hood.result);
  refresh(player);
  if (match.entry.attached) box(player, match.entry.attached, baseItem.getId());
  else player.sendMessage(`You apply the ${match.entry.name.toLowerCase()}.`);
  event.handled = true;
  // `ornament-kits:applied` { player, kit, result }: the kit's name ("Sanguine ornament kit") and the new item.
  pluginApi?.emitCustomEvent?.("ornament-kits:applied", { player, kit: match.entry.name, result: baseItem.getId() });
}

function cleanDye(event) {
  const clothFirst = event.usedItemId === core.ItemIdentifiers.CLEANING_CLOTH;
  const cloth = clothFirst ? event.usedItem : event.usedWithItem;
  const item = clothFirst ? event.usedWithItem : event.usedItem;
  const clothSlot = clothFirst ? event.usedItemSlot : event.usedWithItemSlot;
  const itemSlot = clothFirst ? event.usedWithItemSlot : event.usedItemSlot;
  const entry = byResult.get(item?.getId());
  const inventory = event.player.getInventory();
  if (!entry?.cleaningCloth || cloth?.getId() !== core.ItemIdentifiers.CLEANING_CLOTH ||
    inventory.getItems()[clothSlot] !== cloth || inventory.getItems()[itemSlot] !== item ||
    cloth.getAmount() !== 1 || item.getAmount() !== 1) return;
  item.setId(entry.base);
  inventory.refreshItems();
  event.player.sendMessage("You wipe the colour off your weapon.");
  event.handled = true;
}

/**
 * Death protection from cosmetics: an item made with a tradeable ornament kit, mix or paint is
 * kept on a non-PvP death outside the Wilderness on top of the kept count, and so is one with the
 * untradeable Bounty Hunter ornament kit (Wiki: Items Kept on Death, Bounty hunter ornament kit).
 * Other untradeable modifications (the twisted ancestral colour kit, dark dye) and recolours made
 * without a kit go to the grave as the item would.
 */
function cosmeticOnDeath(query) {
  const entry = byResult.get(query?.item?.getId?.());
  if (!entry || entry.kit <= 0) return;
  if (entry.kit === core.ItemIdentifiers.BOUNTY_HUNTER_ORNAMENT_KIT || new core.Item(entry.kit, 1).isTradeable()) {
    query.cosmetic = true;
  }
}

/** Ordinary recolours only: free preset/restricted copies must never become real loot. */
function deathRecolour(item) {
  const entry = byResult.get(item?.getId?.());
  return entry?.cleaningCloth && !restricted(item) && !item.isLostOnDeath?.() ? entry : null;
}

/** Items Kept on Death rev15403330: an unprotected PvP recolour drops its base, destroying the dye. */
function loseRecolourOnPvpDeath(event) {
  const entry = deathRecolour(event.item);
  if (!entry || event.kept || event.shouldDropItems !== true || !core.PlayerDeathTask.costsAsPvp(event.player, event.killer)) return;
  // PlayerDeath already selected dangerous loss and captured the killer before its animation.
  // Do not requalify current tiles: that killer may have left the area while the victim was dying.
  // Keep the same item/count/metadata. Generic death routing retains loot ownership, keys and mode policy.
  event.item.setId(entry.base);
  event.dropEligible = event.item.isPlayerTradeable();
}

function lostRecolourToPvpKiller(query) {
  if (deathRecolour(query.item)) query.lost = true;
}

/**
 * What an ornamented item is without its kit: the table's row and the plain item's id, or null for any other item. The
 * undamaged ornamented Barrows piece gives the undamaged plain one, a used one its stage.
 */
function plainForm(itemId) {
  const barrowsBase = Barrows.baseItemId(itemId);
  const entry = byResult.get(itemId) ?? (barrowsBase == null ? null : byBase.get(barrowsBase));
  if (!entry || !alreadyOrnamented(entry, itemId)) return null;
  const id = barrowsBase == null || itemId === entry.result
    ? entry.base
    : Barrows.stageItemId(barrowsBase, Barrows.stageOf(itemId) ?? 0);
  return { entry, id };
}

/** `ornament-kits:plain-form` { itemId, plainId }: the id an ornamented item has without its kit; null for any other. */
function answerPlainForm(query) {
  query.plainId = plainForm(query.itemId)?.id ?? query.plainId;
}

/** What dismantling an ornamented item gives, where the kit comes back: the plain item, which keeps its metadata, and the kit. */
function dismantled(item) {
  const plain = plainForm(Number(item?.getId?.()));
  if (!plain?.entry.refund || restricted(item)) return null;
  return { item: new core.Item(plain.id, item.getAmount(), item.getMeta()), kit: new core.Item(plain.entry.kit, 1) };
}

/**
 * `player-death:components`: an ornamented item lost to a player comes apart as its Dismantle option would have it
 * (Wiki, Items Kept on Death). The plain item is lost by its own rule; the kit goes to the killer when it is tradeable
 * and stays the victim's when it is not (the elder chaos robes ornament kit).
 */
function splitOnPvpDeath(query) {
  const parts = dismantled(query.item);
  if (parts) query.components = [parts.item, parts.kit];
}

/** The Items Kept on Death preview of a PvP death: an ornamented item shows as its plain one does. */
function previewLost(query) {
  const parts = dismantled(query.item);
  if (!parts) return;
  const plain = { ...query, item: parts.item };
  pluginApi.emitCustomEvent("items:lost-to-pvp-killer", plain);
  query.lost = plain.lost || parts.item.isPlayerTradeable();
}

/** `gravestones:pvp-stays`, asked by that preview: as the plain item. The death has taken the kit off by then. */
function previewStays(query) {
  const parts = query.preview ? dismantled(query.item) : null;
  if (!parts) return;
  const plain = { ...query, item: parts.item };
  pluginApi.emitCustomEvent("gravestones:pvp-stays", plain);
  query.stays = plain.stays;
}

function previewDeathCost(query) {
  const parts = dismantled(query.item);
  if (!parts) return;
  const plain = { ...query, item: parts.item };
  pluginApi.emitCustomEvent("broken-items:death-cost", plain);
  query.cost = plain.cost;
}

/** Revert from the item's Revert, Dismantle, Dismantle kit or Detach option, returning the kit where specified. */
function revertItem(event) {
  if (event.option !== "Revert" && event.option !== "Dismantle" && event.option !== "Dismantle kit" && event.option !== "Detach"
    && event.option !== "Detatch") { // the cache's spelling on Echo ahrim's robeskirt 75
    return;
  }
  const plain = plainForm(Number(event.itemId));
  const entry = plain?.entry;
  if (!entry || entry.cleaningCloth || !entry.revertable || !event.item) {
    return;
  }
  // Some recolours confirm first, in an item box and then a Yes/No menu (Wiki: Transcript:Lost bag,
  // Transcript:Amulet of the Eye: "Are you sure you wish to revert your ...? The dye used will not be returned.").
  if (entry.confirmRevert && !event.confirmed) {
    event.handled = true;
    const { DialogueChainBuilder, ItemStatementDialogue, OptionDialogue } = core;
    const player = event.player;
    const item = event.item;
    const itemId = event.itemId;
    const manager = player.getDialogueManager();
    const stillHeld = () => item?.getId() === itemId && item.getAmount() === 1
      && (player.getInventory().getItems().includes(item)
        || player.getEquipment()?.getItems?.().includes(item) === true);
    manager.startDialogues(new DialogueChainBuilder().add(
      new ItemStatementDialogue(0, itemId, entry.confirmRevert),
      new OptionDialogue(1, {
        executeOption(option) {
          manager.reset?.();
          player.getPacketSender().sendInterfaceRemoval();
          if (Number(option) === 1 && stillHeld()) revertItem({ ...event, confirmed: true });
        },
      }, "Yes.", "No.").setTitle(entry.confirmTitle ?? "Revert this item?"),
    ));
    return;
  }
  // Wiki (Dragon full helm (g) and the rest): these kits come back when dismantled, so it must fit first.
  const kit = entry.refund ? new core.Item(entry.kit, 1) : null;
  if (kit && restricted(event.item)) {
    event.player.sendMessage(PRESET_TEXT);
    event.handled = true;
    return;
  }
  if (lacksNeedle(event.player, entry)) {
    box(event.player, NEEDLE_TO_REMOVE);
    event.handled = true;
    return;
  }
  if (kit && event.player.getInventory().getAddableAmount(kit) < 1) {
    event.player.sendMessage("You don't have enough inventory space to do that.");
    event.handled = true;
    return;
  }
  const previousId = event.item.getId();
  event.item.setId(plain.id);
  if (kit) event.player.getInventory().add(kit, false);
  refresh(event.player);
  if (entry.dismantled) box(event.player, entry.dismantled, plain.id, entry.kit);
  else if (entry.confirmRevert && entry.revertMessage) box(event.player, entry.revertMessage, previousId);
  else event.player.sendMessage(entry.revertMessage ?? (kit ? KIT_REMOVED : `You revert the ${entry.name.toLowerCase()}.`));
  event.handled = true;
  // `ornament-kits:reverted` { player, previousId, result, kit }: the item's id before and after removing its kit or dye.
  pluginApi?.emitCustomEvent?.("ornament-kits:reverted", { player: event.player, previousId, result: plain.id, kit: entry.kit });
}

module.exports = {
  name: "OrnamentKits",
  description: "Lets ornament kits and colour recolours be applied to their base items and reverted, with refunds where the Wiki says the kit is returned.",
  _test: { loadKits: () => loadKits(), findEntry, applyKit, revertItem },
  register(api) {
    pluginApi = api;
    core = api.core;
    const I = core.ItemIdentifiers;
    core.Barrows.registerVariantStages(I.AHRIMS_HOOD, [
      I.ECHO_AHRIMS_HOOD_100,
      I.ECHO_AHRIMS_HOOD_75,
      I.ECHO_AHRIMS_HOOD_50,
      I.ECHO_AHRIMS_HOOD_25,
      I.ECHO_AHRIMS_HOOD_0,
    ], I.ECHO_AHRIMS_HOOD);
    core.Barrows.registerVariantStages(I.AHRIMS_ROBETOP, [
      I.ECHO_AHRIMS_ROBETOP_100,
      I.ECHO_AHRIMS_ROBETOP_75,
      I.ECHO_AHRIMS_ROBETOP_50,
      I.ECHO_AHRIMS_ROBETOP_25,
      I.ECHO_AHRIMS_ROBETOP_0,
    ], I.ECHO_AHRIMS_ROBETOP);
    core.Barrows.registerVariantStages(I.AHRIMS_ROBESKIRT, [
      I.ECHO_AHRIMS_ROBESKIRT_100,
      I.ECHO_AHRIMS_ROBESKIRT_75,
      I.ECHO_AHRIMS_ROBESKIRT_50,
      I.ECHO_AHRIMS_ROBESKIRT_25,
      I.ECHO_AHRIMS_ROBESKIRT_0,
    ], I.ECHO_AHRIMS_ROBESKIRT);
    core.Barrows.registerVariantStages(I.AHRIMS_STAFF, [
      I.ECHO_AHRIMS_STAFF_100,
      I.ECHO_AHRIMS_STAFF_75,
      I.ECHO_AHRIMS_STAFF_50,
      I.ECHO_AHRIMS_STAFF_25,
      I.ECHO_AHRIMS_STAFF_0,
    ], I.ECHO_AHRIMS_STAFF);
    const entries = loadKits();
    gracefulBaseByVariant = new Map();
    for (const entry of entries) {
      if (!GRACEFUL_BASES.has(entry.base)) continue;
      gracefulBaseByVariant.set(entry.result, entry.base);
      if (entry.worn > 0) gracefulBaseByVariant.set(entry.worn, entry.base);
    }
    for (const entry of entries) {
      if (entry.kit > 0 && entry.applies) {
        byKitAndBase.set(`${entry.kit}|${entry.base}`, entry);
        byBase.set(entry.base, entry);
      }
      byResult.set(entry.result, entry);
      if (entry.worn > 0) {
        byResult.set(entry.worn, entry);
      }
    }
    api.onItemOnItem(applyKit, { noted: false });
    api.onItemOnItem(cleanDye, { noted: false });
    api.onItemAction(revertItem);
    api.onCustomEvent("ornament-kits:plain-form", answerPlainForm);
    api.onCustomEvent("player-death:cosmetic", cosmeticOnDeath);
    api.onPlayerDeathItemDrop(loseRecolourOnPvpDeath);
    api.onCustomEvent("items:lost-to-pvp-killer", lostRecolourToPvpKiller);
    api.onCustomEvent("player-death:components", splitOnPvpDeath);
    api.onCustomEvent("gravestones:pvp-stays", previewStays);
    api.onCustomEvent("items:lost-to-pvp-killer", previewLost);
    api.onCustomEvent("broken-items:death-cost", previewDeathCost);
    api.log("registered", { pairs: byKitAndBase.size, variants: byResult.size });
  },
};
