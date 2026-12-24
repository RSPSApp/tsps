let PrayerHandler;
let core;
let pluginApi;

// OpenRune cache names: component.wornitems:deathkeep and interface.deathkeep.
const OPEN_ITEMS_KEPT_ON_DEATH_BUTTON = (387 << 16) | 5;
const ITEMS_KEPT_ON_DEATH_INTERFACE_ID = 4;
const MAIN_MODAL_TARGET_UID = (161 << 16) | 16;
const ITEMS_KEPT_VALUE_COMPONENT = (ITEMS_KEPT_ON_DEATH_INTERFACE_ID << 16) | 18;
const ITEMS_KEPT_SETTINGS_COMPONENT = (ITEMS_KEPT_ON_DEATH_INTERFACE_ID << 16) | 12;
const DEATH_ITEMS_INVENTORY_ID = 584;
const DEATH_ITEM_STATE_INVENTORY_ID = 468;
const DEATH_INVENTORY_CAPACITY = 50;
// Clientscript 974 uses these otherwise unrelated object IDs as item-state markers: kept;
// to the gravestone, with the item's grave fee plus one as the count; lost to the killer, or
// dropped where the player dies; and deleted (any other marker).
const KEPT_ITEM_STATE = 323;
const GRAVE_ITEM_STATE = 367;
const LOST_ITEM_STATE = 1991;
const DELETED_ITEM_STATE = 368;
// Wiki: Items Kept on Death: the looting bag "disappears completely"; its contents drop.
const LOOTING_BAG = "Looting bag";
// Priced at face value in the guide risk value.
const CURRENCY = new Set(["Coins", "Platinum token"]);
const previewSettings = new WeakMap();

function getSettings(player) {
  let settings = previewSettings.get(player);
  if (!settings) {
    settings = {
      skullActive: player.getSkullTimer() > 0,
      protectItemPrayer: PrayerHandler.isActivated(player, PrayerHandler.PROTECT_ITEM) || PrayerHandler.isActivated(player, PrayerHandler.RUINOUS_PROTECT_ITEM) === true,
      playerKill: false,
      wildernessLevel: 0,
    };
    previewSettings.set(player, settings);
  }
  return settings;
}

/**
 * What the previewed death costs where the player stands. `items-kept-on-death:place` { player, pvp }: content whose
 * ground makes a death to anything cost what a player's kill does (the Revenant Caves) answers true. The toggles still
 * show as the player set them; with the PvP one off, clientscript 974 heads the lost items "DROPPED near where you die".
 */
function costsHere(player, settings) {
  const place = { player, pvp: false };
  pluginApi.emitCustomEvent("items-kept-on-death:place", place);
  if (!place.pvp) return settings;
  return { ...settings, playerKill: true, byPlayer: settings.playerKill === true,
    wildernessLevel: Math.max(settings.wildernessLevel, core.PlayerDeathTask.deathWildernessLevel(player, true)) };
}

function getAmountToKeep(player, settings) {
  const count = settings.skullActive && player.getSkullType() === core.SkullType.RED_SKULL
    ? 0 : (settings.skullActive ? 0 : 3) + (settings.protectItemPrayer ? 1 : 0);
  // The death's own mode rule (PlayerDeathTask.getAmountToKeep), for the preview's PvP and Skull toggles.
  const rule = { player, killer: null, playerKill: settings.playerKill === true, skulled: settings.skullActive === true, count };
  pluginApi.emitCustomEvent("player-death:kept-count", rule);
  return Number.isInteger(rule.count) && rule.count >= 0 ? rule.count : count;
}

/**
 * The death's own choice (PlayerDeathTask.getKeptItems), for the count the toggles give. An
 * ornamented item the death protects beyond the count is listed with the other items, marked
 * kept; the PvP and Wilderness toggles show a death that does not protect it.
 */
function getKeptItems(player, count, settings) {
  const cosmetics = !settings.playerKill && settings.wildernessLevel === 0
    && core.PlayerDeathTask.protectsCosmetics(player, null);
  // The keep hook cannot see these toggles. A PvM preview is 0, so a PvM-only keep still applies.
  player.setAttribute("items-kept-on-death:preview-pvp", settings.playerKill ? 1 : 0);
  try {
    return core.PlayerDeathTask.getKeptItems(player, count, cosmetics, undefined,
      settings.playerKill ? undefined : null);
  } finally {
    player.setAttribute("items-kept-on-death:preview-pvp", 0);
  }
}

/** One item's grave fee: the client multiplies the marker's count by the stack size. */
function graveFee(player, item) {
  const query = { player, items: [{ id: item.getId(), amount: 1 }], fee: 0 };
  pluginApi.emitCustomEvent("gravestones:fee", query);
  return Math.max(0, Number(query.fee) || 0);
}

/**
 * Destroyed by a death that does not protect it: `items:never-kept-on-death` { item, playerKill, neverKept }, answered by
 * the plugin whose death hook destroys it (NeverKeptOnDeath; the enchanted symbol, the Shadow sword).
 */
function neverKept(item, settings) {
  const query = { item, playerKill: settings.playerKill === true, neverKept: false };
  pluginApi.emitCustomEvent("items:never-kept-on-death", query);
  return query.neverKept === true;
}

/**
 * An untradeable a PvP death takes for the killer: one that comes apart (an upgraded Nightmare staff), or what its plugin
 * says (`items:lost-to-pvp-killer` { item, wildernessLevel, lost }: SlayerHelmet's black mask (i)).
 */
function lostToPvpKiller(item, settings) {
  if (!settings.playerKill || item.isLostOnDeath()) return false;
  if (item.getDefinition().getDeathComponents().length > 0) return true;
  const query = { item, wildernessLevel: settings.wildernessLevel, lost: false };
  pluginApi.emitCustomEvent("items:lost-to-pvp-killer", query);
  return query.lost === true;
}

function itemState(player, item, lostOnDeath, makesGrave, settings) {
  if (item.getDefinition().getName() === LOOTING_BAG || neverKept(item, settings)) return { itemId: DELETED_ITEM_STATE, quantity: 1 };
  if (!lostOnDeath) return { itemId: KEPT_ITEM_STATE, quantity: 1 };
  if (makesGrave) return { itemId: GRAVE_ITEM_STATE, quantity: 1 + graveFee(player, item) };
  return { itemId: LOST_ITEM_STATE, quantity: 1 };
}

/**
 * What one lost item adds to the guide risk value: coins and platinum tokens at their face value,
 * any other item at the price a death ranks it by (Grand Exchange price, else its alchemy value),
 * untradeables included. Ours: the Wiki gives no formula for untradeables.
 */
function riskValue(item) {
  const definition = item.getDefinition();
  const value = CURRENCY.has(definition.getName())
    ? definition.getValue()
    : core.PlayerDeathTask.keepValue(item);
  return Math.max(0, Number(value) || 0);
}

/**
 * Perdu's repair cost (or the mangled fee) for an unprotected item the previewed death breaks, or
 * null: only a PvP death in the Wilderness breaks them (BrokenItems, `broken-items:death-cost`).
 * Wiki, Items Kept on Death (Interface), "Guide risk value": "Repair costs if the item becomes
 * broken and must be repaired via Perdu". It counts whether the broken item stays with the player
 * or is lost.
 */
function breakCost(item, settings) {
  if (!settings.playerKill || settings.wildernessLevel <= 0) return null;
  const query = { item, wildernessLevel: settings.wildernessLevel, cost: null };
  pluginApi.emitCustomEvent("broken-items:death-cost", query);
  return query.cost == null ? null : Math.max(0, Number(query.cost) || 0);
}

function getDeathItems(player, toKeep, settings, cosmetic = []) {
  const kept = new Set(toKeep);
  const protectedItems = new Set(cosmetic);
  const grave = { player, playerKill: settings.playerKill, makesGrave: false };
  pluginApi.emitCustomEvent("gravestones:makes-grave", grave);
  const items = [];
  const states = [];
  let risk = 0;

  for (const item of [
    ...player.getInventory().getItems(),
    ...player.getEquipment().getItems(),
  ]) {
    if (!item || item.getId() <= 0 || item.getAmount() <= 0 || kept.has(item)) {
      continue;
    }

    let makesGrave = grave.makesGrave;
    if (settings.playerKill && !protectedItems.has(item)) {
      const itemGrave = { player, item, playerKill: true, byPlayer: settings.byPlayer !== false, makesGrave: false };
      pluginApi.emitCustomEvent("gravestones:makes-grave", itemGrave);
      makesGrave = itemGrave.makesGrave;
    }
    // What the killer gets never reaches the grave (Permanent Deadman's takes the other untradeables).
    const lostToKiller = !protectedItems.has(item) && lostToPvpKiller(item, settings);
    if (lostToKiller) makesGrave = false;
    const tradeable = item.isPlayerTradeable();
    // A mode that never keeps an item (an Ultimate Ironman, untradeables too), as the death asks it.
    const modeLoses = core.PluginManager.emitShouldKeepItemOnDeath(player, item) === false;
    const lostOnDeath = !protectedItems.has(item)
      && (modeLoses || tradeable || item.isLostOnDeath() || makesGrave || lostToKiller);
    items.push({
      slot: items.length,
      itemId: item.getId(),
      quantity: item.getAmount(),
    });
    const state = itemState(player, item, lostOnDeath, makesGrave, settings);
    states.push({ slot: states.length, ...state });

    const broken = breakCost(item, settings);
    if (broken != null) {
      risk = Math.min(Number.MAX_SAFE_INTEGER, risk + broken * item.getAmount());
    } else if (state.itemId !== KEPT_ITEM_STATE) {
      risk = Math.min(Number.MAX_SAFE_INTEGER, risk + riskValue(item) * item.getAmount());
    }
  }

  return { items, states, risk };
}

function open(player, settings = getSettings(player)) {
  const costs = costsHere(player, settings);
  const { ranked, always, cosmetic } = getKeptItems(player, getAmountToKeep(player, settings), costs);
  // What a plugin keeps beyond the count is listed with the other items, marked kept, and not in the top row, which has
  // four slots (recorded: League items in 237/04060, 238/01240 and 238/01244, a locked max cape in 234/00780, 237/04030).
  const toKeep = ranked;
  const deathItems = getDeathItems(player, toKeep, costs, [...always, ...cosmetic]);
  const keptItemIds = toKeep.map((item) => item.getId());
  while (keptItemIds.length < 4) keptItemIds.push(-1);
  player.setInterfaceId(ITEMS_KEPT_ON_DEATH_INTERFACE_ID);
  player
    .getPacketSender()
    .sendSubInterface(MAIN_MODAL_TARGET_UID, ITEMS_KEPT_ON_DEATH_INTERFACE_ID, 0)
    .sendInterfaceScript(
      972,
      [
        settings.skullActive ? 1 : 0,
        settings.protectItemPrayer ? 1 : 0,
        settings.wildernessLevel,
        settings.playerKill ? 1 : 0,
        "",
        toKeep.length,
        ...keptItemIds,
      ],
      undefined,
      undefined,
      {
        [DEATH_ITEMS_INVENTORY_ID]: {
          capacity: DEATH_INVENTORY_CAPACITY,
          slots: deathItems.items,
        },
        [DEATH_ITEM_STATE_INVENTORY_ID]: {
          capacity: DEATH_INVENTORY_CAPACITY,
          slots: deathItems.states,
        },
      },
    )
    .sendInterfaceFlagsRange(ITEMS_KEPT_SETTINGS_COMPONENT, 0, 3, 1)
    .sendString(
      `Guide risk value:<br><col=ffffff>${deathItems.risk.toLocaleString()}</col>`,
      ITEMS_KEPT_VALUE_COMPONENT,
    );
}

function openFromWornItems({ player }) {
  if (player.busy?.()) {
    player.getPacketSender().sendInterfaceRemoval();
  }
  previewSettings.delete(player);
  open(player);
  return true;
}

function toggleSetting({ player, action }) {
  if (player.getInterfaceId?.() !== ITEMS_KEPT_ON_DEATH_INTERFACE_ID) return false;
  const settings = getSettings(player);
  if (action === 0) settings.protectItemPrayer = !settings.protectItemPrayer;
  else if (action === 1) settings.skullActive = !settings.skullActive;
  else if (action === 2) settings.playerKill = !settings.playerKill;
  else if (action === 3) settings.wildernessLevel = settings.wildernessLevel === 0 ? 21 : 0;
  else return false;
  open(player, settings);
  return true;
}

module.exports = {
  name: "ItemsKeptOnDeath",
  description: "Items Kept on Death screen showing what you would keep or lose, with skull, Protect Item, PvP and Wilderness level toggles.",
  register(api) {
    core = api.core;
    pluginApi = api;
    PrayerHandler = api.getPrayerHandler();
    api.onInterfaceActionButton(OPEN_ITEMS_KEPT_ON_DEATH_BUTTON, openFromWornItems);
    api.onInterfaceActionButton(ITEMS_KEPT_SETTINGS_COMPONENT, toggleSetting);
  },
};
