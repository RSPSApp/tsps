"use strict";

/**
 * Deadman cosmetic themes (https://oldschool.runescape.wiki/w/Armageddon_weapon_scroll,
 * https://oldschool.runescape.wiki/w/Armageddon_cape_fabric,
 * https://oldschool.runescape.wiki/w/Annihilation_weapon_scroll).
 *
 * Using a scroll or fabric on Nigel consumes it once and permanently unlocks the theme for
 * that account. After that the player switches each matching weapon, cape or crystal piece
 * between its standard and Deadman form at Nigel, keeping charges and metadata. Crystal
 * equipment leaving the Deadman look returns to its default colour (Meilyr armour, Hefin bow).
 * On a PvP death an unprotected Deadman weapon drops as its normal form for the killer, a crystal
 * bow becomes its normal form and follows the plain bow's path to the victim's grave, crystal
 * pieces revert to seeds for the killer (CrystalArmour.plugin.js), and a Deadman imbued cape breaks
 * through broken-items.json and its repair cost falls for the killer.
 */
const DATA = require("./data/deadman-cosmetics.json");

const UNLOCK_PROMPT = "This will consume the scroll.";
const ALREADY_UNLOCKED = "You have already unlocked these ornaments.";
/** The three permanent unlock attributes, declared once (rule 14). */
const UNLOCK_ATTRIBUTE = Object.freeze({
  "armageddon-weapons": "deadman-cosmetics:armageddon-weapons",
  "armageddon-capes": "deadman-cosmetics:armageddon-capes",
  "annihilation-weapons": "deadman-cosmetics:annihilation-weapons",
});

let core = null;
let pluginApi = null;
let nigelIds = new Set();
let unlockByItem = new Map();
let pendingUnlock = new WeakMap();
let switchByItem = new Map();
let deathByItem = new Map();
let pendingSwitch = new WeakMap();

function resolveId(name) {
  const I = core.ItemIdentifiers;
  return Object.hasOwn(I, name) ? I[name] : core.CacheDefinitions.getObjId(name);
}

function isNigel(npcId, target, player, definition = null) {
  if (nigelIds.has(Number(npcId))) return true;
  const name = definition?.getName?.()
    ?? target?.getCurrentDefinition?.(player)?.getName?.()
    ?? target?.getDefinition?.()?.getName?.();
  return name === "Nigel";
}

function variantName(variant, toDeadman) {
  return toDeadman ? variant : `${variant}-deadman`;
}

function labelOf(itemId) {
  return core.CacheDefinitions.getItem(itemId)?.name ?? "item";
}

function customMessage(fromName, toDeadman) {
  return toDeadman ? `Nigel adds a trim to your ${fromName}.` : `Nigel removes the trim from your ${fromName}.`;
}

function addSwitch(normalId, deadmanId, entry) {
  if (!Number.isInteger(normalId) || !Number.isInteger(deadmanId)) return;
  switchByItem.set(normalId, { toId: deadmanId, toDeadman: true, ...entry });
  switchByItem.set(deadmanId, { toId: normalId, toDeadman: false, ...entry });
  if (!entry.cape) {
    deathByItem.set(deadmanId, {
      toId: normalId,
      deferToCharges: entry.deferToCharges === true,
      grave: entry.grave === true,
    });
  }
}

function attach(pluginApi_) {
  pluginApi = pluginApi_;
  core = pluginApi.core;
  const I = core.ItemIdentifiers;
  const N = core.NpcIdentifiers;
  nigelIds = new Set([N?.NIGEL, N?.NIGEL_2, core.CacheDefinitions.getNpcId("deadman_nigel")].filter(Number.isInteger));
  unlockByItem = new Map();
  switchByItem = new Map();
  deathByItem = new Map();
  pendingSwitch = new WeakMap();

  for (const [key, unlock] of Object.entries(DATA.unlocks)) {
    const itemId = resolveId(unlock.item);
    const attribute = UNLOCK_ATTRIBUTE[key];
    if (!attribute) continue;
    unlockByItem.set(itemId, { ...unlock, attribute });
  }

  for (const entry of DATA.switches) {
    addSwitch(resolveId(entry.normal), resolveId(entry.deadman), {
      unlock: UNLOCK_ATTRIBUTE[entry.unlock],
      variant: entry.variant ?? null,
      cape: entry.cape === true,
      deferToCharges: entry.deferToCharges === true,
    });
  }

  const crystal = DATA.crystal;
  const unlock = UNLOCK_ATTRIBUTE[crystal.unlock];
  for (const piece of crystal.pieces) {
    const baseActive = resolveId(piece.base);
    const baseInactive = resolveId(piece.inactive);
    const deadmanActive = resolveId(`${piece.base}${crystal.deadmanSuffix}`);
    const deadmanInactive = resolveId(`${piece.inactive}${crystal.deadmanSuffix}`);
    if (![baseActive, baseInactive, deadmanActive, deadmanInactive].every(Number.isInteger)) continue;
    for (const [normalBase, deadmanId] of [[baseActive, deadmanActive], [baseInactive, deadmanInactive]]) {
      for (const colour of crystal.colours) {
        const suffix = normalBase === baseActive ? "" : "_inactive";
        const coloured = resolveId(`${piece.base}${suffix}_${colour}`);
        if (coloured != null) addSwitch(coloured, deadmanId, { unlock, variant: null, deferToCharges: false, grave: true });
      }
      addSwitch(normalBase, deadmanId, { unlock, variant: null, deferToCharges: false, grave: true });
      // Deadman pieces revert to the default base (Meilyr) piece; addSwitch already holds the reverse mapping.
    }
  }
  const bowBase = resolveId(crystal.bow);
  const bowDeadman = resolveId(`${crystal.bow}${crystal.deadmanSuffix}`);
  if (Number.isInteger(bowBase) && Number.isInteger(bowDeadman)) {
    for (const colour of crystal.colours) {
      const coloured = resolveId(`${crystal.bow}_${colour}`);
      if (coloured != null) addSwitch(coloured, bowDeadman, { unlock, variant: null, deferToCharges: false, grave: true });
    }
    addSwitch(bowBase, bowDeadman, { unlock, variant: null, deferToCharges: false, grave: true });
  }

  // The Deadman weapons stand in for their plain weapons in the id-keyed combat tables.
  for (const [normalId, deadmanId] of [
    ...Object.entries(DATA.switches).filter(([, entry]) => !entry.cape)
      .map(([, entry]) => [resolveId(entry.normal), resolveId(entry.deadman)]),
    [bowBase, bowDeadman],
  ]) {
    if (!Number.isInteger(normalId) || !Number.isInteger(deadmanId)) continue;
    if (core.CacheDefinitions.getItem(deadmanId)?.wearPos !== core.Equipment.WEAPON_SLOT) continue;
    if (core.ItemAliases?.baseOf?.(deadmanId) === null) core.ItemAliases.register(deadmanId, normalId);
  }
}

function startStepsOrVariant(player, event, variant, steps) {
  const request = { player, npc: event.target, npcId: event.npcId, handled: false };
  if (variant) request.variant = variant;
  else request.steps = steps;
  pluginApi.emitCustomEvent("npc-dialogue:start", request);
}

function useUnlock(player, event, unlock) {
  event.handled = true;
  if (player.getAttribute(unlock.attribute) === true) {
    player.sendMessage(ALREADY_UNLOCKED);
    return true;
  }
  const inventory = player.getInventory();
  if (inventory.getItems()[event.slot] !== event.item || event.item.getId() !== event.itemId) return true;
  pendingUnlock.set(player, { itemId: event.itemId, attribute: unlock.attribute });
  if (unlock.variant) {
    startStepsOrVariant(player, event, unlock.variant, null);
  } else {
    startStepsOrVariant(player, event, null, [{
      type: "choice",
      prompt: UNLOCK_PROMPT,
      options: [
        { text: unlock.option, steps: [{ npc: unlock.reply }] },
        { text: "Cancel.", steps: [] },
      ],
    }]);
  }
  return true;
}

function useSwitch(player, event, swap) {
  const inventory = player.getInventory();
  if (inventory.getItems()[event.slot] !== event.item || event.item.getId() !== event.itemId) return true;
  const fromName = labelOf(event.itemId);
  const text = customMessage(fromName, swap.toDeadman);
  event.item.setId(swap.toId);
  inventory.refreshItems();
  event.handled = true;
  pendingSwitch.set(player, { itemId: event.itemId, text });
  if (swap.variant) startStepsOrVariant(player, event, variantName(swap.variant, swap.toDeadman), null);
  else startStepsOrVariant(player, event, null, [{ type: "message", text }]);
  return true;
}

/** The switch's message is an item box showing the item as it was before Nigel changed it (Transcript:Nigel). */
function boxSwitchMessage(event) {
  if (event.kind !== "message") return;
  const pending = pendingSwitch.get(event.player);
  if (!pending || event.text !== pending.text) return;
  pendingSwitch.delete(event.player);
  event.box = { items: [pending.itemId] };
}

function itemOnNigel(event) {
  if (event.handled || !isNigel(event.npcId, event.target, event.player, event.definition)) return false;
  const unlock = unlockByItem.get(event.itemId);
  if (unlock) return useUnlock(event.player, event, unlock);
  const swap = switchByItem.get(event.itemId);
  if (!swap) return false;
  if (event.player.getAttribute(swap.unlock) !== true) return false;
  return useSwitch(event.player, event, swap);
}

/** `npc-dialogue:choice`: confirming a scroll or fabric consumes one and sets the permanent unlock. */
function chooseUnlock(event) {
  const pending = pendingUnlock.get(event.player);
  if (!pending || !isNigel(event.npcId, event.npc, event.player, event.definition)) return;
  pendingUnlock.delete(event.player);
  if (event.prompt !== UNLOCK_PROMPT || !String(event.option ?? "").startsWith("Unlock Deadman:")) return;
  const inventory = event.player.getInventory();
  if (inventory.getAmount(pending.itemId) < 1) return;
  inventory.deleteNumber(pending.itemId, 1);
  inventory.refreshItems();
  event.player.setAttribute(pending.attribute, true);
}

/**
 * `onPlayerDeathItemDrop`: a PvP death turns an unprotected Deadman cosmetic into its normal form.
 * A tradeable weapon's normal form drops for the killer as the death's ordinary loot; a crystal
 * piece's normal form is then reverted to seeds for the killer by CrystalArmour, while the bow
 * follows its plain item's path (the normal form goes to the victim's grave); the charged Toxic
 * staff is left to ToxicStaffOfTheDead, which also hands out its scales. The capes are left to
 * Death.BrokenItems, which breaks them and pays the killer 96,000 coins.
 */
function normalizeOnPvpDeath(event) {
  const { player, killer, item } = event;
  if (event.kept || event.shouldDropItems === false || !item) return;
  if (item.isPresetItem?.() === true || item.isUntradeable?.() === true) return;
  const swap = deathByItem.get(item.getId());
  if (!swap || !core.PlayerDeathTask.isPvpDeath(player, killer)) return;
  item.setId(swap.toId);
  if (swap.deferToCharges || swap.grave) return;
  event.dropEligible = item.isPlayerTradeable();
}

/** `items:lost-to-pvp-killer` { item, wildernessLevel, lost }: a Deadman weapon's normal form falls to the killer; a crystal bow follows its plain bow to the grave (crystal pieces fall to the killer as seeds, which CrystalArmour answers). */
function answerLostToPvpKiller(query) {
  const item = query?.item;
  if (!item || item.isPresetItem?.() === true || item.isUntradeable?.() === true) return;
  const swap = deathByItem.get(item.getId());
  if (swap && !swap.grave) query.lost = true;
}

/** Fixed state setup, run at server startup (register stays attach-only). */
function initialize(api) {
  attach(api);
}

module.exports = {
  name: "DeadmanCosmetics",
  description: "Nigel's Deadman cosmetic unlocks (Armageddon weapon scroll, cape fabric and Annihilation weapon scroll), switching between normal and Deadman forms, and reverting Deadman cosmetics to normal on PvP death.",
  members: true,
  _test: {
    attach, itemOnNigel, chooseUnlock, boxSwitchMessage, normalizeOnPvpDeath, answerLostToPvpKiller,
    UNLOCK_PROMPT, ALREADY_UNLOCKED,
    switchByItem: () => switchByItem, deathByItem: () => deathByItem, unlockByItem: () => unlockByItem,
  },
  register(api) {
    api.onServerStartup(initialize.bind(null, api));
    api.persistAttribute(UNLOCK_ATTRIBUTE["armageddon-weapons"], false);
    api.persistAttribute(UNLOCK_ATTRIBUTE["armageddon-capes"], false);
    api.persistAttribute(UNLOCK_ATTRIBUTE["annihilation-weapons"], false);
    api.onItemOnNpc(itemOnNigel);
    api.onCustomEvent("npc-dialogue:choice", chooseUnlock);
    api.onCustomEvent("npc-dialogue:action", boxSwitchMessage);
    api.onPlayerDeathItemDrop(normalizeOnPvpDeath);
    api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
  },
};
